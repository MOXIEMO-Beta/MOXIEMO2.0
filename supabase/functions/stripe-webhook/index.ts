import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import Stripe from "https://esm.sh/stripe@14.21.0?target=deno";

// Raw body needed for Stripe signature verification — no CORS preflight.
Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!, {
    apiVersion: "2024-04-10",
  });

  const webhookSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
  if (!webhookSecret) {
    console.error("STRIPE_WEBHOOK_SECRET not configured — rejecting all webhook requests");
    return new Response("Webhook secret not configured", { status: 500 });
  }

  const signature = req.headers.get("stripe-signature") ?? "";
  const body = await req.text();

  let event: Stripe.Event;
  try {
    // Deno uses SubtleCrypto (async-only) — constructEventAsync is required.
    event = await stripe.webhooks.constructEventAsync(body, signature, webhookSecret);
  } catch (err) {
    console.error("Webhook signature verification failed:", String(err));
    return new Response("Bad signature", { status: 400 });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // Idempotency — ON CONFLICT DO NOTHING, then check affected rows.
  // If the event already exists, Stripe is retrying — ack and return 200.
  const { error: dedupError, count } = await supabase
    .from("webhook_events")
    .insert({
      id:         event.id,
      provider:   "stripe",
      event_type: event.type,
      payload:    event as unknown as Record<string, unknown>,
    }, { count: "exact" });

  if (dedupError?.code === "23505" || (!dedupError && count === 0)) {
    return new Response("ok", { status: 200 });
  }
  if (dedupError) {
    console.error("[stripe-webhook] dedup insert failed:", dedupError.message);
    return new Response("Temporary dedup error", { status: 500 });
  }

  function planFromMetadata(metadata: Stripe.Metadata): string {
    const p = metadata?.plan ?? "";
    return ["clarity", "momentum"].includes(p) ? p : "clarity";
  }

  function planFromSubscription(sub: Stripe.Subscription): string {
    const priceId = sub.items?.data?.[0]?.price?.id ?? "";
    const momentumPrices = [
      Deno.env.get("STRIPE_PRICE_MOMENTUM"),
      Deno.env.get("STRIPE_PRICE_MOMENTUM_ANNUAL"),
    ].filter(Boolean);
    const clarityPrices = [
      Deno.env.get("STRIPE_PRICE_CLARITY"),
      Deno.env.get("STRIPE_PRICE_CLARITY_ANNUAL"),
    ].filter(Boolean);
    if (priceId && momentumPrices.includes(priceId)) return "momentum";
    if (priceId && clarityPrices.includes(priceId)) return "clarity";
    return planFromMetadata(sub.metadata);
  }

  // Syncs billing state to both profiles (legacy) and accounts (source of truth).
  async function syncBilling(
    customerId: string,
    patch: {
      plan?: string;
      stripe_subscription_id?: string | null;
      subscription_status: string;
      current_period_end?: string | null;
    },
  ) {
    const accountPatch: Record<string, unknown> = {
      subscription_status: patch.subscription_status,
      stripe_customer_id:  customerId,
    };
    if (patch.stripe_subscription_id !== undefined) accountPatch.stripe_subscription_id = patch.stripe_subscription_id;
    if (patch.plan) accountPatch.plan = patch.plan;
    if (patch.current_period_end !== undefined) accountPatch.current_period_end = patch.current_period_end;

    // Resolve user_id from stripe_customer_id — single indexed lookup.
    const { data: profile } = await supabase
      .from("profiles")
      .select("id")
      .eq("stripe_customer_id", customerId)
      .maybeSingle();

    await Promise.all([
      supabase
        .from("profiles")
        .update(patch as Record<string, unknown>)
        .eq("stripe_customer_id", customerId),
      profile?.id
        ? supabase.from("accounts").upsert(
            { ...accountPatch, owner_id: profile.id } as Record<string, unknown>,
            { onConflict: "owner_id" },
          )
        : supabase.from("accounts").update(accountPatch).eq("stripe_customer_id", customerId),
    ]);
  }

  try {
    switch (event.type) {

      // ── Payment completed (new subscription or one-time) ─────────────────
      case "checkout.session.completed": {
        const session    = event.data.object as Stripe.Checkout.Session;
        const userId     = session.metadata?.supabase_user_id;
        const plan       = planFromMetadata(session.metadata ?? {});
        const subId      = typeof session.subscription === "string"
          ? session.subscription
          : (session.subscription as Stripe.Subscription | null)?.id ?? null;
        const customerId = typeof session.customer === "string"
          ? session.customer
          : (session.customer as Stripe.Customer | null)?.id ?? null;

        if (!userId) {
          console.error("checkout.session.completed: missing supabase_user_id in metadata", event.id);
          break;
        }

        // Fetch the full subscription to get current_period_end for usage reset
        let periodEnd: string | null = null;
        if (subId) {
          try {
            const sub = await stripe.subscriptions.retrieve(subId);
            periodEnd = new Date(sub.current_period_end * 1000).toISOString();
          } catch (e) {
            console.warn("checkout.session.completed: could not retrieve subscription", e);
          }
        }

        await Promise.all([
          supabase.from("profiles").update({
            plan,
            ...(customerId && { stripe_customer_id: customerId }),
            ...(subId && { stripe_subscription_id: subId }),
            subscription_status: "active",
          } as Record<string, unknown>).eq("id", userId),
          // upsert so a missing accounts row doesn't silently swallow the plan update
          supabase.from("accounts").upsert({
            owner_id: userId,
            plan,
            ...(customerId ? { stripe_customer_id: customerId } : {}),
            ...(subId ? { stripe_subscription_id: subId } : {}),
            subscription_status: "active",
            ...(periodEnd ? { current_period_end: periodEnd } : {}),
          } as Record<string, unknown>, { onConflict: "owner_id" }),
          // Sync reset_date on the user's most-recent usage row so "Resets X" matches billing
          periodEnd
            ? supabase.from("usage_tracking")
                .update({ reset_date: periodEnd })
                .eq("user_id", userId)
                .order("last_reset", { ascending: false })
                .limit(1)
            : Promise.resolve(),
        ]);
        break;
      }

      // ── Subscription upgraded / downgraded / renewed ─────────────────────
      case "customer.subscription.updated": {
        const sub = event.data.object as Stripe.Subscription;
        const newPeriodEnd = new Date(sub.current_period_end * 1000).toISOString();
        await syncBilling(sub.customer as string, {
          plan:                   planFromSubscription(sub),
          stripe_subscription_id: sub.id,
          subscription_status:    sub.status,
          current_period_end:     newPeriodEnd,
        });
        // Sync reset_date in usage_tracking so the sidebar shows the correct renewal date
        const { data: prof } = await supabase
          .from("profiles")
          .select("id")
          .eq("stripe_customer_id", sub.customer as string)
          .maybeSingle();
        if (prof?.id) {
          await supabase.from("usage_tracking")
            .update({ reset_date: newPeriodEnd })
            .eq("user_id", prof.id)
            .order("last_reset", { ascending: false })
            .limit(1);
        }
        break;
      }

      // ── Subscription cancelled (end of period or immediate) ───────────────
      case "customer.subscription.deleted": {
        const sub = event.data.object as Stripe.Subscription;
        await syncBilling(sub.customer as string, {
          plan:                   "clarity",
          stripe_subscription_id: null,
          subscription_status:    "canceled",
          current_period_end:     new Date(sub.current_period_end * 1000).toISOString(),
        });
        break;
      }

      // ── Payment failed — lock access, prompt to update card ───────────────
      case "invoice.payment_failed": {
        const invoice = event.data.object as Stripe.Invoice;
        const attempt = (invoice as any).attempt_count ?? 1;
        // Only lock after the first failed attempt to avoid false positives on
        // card network retries that resolve within seconds.
        if (attempt >= 1) {
          await syncBilling(invoice.customer as string, {
            subscription_status: "past_due",
          });
        }
        break;
      }

      // ── Payment recovered (renewal success, card updated) ─────────────────
      case "invoice.payment_succeeded": {
        const invoice = event.data.object as Stripe.Invoice;
        // Only update status on recurring invoices — ignore setup invoices (amount_due = 0).
        if ((invoice.amount_due ?? 0) > 0) {
          await syncBilling(invoice.customer as string, {
            subscription_status: "active",
          });
        }
        break;
      }

      // ── Trial ending soon (3 days notice) ────────────────────────────────
      case "customer.subscription.trial_will_end": {
        // No action needed server-side — Stripe handles the email.
        // Could trigger a Resend notification here if needed.
        break;
      }

      default:
        // Intentionally silent — 200 stops Stripe from retrying unknown events.
        break;
    }
  } catch (err) {
    console.error(`stripe-webhook unhandled error [${event.type}]:`, String(err));
    await supabase
      .from("webhook_events")
      .update({ error: String(err) })
      .eq("id", event.id);
    return new Response("Internal error", { status: 500 });
  }

  return new Response("ok", { status: 200 });
});

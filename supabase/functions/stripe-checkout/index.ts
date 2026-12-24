import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import Stripe from "https://esm.sh/stripe@14.21.0?target=deno";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const PRICE_IDS: Record<string, string> = {
  clarity:  Deno.env.get("STRIPE_PRICE_CLARITY")  ?? "",
  momentum: Deno.env.get("STRIPE_PRICE_MOMENTUM") ?? "",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const { plan, coupon_code, cancel_url: rawCancelUrl, success_url: rawSuccessUrl } = await req.json().catch(() => ({}));

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Resolve user from JWT
    const authHeader = req.headers.get("Authorization") ?? "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "");
    if (!jwt) return json({ error: "Not authenticated" }, 401);

    const { data: { user }, error: authErr } = await supabase.auth.getUser(jwt);
    if (authErr || !user) return json({ error: "Not authenticated" }, 401);

    if (!["clarity", "momentum"].includes(plan)) return json({ error: `Unknown plan: ${plan}` }, 400);
    const priceId = PRICE_IDS[plan];
    if (!priceId) return json({ error: `Price not configured for plan: ${plan}` }, 500);

    const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!, {
      apiVersion: "2024-04-10",
    });

    // Get or create Stripe customer
    const { data: profile } = await supabase
      .from("profiles")
      .select("stripe_customer_id, full_name")
      .eq("id", user.id)
      .maybeSingle();

    let customerId = profile?.stripe_customer_id;
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email,
        name: profile?.full_name ?? undefined,
        metadata: { supabase_user_id: user.id },
      });
      customerId = customer.id;
      await Promise.all([
        supabase.from("profiles").update({ stripe_customer_id: customerId } as any).eq("id", user.id),
        supabase.from("accounts").update({ stripe_customer_id: customerId } as any).eq("owner_id", user.id),
      ]);
    }

    const appUrl = Deno.env.get("APP_URL") ?? "https://app.buildwithmoxiemo.com";

    // Caller may pass cancel_url / success_url so users land back where they came from.
    // Only allow same-origin URLs to prevent open redirect abuse.
    let cancelUrl = `${appUrl}/app/settings`;
    if (typeof rawCancelUrl === "string" && rawCancelUrl.startsWith(appUrl + "/")) {
      cancelUrl = rawCancelUrl;
    }
    let successUrl = `${appUrl}/app/settings?upgraded=1`;
    if (typeof rawSuccessUrl === "string" && rawSuccessUrl.startsWith(appUrl + "/")) {
      successUrl = rawSuccessUrl;
    }

    const sessionParams: Stripe.Checkout.SessionCreateParams = {
      customer: customerId,
      mode: "subscription",
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: successUrl,
      cancel_url:  cancelUrl,
      metadata: { supabase_user_id: user.id, plan },
      subscription_data: {
        metadata: { supabase_user_id: user.id, plan },
      },
    };

    // 1.0 member transition code — takes priority over founding coupon.
    // The code maps to a stripe_coupon stored in wave1_invites.
    if (typeof coupon_code === "string" && coupon_code.trim().length > 0) {
      const code = coupon_code.trim().toUpperCase();
      const { data: invite, error: inviteErr } = await (supabase as any)
        .from("wave1_invites")
        .select("id, stripe_coupon, used_by, expires_at")
        .eq("code", code)
        .maybeSingle();

      if (inviteErr || !invite) {
        return json({ error: "Transition code not found." }, 400);
      }
      if (invite.expires_at && new Date(invite.expires_at) < new Date()) {
        return json({ error: "That code has expired." }, 400);
      }
      if (!invite.stripe_coupon) {
        return json({ error: "Code is not yet activated. Contact support." }, 400);
      }

      // Atomic claim: UPDATE WHERE used_by IS NULL (or already this user) RETURNING id.
      // This eliminates the read-then-write race — two concurrent requests for the same
      // code will both pass the SELECT check above, but only one wins the UPDATE.
      const { data: claimed, error: claimErr } = await (supabase as any)
        .from("wave1_invites")
        .update({ used_by: user.id, used_at: new Date().toISOString() })
        .eq("id", invite.id)
        .or(`used_by.is.null,used_by.eq.${user.id}`)
        .select("id, stripe_coupon")
        .maybeSingle();

      if (claimErr || !claimed) {
        return json({ error: "That code has already been used." }, 400);
      }

      // Apply the stored Stripe coupon directly (not a promotion code).
      sessionParams.discounts = [{ coupon: claimed.stripe_coupon }];

    } else {
      // Auto-apply founding coupon if seats remain and no transition code supplied.
      const foundingCouponCode = Deno.env.get("STRIPE_FOUNDING_COUPON_CODE") ?? "FOUNDING";
      const { count: seatsTaken } = await supabase
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .eq("subscription_status", "active");
      const seatsRemaining = (seatsTaken ?? 0) < 100;

      if (seatsRemaining) {
        const promos = await stripe.promotionCodes.list({ code: foundingCouponCode, active: true, limit: 1 });
        if (promos.data.length > 0) {
          sessionParams.discounts = [{ promotion_code: promos.data[0].id }];
        }
      }
    }

    const idempotencyKey = `checkout_${user.id}_${plan}_${new Date().toISOString().split("T")[0]}`;
    const session = await stripe.checkout.sessions.create(sessionParams, { idempotencyKey });
    return json({ url: session.url });

  } catch (err) {
    console.error("stripe-checkout error:", err);
    return json({ error: (err as Error).message }, 500);
  }
});

// Zernio webhook receiver.
// Verifies HMAC-SHA256 signature (X-Zernio-Signature header) then handles:
//   post.published         – mark social_post as published
//   post.failed            – mark social_post as failed
//   post.partial           – mark social_post as partial (some platforms succeeded)
//   account.connected      – upsert social_connections row (with brand_id from profile metadata)
//   account.disconnected   – delete social_connections row
//
// Env vars required:
//   ZERNIO_WEBHOOK_SECRET  – from Zernio dashboard webhook settings
//   SUPABASE_URL
//   SUPABASE_SERVICE_ROLE_KEY
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const cors = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

async function verifySignature(req: Request, rawBody: string): Promise<boolean> {
  const secret = Deno.env.get("ZERNIO_WEBHOOK_SECRET");
  if (!secret) {
    console.error("[zernio-webhook] ZERNIO_WEBHOOK_SECRET not configured — rejecting");
    return false;
  }

  const sig = req.headers.get("x-zernio-signature") ?? "";
  if (!sig) return false;

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(rawBody));
  const expected = Array.from(new Uint8Array(mac))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  // Constant-time comparison
  if (sig.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < sig.length; i++) {
    diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  const rawBody = await req.text();

  if (!(await verifySignature(req, rawBody))) {
    console.warn("[zernio-webhook] signature mismatch");
    return json(401, { error: "invalid_signature" });
  }

  let event: any;
  try { event = JSON.parse(rawBody); } catch {
    return json(400, { error: "invalid_json" });
  }

  const eventType: string = req.headers.get("x-zernio-event") ?? event?.type ?? "";
  const eventId: string = req.headers.get("x-zernio-event-id") ?? event?.id ?? "";

  console.log("[zernio-webhook]", eventType, eventId);

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // ── post.published ──────────────────────────────────────────────────────────
  if (eventType === "post.published" || eventType === "post.platform.published") {
    const externalPostId = event?.data?.id ?? event?.post_id;
    const zernioPlatform = String(event?.data?.platform ?? event?.platform ?? "").toLowerCase();
    const publishedAt = event?.data?.published_at ?? new Date().toISOString();

    if (!externalPostId) return json(200, { ok: true });

    // Find the social_post by zernio_post_id stored in platform_post_ids
    const { data: posts } = await admin
      .from("social_posts")
      .select("id, user_id, platform_post_ids, source_content_item_id")
      .contains("platform_post_ids", { zernio_post_id: externalPostId });

    const moxiePlatform = zernioPlatform === "twitter" ? "x" : zernioPlatform;
    await Promise.all((posts ?? []).map(async (post) => {
      const prevIds = (post.platform_post_ids ?? {}) as Record<string, unknown>;
      const nextIds = {
        ...prevIds,
        [moxiePlatform]: event?.data?.platform_post_id ?? externalPostId,
        zernio_post_id: externalPostId,
      };
      await admin
        .from("social_posts")
        .update({ status: "published", published_at: publishedAt, platform_post_ids: nextIds })
        .eq("id", post.id);
      if (post.source_content_item_id) {
        await admin
          .from("content_items")
          .update({ status: "published", published_at: publishedAt })
          .eq("id", post.source_content_item_id)
          .eq("user_id", post.user_id);
      }
    }));

    return json(200, { ok: true });
  }

  // ── post.failed ─────────────────────────────────────────────────────────────
  if (eventType === "post.failed") {
    const externalPostId = event?.data?.id ?? event?.post_id;
    if (!externalPostId) return json(200, { ok: true });

    const { data: posts } = await admin
      .from("social_posts")
      .select("id")
      .contains("platform_post_ids", { zernio_post_id: externalPostId });

    const ids = (posts ?? []).map((p) => p.id as string).filter(Boolean);
    if (ids.length > 0) {
      await admin.from("social_posts").update({ status: "failed" }).in("id", ids);
    }

    return json(200, { ok: true });
  }

  // ── account.connected ────────────────────────────────────────────────────────
  if (eventType === "account.connected") {
    const account = event?.data ?? {};
    const zernioPlatform = String(account.platform ?? "").toLowerCase();
    const moxiePlatform = zernioPlatform === "twitter" ? "x" : zernioPlatform;
    const userId: string | undefined = account.metadata?.moxie_user_id;
    if (!userId) return json(200, { ok: true }); // not our account

    // brand_id is embedded in Zernio profile metadata by ensureProfile() in zernio-connect.
    // Falls back to null — connections will still work but won't be brand-scoped.
    const brandId: string | null = account.metadata?.moxie_brand_id ?? null;

    const pName =
      account.metadata?.name ??
      account.metadata?.page_name ??
      account.username ??
      null;

    const row: Record<string, unknown> = {
      user_id: userId,
      brand_id: brandId,
      platform: moxiePlatform,
      connection_type: "personal",
      external_provider: "zernio",
      external_account_id: String(account.id ?? ""),
      profile_name: pName,
      profile_image: account.metadata?.picture ?? account.avatar_url ?? null,
      access_token: null,
      refresh_token: null,
      expires_at: account.token_expires_at ?? null,
      reminder_sent_at: null,
      organization_id: account.metadata?.organization_id ?? null,
      organization_name: account.metadata?.organization_name ?? null,
    };

    // Delete-then-insert: unique index is an expression index on
    // (user_id, platform, connection_type, COALESCE(organization_id,''))
    // which Supabase upsert cannot target directly.
    const deleteQ = admin.from("social_connections")
      .delete()
      .eq("user_id", userId)
      .eq("platform", moxiePlatform)
      .eq("connection_type", row.connection_type as string);
    // Scope delete to the brand so a sync doesn't wipe a different brand's connection
    if (brandId) {
      await deleteQ.eq("brand_id", brandId);
    } else {
      await deleteQ;
    }
    await admin.from("social_connections").insert(row);

    return json(200, { ok: true });
  }

  // ── account.disconnected ─────────────────────────────────────────────────────
  if (eventType === "account.disconnected") {
    const externalId = String(event?.data?.id ?? "");
    if (externalId) {
      await admin
        .from("social_connections")
        .delete()
        .eq("external_account_id", externalId)
        .eq("external_provider", "zernio");
    }
    return json(200, { ok: true });
  }

  // Unknown event types are acknowledged silently (do not 4xx — Zernio retries)
  return json(200, { ok: true, skipped: eventType });
});

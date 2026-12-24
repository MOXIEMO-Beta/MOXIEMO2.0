// Zernio connection manager — multi-tenant via Zernio profiles.
// One Zernio workspace (one API key) shared across all MOXIEMO users.
// Each MOXIEMO user gets their own Zernio profile (externalId = moxiemo user_id).
// All social platform OAuth, sync, and disconnect operations use the per-user profile.
//
// Actions:
//   auth_url   – initiate OAuth via Zernio, returns { url }
//   sync       – pull connected Zernio accounts and upsert into social_connections
//   disconnect – revoke from Zernio and delete the local row
//
// Supported platforms: instagram | facebook | x | sms
// LinkedIn uses its own direct OAuth flow (personal + company pages), not Zernio.
//
// Env vars required:
//   ZERNIO_API_KEY          – Bearer token for Zernio REST API (workspace key)
//   SUPABASE_URL
//   SUPABASE_ANON_KEY
//   SUPABASE_SERVICE_ROLE_KEY
//   APP_URL                 – e.g. https://app.buildwithmoxiemo.com (for OAuth redirect)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const cors = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const ZERNIO_BASE = "https://zernio.com/api/v1";

const PLATFORM_MAP: Record<string, string> = {
  instagram: "instagram",
  facebook: "facebook",
  // x: "twitter", — coming soon
  sms: "sms",
};

const SUPPORTED = new Set(Object.keys(PLATFORM_MAP));

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

function zh(apiKey: string) {
  return {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
  };
}

// Get or create a Zernio profile for this MOXIEMO user.
// Uses externalId = moxiemo user_id for idempotent lookup.
// Stores moxie_brand_id in profile metadata so the webhook handler can
// recover the brand association when account.connected fires.
// Returns { profileId, error } — error contains Zernio's raw response on failure.
async function ensureProfile(
  apiKey: string,
  userId: string,
  brandId: string | null = null,
): Promise<{ profileId: string | null; zernioError?: string }> {
  const headers = zh(apiKey);

  // 1. Look up existing profile by externalId
  const listRes = await fetch(
    `${ZERNIO_BASE}/profiles?externalId=${encodeURIComponent(userId)}&limit=1`,
    { headers },
  );
  const listText = await listRes.text().catch(() => "");
  console.log("[zernio-connect] profiles lookup", listRes.status, listText.slice(0, 400));

  if (listRes.ok) {
    let listData: any = {};
    try { listData = JSON.parse(listText); } catch { /* ignore */ }
    // Zernio returns { profiles: [...] } when querying with limit param.
    // Fallback: { data: [...] } or bare array.
    const arr: any[] = listData?.profiles ?? listData?.data ?? (Array.isArray(listData) ? listData : []);
    if (arr.length > 0) {
      const pid = arr[0]?._id ?? arr[0]?.id;
      if (pid) {
        const profileId = String(pid);
        // Update the profile metadata to include the current brand_id so the
        // webhook knows which brand this connection belongs to.
        if (brandId) {
          await fetch(`${ZERNIO_BASE}/profiles/${encodeURIComponent(profileId)}`, {
            method: "PATCH",
            headers,
            body: JSON.stringify({ metadata: { moxie_user_id: userId, moxie_brand_id: brandId } }),
          }).catch(() => null);
        }
        return { profileId };
      }
    }
  } else {
    console.error("[zernio-connect] profiles lookup failed", listRes.status, listText.slice(0, 400));
  }

  // 2. Create a new profile for this user, embedding brand association in metadata
  const createBody: Record<string, unknown> = {
    name: `moxiemo_${userId.slice(0, 8)}`,
    externalId: userId,
  };
  if (brandId) {
    createBody.metadata = { moxie_user_id: userId, moxie_brand_id: brandId };
  }
  const createRes = await fetch(`${ZERNIO_BASE}/profiles`, {
    method: "POST",
    headers,
    body: JSON.stringify(createBody),
  });
  const createText = await createRes.text().catch(() => "");
  console.log("[zernio-connect] profile create", createRes.status, createText.slice(0, 400));

  if (!createRes.ok) {
    console.error("[zernio-connect] profile create failed", createRes.status, createText);
    const errSummary = `lookup:${listRes.status} "${listText.slice(0, 120)}" | create:${createRes.status} "${createText.slice(0, 120)}"`;
    return { profileId: null, zernioError: errSummary };
  }

  let created: any = {};
  try { created = JSON.parse(createText); } catch {
    return { profileId: null, zernioError: `create parse error: ${createText.slice(0, 120)}` };
  }

  // Response: { message: "...", profile: { _id: "...", ... } }
  const profileId = created?.profile?._id ?? created?.profile?.id ?? created?._id ?? created?.id;
  if (!profileId) {
    return { profileId: null, zernioError: `no profileId in response: ${createText.slice(0, 120)}` };
  }
  return { profileId: String(profileId) };
}

// Extract profile name from a Zernio account object
function profileName(a: any): string | null {
  return (
    a.metadata?.name ??
    a.metadata?.page_name ??
    a.metadata?.username ??
    a.username ??
    a.display_name ??
    null
  );
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  try {
    const apiKey = Deno.env.get("ZERNIO_API_KEY");
    if (!apiKey) return json(500, { error: "Social connection service not configured." });

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const appUrl = Deno.env.get("APP_URL") ?? "https://app.buildwithmoxiemo.com";

    const authHeader = req.headers.get("authorization") ?? "";
    if (!authHeader) return json(401, { error: "unauthorized" });

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData } = await userClient.auth.getUser();
    const userId = userData.user?.id;
    if (!userId) return json(401, { error: "unauthorized" });

    const admin = createClient(supabaseUrl, serviceKey);
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action ?? "");
    const platform = String(body?.platform ?? "").toLowerCase();

    // Resolve brand_id from request — used throughout to scope connections
    let brandId: string | null = typeof body?.brand_id === "string" ? body.brand_id : null;
    if (!brandId) {
      const { data: brandRow } = await admin
        .from("brands")
        .select("id")
        .eq("owner_id", userId)
        .eq("is_primary", true)
        .maybeSingle();
      brandId = brandRow?.id ?? null;
    }

    // ── auth_url ──────────────────────────────────────────────────────────────
    if (action === "auth_url") {
      if (!SUPPORTED.has(platform)) {
        return json(400, { error: `Unsupported platform: ${platform}` });
      }

      if (platform === "sms") {
        return json(200, { url: `${appUrl}/app/settings?tab=sms`, sms: true });
      }

      // Pass brandId so ensureProfile embeds moxie_brand_id in Zernio metadata.
      // The zernio-webhook reads this to write the correct brand_id on account.connected.
      const { profileId, zernioError: authZernioErr } = await ensureProfile(apiKey, userId, brandId);
      if (!profileId) {
        console.error("[zernio-connect] ensureProfile failed for auth_url", authZernioErr);
        return json(500, { error: "Could not set up your social connection. Please try again.", _debug: authZernioErr });
      }

      const zernioPlatform = PLATFORM_MAP[platform];
      const redirectUri = `${appUrl}/app/settings?connected=${platform}`;

      // Zernio connect flow: GET /v1/connect/{platform}?profileId=...&redirect_url=...
      // Returns a redirect to the OAuth provider. We fetch with redirect:manual to capture
      // the Location header, then return that URL to the browser.
      const connectUrl = new URL(`${ZERNIO_BASE}/connect/${zernioPlatform}`);
      connectUrl.searchParams.set("profileId", profileId);
      connectUrl.searchParams.set("redirect_url", redirectUri);

      const r = await fetch(connectUrl.toString(), {
        method: "GET",
        headers: { Authorization: `Bearer ${apiKey}` },
        redirect: "manual",
      });
      const text = await r.text().catch(() => "");
      console.log("[zernio-connect] auth_url GET", platform, r.status, r.headers.get("location"), text.slice(0, 400));

      // Zernio redirects to the OAuth provider (3xx) — capture the Location header
      const location = r.headers.get("location") ?? r.headers.get("Location") ?? "";
      if (location) {
        return json(200, { url: location });
      }

      // Some Zernio versions return JSON with the URL directly (non-redirect)
      let parsed: any = {};
      try { parsed = JSON.parse(text); } catch { /* ignore */ }
      const url =
        parsed?.url ?? parsed?.auth_url ?? parsed?.authorization_url ??
        parsed?.connectUrl ?? parsed?.oauthUrl ?? parsed?.authUrl ??
        parsed?.redirect_url ?? parsed?.redirectUrl ?? parsed?.oauth_url ??
        parsed?.link ?? parsed?.connect_url;
      if (url) return json(200, { url });

      if (!r.ok) {
        console.error("[zernio-connect] auth_url connect failed", r.status, text);
        return json(502, { error: "Could not start the connection. Please try again.", _debug: `GET connect/${zernioPlatform} ${r.status}: ${text.slice(0, 200)}` });
      }

      console.error("[zernio-connect] no url or redirect in response", r.status, text.slice(0, 400));
      return json(500, { error: "Could not start the connection. Please try again.", _debug: `no url in: ${text.slice(0, 300)}` });
    }

    // ── sync ──────────────────────────────────────────────────────────────────
    if (action === "sync") {
      const { profileId, zernioError: syncZernioErr } = await ensureProfile(apiKey, userId, brandId);
      if (!profileId) return json(500, { error: "Could not sync social accounts. Please try again.", _debug: syncZernioErr });

      const r = await fetch(
        `${ZERNIO_BASE}/accounts?profileId=${encodeURIComponent(profileId)}&limit=100`,
        { headers: zh(apiKey) },
      );
      const text = await r.text();
      if (!r.ok) {
        console.error("[zernio-connect] accounts fetch failed", r.status, text.slice(0, 200));
        return json(502, { error: "Could not sync social accounts. Please try again." });
      }

      let parsed: unknown;
      try { parsed = JSON.parse(text); } catch {
        return json(502, { error: "Could not sync social accounts. Please try again." });
      }
      const rows: any[] = Array.isArray(parsed) ? parsed : (parsed as any)?.data ?? [];

      const upserted: Array<{ platform: string; profile_name: string | null }> = [];
      if (rows.length === 0) return json(200, { count: 0, accounts: [] });

      const [existingRes, acctRes, countRes] = await Promise.all([
        admin.from("social_connections").select("id, platform, connection_type").eq("user_id", userId),
        admin.from("accounts").select("plan").eq("owner_id", userId).maybeSingle(),
        admin.from("social_connections").select("id", { count: "exact", head: true }).eq("user_id", userId),
      ]);

      const plan = (acctRes.data as { plan?: string } | null)?.plan ?? "clarity";
      const limit = plan === "momentum" ? 6 : 3;
      const currentCount = countRes.count ?? 0;

      const rowsToUpsert: Array<Record<string, unknown>> = [];
      for (const a of rows) {
        const zernioPlatform = String(a.platform ?? "").toLowerCase();
        const moxiePlatform = zernioPlatform === "twitter" ? "x" : zernioPlatform;
        if (!SUPPORTED.has(moxiePlatform)) continue;

        const connType = a.metadata?.connection_type === "company" ? "company" : "personal";
        rowsToUpsert.push({
          user_id: userId,
          brand_id: brandId,
          platform: moxiePlatform,
          connection_type: connType,
          organization_id: a.metadata?.organization_id ?? null,
          organization_name: a.metadata?.organization_name ?? null,
          external_provider: "zernio",
          external_account_id: String(a.id ?? ""),
          profile_name: profileName(a),
          profile_image: a.metadata?.picture ?? a.avatar_url ?? null,
          access_token: null,
          refresh_token: null,
          expires_at: a.token_expires_at ?? null,
          reminder_sent_at: null,
        });
        upserted.push({ platform: moxiePlatform, profile_name: profileName(a) });
      }

      const existingMap = new Set(
        (existingRes.data ?? []).map((r: any) => `${r.platform}:${r.connection_type ?? "personal"}`),
      );
      const newCount = rowsToUpsert.filter(
        (r) => !existingMap.has(`${r.platform}:${r.connection_type}`),
      ).length;
      if (currentCount + newCount > limit) {
        return json(403, { error: "social_account_limit_reached", plan, limit });
      }

      if (rowsToUpsert.length > 0) {
        for (const row of rowsToUpsert) {
          await admin
            .from("social_connections")
            .delete()
            .eq("user_id", row.user_id as string)
            .eq("platform", row.platform as string)
            .eq("connection_type", row.connection_type as string)
            .eq("organization_id", row.organization_id ?? "");
          await admin.from("social_connections").insert(row);
        }
      }

      return json(200, { count: upserted.length, accounts: upserted });
    }

    // ── disconnect ────────────────────────────────────────────────────────────
    if (action === "disconnect") {
      if (!SUPPORTED.has(platform)) {
        return json(400, { error: `Unsupported platform: ${platform}` });
      }

      const disconnectQ = admin
        .from("social_connections")
        .select("id, external_account_id, external_provider")
        .eq("user_id", userId)
        .eq("platform", platform)
        .eq("connection_type", "personal");
      const { data: conn } = await (brandId
        ? disconnectQ.eq("brand_id", brandId)
        : disconnectQ).maybeSingle();

      if (!conn) return json(200, { ok: true, already_disconnected: true });

      if (conn.external_provider === "zernio" && conn.external_account_id) {
        const r = await fetch(
          `${ZERNIO_BASE}/accounts/${encodeURIComponent(conn.external_account_id)}`,
          { method: "DELETE", headers: zh(apiKey) },
        );
        if (!r.ok && r.status !== 404) {
          console.warn("[zernio-connect] revoke failed", r.status);
        }
      }

      await admin.from("social_connections").delete().eq("id", conn.id);
      return json(200, { ok: true });
    }

    // ── sms_buy_number ────────────────────────────────────────────────────────
    if (action === "sms_buy_number") {
      const { profileId: smsProfileId, zernioError: smsZernioErr } = await ensureProfile(apiKey, userId, brandId);
      if (!smsProfileId) return json(500, { error: "Could not set up SMS. Please try again.", _debug: smsZernioErr });
      const profileId = smsProfileId;

      const areaCode = String(body?.area_code ?? "");
      const r = await fetch(`${ZERNIO_BASE}/phone-numbers`, {
        method: "POST",
        headers: zh(apiKey),
        body: JSON.stringify({
          profileId,
          area_code: areaCode || undefined,
          capabilities: ["sms", "voice"],
        }),
      });
      const text = await r.text();
      if (!r.ok) {
        console.error("[zernio-connect] buy number failed", r.status, text.slice(0, 200));
        return json(r.status, { error: "Could not provision phone number. Please try again." });
      }
      let parsed: any = {};
      try { parsed = JSON.parse(text); } catch { /* ignore */ }

      const phoneNumber = parsed?.phone_number ?? parsed?.number;
      if (phoneNumber) {
        await admin.from("social_connections")
          .delete()
          .eq("user_id", userId)
          .eq("platform", "sms")
          .eq("connection_type", "personal");
        await admin.from("social_connections").insert({
          user_id: userId,
          brand_id: brandId,
          platform: "sms",
          connection_type: "personal",
          external_provider: "zernio",
          external_account_id: parsed.id,
          profile_name: phoneNumber,
          access_token: null,
          refresh_token: null,
        });
      }

      return json(200, { ok: true, phone_number: phoneNumber, number_id: parsed.id });
    }

    return json(400, { error: "unknown_action" });
  } catch (err) {
    console.error("[zernio-connect] error", err);
    return json(500, { error: "Something went wrong. Please try again." });
  }
});

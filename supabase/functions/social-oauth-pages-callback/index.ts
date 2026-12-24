// LinkedIn OAuth callback for Company Page connections.
// Distinct from social-oauth-callback (personal): uses LINKEDIN_PAGES_CLIENT_ID
// / LINKEDIN_PAGES_CLIENT_SECRET and looks up organizations the user
// administers. Called by LinkedIn directly via GET redirect.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { isAllowedRedirectUri, verifyOAuthState } from "../_shared/oauth-state.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function appRedirect(path: string): string {
  const explicit = Deno.env.get("APP_URL");
  const base = explicit ? explicit.replace(/\/$/, "") : "https://app.buildwithmoxiemo.com";
  return `${base}${path}`;
}

const LI_VERSION = "202606";

async function fetchOrgName(accessToken: string, orgUrn: string): Promise<string | null> {
  // orgUrn looks like urn:li:organization:12345678
  const id = orgUrn.split(":").pop();
  if (!id) return null;
  try {
    const res = await fetch(
      `https://api.linkedin.com/rest/organizations/${id}`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "X-Restli-Protocol-Version": "2.0.0",
          "LinkedIn-Version": LI_VERSION,
        },
      },
    );
    if (!res.ok) {
      // Fallback to legacy v2 endpoint
      const legacy = await fetch(
        `https://api.linkedin.com/v2/organizations/${id}`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "X-Restli-Protocol-Version": "2.0.0",
          },
        },
      );
      if (!legacy.ok) return null;
      const j = await legacy.json();
      return j?.localizedName ?? j?.vanityName ?? null;
    }
    const j = await res.json();
    return j?.localizedName ?? j?.vanityName ?? null;
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const url = new URL(req.url);
    const code = url.searchParams.get("code");
    const stateRaw = url.searchParams.get("state");
    const oauthError = url.searchParams.get("error");

    if (oauthError) {
      return Response.redirect(
        appRedirect(`/app/settings?pages_error=${encodeURIComponent(oauthError)}#integrations-section`),
        302,
      );
    }
    if (!code || !stateRaw) {
      return new Response("Missing code or state", { status: 400, headers: corsHeaders });
    }

    const state = await verifyOAuthState(stateRaw);
    if (!state) {
      return new Response("Invalid or expired state", { status: 400, headers: corsHeaders });
    }
    const userId = typeof state.user_id === "string" ? state.user_id : "";
    const redirectUri = typeof state.redirect_uri === "string" ? state.redirect_uri : "";
    const stateBrandId = typeof state.brand_id === "string" ? state.brand_id : null;
    const rawIntent = state.intent;
    const intent: "personal" | "company" | "both" =
      rawIntent === "personal" || rawIntent === "company" || rawIntent === "both"
        ? rawIntent
        : "both";
    if (!userId || !redirectUri || !isAllowedRedirectUri(redirectUri)) {
      return new Response("Invalid state", { status: 400, headers: corsHeaders });
    }

    const clientId = Deno.env.get("LINKEDIN_PAGES_CLIENT_ID");
    const clientSecret = Deno.env.get("LINKEDIN_PAGES_CLIENT_SECRET");
    if (!clientId || !clientSecret) {
      console.error("Missing LINKEDIN_PAGES_CLIENT_ID / LINKEDIN_PAGES_CLIENT_SECRET");
      return Response.redirect(appRedirect(`/app/settings?pages_error=not_configured#integrations-section`), 302);
    }

    console.log("[pages-cb] step1: exchanging token, redirectUri=", redirectUri, "clientId=", clientId?.slice(0,8));
    const tokenRes = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        client_id: clientId,
        client_secret: clientSecret,
      }),
    });
    const tokenTxt = await tokenRes.text();
    console.log("[pages-cb] step1 status:", tokenRes.status);
    if (!tokenRes.ok) {
      return Response.redirect(appRedirect(`/app/settings?pages_error=token_exchange_failed#integrations-section`), 302);
    }
    let token: any = {};
    try { token = JSON.parse(tokenTxt); } catch { return Response.redirect(appRedirect(`/app/settings?pages_error=token_exchange_failed#integrations-section`), 302); }
    const accessToken = token.access_token as string;
    console.log("pages-callback granted scope:", token.scope ?? "(none returned)");
    const expiresAt = token.expires_in
      ? new Date(Date.now() + token.expires_in * 1000).toISOString()
      : new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Save the personal profile row unless the user explicitly chose company-only.
    // The Community Management token carries member scopes (w_member_social,
    // r_member_postAnalytics, r_member_profileAnalytics, r_basicprofile), so
    // the same token powers personal posting and personal analytics.
    let personalSaved = false;
    if (intent === "personal" || intent === "both") {
      let profileName: string | null = null;
      let profileImage: string | null = null;
      try {
        const meRes = await fetch("https://api.linkedin.com/v2/userinfo", {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (meRes.ok) {
          const p = await meRes.json();
          profileName = p?.name ?? ([p?.given_name, p?.family_name].filter(Boolean).join(" ") || null);
          profileImage = p?.picture ?? null;
        } else {
          const legacy = await fetch("https://api.linkedin.com/v2/me", {
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "X-Restli-Protocol-Version": "2.0.0",
            },
          });
          if (legacy.ok) {
            const p = await legacy.json();
            profileName = ([p?.localizedFirstName, p?.localizedLastName].filter(Boolean).join(" ") || null);
          }
        }
      } catch (e) {
        console.warn("personal profile lookup failed", e);
      }

      const personalRow = {
        user_id: userId,
        brand_id: stateBrandId,
        platform: "linkedin",
        connection_type: "personal" as const,
        organization_id: null as string | null,
        organization_name: null as string | null,
        access_token: accessToken,
        refresh_token: token.refresh_token ?? null,
        expires_at: expiresAt,
        profile_name: profileName,
        profile_image: profileImage,
        reminder_sent_at: null,
      };
      const { data: existingPersonal, error: selPersErr } = await supabase
        .from("social_connections")
        .select("id")
        .eq("user_id", userId)
        .eq("platform", "linkedin")
        .eq("connection_type", "personal")
        .is("organization_id", null)
        .maybeSingle();
      const persErr = selPersErr
        ? selPersErr
        : existingPersonal
          ? (await supabase.from("social_connections").update(personalRow).eq("id", (existingPersonal as any).id)).error
          : (await supabase.from("social_connections").insert(personalRow)).error;
      if (persErr) {
        console.error("personal connection save failed", persErr);
        if (intent === "personal") {
          return Response.redirect(
            appRedirect(`/app/settings?pages_error=save_failed#integrations-section`),
            302,
          );
        }
      } else {
        personalSaved = true;
      }
    }

    if (intent === "personal") {
      return Response.redirect(
        appRedirect(`/app/settings?pages_connected=personal#integrations-section`),
        302,
      );
    }

    // Look up organizations the user administers.
    const aclsRes = await fetch(
      "https://api.linkedin.com/rest/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED",
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "X-Restli-Protocol-Version": "2.0.0",
          "LinkedIn-Version": LI_VERSION,
        },
      },
    );

    let orgUrns: string[] = [];
    if (aclsRes.ok) {
      const acls = await aclsRes.json();
      console.log("[pages-callback] organizationAcls REST ok, elements:", acls?.elements?.length ?? 0);
      orgUrns = (acls?.elements ?? [])
        .map((el: any) => el?.organization)
        .filter((v: any) => typeof v === "string");
    } else {
      const restTxt = await aclsRes.text();
      console.error("[pages-callback] organizationAcls REST failed", aclsRes.status, restTxt);
      // Fallback to legacy v2 endpoint if the rest one fails.
      const legacyRes = await fetch(
        "https://api.linkedin.com/v2/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED",
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "X-Restli-Protocol-Version": "2.0.0",
          },
        },
      );
      if (legacyRes.ok) {
        const acls = await legacyRes.json();
        orgUrns = (acls?.elements ?? [])
          .map((el: any) => el?.organizationalTarget ?? el?.organization)
          .filter((v: any) => typeof v === "string");
      } else {
        const txt = await legacyRes.text();
        console.error("organizationAcls failed", legacyRes.status, txt);
        // Pass the status code so we can diagnose in the UI
        const errCode = legacyRes.status === 403 ? "acl_forbidden" : "acl_lookup_failed";
        if (intent === "both" && personalSaved) {
          return Response.redirect(
            appRedirect(`/app/settings?pages_connected=personal&pages_error=${errCode}#integrations-section`),
            302,
          );
        }
        return Response.redirect(
          appRedirect(`/app/settings?pages_error=${errCode}#integrations-section`),
          302,
        );
      }
    }

    // Fetch all org names in parallel — one API call per URN fired concurrently.
    const orgs: { organization_id: string; organization_name: string; urn: string }[] =
      await Promise.all(
        orgUrns.map(async (urn) => {
          const id = urn.split(":").pop() ?? "";
          const name = (await fetchOrgName(accessToken, urn)) ?? `Organization ${id}`;
          return { organization_id: id, organization_name: name, urn };
        }),
      );

    if (orgs.length === 0) {
      if (personalSaved) {
        return Response.redirect(
          appRedirect(`/app/settings?pages_connected=personal#integrations-section`),
          302,
        );
      }
      return Response.redirect(
        appRedirect(`/app/settings?pages_error=no_pages_found#integrations-section`),
        302,
      );
    }

    if (orgs.length === 1) {
      const org = orgs[0];
      const row = {
        user_id: userId,
        brand_id: stateBrandId,
        platform: "linkedin",
        connection_type: "company",
        organization_id: org.organization_id,
        organization_name: org.organization_name,
        access_token: accessToken,
        refresh_token: token.refresh_token ?? null,
        expires_at: expiresAt,
        profile_name: org.organization_name,
        reminder_sent_at: null,
      };
      // Explicit check-then-insert/update — partial unique index isn't
      // reachable via .upsert(onConflict).
      const { data: existing, error: selErr } = await supabase
        .from("social_connections")
        .select("id")
        .eq("user_id", userId)
        .eq("platform", "linkedin")
        .eq("connection_type", "company")
        .eq("organization_id", org.organization_id)
        .maybeSingle();
      const saveErr = selErr
        ? selErr
        : existing
          ? (await supabase.from("social_connections").update(row).eq("id", (existing as any).id)).error
          : (await supabase.from("social_connections").insert(row)).error;
      if (saveErr) {
        console.error("company connection save failed", saveErr);
        return Response.redirect(
          appRedirect(`/app/settings?pages_error=save_failed#integrations-section`),
          302,
        );
      }
      return Response.redirect(
        appRedirect(`/app/settings?pages_connected=1#integrations-section`),
        302,
      );
    }

    // Multiple orgs — stash into pending_pages_connections and let the UI pick.
    const { error: pendErr } = await supabase
      .from("pending_pages_connections")
      .upsert(
        {
          user_id: userId,
          brand_id: stateBrandId,
          access_token: accessToken,
          refresh_token: token.refresh_token ?? null,
          expires_at: expiresAt,
          organizations: orgs,
        },
        { onConflict: "user_id" },
      );
    if (pendErr) {
      console.error("pending pages upsert failed", pendErr);
      return Response.redirect(
        appRedirect(`/app/settings?pages_error=save_failed#integrations-section`),
        302,
      );
    }

    return Response.redirect(
      appRedirect(`/app/settings?pages_select=pending#integrations-section`),
      302,
    );
  } catch (err) {
    console.error("social-oauth-pages-callback error", err);
    const msg = encodeURIComponent((err as Error)?.message?.slice(0, 80) ?? "unknown");
    return Response.redirect(
      appRedirect(`/app/settings?pages_error=callback_failed&pages_detail=${msg}#integrations-section`),
      302,
    );
  }
});
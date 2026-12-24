// Starts the LinkedIn Pages/Community Management OAuth flow.
// Uses LINKEDIN_PAGES_CLIENT_ID — separate from the personal app.
import { requireAuth, unauthorizedResponse } from "../_shared/auth-guard.ts";
import { isAllowedRedirectUri, signOAuthState } from "../_shared/oauth-state.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const authUser = await requireAuth(req);
  if (!authUser) return unauthorizedResponse(corsHeaders);

  try {
    const body = await req.json().catch(() => ({}));
    const { redirect_uri, intent = "both", brand_id } = body;
    const user_id = authUser.id;

    const clientId = Deno.env.get("LINKEDIN_PAGES_CLIENT_ID");
    const redirectUri = (redirect_uri ?? Deno.env.get("LINKEDIN_PAGES_REDIRECT_URI") ?? "").trim();

    if (!clientId || !redirectUri) {
      return new Response(JSON.stringify({ error: "LinkedIn Pages OAuth is not configured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!isAllowedRedirectUri(redirectUri)) {
      return new Response(JSON.stringify({ error: "invalid_redirect_uri" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // brand_id is embedded in state so the callback can write it on connection rows
    const statePayload: Record<string, unknown> = { user_id, redirect_uri: redirectUri, intent };
    if (brand_id) statePayload.brand_id = brand_id;
    const state = await signOAuthState(statePayload);

    const scope = [
      "openid",
      "profile",
      "email",
      "w_member_social",
      "r_organization_social",
      "rw_organization_admin",
    ].join(" ");

    const url =
      `https://www.linkedin.com/oauth/v2/authorization` +
      `?response_type=code` +
      `&client_id=${clientId}` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&state=${encodeURIComponent(state)}` +
      `&scope=${encodeURIComponent(scope)}`;

    return new Response(JSON.stringify({ url }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("social-oauth-pages-start error", err);
    return new Response(JSON.stringify({ error: "oauth_start_failed" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

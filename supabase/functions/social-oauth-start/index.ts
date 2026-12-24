// Starts an OAuth flow for a social platform and redirects to the provider.
import { requireAuth, unauthorizedResponse } from "../_shared/auth-guard.ts";
import { isAllowedRedirectUri, signOAuthState } from "../_shared/oauth-state.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    let platform: string | undefined;
    let redirect_uri_in: string | undefined;
    let brand_id: string | undefined;

    if (req.method === "GET") {
      const u = new URL(req.url);
      platform = u.searchParams.get("platform") ?? undefined;
      redirect_uri_in = u.searchParams.get("redirect_uri") ?? undefined;
      brand_id = u.searchParams.get("brand_id") ?? undefined;
    } else {
      const body = await req.json().catch(() => ({}));
      platform = body.platform;
      redirect_uri_in = body.redirect_uri;
      brand_id = body.brand_id;
    }

    const authUser = await requireAuth(req);
    if (!authUser) return unauthorizedResponse(corsHeaders);
    const user_id = authUser.id;

    if (!platform) {
      return new Response(
        JSON.stringify({ error: "platform is required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    if (platform !== "linkedin") {
      return new Response(
        JSON.stringify({ error: `Platform '${platform}' is not yet supported` }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const clientId = Deno.env.get("LINKEDIN_CLIENT_ID");
    const redirectUri = (redirect_uri_in ?? Deno.env.get("LINKEDIN_REDIRECT_URI") ?? "").trim();

    if (!clientId || !redirectUri) {
      return new Response(
        JSON.stringify({ error: "LinkedIn OAuth is not configured" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    if (!isAllowedRedirectUri(redirectUri)) {
      return new Response(
        JSON.stringify({ error: "invalid_redirect_uri" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // brand_id is embedded in state so the callback can write it on the connection row
    const statePayload: Record<string, unknown> = { platform, user_id, redirect_uri: redirectUri };
    if (brand_id) statePayload.brand_id = brand_id;
    const state = await signOAuthState(statePayload);

    const scope = [
      "openid",
      "profile",
      "email",
      "w_member_social",
    ].join(" ");
    const url =
      `https://www.linkedin.com/oauth/v2/authorization` +
      `?response_type=code` +
      `&client_id=${clientId}` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&state=${encodeURIComponent(state)}` +
      `&scope=${encodeURIComponent(scope)}`;

    if (req.method === "GET") {
      return Response.redirect(url, 302);
    }

    return new Response(JSON.stringify({ url }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("social-oauth-start error", err);
    return new Response(
      JSON.stringify({ error: "oauth_start_failed" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});

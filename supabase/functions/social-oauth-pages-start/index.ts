// Starts the LinkedIn Pages/Community Management OAuth flow.
// Uses LINKEDIN_PAGES_CLIENT_ID (86swh4fzu3j3vo) — separate from the personal app.
const corsHeaders = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const body = await req.json().catch(() => ({}));
    const { user_id, redirect_uri, intent = "both" } = body;

    if (!user_id) {
      return new Response(JSON.stringify({ error: "user_id is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const clientId = Deno.env.get("LINKEDIN_PAGES_CLIENT_ID");
    const redirectUri = (redirect_uri ?? Deno.env.get("LINKEDIN_PAGES_REDIRECT_URI") ?? "").trim();

    if (!clientId || !redirectUri) {
      return new Response(JSON.stringify({ error: "LinkedIn Pages OAuth is not configured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const state = btoa(JSON.stringify({ user_id, redirect_uri: redirectUri, intent }));

    // Community Management scopes: member posting + page admin + analytics
    const scope = [
      "openid",
      "profile",
      "email",
      "w_member_social",
      "r_organization_social",
      "rw_organization_admin",
      "r_member_postAnalytics",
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
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

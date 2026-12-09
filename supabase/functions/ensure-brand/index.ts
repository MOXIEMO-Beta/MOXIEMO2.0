import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const cors = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey  = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase    = createClient(supabaseUrl, serviceKey);

  const authHeader = req.headers.get("Authorization") ?? "";
  const jwt = authHeader.replace(/^Bearer\s+/i, "");
  if (!jwt) return new Response(JSON.stringify({ error: "Not authenticated" }), { status: 401, headers: cors });

  const { data: { user }, error: authErr } = await supabase.auth.getUser(jwt);
  if (authErr || !user) return new Response(JSON.stringify({ error: "Not authenticated" }), { status: 401, headers: cors });

  try {
    // 1. Ensure account exists
    let accountId: string | null = null;
    const { data: existing } = await supabase
      .from("accounts")
      .select("id")
      .eq("owner_id", user.id)
      .maybeSingle();

    if (existing?.id) {
      accountId = existing.id;
    } else {
      const { data: newAcct, error: acctErr } = await supabase
        .from("accounts")
        .insert({ owner_id: user.id, plan: "clarity", subscription_status: "inactive" })
        .select("id")
        .single();
      if (acctErr) throw new Error(`account insert: ${acctErr.message}`);
      accountId = newAcct.id;
    }

    // 2. Ensure primary brand exists for this account
    const { data: existingBrand } = await supabase
      .from("brands")
      .select("id")
      .eq("account_id", accountId)
      .eq("is_primary", true)
      .maybeSingle();

    if (!existingBrand?.id) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("full_name")
        .eq("id", user.id)
        .maybeSingle();

      const brandName = (profile as any)?.full_name
        ? `${(profile as any).full_name}'s Brand`
        : "My Brand";

      await supabase.from("brands").insert({
        account_id: accountId,
        owner_id:   user.id,
        name:       brandName,
        is_primary: true,
      });
    }

    return new Response(JSON.stringify({ ok: true }), { headers: { ...cors, "Content-Type": "application/json" } });
  } catch (err) {
    console.error("[ensure-brand]", err);
    return new Response(JSON.stringify({ error: String(err) }), { status: 500, headers: cors });
  }
});

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const cors = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const PLAN_BRANDS: Record<string, number> = { clarity: 1, momentum: 2 };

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

  // Parse optional body: { name?: string } for creating a named 2nd brand
  let body: { name?: string } = {};
  try { body = await req.json(); } catch { /* ignore */ }

  try {
    // 1. Ensure account exists
    let accountId: string | null = null;
    let accountPlan = "clarity";

    const { data: existing } = await supabase
      .from("accounts")
      .select("id, plan")
      .eq("owner_id", user.id)
      .maybeSingle();

    if (existing?.id) {
      accountId = existing.id;
      accountPlan = existing.plan ?? "clarity";
    } else {
      const { data: newAcct, error: acctErr } = await supabase
        .from("accounts")
        .insert({ owner_id: user.id, plan: "clarity", subscription_status: "inactive" })
        .select("id, plan")
        .single();
      if (acctErr) throw new Error(`account insert: ${acctErr.message}`);
      accountId = newAcct.id;
      accountPlan = newAcct.plan ?? "clarity";
    }

    // 2. Count existing brands
    const { count: brandCount } = await supabase
      .from("brands")
      .select("id", { count: "exact", head: true })
      .eq("account_id", accountId);

    const existingCount = brandCount ?? 0;
    const planLimit = PLAN_BRANDS[accountPlan] ?? 1;

    // 3. If a name was provided — this is a "create 2nd brand" request
    if (body.name) {
      console.log("[ensure-brand] create request", { userId: user.id, accountId, accountPlan, existingCount, planLimit, name: body.name });
      if (existingCount >= planLimit) {
        console.log("[ensure-brand] plan_limit hit", { existingCount, planLimit, accountPlan });
        return new Response(
          JSON.stringify({ error: "plan_limit", message: `Your ${accountPlan} plan allows up to ${planLimit} brand${planLimit === 1 ? "" : "s"}. Upgrade to Momentum to add more.` }),
          { status: 403, headers: { ...cors, "Content-Type": "application/json" } },
        );
      }
      const { data: newBrand, error: brandErr } = await supabase
        .from("brands")
        .insert({ account_id: accountId, owner_id: user.id, name: body.name.trim(), is_primary: false })
        .select("id")
        .single();
      console.log("[ensure-brand] insert result", { newBrand, brandErr: brandErr ? { code: brandErr.code, message: brandErr.message, details: brandErr.details } : null });
      if (brandErr) throw new Error(`brand insert: ${brandErr.message}`);
      return new Response(
        JSON.stringify({ ok: true, brandId: newBrand.id }),
        { headers: { ...cors, "Content-Type": "application/json" } },
      );
    }

    // 4. No name — ensure primary brand exists (original behaviour)
    if (existingCount === 0) {
      const { data: profile } = await supabase
        .from("profiles").select("full_name").eq("id", user.id).maybeSingle();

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

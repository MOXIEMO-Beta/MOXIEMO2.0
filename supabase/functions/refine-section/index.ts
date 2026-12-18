import { requireAuth, unauthorizedResponse } from "../_shared/auth-guard.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const SYSTEM = `You are MOXIEMO, helping an expertise-based founder refine ONE specific part of their marketing strategy.
You will receive: the section being refined, the current value, the user's clarifying input, and the broader strategy context.
Return a single, sharper, more specific replacement value.
RULES:
- Stay grounded in the user's clarifying input — never invent details.
- Match the existing voice when present.
- For positioning statements: use a "I help [who] go from [before] to [after] by [how]" structure when natural.
- Keep length appropriate to the field (statements ≤ 30 words; pillars ≤ 1 sentence).
- Return ONLY valid JSON: {"refined_value":"...","rationale":"..."} — no preamble, no markdown fences.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const authUser = await requireAuth(req);
  if (!authUser) return unauthorizedResponse();
  try {
    const { section, currentValue, userInput, context } = await req.json();
    const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
    if (!apiKey) throw new Error("ANTHROPIC_API_KEY missing");

    const prompt = `SECTION: ${section}
CURRENT VALUE:
${currentValue || "(empty)"}

USER REFINEMENT INPUT:
${userInput}

STRATEGY CONTEXT (for tone & alignment):
${JSON.stringify(context || {}, null, 2)}`;

    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: AbortSignal.timeout(25_000),
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 512,
        system: SYSTEM,
        messages: [{ role: "user", content: prompt }],
      }),
    });

    if (!res.ok) {
      if (res.status === 429) return new Response(JSON.stringify({ error: "Rate limit reached." }), { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const t = await res.text();
      console.error("refine-section AI error", res.status, t);
      return new Response(JSON.stringify({ error: "AI error" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const data = await res.json();
    const text: string = data?.content?.[0]?.text ?? "{}";
    const match = text.match(/\{[\s\S]*\}/);
    const parsed = match ? JSON.parse(match[0]) : {};
    return new Response(JSON.stringify(parsed), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ error: String(e) }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});

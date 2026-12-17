import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { requireAuth, unauthorizedResponse } from "../_shared/auth-guard.ts";
import { precheckGeneration, commitGeneration, limitErrorResponse } from "../_shared/usage.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {

  const authUser = await requireAuth(req);
  if (!authUser) return unauthorizedResponse();

  const precheck = await precheckGeneration(req);
  if (!precheck.allowed) return limitErrorResponse(corsHeaders, precheck);

    const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
    if (!apiKey) throw new Error("ANTHROPIC_API_KEY missing");

    const {
      campaignName = "",
      campaignType = "",
      campaignGoal = "",
      selectedPillars = [],
      startDate = "",
      endDate = "",
      voiceAttributes = "",
    } = await req.json();

    const system =
      `You are a marketing strategist for a founder-led business. Generate a structured 4-week campaign plan based on the inputs provided. Return valid JSON only. No markdown, no explanation, no preamble.

CROSS-POST TASK NAMING RULE:
When a task involves reusing/adapting content from another platform, ALWAYS reference the SOURCE PLATFORM by name — never reference a calendar day. Dates can be reordered by the user, so day-based references become stale immediately.

CORRECT: "Cross-post your Instagram content with a LinkedIn-specific angle"
CORRECT: "Adapt your LinkedIn post as an Instagram caption"
WRONG:   "Cross-post Saturday's content with a platform-specific angle"
WRONG:   "Repurpose Tuesday's post for Instagram"

Every "action" string for a cross-post task must name both the SOURCE platform (where the original was published) and the TARGET platform (where it's being adapted to).`;

    const userPrompt = `Generate a 4-week campaign plan. Each week has exactly 4 tasks (Mon/Wed/Fri/Sun). Be concise.

Campaign name: ${campaignName}
Type: ${campaignType}
Goal: ${campaignGoal}
Pillars: ${(Array.isArray(selectedPillars) ? selectedPillars : []).join(", ") || "General"}
Start: ${startDate} End: ${endDate}
Voice: ${voiceAttributes || "Founder-led, warm, direct, strategic."}

Return ONLY this JSON (no markdown, no extra text):
{"campaignSummary":"one sentence","weeks":[{"weekNumber":1,"theme":"title","focus":"what this week achieves","tasks":[{"day":"Monday","action":"specific action","platform":"LinkedIn","contentNote":"brief note"}]}],"successMetrics":["metric 1","metric 2","metric 3"]}`;

    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(27_000),
      body: JSON.stringify({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 3000,
        system,
        messages: [{ role: "user", content: userPrompt }],
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Anthropic error: ${res.status} ${errText}`);
    }
    const data = await res.json();
    const raw: string = data.content?.[0]?.text?.trim() ?? "{}";
    // Extract JSON object robustly — find outermost { ... }
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    const cleaned = start !== -1 && end > start ? raw.slice(start, end + 1) : raw;
    let plan: any = null;
    try {
      plan = JSON.parse(cleaned);
    } catch (e) {
      console.error("plan parse failure", e, cleaned.slice(0, 500));
      throw new Error("Failed to parse plan JSON");
    }

    const usage = await commitGeneration(req, {
      platform: "campaign_plan",
      campaignId: null,
      preview: plan.campaignSummary ?? "",
    });

    return new Response(JSON.stringify({ plan, usage }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("generate-campaign-content-plan error:", msg);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
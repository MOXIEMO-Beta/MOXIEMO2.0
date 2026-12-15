import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { requireAuth, unauthorizedResponse } from "../_shared/auth-guard.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {

  const authUser = await requireAuth(req);
  if (!authUser) return unauthorizedResponse();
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

    const userPrompt = `Generate a 4-week campaign plan with the following details:
- Campaign name: ${campaignName}
- Campaign type: ${campaignType}
- Goal: ${campaignGoal}
- Content pillars: ${(Array.isArray(selectedPillars) ? selectedPillars : []).join(", ")}
- Start date: ${startDate}
- End date: ${endDate}
- Brand voice: ${voiceAttributes || "Founder-led, warm, direct, strategic."}

Return this exact JSON structure:
{
  "campaignSummary": "One sentence describing the campaign strategy",
  "weeks": [
    {
      "weekNumber": 1,
      "theme": "Week theme title",
      "focus": "What this week achieves",
      "tasks": [
        {
          "day": "Monday",
          "action": "Specific action to take",
          "platform": "LinkedIn / Email / Instagram",
          "contentNote": "Brief note on what to create"
        }
      ]
    }
  ],
  "successMetrics": [
    "Metric 1",
    "Metric 2",
    "Metric 3"
  ]
}`;

    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(25_000),
      body: JSON.stringify({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 2000,
        system,
        messages: [{ role: "user", content: userPrompt }],
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Anthropic error: ${res.status} ${errText}`);
    }
    const data = await res.json();
    const text: string = data.content?.[0]?.text?.trim() ?? "{}";
    const cleaned = text.replace(/```json|```/g, "").trim();
    let plan: any = null;
    try {
      plan = JSON.parse(cleaned);
    } catch (e) {
      console.error("plan parse failure", e, cleaned);
      throw new Error("Failed to parse plan JSON");
    }

    return new Response(JSON.stringify({ plan }), {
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
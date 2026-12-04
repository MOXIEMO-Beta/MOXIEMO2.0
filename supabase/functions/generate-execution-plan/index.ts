import { requireAuth, unauthorizedResponse } from "../_shared/auth-guard.ts";
import { precheckGeneration, commitGeneration, limitErrorResponse } from "../_shared/usage.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function todayISO() { return new Date().toISOString().slice(0, 10); }

function coerceActionPlan(ap: any): any {
  if (!ap || typeof ap !== "object") return ap;
  for (const n of [1, 2, 3, 4]) {
    const key = `week${n}`;
    let w: any = ap[key];
    if (typeof w === "string") {
      try { let p = JSON.parse(w.trim()); if (typeof p === "string") p = JSON.parse(p); w = p; } catch { /* keep */ }
    }
    if (w && typeof w === "object") {
      if (!w.title && !Array.isArray(w?.tasks) && w[key] && typeof w[key] === "object") w = w[key];
      if (Array.isArray(w.tasks)) {
        w.tasks = w.tasks.map((t: any, i: number) => {
          if (t == null) return { id: `w${n}-${i}`, task: "" };
          if (typeof t === "string") return { id: `w${n}-${i}`, task: t };
          const text = t.task ?? t.text ?? t.content ?? t.description ?? "";
          return { ...t, id: t.id ?? `w${n}-${i}`, task: typeof text === "string" ? text : String(text ?? "") };
        }).filter((t: any) => t.task?.trim());
      }
      ap[key] = w;
    }
  }
  return ap;
}

const SYSTEM = `You are MOXIEMO's execution-plan synthesizer. Given a founder's marketing strategy, generate a complete execution plan in ONE response using the save_execution_plan tool.

Be CONCISE but specific — reference the founder's actual channels, pillars, and goals. Never use generic placeholders.

CHANNEL STRATEGY: primary/secondary/tertiary MUST each be a structured object with platform (name only), rationale (3 bullet strings), contentStrategy {frequency, types[], tone}, postingSchedule[] {day, time, type}, successMetrics {engagementRate, profileViews, discoveryCallInquiries}, timeAllocation {total, breakdown{}}.

CONTENT CALENDAR: exactly 20 entries from today's date, respecting posting frequency. Each: date (YYYY-MM-DD), day, channel, contentType, topic, week (1-4), status ("draft_ready").

QUARTERLY THEMES: exactly 3 quarters, each with quarter label, theme, overview, strategicRationale, 6 contentTopics (not 12 — keep concise), successMetric, cta, businessGoal.

SUCCESS METRICS: primary {name, target {weekly, monthly}, leadSources (3 items), qualification {highFit, mediumFit, lowFit}}, contentPerformance {linkedin {engagementTarget, profileViewsTarget, postsPerWeek}, email {openRateTarget, clickRateTarget, sendsPerMonth}}, businessGoals {revenueGrowth, scalingPlan}, businessGoalMetrics (4 items [{label,value}]), brandHealth {voiceConsistency (0-10), archetypeAlignment (0-10), notes}.

ACTION PLAN: week1-week4 each with title (2-5 words) and tasks (4 items each, {id, task, estimatedTime}). ongoingRoutine: daily/weekly/monthly each as ARRAY of {task, time} objects (daily: 2 items, weekly: 3 items, monthly: 2 items).`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const authUser = await requireAuth(req);
  if (!authUser) return unauthorizedResponse();

  const pre = await precheckGeneration(req);
  if (!pre.allowed) {
    if (pre.error === "unauthorized") return unauthorizedResponse();
    if (pre.error === "limit_reached") return limitErrorResponse(corsHeaders, pre);
    return new Response(JSON.stringify({ error: pre.error ?? "limit_check_failed" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const tStart = Date.now();
  let strategyId = "unknown";

  try {
    const body = await req.json();
    const { strategy } = body || {};
    strategyId = typeof strategy?.id === "string" ? strategy.id : "unknown";

    const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
    if (!apiKey) throw new Error("ANTHROPIC_API_KEY missing");

    const ef = strategy?.enhanced_foundation || {};
    const pillars = (strategy?.content_pillars || []).map((p: any) => typeof p === "string" ? p : (p?.name || "")).filter(Boolean);
    const dist = ef.distribution || {};
    const recChannels = (dist.recommendedChannels || []).slice(0, 3).map((c: any) => c.name || "").filter(Boolean);

    const today = todayISO();

    const userBrief = `STRATEGY FOUNDATION
Positioning: ${strategy?.positioning_statement || "—"}
Ideal client: ${strategy?.ideal_client || "—"}
Pain point: ${strategy?.pain_point || "—"}
Transformation: ${strategy?.transformation || "—"}
Brand archetype: ${ef.brandArchetype?.name || "—"}
Content pillars: ${pillars.join(" | ") || "—"}
Recommended channels: ${recChannels.join(", ") || strategy?.primary_channel || "—"}
Primary channel: ${strategy?.primary_channel || "—"}
Posting frequency: ${strategy?.posting_frequency || "—"}
Time capacity: ${strategy?.time_capacity || "—"}
Success metric: ${strategy?.success_definition || "—"}
Business goal: ${strategy?.business_goal || "—"}
Today's date: ${today}`;

    console.log("execution-plan: calling haiku", { strategyId });

    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 4000,
        system: SYSTEM,
        messages: [{ role: "user", content: userBrief }],
        tools: [{
          name: "save_execution_plan",
          description: "Save the complete execution plan.",
          input_schema: {
            type: "object",
            properties: {
              quarterlyThemes: { type: "array", items: { type: "object" } },
              contentCalendar: { type: "array", items: { type: "object" } },
              channelStrategy: { type: "object" },
              successMetrics: { type: "object" },
              actionPlan: { type: "object" },
            },
            required: ["quarterlyThemes", "contentCalendar", "channelStrategy", "successMetrics", "actionPlan"],
          },
        }],
        tool_choice: { type: "tool", name: "save_execution_plan" },
      }),
    });

    if (!res.ok) {
      const t = await res.text();
      console.error("execution-plan: AI error", { strategyId, status: res.status, body: t.slice(0, 300) });
      if (res.status === 429) return new Response(JSON.stringify({ error: "Rate limit — try again in a moment." }), { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ error: "AI error" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const aiData = await res.json();
    const toolBlock = aiData?.content?.find((b: any) => b.type === "tool_use");
    const args = toolBlock?.input;
    let parsed = args ? (typeof args === "string" ? JSON.parse(args) : args) : {};
    console.log(`execution-plan: AI done in ${Date.now() - tStart}ms`, { strategyId });

    try { parsed.actionPlan = coerceActionPlan(parsed?.actionPlan); } catch { /* ignore */ }

    // ── Write to DB immediately — before HTTP response so 546 doesn't lose data ──
    try {
      const svcKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      const supabaseUrl = Deno.env.get("SUPABASE_URL");
      if (svcKey && supabaseUrl && strategyId !== "unknown") {
        const admin = createClient(supabaseUrl, svcKey, { auth: { persistSession: false } });
        const { data: row } = await admin.from("strategies").select("enhanced_foundation").eq("id", strategyId).single();
        const existing = (row?.enhanced_foundation as Record<string, unknown>) || {};
        const merged = {
          ...existing,
          quarterlyThemes: parsed.quarterlyThemes,
          contentCalendar: parsed.contentCalendar,
          channelStrategy: parsed.channelStrategy,
          successMetrics: parsed.successMetrics,
          actionPlan: parsed.actionPlan,
        };
        const { error: dbErr } = await admin.from("strategies").update({ enhanced_foundation: merged, updated_at: new Date().toISOString() }).eq("id", strategyId);
        if (dbErr) console.error("execution-plan: DB write failed", dbErr.message);
        else console.log("execution-plan: DB write OK", { strategyId, totalMs: Date.now() - tStart });
      }
    } catch (dbE) {
      console.error("execution-plan: DB write threw", String(dbE));
    }

    await commitGeneration(req, { platform: "execution-plan", campaignId: strategyId !== "unknown" ? strategyId : null, preview: "execution plan generated" });

    return new Response(JSON.stringify(parsed), { headers: { ...corsHeaders, "Content-Type": "application/json" } });

  } catch (e) {
    console.error("execution-plan: fatal", { strategyId, error: e instanceof Error ? `${e.message}\n${e.stack}` : String(e) });
    return new Response(JSON.stringify({ error: String(e) }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});

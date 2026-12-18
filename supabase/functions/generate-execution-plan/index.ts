import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function todayISO() {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
}

function clientFromReq(req: Request) {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false } },
  );
}

async function getAuthUser(req: Request): Promise<{ id: string; email: string | undefined } | null> {
  const authHeader = req.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) return null;
  const sb = clientFromReq(req);
  const { data: { user }, error } = await sb.auth.getUser();
  if (error || !user) return null;
  return { id: user.id, email: user.email };
}

async function precheckGeneration(req: Request): Promise<{ allowed: boolean; error?: string; plan?: string; used?: number; limit?: number | null }> {
  const sb = clientFromReq(req);
  const { data, error } = await sb.rpc("consume_generation", { p_platform: "precheck", p_campaign_id: null, p_preview: null, p_dry_run: true });
  if (error) return { allowed: false, error: error.message };
  return data as any;
}

async function commitGeneration(req: Request, opts: { platform: string; campaignId?: string | null; preview?: string | null }) {
  try {
    const sb = clientFromReq(req);
    await sb.rpc("consume_generation", { p_platform: opts.platform, p_campaign_id: opts.campaignId ?? null, p_preview: (opts.preview ?? "").slice(0, 100), p_dry_run: false });
  } catch { /* ignore — usage commit is best-effort */ }
}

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

const SYSTEM = `You are MOXIEMO's execution-plan synthesizer. Generate a concise execution plan using the save_execution_plan tool. Be specific — use the founder's actual channels, pillars, and goals. No generic placeholders. Keep all text SHORT.

CHANNEL STRATEGY: primary + secondary + tertiary — each: platform (name only), rationale (2 strings max), contentStrategy {frequency, types (3 max), tone (5 words)}, postingSchedule (2 entries), successMetrics {engagementRate, profileViews}, timeAllocation {total, breakdown{creation,engagement}}.

CONTENT CALENDAR: exactly 12 entries. Each: date (YYYY-MM-DD), day, channel, contentType, topic (8 words max), week (1-4), status "draft_ready".

QUARTERLY THEMES: 2 quarters only. Each: quarter, theme (4 words), overview (15 words), strategicRationale (10 words), contentTopics (3 items: {week,topic,contentType}), successMetric (8 words), cta (5 words), businessGoal (8 words).

SUCCESS METRICS: primary {name, target {weekly, monthly}, leadSources (2 items {source,percentage}), qualification {highFit,mediumFit} each {percentage,definition (8 words)}}, contentPerformance {linkedin {engagementTarget,profileViewsTarget,postsPerWeek}}, businessGoals {revenueGrowth (10 words), scalingPlan (10 words)}, businessGoalMetrics (3 items [{label,value}]), brandHealth {voiceConsistency (0-10), archetypeAlignment (0-10), notes (10 words)}.

ACTION PLAN: week1-week4 each: title (3 words), tasks (3 items {id,task (10 words),estimatedTime}). ongoingRoutine: daily (2 items), weekly (2 items), monthly (2 items) — each {task (8 words), time}.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const authUser = await getAuthUser(req);
  if (!authUser) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const pre = await precheckGeneration(req);
  if (!pre.allowed) {
    if (pre.error === "limit_reached") {
      return new Response(JSON.stringify({ limit_reached: true, error: "limit_reached", plan: pre.plan, used: pre.used, limit: pre.limit, message: "Monthly generation limit reached. Upgrade to keep creating." }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({ error: pre.error ?? "limit_check_failed" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const tStart = Date.now();
  let strategyId = "unknown";

  try {
    const body = await req.json();
    const { strategy } = body || {};
    strategyId = typeof strategy?.id === "string" ? strategy.id : "unknown";

    // Verify strategy ownership — prevents IDOR (user A writing to user B's strategy)
    if (strategyId !== "unknown") {
      const ownerCheck = clientFromReq(req);
      const { data: owned } = await ownerCheck.from("strategies").select("id").eq("id", strategyId).eq("user_id", authUser.id).maybeSingle();
      if (!owned) {
        return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }

    const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
    if (!apiKey) throw new Error("ANTHROPIC_API_KEY missing");

    const ef = strategy?.enhanced_foundation || {};
    const pillars = (strategy?.content_pillars || []).map((p: any) => typeof p === "string" ? p : (p?.name || "")).filter(Boolean);
    const dist = ef.distribution || {};
    const recChannels = (dist.recommendedChannels || []).slice(0, 3).map((c: any) => c.name || "").filter(Boolean);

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
Today's date: ${todayISO()}`;

    console.log("execution-plan: calling sonnet", { strategyId });

    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "claude-sonnet-4-6",
        max_tokens: 8000,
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

    // ── Single-query JSONB merge — no SELECT round trip ──
    try {
      const svcKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      const supabaseUrl = Deno.env.get("SUPABASE_URL");
      if (svcKey && supabaseUrl && strategyId !== "unknown") {
        const admin = createClient(supabaseUrl, svcKey, { auth: { persistSession: false } });
        const patch = JSON.stringify({
          quarterlyThemes: parsed.quarterlyThemes,
          contentCalendar: parsed.contentCalendar,
          channelStrategy: parsed.channelStrategy,
          successMetrics: parsed.successMetrics,
          actionPlan: parsed.actionPlan,
        });
        const { error: dbErr } = await admin.rpc("merge_enhanced_foundation", { strategy_id: strategyId, patch });
        if (dbErr) {
          console.warn("execution-plan: rpc failed, fallback update", dbErr.message);
          await admin.from("strategies").update({ enhanced_foundation: JSON.parse(patch), updated_at: new Date().toISOString() }).eq("id", strategyId);
        } else {
          console.log("execution-plan: DB write OK", { strategyId, totalMs: Date.now() - tStart });
        }
      }
    } catch (dbE) {
      console.error("execution-plan: DB write threw", String(dbE));
    }

    // Fire-and-forget usage commit
    const commitPromise = commitGeneration(req, { platform: "execution-plan", campaignId: strategyId !== "unknown" ? strategyId : null, preview: "execution plan generated" });
    // deno-lint-ignore no-explicit-any
    (globalThis as any).EdgeRuntime?.waitUntil?.(commitPromise);

    return new Response(JSON.stringify(parsed), { headers: { ...corsHeaders, "Content-Type": "application/json" } });

  } catch (e) {
    console.error("execution-plan: fatal", { strategyId, error: e instanceof Error ? `${e.message}\n${e.stack}` : String(e) });
    return new Response(JSON.stringify({ error: String(e) }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});

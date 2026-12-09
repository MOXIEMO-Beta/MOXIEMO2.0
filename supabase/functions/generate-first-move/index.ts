import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { requireAuth } from "../_shared/auth-guard.ts";
import { commitGeneration, limitErrorResponse, unauthorizedResponse } from "../_shared/usage.ts";
import { sendResendEmail } from "../_shared/resend.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SYSTEM_PROMPT =
  "You are MOXIEMO. Write the single most important first marketing action for this founder given their goal and business type. One specific, concrete action they can take this week. 2-3 sentences max. No em-dashes. No contractions.";

const GOAL_LABELS: Record<string, string> = {
  first_100:       "Get first 100 customers",
  grow_visibility: "Grow my visibility",
  launch_offer:    "Launch a specific offer",
};

const BUSINESS_LABELS: Record<string, string> = {
  E: "Expertise Business (coaching, consulting, methodology)",
  G: "Growing Business (team-based service or product)",
  R: "Restaurant or Hospitality (physical location)",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // ── Auth ─────────────────────────────────────────────────────────────────
  const authUser = await requireAuth(req);
  if (!authUser) return unauthorizedResponse(corsHeaders);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    // ── Lifetime cap: max 3 first-move generations per user ──────────────
    const { count: existingCount } = await adminClient
      .from("first_moves")
      .select("id", { count: "exact", head: true })
      .eq("user_id", authUser.id);

    if ((existingCount ?? 0) >= 3) {
      return limitErrorResponse(corsHeaders, {
        allowed: false,
        error: "limit_reached",
        used: existingCount ?? 3,
        limit: 3,
      });
    }

    // ── Parse request ─────────────────────────────────────────────────────
    const { goal_key, business_type, strategy_summary } = await req.json() as {
      goal_key: string;
      business_type: string;
      strategy_summary?: string;
    };

    if (!goal_key || !business_type) {
      return new Response(
        JSON.stringify({ error: "goal_key and business_type are required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // ── Claude API ───────────────────────────────────────────────────────
    const anthropicKey = Deno.env.get("ANTHROPIC_API_KEY");
    if (!anthropicKey) {
      return new Response(
        JSON.stringify({ error: "AI service not configured" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const goalLabel = GOAL_LABELS[goal_key] ?? goal_key;
    const businessLabel = BUSINESS_LABELS[business_type] ?? business_type;
    const userContent = [
      `Goal: ${goalLabel}`,
      `Business type: ${businessLabel}`,
      strategy_summary ? `Strategy context: ${strategy_summary}` : null,
    ].filter(Boolean).join("\n");

    const anthropicResponse = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": anthropicKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 500,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: userContent }],
      }),
    });

    if (!anthropicResponse.ok) {
      const errBody = await anthropicResponse.text();
      console.error("Anthropic error:", anthropicResponse.status, errBody);
      return new Response(
        JSON.stringify({ error: "AI generation failed" }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const anthropicData = await anthropicResponse.json() as {
      content: Array<{ type: string; text: string }>;
    };

    const text = anthropicData.content
      .filter((c) => c.type === "text")
      .map((c) => c.text)
      .join("")
      .trim();

    if (!text) {
      return new Response(
        JSON.stringify({ error: "Empty response from AI" }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // ── Persist + commit usage ────────────────────────────────────────────
    await adminClient.from("first_moves").insert({
      user_id: authUser.id,
      goal_key,
      business_type,
      text,
    });

    await commitGeneration(req, { platform: "first_move", preview: text });

    // ── Email the first move (PRD 2 M1) ──────────────────────────────────
    // Fire-and-forget — never block the response on email success/failure.
    (async () => {
      try {
        const { data: { user: authUserData } } = await adminClient.auth.admin.getUserById(authUser.id);
        const toEmail = authUserData?.email;
        if (!toEmail) return;
        await sendResendEmail("generate-first-move", {
          to: toEmail,
          subject: "Your first move from MOXIEMO",
          text: `Here is your first move for this week:\n\n${text}\n\nLog in to MOXIEMO to continue building your strategy.\n\nMOXIEMO`,
        });
      } catch (e) {
        console.warn("[generate-first-move] email send failed (non-blocking):", e);
      }
    })();

    return new Response(
      JSON.stringify({ text }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );

  } catch (err) {
    console.error("generate-first-move unexpected error:", err);
    return new Response(
      JSON.stringify({ error: "Internal server error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});

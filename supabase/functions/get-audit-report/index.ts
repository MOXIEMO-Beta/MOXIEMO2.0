import { getCorsHeaders } from "../_shared/auth-guard.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

// Dynamic CORS allowing app/www/apex buildwithmoxiemo.com origins.

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  try {
    const { id } = await req.json();
    if (!id || typeof id !== "string") {
      return new Response(JSON.stringify({ error: "invalid_id" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const { data, error } = await supabase
      .from("audits")
      .select("user_id, status, brand_audit_score, report, review_reason, generation_started_at, raw_report, validation, signals, inputs, model_type, low_data, stage, posture")
      .eq("id", id)
      .maybeSingle();

    if (error) {
      return new Response(JSON.stringify({ error: "failed_to_load_report" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!data) {
      return new Response(JSON.stringify({ error: "not_found" }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Check whether caller owns this audit; public visitors only get safe report fields.
    let isOwner = false;
    const authHeader = req.headers.get("Authorization") ?? "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (jwt && data.user_id) {
      const { data: u } = await supabase.auth.getUser(jwt);
      isOwner = !!u?.user?.id && u.user.id === data.user_id;
    }

    const basePayload = {
      status: data.status,
      brand_audit_score: data.brand_audit_score,
      report: data.report,
      generation_started_at: data.generation_started_at,
      model_type: data.model_type,
      low_data: data.low_data,
      stage: data.stage,
      posture: data.posture,
    };

    const payload = isOwner
      ? {
          ...basePayload,
          review_reason: data.review_reason,
          raw_report: data.raw_report,
          validation: data.validation,
          signals: data.signals,
          inputs: data.inputs,
        }
      : basePayload;

    return new Response(JSON.stringify(payload), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: String(e?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
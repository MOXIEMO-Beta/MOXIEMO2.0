import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { sendResendEmail } from "../_shared/resend.ts";
import { escapeHtml, requireAuth, unauthorizedResponse } from "../_shared/auth-guard.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const authUser = await requireAuth(req);
  if (!authUser) return unauthorizedResponse(corsHeaders);

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: adminProfile } = await supabase
      .from("profiles")
      .select("is_admin")
      .eq("id", authUser.id)
      .maybeSingle();

    if (adminProfile?.is_admin !== true) {
      return new Response(JSON.stringify({ error: "forbidden" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { waitlist_id } = await req.json();
    if (!waitlist_id || typeof waitlist_id !== "string") {
      return new Response(JSON.stringify({ error: "waitlist_id is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: entry, error: fetchError } = await supabase
      .from("waitlist")
      .select("id, email, name")
      .eq("id", waitlist_id)
      .maybeSingle();

    if (fetchError || !entry) {
      return new Response(JSON.stringify({ error: "not_found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const foundingCode = Deno.env.get("FOUNDING_MEMBER_CODE") || "MOXIE2026";
    const safeName = escapeHtml(entry.name || "there");

    const { error: updErr } = await supabase
      .from("waitlist")
      .update({
        status: "approved",
        approved_at: new Date().toISOString(),
        approved_by: authUser.id,
      })
      .eq("id", waitlist_id);

    if (updErr) {
      return new Response(JSON.stringify({ error: "update_failed" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { response: resendResponse } = await sendResendEmail("approve-waitlist", {
      reply_to: "hello@buildwithmoxiemo.com",
      to: [entry.email],
      subject: "You're in — welcome to MOXIEMO 🎉",
      html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #111;">
            <h1 style="font-size: 22px; margin: 0 0 16px;">Welcome to MOXIEMO, ${safeName}.</h1>
            <p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px;">
              It was great connecting with you. Your founding member access is ready — here's everything you need to get started.
            </p>
            <div style="background: #f6f6f4; border: 1px solid #eee; border-radius: 12px; padding: 20px; margin: 20px 0;">
              <p style="margin: 0 0 6px; font-size: 13px; color: #666; text-transform: uppercase; letter-spacing: 0.5px;">Your founding member code</p>
              <p style="margin: 0 0 8px; font-size: 28px; font-weight: 700; letter-spacing: 1px;">${escapeHtml(foundingCode)}</p>
              <p style="margin: 0; font-size: 13px; color: #666;">Free forever. This code locks in your founding member status.</p>
            </div>
            <p style="font-size: 15px; line-height: 1.6; margin: 0 0 12px; font-weight: 600;">Here's how to get started:</p>
            <ol style="font-size: 15px; line-height: 1.7; margin: 0 0 24px; padding-left: 20px;">
              <li>Go to buildwithmoxiemo.com/auth</li>
              <li>Create your account with this email address</li>
              <li>Enter your code: <strong>${escapeHtml(foundingCode)}</strong></li>
              <li>You're in</li>
            </ol>
            <p style="margin: 0 0 24px;">
              <a href="https://app.buildwithmoxiemo.com/auth" style="display: inline-block; background: #111; color: #fff; padding: 12px 20px; border-radius: 8px; text-decoration: none; font-weight: 600;">Create your account →</a>
            </p>
            <p style="font-size: 14px; color: #555; line-height: 1.6; margin: 0 0 16px;">
              Reply to this email any time — we personally read every message.
            </p>
            <p style="font-size: 15px; margin: 0 0 24px;">— MOXIEMO</p>
          </div>
        `,
    });

    if (!resendResponse.ok) {
      return new Response(JSON.stringify({ error: "resend_failed" }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ success: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("approve-waitlist error:", e);
    return new Response(JSON.stringify({ error: "internal_error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
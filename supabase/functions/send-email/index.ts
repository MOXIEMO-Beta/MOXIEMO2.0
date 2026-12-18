import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { sendResendEmail } from "../_shared/resend.ts";
import { rewriteTrackedLinks } from "../_shared/track-links.ts";
import { escapeHtml } from "../_shared/auth-guard.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isLikelyHtml(s: string): boolean {
  return /<\s*(p|div|br|a|h[1-6]|ul|ol|li|strong|em|span|table)\b/i.test(s);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json(401, { error: "Unauthorized" });

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const admin = createClient(supabaseUrl, serviceKey);

    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user?.id) return json(401, { error: "Unauthorized" });
    const userId = userData.user.id;

    const { subject, body, segment, subscriber_ids, brand_id } = await req.json();
    if (!subject || !body) return json(400, { error: "subject and body are required" });

    // Verify caller owns brand_id before accessing its subscribers.
    if (brand_id) {
      const { data: brandRow } = await admin
        .from("brands")
        .select("id")
        .eq("id", brand_id)
        .eq("owner_id", userId)
        .maybeSingle();
      if (!brandRow?.id) return json(403, { error: "forbidden" });
    }

    const { data: profile } = await admin
      .from("profiles")
      .select("email_settings, full_name")
      .eq("id", userId)
      .maybeSingle();

    const settings = (profile?.email_settings as Record<string, string> | null) ?? {};
    const from_name = settings.from_name || profile?.full_name || "MOXIEMO";
    const reply_to = settings.reply_to || settings.from_email || null;
    const baseFrom = Deno.env.get("RESEND_FROM") ?? "";
    const emailMatch = baseFrom.match(/<([^>]+)>/);
    const fromAddr = emailMatch ? `${from_name} <${emailMatch[1]}>` : baseFrom;

    // Fetch subscribers scoped strictly by verified brand or user.
    let subsQuery = admin
      .from("subscribers")
      .select("id, email")
      .eq("status", "active");

    if (brand_id) {
      subsQuery = subsQuery.eq("brand_id", brand_id);
    } else {
      subsQuery = subsQuery.eq("user_id", userId);
    }

    if (Array.isArray(subscriber_ids) && subscriber_ids.length > 0) {
      subsQuery = subsQuery.in("id", subscriber_ids);
    } else if (segment && segment !== "all") {
      subsQuery = subsQuery.contains("tags", [segment]);
    }

    const { data: subscribers, error: subsErr } = await subsQuery;
    if (subsErr) return json(500, { error: "subscriber_lookup_failed" });
    if (!subscribers || subscribers.length === 0) {
      return json(400, { error: "No subscribers to send to" });
    }

    // Rewrite tracked links in the email body — never block send on failure.
    let trackedBody = String(body);
    try {
      trackedBody = await rewriteTrackedLinks(
        trackedBody,
        userId,
        null,
        supabaseUrl,
        serviceKey,
        brand_id ?? null,
      );
    } catch (e) {
      console.warn("[send-email] link rewrite skipped:", e);
    }

    const unsubFooter = `<hr style="border:none;border-top:1px solid #eee;margin:24px 0;"><p style="font-size:12px;color:#888;">Don't want these emails? Reply with "unsubscribe" or email ${escapeHtml(reply_to || "hello@buildwithmoxiemo.com")}.</p>`;
    const htmlBody = (isLikelyHtml(trackedBody)
      ? trackedBody
      : escapeHtml(trackedBody).replace(/\n/g, "<br>")) + unsubFooter;

    // Send individually via Resend batch API so recipients NEVER see each other's email.
    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    if (!resendApiKey || !fromAddr) return json(500, { error: "email_not_configured" });

    const BATCH_SIZE = 50;
    const emails = subscribers.map((s: { email: string }) => s.email);
    const resendIds: string[] = [];

    for (let i = 0; i < emails.length; i += BATCH_SIZE) {
      const chunk = emails.slice(i, i + BATCH_SIZE);
      if (chunk.length === 1) {
        const { response: res, body: result } = await sendResendEmail("send-email", {
          from: fromAddr,
          to: [chunk[0]],
          subject: String(subject),
          html: htmlBody,
          ...(reply_to ? { reply_to } : {}),
          headers: { "List-Unsubscribe": `<mailto:${reply_to || "hello@buildwithmoxiemo.com"}?subject=unsubscribe>` },
        });
        if (!res.ok) return json(502, { error: "email_delivery_failed" });
        if ((result as any)?.id) resendIds.push((result as any).id);
      } else {
        const batchPayload = chunk.map((recipient) => ({
          from: fromAddr,
          to: [recipient],
          subject: String(subject),
          html: htmlBody,
          ...(reply_to ? { reply_to } : {}),
          headers: { "List-Unsubscribe": `<mailto:${reply_to || "hello@buildwithmoxiemo.com"}?subject=unsubscribe>` },
        }));
        const res = await fetch("https://api.resend.com/emails/batch", {
          method: "POST",
          signal: AbortSignal.timeout(20_000),
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(batchPayload),
        });
        const result = await res.json().catch(() => ({}));
        if (!res.ok) return json(502, { error: "email_delivery_failed" });
        if (Array.isArray(result?.data)) {
          for (const item of result.data) {
            if (item?.id) resendIds.push(item.id);
          }
        }
      }
    }

    await admin.from("email_sends").insert({
      user_id: userId,
      ...(brand_id ? { brand_id } : {}),
      subject: String(subject),
      body: String(body),
      status: "sent",
      sent_at: new Date().toISOString(),
      recipient_count: subscribers.length,
      resend_email_id: resendIds[0] ?? null,
      segment: segment ?? "all",
      recipient_ids: subscribers.map((s: { id: string }) => s.id),
    });

    return json(200, { sent_count: subscribers.length, resend_id: resendIds[0] ?? null });
  } catch (err) {
    console.error("[send-email]", err);
    return json(500, { error: String(err) });
  }
});

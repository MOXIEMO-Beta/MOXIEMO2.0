import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { sendResendEmail } from "../_shared/resend.ts";
import { rewriteTrackedLinks } from "../_shared/track-links.ts";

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

    const { data: profile } = await admin
      .from("profiles")
      .select("email_settings, full_name")
      .eq("id", userId)
      .maybeSingle();

    const settings = (profile?.email_settings as Record<string, string> | null) ?? {};
    const from_name = settings.from_name || profile?.full_name || "MOXIEMO";
    const reply_to = settings.reply_to || settings.from_email || null;

    // Fetch subscribers scoped by brand or user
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
    if (subsErr) return json(500, { error: subsErr.message });
    if (!subscribers || subscribers.length === 0) {
      return json(400, { error: "No subscribers to send to" });
    }

    // Rewrite tracked links in the email body — never block send on failure
    let trackedBody = body;
    try {
      trackedBody = await rewriteTrackedLinks(body, userId, null, supabaseUrl, serviceKey);
    } catch (e) {
      console.warn("[send-email] link rewrite skipped:", e);
    }

    const htmlBody = trackedBody.replace(/\n/g, "<br>");

    // Resend limits: max 50 recipients per API call. Batch accordingly.
    const BATCH_SIZE = 50;
    const emails = subscribers.map((s: { email: string }) => s.email);
    const batches: string[][] = [];
    for (let i = 0; i < emails.length; i += BATCH_SIZE) {
      batches.push(emails.slice(i, i + BATCH_SIZE));
    }

    const resendIds: string[] = [];
    for (const batch of batches) {
      const payload: Record<string, unknown> = {
        to: batch,
        subject,
        html: htmlBody,
        ...(reply_to ? { reply_to } : {}),
      };
      const { response: res, body: result } = await sendResendEmail("send-email", payload);
      if (!res.ok) {
        return json(400, {
          error: (result as any)?.message ?? (result as any)?.name ?? "Resend API error",
          details: result,
        });
      }
      if ((result as any)?.id) resendIds.push((result as any).id);
    }

    await admin.from("email_sends").insert({
      user_id: userId,
      ...(brand_id ? { brand_id } : {}),
      subject,
      body,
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

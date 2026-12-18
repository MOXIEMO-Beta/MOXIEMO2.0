import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { sendResendEmail } from "../_shared/resend.ts";
import { escapeHtml, isServiceRoleRequest } from "../_shared/auth-guard.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function labelFor(row: {
  platform: string;
  connection_type: string | null;
  organization_name: string | null;
  profile_name: string | null;
}) {
  const platformName =
    row.platform === "linkedin" ? "LinkedIn"
      : row.platform === "facebook" ? "Facebook"
      : row.platform === "instagram" ? "Instagram"
      : row.platform;
  if ((row.connection_type ?? "personal") === "company") {
    const org = row.organization_name ?? "your company";
    return `${org}'s ${platformName} Page connection`;
  }
  return `Your personal ${platformName} connection`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  if (!isServiceRoleRequest(req)) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const now = Date.now();
    const windowEnd = new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString();

    const { data: rows, error } = await supabase
      .from("social_connections")
      .select("id, user_id, platform, connection_type, organization_name, profile_name, expires_at, reminder_sent_at")
      .not("expires_at", "is", null)
      .lte("expires_at", windowEnd)
      .is("reminder_sent_at", null);
    if (error) throw error;

    const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
    let sentCount = 0;
    let failedCount = 0;

    // Paginate auth.admin.listUsers so we never miss users beyond 1,000.
    const neededUserIds = new Set((rows ?? []).map((r) => r.user_id as string));
    const emailByUserId = new Map<string, string>();
    if (neededUserIds.size > 0) {
      let page = 1;
      const perPage = 1000;
      while (emailByUserId.size < neededUserIds.size) {
        const { data: authUsers, error: listErr } = await supabase.auth.admin.listUsers({ page, perPage });
        if (listErr) break;
        const users = authUsers?.users ?? [];
        for (const u of users) {
          if (neededUserIds.has(u.id) && u.email) emailByUserId.set(u.id, u.email);
        }
        if (users.length < perPage) break;
        page++;
      }
    }

    for (const row of rows ?? []) {
      const email = emailByUserId.get(row.user_id as string) || "";
      if (!email) continue;

      const label = labelFor(row as any);
      const expiresMs = new Date(row.expires_at as string).getTime();
      const daysLeft = Math.max(0, Math.ceil((expiresMs - now) / (24 * 60 * 60 * 1000)));
      const expiredCopy = expiresMs <= now
        ? `${label} has expired.`
        : `${label} expires in ${daysLeft} day${daysLeft === 1 ? "" : "s"}.`;

      const subject = expiresMs <= now
        ? `${label} has expired`
        : `${label} expires in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`;

      const html = `
        <div style="font-family:Arial,sans-serif;color:#0E0F10;max-width:520px;margin:0 auto;padding:24px">
          <h2 style="margin:0 0 12px;font-size:20px">${escapeHtml(expiredCopy)}</h2>
          <p style="margin:0 0 16px;color:#4B4A46;line-height:1.5">
            To keep publishing without interruption, reconnect this account in MOXIEMO settings.
          </p>
          <p style="margin:0 0 24px">
            <a href="https://app.buildwithmoxiemo.com/app/settings#integrations-section"
               style="display:inline-block;background:#E85A46;color:#fff;text-decoration:none;
                      padding:10px 18px;border-radius:6px;font-weight:600">
              Reconnect now
            </a>
          </p>
          <p style="margin:0;color:#9A9896;font-size:12px">— MOXIEMO</p>
        </div>`;

      if (RESEND_API_KEY) {
        const { response: res } = await sendResendEmail("check-social-token-expiry", {
          to: [email],
          subject,
          html,
        });
        if (!res.ok) {
          failedCount++;
          continue;
        }
      } else {
        console.warn("RESEND_API_KEY missing; skipping actual send for", row.id);
      }

      await supabase
        .from("social_connections")
        .update({ reminder_sent_at: new Date().toISOString() })
        .eq("id", row.id);

      sentCount++;
    }

    return new Response(JSON.stringify({ ok: true, sent: sentCount, failed: failedCount }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("check-social-token-expiry error", err);
    return new Response(JSON.stringify({ ok: false, error: "internal_error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
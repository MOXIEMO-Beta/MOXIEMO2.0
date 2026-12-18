// Supabase native send_email hook — uses Resend directly (no Lovable dependency)
// Supabase Auth calls this hook with a JWT-signed payload for every auth email event.
// Docs: https://supabase.com/docs/guides/auth/auth-hooks#send-email-hook

import { escapeHtml, timingSafeEqualStr } from "../_shared/auth-guard.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const SITE_NAME = "MOXIEMO";
const APP_URL = "https://app.buildwithmoxiemo.com";
const ALLOWED_REDIRECT_HOSTS = new Set([
  "app.buildwithmoxiemo.com",
  "buildwithmoxiemo.com",
  "www.buildwithmoxiemo.com",
]);

function safeRedirectUrl(raw: string | undefined): string {
  if (!raw) return `${APP_URL}/auth`;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:" && ALLOWED_REDIRECT_HOSTS.has(parsed.hostname)) {
      return parsed.toString();
    }
  } catch { /* fallback below */ }
  return `${APP_URL}/auth`;
}

async function verifyHookSignature(req: Request, rawBody: string): Promise<boolean> {
  const rawSecret = Deno.env.get("SEND_EMAIL_HOOK_SECRET") ?? "";
  if (!rawSecret) {
    console.error("[auth-email-hook] SEND_EMAIL_HOOK_SECRET is not configured");
    return false;
  }

  // Option 1: Bearer token match (simple hook secret config)
  const authHeader = req.headers.get("authorization") ?? "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (timingSafeEqualStr(token, rawSecret)) return true;
  }

  // Option 2: Supabase / Standard Webhooks HMAC-SHA256 (whsec_...)
  const msgId = req.headers.get("webhook-id") ?? "";
  const msgTimestamp = req.headers.get("webhook-timestamp") ?? "";
  const msgSig = req.headers.get("webhook-signature") ?? "";
  if (!msgId || !msgTimestamp || !msgSig) return false;

  const tsNum = Number(msgTimestamp);
  if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) > 300) {
    return false;
  }

  const secretBytes = rawSecret.startsWith("v1,whsec_")
    ? Uint8Array.from(atob(rawSecret.slice(9)), (c) => c.charCodeAt(0))
    : rawSecret.startsWith("whsec_")
    ? Uint8Array.from(atob(rawSecret.slice(6)), (c) => c.charCodeAt(0))
    : new TextEncoder().encode(rawSecret);

  const key = await crypto.subtle.importKey(
    "raw",
    secretBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signedPayload = `${msgId}.${msgTimestamp}.${rawBody}`;
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(signedPayload));
  const expectedB64 = btoa(String.fromCharCode(...new Uint8Array(mac)));

  const candidates = msgSig.split(" ").map((s) => s.trim()).filter(Boolean);
  return candidates.some((c) => {
    const sigVal = c.startsWith("v1,") ? c.slice(3) : c;
    return timingSafeEqualStr(sigVal, expectedB64);
  });
}

const SUBJECTS: Record<string, string> = {
  signup: "Confirm your MOXIEMO account",
  invite: "You've been invited to MOXIEMO",
  magiclink: "Your MOXIEMO login link",
  recovery: "Reset your MOXIEMO password",
  email_change: "Confirm your new email address",
  reauthentication: "Your MOXIEMO verification code",
};

function buildHtmlEmail(type: string, props: Record<string, string>): string {
  const confirmationUrl = escapeHtml(props.confirmationUrl || "#");
  const token = escapeHtml(props.token || "");

  const bodyMap: Record<string, { heading: string; body: string; cta: string }> = {
    signup: {
      heading: "Confirm your email",
      body: `Welcome to ${SITE_NAME}! Click the button below to confirm your email address and get started.`,
      cta: "Confirm Email",
    },
    invite: {
      heading: "You've been invited",
      body: `You've been invited to join ${SITE_NAME}. Click below to accept your invitation.`,
      cta: "Accept Invitation",
    },
    magiclink: {
      heading: "Your login link",
      body: `Click the button below to log in to ${SITE_NAME}. This link expires in 1 hour.`,
      cta: "Log In",
    },
    recovery: {
      heading: "Reset your password",
      body: `You requested a password reset for your ${SITE_NAME} account. Click below to choose a new password.`,
      cta: "Reset Password",
    },
    email_change: {
      heading: "Confirm your new email",
      body: `Click below to confirm your new email address for ${SITE_NAME}.`,
      cta: "Confirm New Email",
    },
    reauthentication: {
      heading: "Your verification code",
      body: `Your ${SITE_NAME} verification code is: <strong style="font-size:24px;letter-spacing:4px;">${token}</strong>`,
      cta: "",
    },
  };

  const content = bodyMap[type] || {
    heading: "MOXIEMO notification",
    body: "Please visit MOXIEMO to continue.",
    cta: "Open MOXIEMO",
  };

  const ctaButton =
    content.cta && confirmationUrl !== "#"
      ? `<a href="${confirmationUrl}" style="display:inline-block;background:#E85A46;color:#fff;text-decoration:none;padding:14px 32px;border-radius:8px;font-size:16px;font-weight:600;margin:24px 0;">${content.cta}</a>`
      : "";

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#F7F5F1;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F7F5F1;padding:40px 20px;">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.08);">
        <tr>
          <td style="background:#0E0F10;padding:28px 40px;">
            <span style="color:#E85A46;font-size:22px;font-weight:800;letter-spacing:1px;">MOXIEMO</span>
          </td>
        </tr>
        <tr>
          <td style="padding:40px;">
            <h1 style="margin:0 0 16px;font-size:24px;color:#0E0F10;">${content.heading}</h1>
            <p style="margin:0 0 24px;font-size:16px;color:#444;line-height:1.6;">${content.body}</p>
            ${ctaButton}
            <p style="margin:24px 0 0;font-size:13px;color:#888;">If you didn't request this, you can safely ignore this email.</p>
          </td>
        </tr>
        <tr>
          <td style="padding:20px 40px;border-top:1px solid #eee;">
            <p style="margin:0;font-size:12px;color:#aaa;">© 2026 MOXIEMO · <a href="https://buildwithmoxiemo.com" style="color:#aaa;">buildwithmoxiemo.com</a></p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const rawBody = await req.text();
  if (!(await verifyHookSignature(req, rawBody))) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const event = (body.event as Record<string, unknown>) || body;
  const emailData = (event.email_data as Record<string, string>) || {};
  const user = (event.user as Record<string, string>) || {};

  const toEmail = user.email || emailData.email || (body.email as string) || "";
  const emailType = emailData.email_action_type || (body.type as string) || "signup";
  const tokenHash = emailData.token_hash || "";

  const callbackPath = emailType === "recovery" ? "/auth/reset-password" : "/auth/callback";
  const confirmationUrl = tokenHash
    ? `${APP_URL}${callbackPath}?token_hash=${encodeURIComponent(tokenHash)}&type=${encodeURIComponent(emailType)}`
    : safeRedirectUrl(emailData.redirect_to);
  const token = emailData.token || emailData.otp || "";

  if (!toEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(toEmail)) {
    return new Response(JSON.stringify({ error: "Invalid recipient email" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const resendApiKey = Deno.env.get("RESEND_API_KEY");
  const resendFrom = Deno.env.get("RESEND_FROM");

  if (!resendApiKey || !resendFrom) {
    console.error("[auth-email-hook] RESEND_API_KEY or RESEND_FROM not set");
    return new Response(JSON.stringify({ error: "Email service not configured" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const html = buildHtmlEmail(emailType, {
    confirmationUrl,
    token,
    email: toEmail,
  });

  const resendPayload = {
    from: resendFrom,
    to: [toEmail],
    subject: SUBJECTS[emailType] || `${SITE_NAME} notification`,
    html,
  };

  const resendResponse = await fetch("https://api.resend.com/emails", {
    method: "POST",
    signal: AbortSignal.timeout(15_000),
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(resendPayload),
  });

  const resendBody = await resendResponse.json().catch(() => ({}));

  if (!resendResponse.ok) {
    console.error("[auth-email-hook] Resend error", { status: resendResponse.status });
    return new Response(JSON.stringify({ error: "email_delivery_failed" }), {
      status: 502,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  return new Response(JSON.stringify({ success: true, id: resendBody.id ?? null }), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});

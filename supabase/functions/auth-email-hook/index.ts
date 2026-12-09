// Supabase native send_email hook — uses Resend directly (no Lovable dependency)
// Supabase Auth calls this hook with a JWT-signed payload for every auth email event.
// Docs: https://supabase.com/docs/guides/auth/auth-hooks#send-email-hook

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const SITE_NAME = "MOXIEMO";
const APP_URL = "https://app.buildwithmoxiemo.com";
// Use Resend shared domain until custom domain is verified on Resend account
const FROM_ADDRESS = `MOXIEMO <onboarding@resend.dev>`;

const SUBJECTS: Record<string, string> = {
  signup: "Confirm your MOXIEMO account",
  invite: "You've been invited to MOXIEMO",
  magiclink: "Your MOXIEMO login link",
  recovery: "Reset your MOXIEMO password",
  email_change: "Confirm your new email address",
  reauthentication: "Your MOXIEMO verification code",
};

function buildHtmlEmail(type: string, props: Record<string, string>): string {
  const { confirmationUrl = "#", token = "", email = "" } = props;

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

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Supabase send_email hook payload: { type, event: { user, email_data: { token, token_hash, redirect_to, email_action_type, ... } } }
  // Also handles legacy format: { user, email_data: { ... } }
  const event = (body.event as Record<string, unknown>) || body;
  const emailData = (event.email_data as Record<string, string>) || {};
  const user = (event.user as Record<string, string>) || {};

  const toEmail = user.email || emailData.email || (body.email as string) || "";
  const emailType = emailData.email_action_type || (body.type as string) || "signup";
  const tokenHash = emailData.token_hash || "";

  // Recovery emails go to the dedicated reset-password page, not the shared callback.
  // All other types go through /auth/callback which handles invite, signup, oauth.
  const callbackPath = emailType === "recovery" ? "/auth/reset-password" : "/auth/callback";
  const confirmationUrl = tokenHash
    ? `${APP_URL}${callbackPath}?token_hash=${tokenHash}&type=${emailType}`
    : (emailData.redirect_to as string) || `${APP_URL}/auth`;
  const token = emailData.token || emailData.otp || "";

  if (!toEmail) {
    console.error("No recipient email in hook payload", { body });
    return new Response(JSON.stringify({ error: "No recipient email" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const resendApiKey = Deno.env.get("RESEND_API_KEY");
  const resendFrom = Deno.env.get("RESEND_FROM") || FROM_ADDRESS;

  if (!resendApiKey) {
    console.error("RESEND_API_KEY not set");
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

  console.log("Sending auth email", { type: emailType, to: toEmail });

  const resendResponse = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(resendPayload),
  });

  const resendBody = await resendResponse.json().catch(() => ({}));

  if (!resendResponse.ok) {
    // Log the error but return 200 so Supabase Auth still creates the account.
    // Email failure must not block signup.
    console.error("Resend error (non-blocking)", { status: resendResponse.status, body: resendBody });
  }

  console.log("Auth email sent", { type: emailType, to: toEmail, resendId: resendBody.id });

  return new Response(JSON.stringify({ success: true }), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});

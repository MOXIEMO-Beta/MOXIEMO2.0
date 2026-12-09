import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { friendlyAuthError } from "@/lib/authErrors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MoxieLogo } from "@/components/MoxieLogo";
import { PageLoader } from "@/components/ui/PageLoader";
import { toast } from "sonner";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { markOnboardingDone } from "@/components/ProtectedRoute";

export default function AuthCallback() {
  const navigate = useNavigate();
  const [status, setStatus] = useState<"loading" | "set_password" | "error">("loading");
  const [flowType, setFlowType] = useState<"invite" | "recovery">("invite");
  const [errorMsg, setErrorMsg] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const passwordChecks = {
    length: password.length >= 8,
    upper:  /[A-Z]/.test(password),
    number: /[0-9]/.test(password),
  };
  const passwordStrong = Object.values(passwordChecks).every(Boolean);
  const showStrength = password.length > 0;

  useEffect(() => {
    (async () => {
      try {
        // Support both:
        // 1. Query params: ?token_hash=...&type=signup  (our custom hook format)
        // 2. Hash params:  #access_token=...&type=invite (Supabase default OAuth/magic link)
        const searchParams = new URLSearchParams(window.location.search);
        const hashParams = new URLSearchParams(
          window.location.hash.startsWith("#")
            ? window.location.hash.slice(1)
            : window.location.hash
        );

        const tokenHash = searchParams.get("token_hash");
        const type = (searchParams.get("type") || hashParams.get("type")) as "signup" | "invite" | "recovery" | "email_change" | "magiclink" | null;

        // If we have a token_hash (our custom hook), exchange it for a session
        if (tokenHash && type) {
          const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
          if (error) {
            setErrorMsg("This confirmation link has expired or already been used. Please sign in or request a new link.");
            setStatus("error");
            return;
          }
        }

        // Wait for Supabase to process the hash/PKCE exchange.
        // Retry up to 8 times with 500ms gaps (4s max) instead of a blind 500ms sleep.
        let session = null;
        for (let attempt = 0; attempt < 8; attempt++) {
          const { data } = await supabase.auth.getSession();
          if (data.session) { session = data.session; break; }
          await new Promise((r) => setTimeout(r, 500));
        }

        if (!session?.user) {
          navigate("/auth?mode=signin", { replace: true });
          return;
        }

        // Ensure profile row exists (created by DB trigger on signup).
        // Do NOT write plan here — the trigger and Stripe webhook own that field.
        const { error: upsertError } = await supabase
          .from("profiles")
          .upsert(
            {
              id: session.user.id,
              email: session.user.email,
            },
            { onConflict: "id" }
          );
        if (upsertError) {
          setErrorMsg("We had trouble setting up your account. Please try again.");
          setStatus("error");
          return;
        }

        // Check whether this user has already completed password setup + onboarding.
        const { data: profile } = await supabase
          .from("profiles")
          .select("password_set, onboarding_completed")
          .eq("id", session.user.id)
          .maybeSingle();

        const passwordSet = Boolean((profile as { password_set?: boolean } | null)?.password_set);
        const onboardingDone = Boolean((profile as { onboarding_completed?: boolean } | null)?.onboarding_completed);

        // Pre-warm the ProtectedRoute cache so the spinner is instant on the next page.
        if (onboardingDone) markOnboardingDone(session.user.id);

        // Google OAuth users never need a password screen — go straight to app.
        const provider = session.user.app_metadata?.provider;
        const isOAuthUser = provider === "google";
        if (isOAuthUser) {
          navigate("/app", { replace: true });
          return;
        }

        // Show password screen only for invite/recovery flows.
        // signup just confirms the email — user already set password on the signup form.
        if (type === "invite" || type === "recovery") {
          setFlowType(type);
          setStatus("set_password");
          return;
        }

        // ProtectedRoute checks onboarding_completed and redirects to /onboarding if needed.
        navigate("/app", { replace: true });
      } catch (e: unknown) {
        setErrorMsg(friendlyAuthError("set_password", e));
        setStatus("error");
      }
    })();
  }, [navigate]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!passwordStrong) { toast.error("Password must be at least 8 characters with an uppercase letter and a number."); return; }
    if (password !== confirm) { toast.error("Those passwords don't match. Try typing them again."); return; }
    setSubmitting(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        await supabase
          .from("profiles")
          .update({ password_set: true })
          .eq("id", session.user.id);
      }
      // Recovery = password reset. Sign out so user starts a clean session at /auth.
      // Invite = new account. Go straight into the app.
      if (flowType === "recovery") {
        toast.success("Password updated — sign in to continue.");
        await supabase.auth.signOut();
        navigate("/auth", { replace: true });
      } else {
        toast.success("Your account is ready. Taking you in now.");
        navigate("/app", { replace: true });
      }
    } catch (err: unknown) {
      toast.error(friendlyAuthError("set_password", err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-dvh flex items-center justify-center bg-background p-6">
      <div className="w-full max-w-sm">
        <div className="mb-8"><MoxieLogo /></div>

        {status === "loading" && (
          <PageLoader variant="inline" label="Verifying your invitation…" />
        )}

        {status === "error" && (
          <div>
            <h1 className="font-display text-3xl mb-3">Link issue</h1>
            <p className="text-muted-foreground mb-6">{errorMsg}</p>
            <Button onClick={() => navigate("/auth")} className="w-full h-11">
              Go to sign in
            </Button>
          </div>
        )}

        {status === "set_password" && (
          <>
            <h1 className="font-display text-4xl mb-2">
              {flowType === "recovery" ? "Set a new password" : "Create your password"}
            </h1>
            <p className="text-muted-foreground mb-8">
              {flowType === "recovery" ? "Enter your new password below." : "One last step before you get started."}
            </p>
            <form onSubmit={submit} className="space-y-4">
              <div>
                <Label htmlFor="password">Password</Label>
                <div className="relative mt-1.5">
                  <Input
                    id="password"
                    type={showPw ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    className="h-11 pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    aria-label={showPw ? "Hide password" : "Show password"}
                  >
                    {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {showStrength && (
                  <div className="mt-2 space-y-1">
                    <div className="flex gap-1">
                      {[passwordChecks.length, passwordChecks.upper, passwordChecks.number].map((ok, i) => (
                        <div
                          key={i}
                          className={`h-1 flex-1 rounded-full transition-colors ${ok ? "bg-accent" : "bg-border"}`}
                        />
                      ))}
                    </div>
                    <ul className="text-xs space-y-0.5 text-muted-foreground">
                      <li className={passwordChecks.length ? "text-accent" : ""}>
                        {passwordChecks.length ? "✓" : "·"} At least 8 characters
                      </li>
                      <li className={passwordChecks.upper ? "text-accent" : ""}>
                        {passwordChecks.upper ? "✓" : "·"} One uppercase letter
                      </li>
                      <li className={passwordChecks.number ? "text-accent" : ""}>
                        {passwordChecks.number ? "✓" : "·"} One number
                      </li>
                    </ul>
                  </div>
                )}
              </div>
              <div>
                <Label htmlFor="confirm">Confirm password</Label>
                <div className="relative mt-1.5">
                  <Input
                    id="confirm"
                    type={showConfirm ? "text" : "password"}
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    required
                    className="h-11 pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    aria-label={showConfirm ? "Hide password" : "Show password"}
                  >
                    {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <Button
                type="submit"
                disabled={submitting || !passwordStrong}
                className="w-full h-11 bg-accent text-white hover:bg-accent/90 rounded-lg disabled:opacity-50"
              >
                {submitting
                  ? (flowType === "recovery" ? "Updating…" : "Activating…")
                  : (flowType === "recovery" ? "Update password" : "Activate my account")}
                <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
import { useState, useEffect } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { friendlyAuthError } from "@/lib/authErrors";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { useFunnelProgress } from "@/hooks/useFunnelProgress";
import { ArrowRight, Eye, EyeOff, Mail, Sparkles } from "lucide-react";
import { MoxieLogo } from "@/components/MoxieLogo";

const CORAL = "#E85A46";
const INK = "#0E0F10";
const CREAM = "#F7F5F1";

export default function Auth() {
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const { redirectPath, loading: funnelLoading } = useFunnelProgress();
  const [searchParams] = useSearchParams();
  const initialMode = searchParams.get("mode") === "signin" ? "signin" : "signup";
  const [mode, setMode] = useState<"signin" | "signup">(initialMode);

  useEffect(() => {
    const m = searchParams.get("mode");
    setMode(m === "signin" ? "signin" : "signup");
    setShowPassword(false);
    setPassword("");
  }, [searchParams]);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [signupSuccess, setSignupSuccess] = useState(false);
  const [signupEmail, setSignupEmail] = useState("");
  const [googleLoading, setGoogleLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const passwordChecks = {
    length: password.length >= 8,
    upper: /[A-Z]/.test(password),
    number: /[0-9]/.test(password),
  };
  const passwordStrong = Object.values(passwordChecks).every(Boolean);
  const showStrength = mode === "signup" && password.length > 0;

  // Redirect immediately when session is known — no funnel wait.
  // AppLayout and ProtectedRoute handle fine-grained funnel routing.
  useEffect(() => {
    if (authLoading || !user) return;
    // If funnel is still loading, send to /app — AppLayout will redirect to correct step.
    navigate(funnelLoading ? "/app" : redirectPath, { replace: true });
  }, [user, authLoading, funnelLoading, redirectPath, navigate]);

  async function signInWithGoogle() {
    setGoogleLoading(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) throw error;
    } catch (err: unknown) {
      toast.error(friendlyAuthError("google", err));
      setGoogleLoading(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (mode === "signup" && !passwordStrong) {
      toast.error("Your password needs at least 8 characters, one uppercase letter, and one number.");
      return;
    }
    setLoading(true);
    try {
      if (mode === "signup") {
        const { error } = await supabase.auth.signUp({
          email, password,
          options: { data: { full_name: name }, emailRedirectTo: `${window.location.origin}/auth/callback` },
        });
        if (error) throw error;
        setSignupEmail(email);
        setSignupSuccess(true);
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        toast.success("Welcome back!");
      }
    } catch (err: unknown) {
      toast.error(friendlyAuthError(mode === "signup" ? "sign_up" : "sign_in", err));
    } finally {
      setLoading(false);
    }
  }

  // Don't flash the login form if we already know the user is logged in.
  if (authLoading || user) return <div style={{ minHeight: "100dvh", background: CREAM }} />;

  const authFormStyle = `
    .auth-root *, .auth-root *::before, .auth-root *::after {
      box-sizing: border-box;
    }
    .auth-form-panel {
      flex: 1 1 auto !important;
      min-width: 0 !important;
    }
    .auth-form-panel input, .auth-form-panel button {
      max-width: 100%;
      width: 100%;
    }
    /* Right panel: hidden on narrow screens */
    .auth-right-panel {
      display: none !important;
      flex: 0 0 0 !important;
      width: 0 !important;
      overflow: hidden !important;
    }
    .auth-form-inner {
      width: 100%;
      max-width: 420px;
      margin: 0 auto;
    }
    @media (min-width: 640px) {
      .auth-form-panel {
        flex: 0 0 clamp(300px, 35vw, 460px) !important;
        min-width: clamp(300px, 35vw, 460px) !important;
        max-width: clamp(300px, 35vw, 460px) !important;
      }
      .auth-form-inner {
        max-width: 100%;
      }
      .auth-right-panel {
        display: flex !important;
        flex: 1 1 auto !important;
        width: auto !important;
        overflow: hidden !important;
      }
    }
    /* Cards grid: always single column, two columns only on wide viewports */
    .auth-cards-grid {
      display: grid !important;
      grid-template-columns: 1fr !important;
    }
    @media (min-width: 1100px) {
      .auth-cards-grid {
        grid-template-columns: 1fr 0.75fr !important;
      }
    }
  `;

  return (
    <div className="auth-root" style={{ minHeight: "100dvh", display: "flex", background: "#fff", overflowX: "hidden" }}>
      <style>{authFormStyle}</style>

      {/* ── LEFT — Form ─────────────────────────────────────────────────────── */}
      <div className="auth-form-panel" style={{
        display: "flex", flexDirection: "column", justifyContent: "center",
        padding: "clamp(24px, 4vw, 56px) clamp(20px, 3.5vw, 48px)",
        background: "#fff", boxShadow: "2px 0 32px rgba(0,0,0,0.06)",
        overflowY: "auto",
      }}>
        <div className="auth-form-inner">
        {/* Logo */}
        <div style={{ marginBottom: 36 }}>
          <MoxieLogo size="md" />
        </div>

        {signupSuccess ? (
          <div>
            <div style={{
              width: 48, height: 48, borderRadius: "50%", background: `${CORAL}18`,
              display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 20,
            }}>
              <Mail size={22} color={CORAL} />
            </div>
            <h1 style={{ fontSize: 28, fontWeight: 700, color: INK, marginBottom: 10 }}>Check your email</h1>
            <p style={{ fontSize: 14, color: "#6B6860", lineHeight: 1.6, marginBottom: 16 }}>
              We sent a confirmation link to{" "}
              <span style={{ color: INK, fontWeight: 600 }}>{signupEmail}</span>.
              Click the link to verify your account and get started.
            </p>
            <div style={{ background: CREAM, borderRadius: 8, padding: "12px 16px", fontSize: 13, color: "#6B6860", marginBottom: 20 }}>
              Didn't get it? Check spam, or wait a minute and look again. The link expires in 24 hours.
            </div>
            <button
              onClick={() => { setSignupSuccess(false); setMode("signin"); setPassword(""); }}
              style={{ fontSize: 13, color: CORAL, background: "none", border: "none", cursor: "pointer", fontWeight: 600 }}
            >
              ← Back to sign in
            </button>
          </div>
        ) : (
          <>
            <h1 style={{ fontSize: 30, fontWeight: 700, color: INK, marginBottom: 4 }}>
              {mode === "signup" ? "Get started free" : "Welcome back."}
            </h1>
            <p style={{ fontSize: 14, color: "#6B6860", marginBottom: 28 }}>
              {mode === "signup" ? "Join as a founding member." : "Sign in to see this week's moves."}
            </p>

            <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {mode === "signup" && (
                <div>
                  <Label htmlFor="name" style={{ fontSize: 13, color: INK, fontWeight: 500 }}>Full name</Label>
                  <Input
                    id="name" value={name} onChange={(e) => setName(e.target.value)}
                    placeholder="Sarah Thompson" required
                    style={{ marginTop: 6, height: 44, borderRadius: 8, fontSize: 14 }}
                  />
                </div>
              )}
              <div>
                <Label htmlFor="email" style={{ fontSize: 13, color: INK, fontWeight: 500 }}>Email</Label>
                <Input
                  id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@yourbusiness.com" required
                  style={{ marginTop: 6, height: 44, borderRadius: 8, fontSize: 14 }}
                />
              </div>
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <Label htmlFor="password" style={{ fontSize: 13, color: INK, fontWeight: 500 }}>Password</Label>
                  {mode === "signin" && (
                    <Link to="/auth/forgot-password" style={{ fontSize: 12, color: "#6B6860", textDecoration: "none" }}>
                      Forgot password?
                    </Link>
                  )}
                </div>
                <div style={{ position: "relative", marginTop: 6 }}>
                  <Input
                    id="password" type={showPassword ? "text" : "password"} value={password}
                    onChange={(e) => setPassword(e.target.value)} required minLength={8}
                    style={{ height: 44, borderRadius: 8, fontSize: 14, paddingRight: 48 }}
                  />
                  <button
                    type="button" onClick={() => setShowPassword((v) => !v)}
                    style={{
                      position: "absolute", right: 0, top: 0, bottom: 0,
                      width: 44, display: "flex", alignItems: "center", justifyContent: "center",
                      background: "none", border: "none", cursor: "pointer", color: "#9A9890",
                      padding: 0,
                    }}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {showStrength && (
                  <div style={{ marginTop: 8 }}>
                    <div style={{ display: "flex", gap: 4, marginBottom: 6 }}>
                      {[passwordChecks.length, passwordChecks.upper, passwordChecks.number].map((ok, i) => (
                        <div key={i} style={{ height: 3, flex: 1, borderRadius: 99, background: ok ? CORAL : "#E5E3DE", transition: "background 150ms" }} />
                      ))}
                    </div>
                    <ul style={{ listStyle: "none", padding: 0, margin: 0, fontSize: 12, color: "#9A9890" }}>
                      {[
                        [passwordChecks.length, "At least 8 characters"],
                        [passwordChecks.upper, "One uppercase letter"],
                        [passwordChecks.number, "One number"],
                      ].map(([ok, label]) => (
                        <li key={label as string} style={{ color: ok ? CORAL : "#9A9890" }}>{ok ? "✓" : "·"} {label as string}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <button
                type="submit" disabled={loading}
                style={{
                  height: 44, borderRadius: 8, background: CORAL, color: "#fff", border: "none",
                  fontSize: 14, fontWeight: 600, cursor: loading ? "not-allowed" : "pointer",
                  display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                  opacity: loading ? 0.75 : 1, transition: "opacity 150ms",
                }}
              >
                {loading ? "Working…" : mode === "signup" ? "Create my account" : "Sign in"}
                {!loading && <ArrowRight size={16} />}
              </button>
            </form>

            <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "20px 0" }}>
              <div style={{ flex: 1, height: 1, background: "#ECEAE5" }} />
              <span style={{ fontSize: 11, color: "#9A9890", textTransform: "uppercase", letterSpacing: "0.08em" }}>or</span>
              <div style={{ flex: 1, height: 1, background: "#ECEAE5" }} />
            </div>

            <button
              type="button" onClick={signInWithGoogle} disabled={googleLoading}
              style={{
                height: 44, borderRadius: 8, background: "#fff", border: "1.5px solid #ECEAE5",
                fontSize: 14, fontWeight: 500, color: INK, cursor: "pointer",
                display: "flex", alignItems: "center", justifyContent: "center", gap: 10,
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.99.66-2.25 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
              </svg>
              {googleLoading ? "Connecting…" : "Continue with Google"}
            </button>

            <p style={{ marginTop: 20, fontSize: 13, color: "#6B6860", textAlign: "center" }}>
              {mode === "signup" ? (
                <>Already have an account?{" "}
                  <button onClick={() => { setMode("signin"); setShowPassword(false); setPassword(""); }}
                    style={{ background: "none", border: "none", cursor: "pointer", color: INK, fontWeight: 700, fontSize: 13 }}>
                    Sign in
                  </button>
                </>
              ) : (
                <>Don't have an account yet?{" "}
                  <button onClick={() => { setMode("signup"); setShowPassword(false); setPassword(""); }}
                    style={{ background: "none", border: "none", cursor: "pointer", color: CORAL, fontWeight: 700, fontSize: 13 }}>
                    Create account
                  </button>
                </>
              )}
            </p>

            {mode === "signup" && (
              <p style={{ marginTop: 12, fontSize: 11, color: "#9A9890", textAlign: "center", lineHeight: 1.5 }}>
                By signing up you agree to our{" "}
                <Link to="/terms" style={{ color: "#6B6860" }}>Terms</Link> and{" "}
                <Link to="/privacy" style={{ color: "#6B6860" }}>Privacy Policy</Link>.
              </p>
            )}

            <p style={{ marginTop: 16, fontSize: 11, color: "#9A9890", textAlign: "center", lineHeight: 1.7, wordBreak: "break-word" }}>
              © {new Date().getFullYear()} KLMG US Ltd, LLC ·{" "}
              <Link to="/terms" style={{ color: "#9A9890" }}>Terms</Link> ·{" "}
              <Link to="/privacy" style={{ color: "#9A9890" }}>Privacy</Link>{" "}·{" "}
              <a href="mailto:hello@buildwithmoxiemo.com" style={{ color: "#9A9890", textDecoration: "none" }}>hello@buildwithmoxiemo.com</a>
            </p>
          </>
        )}
        </div>{/* /auth-form-inner */}
      </div>

      {/* ── RIGHT — Dark panel with app preview ─────────────────────────────── */}
      <div className="auth-right-panel" style={{
        background: "#1A1B2E", flexDirection: "column",
        justifyContent: "flex-start", padding: "clamp(28px, 3.5vw, 56px) clamp(24px, 3.5vw, 56px) 0",
        position: "relative", overflow: "hidden", minWidth: 0,
      }}>

        {/* Background glow */}
        <div style={{ position: "absolute", top: -120, right: -80, width: 400, height: 400, borderRadius: "50%", background: `${CORAL}18`, filter: "blur(80px)", pointerEvents: "none" }} />
        <div style={{ position: "absolute", bottom: -100, left: -60, width: 300, height: 300, borderRadius: "50%", background: `${CORAL}10`, filter: "blur(80px)", pointerEvents: "none" }} />

        {/* Eyebrow */}
        <div style={{ marginBottom: 12 }}>
          <span style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.15em", color: CORAL }}>Inside MOXIEMO</span>
        </div>

        {/* Headline */}
        <h2 style={{ fontSize: "clamp(22px, 2.8vw, 32px)", fontWeight: 800, color: "#fff", lineHeight: 1.2, marginBottom: 6, letterSpacing: "-0.5px" }}>
          MOXIEMO figures out what moves your brand forward.
        </h2>
        <p style={{ fontSize: "clamp(14px, 1.4vw, 18px)", fontWeight: 700, color: CORAL, fontStyle: "italic", marginBottom: 14 }}>
          MOXIE makes sure it happens.
        </p>

        {/* Stage pills */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
          {["Discover", "Diagnose", "Define", "Prioritize", "Execute", "Measure and adapt"].map((pill) => (
            <span key={pill} style={{
              fontSize: 11, fontWeight: 500, color: "rgba(255,255,255,0.55)",
              border: "1px solid rgba(255,255,255,0.18)", borderRadius: 20, padding: "3px 11px",
            }}>{pill}</span>
          ))}
        </div>

        {/* Caption */}
        <p style={{ fontSize: 12, color: "rgba(255,255,255,0.35)", marginBottom: 16 }}>
          Sample screens for an example fractional CFO practice. Yours are built from your own business.
        </p>

        {/* 2-column card grid — matches 1.0 layout */}
        <div className="auth-cards-grid" style={{ gap: 10 }}>

          {/* LEFT column */}
          <div style={{ display: "flex", flexDirection: "column", gap: 10, alignSelf: "start" }}>

            {/* Card — THIS WEEK · START HERE */}
            <div style={{ background: "#fff", borderRadius: 12, padding: "14px 16px" }}>
              <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.1em", color: "#9A9890", marginBottom: 8, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span>THIS WEEK · START HERE</span>
                <div style={{ width: 28, height: 28, borderRadius: "50%", background: CORAL, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <Sparkles size={13} color="#fff" />
                </div>
              </div>
              <div style={{ fontSize: 14, fontWeight: 700, color: INK, lineHeight: 1.3, marginBottom: 5 }}>
                Ask your five best clients for one referral each
              </div>
              <div style={{ fontSize: 12, color: "#6B6860", marginBottom: 10 }}>
                Why this: referrals brought in 3 of your last 4 clients.
              </div>
              <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                <span style={{ fontSize: 11, fontWeight: 600, background: `${CORAL}18`, color: CORAL, borderRadius: 20, padding: "3px 10px" }}>High impact</span>
                <span style={{ fontSize: 11, fontWeight: 600, background: "#F0EDE8", color: "#6B6860", borderRadius: 20, padding: "3px 10px" }}>Under an hour</span>
                <span style={{ fontSize: 11, fontWeight: 600, background: "#F0EDE8", color: "#6B6860", borderRadius: 20, padding: "3px 10px" }}>Due Thu</span>
              </div>
            </div>

            {/* Card — FREE GROWTH ASSESSMENT */}
            <div style={{ background: "#fff", borderRadius: 12, padding: "14px 16px" }}>
              <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.1em", color: "#9A9890", marginBottom: 10 }}>
                FREE GROWTH ASSESSMENT
              </div>
              <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "#9A9890", marginBottom: 4 }}>
                WHAT MOXIE FOUND
              </div>
              <div style={{ fontSize: 13, fontWeight: 700, color: INK, lineHeight: 1.4, marginBottom: 10 }}>
                Your home page lists services. It never says what changes for the client.
              </div>
              <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "#9A9890", marginBottom: 4 }}>
                WHY IT MATTERS
              </div>
              <div style={{ fontSize: 12, color: "#6B6860", marginBottom: 10 }}>
                Visitors decide in seconds whether this is for them.
              </div>
              <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "#9A9890", marginBottom: 4 }}>
                WHAT GOOD LOOKS LIKE
              </div>
              <div style={{ fontSize: 12, color: "#6B6860", marginBottom: 10 }}>
                Lead with the life after: "Know your numbers before your board asks."
              </div>
              <div style={{ display: "flex", gap: 5 }}>
                <span style={{ fontSize: 11, fontWeight: 600, background: `${CORAL}18`, color: CORAL, borderRadius: 20, padding: "3px 10px" }}>High impact</span>
                <span style={{ fontSize: 11, fontWeight: 600, background: "#F0EDE8", color: "#6B6860", borderRadius: 20, padding: "3px 10px" }}>Quick</span>
              </div>
            </div>

          </div>

          {/* RIGHT column */}
          <div style={{ display: "flex", flexDirection: "column", gap: 10, alignSelf: "start" }}>

            {/* Card — Moxie chat */}
            <div style={{ background: "#EEE9FF", borderRadius: 12, padding: "14px 16px" }}>
              <div style={{ display: "flex", gap: 10, marginBottom: 10 }}>
                <div style={{ width: 28, height: 28, borderRadius: "50%", background: CORAL, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <Sparkles size={12} color="#fff" />
                </div>
                <div style={{ fontSize: 12, color: "#2D2560", lineHeight: 1.5 }}>
                  Hi, I am MOXIE. MOXIEMO finds what moves your brand forward. I make sure it happens. How can I help?
                </div>
              </div>
              <div style={{ background: "#fff", borderRadius: 8, padding: "8px 12px", fontSize: 12, color: "#9A9890" }}>
                Ask MOXIE…
              </div>
            </div>

            {/* Card — YOUR MONTH ON ONE PAGE */}
            <div style={{ background: "#fff", borderRadius: 12, padding: "14px 16px" }}>
              <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.1em", color: "#9A9890", marginBottom: 8 }}>
                YOUR MONTH ON ONE PAGE
              </div>
              <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 2 }}>
                <span style={{ fontSize: "clamp(18px, 2vw, 24px)", fontWeight: 800, color: INK }}>$12,000</span>
                <span style={{ fontSize: 11, color: "#9A9890" }}>November goal</span>
              </div>
              {/* Progress bar — green + orange like 1.0 */}
              <div style={{ height: 4, background: "#F0EDE8", borderRadius: 99, marginBottom: 4, display: "flex", overflow: "hidden" }}>
                <div style={{ width: "45%", background: "#4CAF50", borderRadius: "99px 0 0 99px" }} />
                <div style={{ width: "17%", background: "#FF9800" }} />
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: "#9A9890", marginBottom: 10 }}>
                <span>$7,400 on track</span>
                <span>$4,600 still to find</span>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                {[["Webinar replay email", "est. $2,400"], ["Referral ask", "est. $1,800"], ["LinkedIn offer post", "est. $600"]].map(([label, val]) => (
                  <div key={label} style={{ display: "flex", justifyContent: "space-between", fontSize: 11 }}>
                    <span style={{ color: "#6B6860" }}>{label}</span>
                    <span style={{ color: INK, fontWeight: 600 }}>{val}</span>
                  </div>
                ))}
              </div>
            </div>

          </div>
        </div>
      </div>
    </div>
  );
}

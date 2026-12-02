import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useBrand } from "@/hooks/useBrand";
import { usePlan } from "@/hooks/usePlan";
import { useFunnelProgress } from "@/hooks/useFunnelProgress";
import { toast } from "sonner";
import { Lock, Loader2, ArrowRight, Check } from "lucide-react";
import { GENERATION_LIMIT } from "@/lib/planConfig";
import { StrategyEngineInterstitial } from "@/components/StrategyEngineInterstitial";

const C = {
  coral: "#FF6B5C", navy: "#14243D", paper: "#F7F5F1",
  white: "#FFFFFF", ink: "#15171C", muted: "#6B6B6B",
  border: "#E8E4DD", taupe: "#D8CEBD",
};

function normaliseToString(v: unknown): string {
  if (!v) return "";
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.join(", ");
  return String(v);
}

type Strategy = Record<string, unknown>;

type Phase = "generating" | "glimpse" | "paying";

export default function StrategyPreview() {
  const { user } = useAuth();
  const { brandId } = useBrand();
  const { plan, loading: planLoading, refresh: refreshPlan } = usePlan();
  const { advance } = useFunnelProgress();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [phase, setPhase] = useState<Phase>("generating");
  const [strategy, setStrategy] = useState<Strategy | null>(null);
  const [strategyReady, setStrategyReady] = useState(false);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Local override — set to true after payment poll confirms plan activated,
  // so we don't have to wait for the context to re-render.
  const [forceUnlocked, setForceUnlocked] = useState(false);

  const isPaid = forceUnlocked || plan !== "founding_member";

  // Handle Stripe success redirect: ?upgraded=1
  // Stripe webhook is async — poll until plan upgrades (up to 20s), then show full strategy.
  useEffect(() => {
    if (searchParams.get("upgraded") !== "1") return;
    setSearchParams({}, { replace: true });
    toast.success("Payment confirmed — activating your plan…");
    let attempts = 0;
    const MAX = 20;
    const poll = async () => {
      attempts++;
      const { data } = await supabase
        .from("accounts")
        .select("plan")
        .eq("owner_id", user?.id ?? "")
        .maybeSingle();
      const updatedPlan = (data as { plan?: string } | null)?.plan ?? "founding_member";
      if (updatedPlan !== "founding_member") {
        setForceUnlocked(true);
        await fetchStrategy();
        await refreshPlan();
        await advance("paid");
        toast.success("🎉 Your full strategy is now unlocked! Taking you to your dashboard…");
        setTimeout(() => navigate("/app", { replace: true }), 2500);
      } else if (attempts >= MAX) {
        // Webhook timed out — redirect to app anyway, plan will sync eventually
        await refreshPlan();
        await advance("paid");
        toast.success("Payment confirmed! Redirecting to your dashboard…");
        setTimeout(() => navigate("/app", { replace: true }), 1500);
      } else {
        setTimeout(poll, 1500);
      }
    };
    poll();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Already paid on page load — fetch strategy and jump straight to full view.
  useEffect(() => {
    if (planLoading) return;
    if (searchParams.get("upgraded") === "1") return; // handled by payment poll
    if (!isPaid) return;
    advance("paid");
    fetchStrategy().then(() => setPhase("glimpse"));
  }, [isPaid, planLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  const fetchStrategy = useCallback(async () => {
    if (!user) return null;
    const q = supabase.from("strategies").select(
      "id,positioning_statement,target_audience,brand_voice,strategy_lane,content_pillars,primary_channel,archetype,anti_positioning,tone_guidelines,avoid_phrases,primary_goal"
    );
    const { data } = await (brandId ? q.eq("brand_id", brandId) : q.eq("user_id", user.id)).maybeSingle();
    if (data) setStrategy(data as Strategy);
    return data;
  }, [user, brandId]);

  // Fire synthesis edge function — silent, keepalive. Called on first load and
  // on auto-retry when the edge function times out without writing a strategy row.
  const fireSynthesis = useCallback(async (): Promise<boolean> => {
    if (!user) return false;
    try {
      const sessQ = supabase.from("discovery_sessions").select("id,messages");
      const { data: sess } = await (brandId ? sessQ.eq("brand_id", brandId) : sessQ.eq("user_id", user.id))
        .eq("status", "completed")
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!sess?.id || !Array.isArray(sess.messages) || sess.messages.length === 0) return false;
      await supabase.from("discovery_sessions")
        .update({ synthesis_status: "pending", synthesis_last_error: null } as any)
        .eq("id", sess.id);
      const transcript = (sess.messages as Array<{ role: string; content: string }>)
        .map((m) => `${m.role === "user" ? "USER" : "MOXIEMO"}: ${m.content}`)
        .join("\n\n");
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY;
      const { data: sessionData } = await supabase.auth.getSession();
      const authToken = sessionData?.session?.access_token ?? supabaseKey;
      fetch(`${supabaseUrl}/functions/v1/synthesize-strategy`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authToken}`,
          apikey: supabaseKey,
        },
        body: JSON.stringify({ transcript, sessionId: sess.id, responseMode: "json" }),
        keepalive: true,
      }).catch(() => {});
      return true;
    } catch {
      return false;
    }
  }, [user, brandId]);

  // Poll until the strategy row exists. Never gives up.
  // When edge function times out (408 / status frozen) — auto-fires synthesis
  // again silently and keeps waiting. The animation stays running throughout.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    // Track when synthesis was last fired so we don't double-fire within 160s.
    let lastFiredAt = 0;

    const stopPoll = () => {
      if (pollRef.current) { clearTimeout(pollRef.current); pollRef.current = null; }
    };

    const POLL_INTERVAL = 8_000;
    // Edge function hard-kills at 150s. If updated_at hasn't moved in 160s and
    // no strategy row exists yet, the function died — fire it again silently.
    const STUCK_MS = 160_000;
    // Don't re-fire within 155s of the last fire (give each attempt its full run).
    const MIN_REFIRE_MS = 155_000;

    (async () => {
      // Fast path: strategy already exists (returning user / page refresh).
      const existing = await fetchStrategy();
      if (cancelled) return;
      if (existing) {
        setStrategyReady(true);
        setTimeout(() => { if (!cancelled) setPhase("glimpse"); }, 400);
        return;
      }

      // Fire synthesis immediately if the session hasn't started yet.
      const sessQ = supabase.from("discovery_sessions").select("synthesis_status,updated_at");
      const { data: initSess } = await (brandId ? sessQ.eq("brand_id", brandId) : sessQ.eq("user_id", user.id))
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (cancelled) return;

      const initStatus = initSess?.synthesis_status;
      if (!initStatus || initStatus === "pending") {
        // Not in-flight yet — fire now.
        await fireSynthesis();
        lastFiredAt = Date.now();
      }

      const poll = async () => {
        if (cancelled) return;

        // Check strategy row first — if it appeared we're done.
        const strat = await fetchStrategy();
        if (cancelled) return;
        if (strat) {
          setStrategyReady(true);
          setTimeout(() => { if (!cancelled) setPhase("glimpse"); }, 400);
          return;
        }

        // Check session status.
        const sQ = supabase.from("discovery_sessions").select("synthesis_status,updated_at");
        const { data: s } = await (brandId ? sQ.eq("brand_id", brandId) : sQ.eq("user_id", user.id))
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (cancelled) return;

        const sUpdated = s?.updated_at ? new Date(s.updated_at).getTime() : null;
        const frozenTooLong = sUpdated != null && (Date.now() - sUpdated > STUCK_MS);
        const canRefire = Date.now() - lastFiredAt > MIN_REFIRE_MS;

        if (frozenTooLong && canRefire) {
          // Edge function timed out — refire silently, keep the animation running.
          await fireSynthesis();
          lastFiredAt = Date.now();
        }

        // Always schedule the next poll — never give up.
        pollRef.current = setTimeout(poll, POLL_INTERVAL);
      };

      pollRef.current = setTimeout(poll, POLL_INTERVAL);
    })();

    return () => {
      cancelled = true;
      stopPoll();
    };
  }, [user, brandId, fetchStrategy, fireSynthesis]);

  const [upgradingPlan, setUpgradingPlan] = useState<string | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<string>("growth");

  const handleUpgrade = async (plan: string) => {
    setUpgradingPlan(plan);
    try {
      const { data, error } = await supabase.functions.invoke("stripe-checkout", {
        body: { plan },
      });
      if (error || data?.error) { toast.error(data?.error ?? "Could not start checkout"); return; }
      if (data?.url) window.location.href = data.url;
    } finally {
      setUpgradingPlan(null);
    }
  };

  // Block render until plan is known — prevents the generating screen flashing
  // for a paid user who is about to be redirected to /app.
  if (planLoading) return <div style={{ minHeight: "100dvh", background: C.paper }} />;

  // ── Generating phase ───────────────────────────────────────────────────────
  if (phase === "generating") {
    return (
      <StrategyEngineInterstitial
        active={true}
        done={strategyReady}
        onFadedOut={() => setPhase("glimpse")}
      />
    );
  }

  // ── Glimpse phase ──────────────────────────────────────────────────────────
  const posStatement = normaliseToString(strategy?.positioning_statement);
  const audience = normaliseToString(strategy?.target_audience);
  const voice = normaliseToString(strategy?.brand_voice);
  const contentPillars = normaliseToString(strategy?.content_pillars);
  const primaryChannel = normaliseToString(strategy?.primary_channel);
  const archetype = normaliseToString(strategy?.archetype);
  const antiPositioning = normaliseToString(strategy?.anti_positioning);
  const toneGuidelines = normaliseToString(strategy?.tone_guidelines);
  const avoidPhrases = normaliseToString(strategy?.avoid_phrases);
  const primaryGoal = normaliseToString(strategy?.primary_goal);

  // ── Strategy card helper ───────────────────────────────────────────────────
  function StratCard({ label, value }: { label: string; value: string }) {
    if (!value) return null;
    return (
      <div style={{ background: C.white, border: `1.5px solid ${C.border}`, borderRadius: 16, padding: 28, marginBottom: 16 }}>
        <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" as const, color: C.muted, marginBottom: 10 }}>
          {label}
        </div>
        <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 15, color: C.ink, lineHeight: 1.65, margin: 0 }}>
          {value}
        </p>
      </div>
    );
  }

  if (phase === "glimpse" || phase === "paying") {
    return (
      <div style={{ minHeight: "100dvh", background: C.paper }}>
        <style>{`
          .moxi-plan-grid {
            display: grid;
            grid-template-columns: repeat(4, 1fr);
            gap: 14px;
          }
          @media (max-width: 860px) {
            .moxi-plan-grid { grid-template-columns: repeat(2, 1fr); }
          }
          @media (max-width: 480px) {
            .moxi-plan-grid { grid-template-columns: 1fr; }
          }
        `}</style>
        {/* Header */}
        <div style={{ background: C.white, borderBottom: `1px solid ${C.border}`, padding: "12px 24px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <img src="/moxiemo-logo-header.png" alt="MOXIEMO" style={{ height: 32, width: "auto", objectFit: "contain" }} />
          <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: C.muted }}>
            {isPaid ? "Your full strategy" : "Your strategy is ready"}
          </span>
        </div>

        <div style={{ maxWidth: isPaid ? 760 : 960, margin: "0 auto", padding: "40px 24px" }}>
          {/* Headline */}
          <div style={{ marginBottom: 32 }}>
            <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase" as const, color: C.coral }}>
              Your Marketing Strategy
            </span>
            <h1 style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 32, fontWeight: 800, color: C.ink, margin: "8px 0 12px", lineHeight: 1.15 }}>
              {isPaid ? "Your full strategy is unlocked" : "Here's your free glimpse"}
            </h1>
            <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 15, color: C.muted, margin: 0, lineHeight: 1.6 }}>
              {isPaid
                ? "Everything MOXIEMO built for your brand — use it to drive every content decision."
                : "MOXIEMO has built your full marketing strategy. Here's a preview — upgrade to unlock everything."}
            </p>
          </div>

          {/* Always visible: positioning */}
          <StratCard label="Positioning Statement" value={posStatement || "Your positioning will appear here."} />
          {audience && <StratCard label="Who buys from you" value={audience} />}

          {/* Paid: show all sections unlocked */}
          {isPaid ? (
            <>
              {voice && <StratCard label="Brand Voice & Tone" value={voice} />}
              {toneGuidelines && <StratCard label="Tone Guidelines" value={toneGuidelines} />}
              {avoidPhrases && <StratCard label="Phrases to Avoid" value={avoidPhrases} />}
              {contentPillars && <StratCard label="Content Pillars" value={contentPillars} />}
              {primaryChannel && <StratCard label="Primary Channel" value={primaryChannel} />}
              {archetype && <StratCard label="Brand Archetype" value={archetype} />}
              {antiPositioning && <StratCard label="Anti-Positioning" value={antiPositioning} />}
              {primaryGoal && <StratCard label="Primary Goal" value={primaryGoal} />}
              <div style={{ marginTop: 32, textAlign: "center" as const }}>
                <button
                  onClick={() => navigate("/app")}
                  style={{ background: C.coral, color: "#fff", border: "none", borderRadius: 12, padding: "14px 40px", fontFamily: "'DM Sans Variable',sans-serif", fontWeight: 700, fontSize: 15, cursor: "pointer" }}
                >
                  Go to Dashboard →
                </button>
              </div>
            </>
          ) : (
            <>
          {/* Free: locked sections */}
          {[
            { label: "Brand Voice & Tone", teaser: voice ? `${voice.slice(0, 60)}…` : "Your authentic brand voice and writing style." },
            { label: "Content Pillars", teaser: "The 3–5 topics you'll own to build authority." },
            { label: "Channel Strategy", teaser: "Where to focus — ranked by your audience." },
            { label: "90-Day Action Plan", teaser: "Week-by-week tasks to build momentum fast." },
          ].map((sec) => (
            <div
              key={sec.label}
              style={{ background: C.white, border: `1.5px solid ${C.border}`, borderRadius: 16, padding: 28, marginBottom: 16, position: "relative", overflow: "hidden" }}
            >
              <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" as const, color: C.muted, marginBottom: 10 }}>
                {sec.label}
              </div>
              <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 15, color: C.ink, lineHeight: 1.65, margin: 0, filter: "blur(4px)", userSelect: "none" }}>
                {sec.teaser}
              </p>
              <div style={{
                position: "absolute", inset: 0, background: "rgba(247,245,241,0.6)",
                backdropFilter: "blur(2px)", WebkitBackdropFilter: "blur(2px)",
                display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 14,
              }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, background: C.white, border: `1.5px solid ${C.border}`, borderRadius: 24, padding: "8px 16px" }}>
                  <Lock size={14} color={C.muted} />
                  <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 13, fontWeight: 600, color: C.muted }}>
                    Unlock with Foundation
                  </span>
                </div>
              </div>
            </div>
          ))}

          {/* Paywall — Plan Picker */}
          <div style={{ marginTop: 40 }}>
            <div style={{ textAlign: "center" as const, marginBottom: 28 }}>
              <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase" as const, color: C.coral }}>
                Choose your plan
              </span>
              <h2 style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 28, fontWeight: 800, color: C.ink, margin: "8px 0 8px", lineHeight: 1.15 }}>
                Unlock your full strategy
              </h2>
              <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 15, color: C.muted, margin: 0, lineHeight: 1.6 }}>
                Pick the plan that fits where you are. Cancel anytime.
              </p>
            </div>

            {/* Plan cards */}
            <div className="moxi-plan-grid">
              {([
                {
                  plan: "foundation" as const,
                  label: "Foundation",
                  price: "$79",
                  period: "/mo",
                  tagline: "Build your brand strategy",
                  features: [
                    { text: "Full strategy unlocked", soon: false },
                    { text: `${GENERATION_LIMIT.foundation} content generations/mo`, soon: false },
                    { text: "LinkedIn, Facebook & Instagram", soon: false },
                    { text: "Email publishing", soon: false },
                  ],
                  popular: false,
                },
                {
                  plan: "growth" as const,
                  label: "Growth",
                  price: "$129",
                  period: "/mo",
                  tagline: "Scale your content output",
                  features: [
                    { text: "Everything in Foundation", soon: false },
                    { text: `${GENERATION_LIMIT.growth} content generations/mo`, soon: false },
                    { text: "Pinterest & Threads publishing", soon: true },
                    { text: "Priority support", soon: false },
                  ],
                  popular: true,
                },
                {
                  plan: "scale" as const,
                  label: "Scale",
                  price: "$249",
                  period: "/mo",
                  tagline: "Every channel, no limits",
                  features: [
                    { text: "Everything in Growth", soon: false },
                    { text: `${GENERATION_LIMIT.scale} content generations/mo`, soon: false },
                    { text: "X (Twitter) publishing", soon: true },
                    { text: "Advanced analytics", soon: false },
                  ],
                  popular: false,
                },
                {
                  plan: "founding_annual" as const,
                  label: "Founding Annual",
                  price: "$790",
                  period: "/yr",
                  tagline: "Best value · Save 2+ months",
                  features: [
                    { text: "Everything in Scale", soon: false },
                    { text: `${GENERATION_LIMIT.founding_annual} content generations/mo`, soon: false },
                    { text: "All platforms + X (Twitter)", soon: false },
                    { text: "Founding member pricing locked", soon: false },
                  ],
                  popular: false,
                },
              ] as const).map((p) => {
                const isLoading = upgradingPlan === p.plan;
                const isAnyLoading = upgradingPlan !== null;
                const isSelected = selectedPlan === p.plan;
                return (
                  <div
                    key={p.plan}
                    onClick={() => setSelectedPlan(p.plan)}
                    style={{
                      background: isSelected ? C.navy : C.white,
                      border: isSelected ? `2px solid ${C.coral}` : `1.5px solid ${C.border}`,
                      borderRadius: 20,
                      padding: "22px 18px",
                      display: "flex",
                      flexDirection: "column" as const,
                      position: "relative" as const,
                      cursor: "pointer",
                      transition: "border-color 150ms, background 150ms",
                    }}
                  >
                    {p.popular && (
                      <div style={{
                        position: "absolute" as const, top: -12, left: "50%", transform: "translateX(-50%)",
                        background: C.coral, color: "#fff", borderRadius: 20,
                        padding: "4px 14px", fontSize: 11, fontWeight: 700,
                        fontFamily: "'DM Sans Variable',sans-serif", letterSpacing: "0.06em",
                        textTransform: "uppercase" as const, whiteSpace: "nowrap" as const,
                      }}>
                        Most Popular
                      </div>
                    )}
                    <div style={{ marginBottom: 4 }}>
                      <span style={{
                        fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700,
                        letterSpacing: "0.08em", textTransform: "uppercase" as const,
                        color: C.coral,
                      }}>
                        {p.label}
                      </span>
                    </div>
                    <div style={{ display: "flex", alignItems: "baseline", gap: 2, marginBottom: 4 }}>
                      <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 36, fontWeight: 800, color: isSelected ? "#fff" : C.ink, lineHeight: 1 }}>
                        {p.price}
                      </span>
                      <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: isSelected ? "rgba(255,255,255,0.6)" : C.muted }}>
                        {p.period}
                      </span>
                    </div>
                    <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: isSelected ? "rgba(255,255,255,0.6)" : C.muted, margin: "0 0 20px", lineHeight: 1.4 }}>
                      {p.tagline}
                    </p>
                    <ul style={{ listStyle: "none", padding: 0, margin: "0 0 24px", display: "flex", flexDirection: "column" as const, gap: 10, flexGrow: 1 }}>
                      {p.features.map((f) => (
                        <li key={f.text} style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                          <Check size={14} style={{ color: C.coral, flexShrink: 0, marginTop: 2 }} />
                          <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: isSelected ? "rgba(255,255,255,0.85)" : C.ink, lineHeight: 1.4 }}>
                            {f.text}
                            {f.soon && (
                              <span style={{
                                marginLeft: 6, fontSize: 10, fontWeight: 700,
                                background: isSelected ? "rgba(255,255,255,0.15)" : "#F0EDE8",
                                color: isSelected ? "rgba(255,255,255,0.7)" : C.muted,
                                borderRadius: 4, padding: "1px 5px",
                                verticalAlign: "middle",
                                fontFamily: "'DM Sans Variable',sans-serif",
                                letterSpacing: "0.04em",
                              }}>
                                SOON
                              </span>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <button
                      onClick={(e) => { e.stopPropagation(); handleUpgrade(p.plan); }}
                      disabled={isAnyLoading}
                      style={{
                        background: isSelected ? C.coral : C.navy,
                        color: "#fff",
                        border: "none",
                        borderRadius: 10,
                        padding: "13px 0",
                        width: "100%",
                        fontFamily: "'DM Sans Variable',sans-serif",
                        fontWeight: 700,
                        fontSize: 14,
                        cursor: isAnyLoading ? "not-allowed" : "pointer",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 8,
                        opacity: isAnyLoading ? 0.7 : 1,
                        transition: "opacity 150ms, background 150ms",
                      }}
                    >
                      {isLoading
                        ? <><Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} /> Starting…</>
                        : <><ArrowRight size={14} /> Get {p.label}</>
                      }
                    </button>
                  </div>
                );
              })}
            </div>

            <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: C.muted, textAlign: "center" as const, marginTop: 20 }}>
              Cancel anytime · 7-day refund guarantee · Billed monthly
            </p>
          </div>
            </>
          )}
        </div>
      </div>
    );
  }

  return null;
}

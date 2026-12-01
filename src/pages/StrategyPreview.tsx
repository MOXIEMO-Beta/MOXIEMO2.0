import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useBrand } from "@/hooks/useBrand";
import { usePlan } from "@/hooks/usePlan";
import { useFunnelProgress } from "@/hooks/useFunnelProgress";
import { toast } from "sonner";
import { Lock, Loader2, ArrowRight } from "lucide-react";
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
  const [synthesisTimedOut, setSynthesisTimedOut] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [upgrading, setUpgrading] = useState(false);
  const [strategyReady, setStrategyReady] = useState(false);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isPaid = plan !== "founding_member";

  // Handle Stripe success redirect: ?upgraded=1
  useEffect(() => {
    if (searchParams.get("upgraded") !== "1") return;
    setSearchParams({}, { replace: true });
    refreshPlan().then(() => {
      toast.success("Payment confirmed — your full strategy is now unlocked.");
      advance("paid").then(() => {
        setTimeout(() => navigate("/app", { replace: true }), 1500);
      });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // If user arrives here already paid (not from Stripe redirect) — go to dashboard immediately.
  useEffect(() => {
    if (planLoading) return;
    if (searchParams.get("upgraded") === "1") return; // handled above
    if (!isPaid) return;
    advance("paid").then(() => navigate("/app", { replace: true }));
  }, [isPaid, planLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  const fetchStrategy = useCallback(async () => {
    if (!user) return null;
    const q = supabase.from("strategies").select(
      "id,positioning_statement,target_audience,brand_voice,strategy_lane"
    );
    const { data } = await (brandId ? q.eq("brand_id", brandId) : q.eq("user_id", user.id)).maybeSingle();
    if (data) setStrategy(data as Strategy);
    return data;
  }, [user, brandId]);

  const retrySynthesis = async () => {
    if (retrying || !user) return;
    setRetrying(true);
    setSynthesisTimedOut(false);
    try {
      const sessQ = supabase.from("discovery_sessions").select("id,messages,synthesis_status");
      const { data: sess } = await (brandId ? sessQ.eq("brand_id", brandId) : sessQ.eq("user_id", user.id))
        .eq("status", "completed")
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!sess?.id || !Array.isArray(sess.messages) || sess.messages.length === 0) {
        toast.error("No completed discovery session found. Go back to Discovery.");
        return;
      }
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
      toast.success("Rebuilding your strategy — stay on this page.");
    } catch {
      toast.error("Could not start retry. Try refreshing.");
    } finally {
      setRetrying(false);
    }
  };

  // Poll for synthesis completion.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    const stopPoll = () => {
      if (pollRef.current) { clearTimeout(pollRef.current); pollRef.current = null; }
    };

    (async () => {
      // Check if strategy already exists (came back from browser).
      const existing = await fetchStrategy();
      if (cancelled) return;
      if (existing) {
        setStrategyReady(true);
        setTimeout(() => { if (!cancelled) setPhase("glimpse"); }, 400);
        return;
      }

      // Poll discovery session synthesis_status.
      const sessQ = supabase.from("discovery_sessions").select("synthesis_status,updated_at");
      const { data: sess } = await (brandId ? sessQ.eq("brand_id", brandId) : sessQ.eq("user_id", user.id))
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const status = sess?.synthesis_status;
      const updatedAt = sess?.updated_at ? new Date(sess.updated_at).getTime() : null;
      const isStuck = (status === "in_progress" || status === "pending")
        && updatedAt != null
        && (Date.now() - updatedAt > 180_000);

      if (cancelled) return;

      if (isStuck) {
        setSynthesisTimedOut(true);
        return;
      }

      const POLL_INTERVAL = 10_000;
      const MAX_ELAPSED = 300_000;
      const startedAt = Date.now();

      const schedulePoll = () => {
        pollRef.current = setTimeout(async () => {
          if (cancelled) return;
          const s2Q = supabase.from("discovery_sessions").select("synthesis_status,updated_at");
          const { data: s2 } = await (brandId ? s2Q.eq("brand_id", brandId) : s2Q.eq("user_id", user.id))
            .order("updated_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          const s2status = s2?.synthesis_status;
          const s2Updated = s2?.updated_at ? new Date(s2.updated_at).getTime() : null;
          const s2Stuck = s2status === "in_progress" && s2Updated != null && (Date.now() - s2Updated > 240_000);

          if (s2status === "completed" || s2status === "failed" || !s2status) {
            if (!cancelled) {
              const strat = await fetchStrategy();
              if (strat) {
                setStrategyReady(true);
                setTimeout(() => { if (!cancelled) setPhase("glimpse"); }, 400);
              }
            }
          } else if (s2Stuck || Date.now() - startedAt >= MAX_ELAPSED) {
            if (!cancelled) setSynthesisTimedOut(true);
          } else {
            schedulePoll();
          }
        }, POLL_INTERVAL);
      };

      schedulePoll();
    })();

    return () => {
      cancelled = true;
      stopPoll();
    };
  }, [user, brandId, fetchStrategy]);

  const handleUpgrade = async () => {
    setUpgrading(true);
    try {
      const { data, error } = await supabase.functions.invoke("stripe-checkout", {
        body: { plan: "foundation" },
      });
      if (error || data?.error) { toast.error(data?.error ?? "Could not start checkout"); return; }
      if (data?.url) window.location.href = data.url;
    } finally {
      setUpgrading(false);
    }
  };

  // Block render until plan is known — prevents the generating screen flashing
  // for a paid user who is about to be redirected to /app.
  if (planLoading) return <div style={{ minHeight: "100dvh", background: C.paper }} />;

  // ── Generating phase ───────────────────────────────────────────────────────
  if (phase === "generating") {
    if (synthesisTimedOut) {
      return (
        <div style={{ minHeight: "100dvh", background: C.paper, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "40px 24px", gap: 20 }}>
          <div style={{ width: 56, height: 56, borderRadius: "50%", background: "#FEF2F0", border: `1.5px solid ${C.coral}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24 }}>⚠️</div>
          <p style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 22, fontWeight: 700, color: C.ink, margin: 0, textAlign: "center" }}>
            Strategy is taking longer than expected
          </p>
          <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.muted, margin: 0, textAlign: "center", maxWidth: 420 }}>
            MOXIEMO hit a timeout. This happens occasionally on detailed conversations. One tap retries — usually works immediately.
          </p>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", justifyContent: "center" }}>
            <button
              onClick={retrySynthesis}
              disabled={retrying}
              style={{ background: C.coral, color: "#fff", border: "none", borderRadius: 10, padding: "12px 28px", fontFamily: "'DM Sans Variable',sans-serif", fontWeight: 700, fontSize: 14, cursor: "pointer", display: "flex", alignItems: "center", gap: 8, opacity: retrying ? 0.7 : 1 }}
            >
              {retrying && <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} />}
              {retrying ? "Restarting…" : "Retry now"}
            </button>
            <button
              onClick={() => navigate("/discovery")}
              style={{ background: "transparent", color: C.ink, border: `1.5px solid ${C.border}`, borderRadius: 10, padding: "12px 28px", fontFamily: "'DM Sans Variable',sans-serif", fontWeight: 600, fontSize: 14, cursor: "pointer" }}
            >
              Back to Discovery
            </button>
          </div>
        </div>
      );
    }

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

  if (phase === "glimpse" || phase === "paying") {
    return (
      <div style={{ minHeight: "100dvh", background: C.paper }}>
        {/* Header */}
        <div style={{ background: C.white, borderBottom: `1px solid ${C.border}`, padding: "16px 24px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontWeight: 800, fontSize: 18, color: C.coral, letterSpacing: "0.5px" }}>MOXIEMO</span>
          <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: C.muted }}>Your strategy is ready</span>
        </div>

        <div style={{ maxWidth: 720, margin: "0 auto", padding: "40px 24px" }}>
          {/* Success headline */}
          <div style={{ marginBottom: 32 }}>
            <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase" as const, color: C.coral }}>
              Your Marketing Strategy
            </span>
            <h1 style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 32, fontWeight: 800, color: C.ink, margin: "8px 0 12px", lineHeight: 1.15 }}>
              Here's your free glimpse
            </h1>
            <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 15, color: C.muted, margin: 0, lineHeight: 1.6 }}>
              MOXIEMO has built your full marketing strategy. Here's a preview — upgrade to unlock everything.
            </p>
          </div>

          {/* Free card: positioning */}
          <div style={{ background: C.white, border: `1.5px solid ${C.border}`, borderRadius: 16, padding: 28, marginBottom: 16 }}>
            <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" as const, color: C.muted, marginBottom: 10 }}>
              Positioning Statement
            </div>
            <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 15, color: C.ink, lineHeight: 1.65, margin: 0 }}>
              {posStatement || "Your positioning will appear here."}
            </p>
          </div>

          {audience && (
            <div style={{ background: C.white, border: `1.5px solid ${C.border}`, borderRadius: 16, padding: 28, marginBottom: 16 }}>
              <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" as const, color: C.muted, marginBottom: 10 }}>
                Who buys from you
              </div>
              <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 15, color: C.ink, lineHeight: 1.65, margin: 0 }}>
                {audience}
              </p>
            </div>
          )}

          {/* Locked sections */}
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

          {/* Paywall CTA */}
          <div style={{
            background: C.navy, borderRadius: 20, padding: "36px 32px", marginTop: 32, textAlign: "center" as const,
          }}>
            <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase" as const, color: C.coral, marginBottom: 10 }}>
              Foundation Plan
            </div>
            <h2 style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 26, fontWeight: 800, color: "#fff", margin: "0 0 12px", lineHeight: 1.2 }}>
              Unlock your full strategy
            </h2>
            <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: "rgba(255,255,255,0.7)", margin: "0 0 24px", lineHeight: 1.6 }}>
              Get your complete brand strategy — voice, content pillars, channel plan, and a 90-day action plan. Plus unlimited content generation and publishing tools.
            </p>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
              <button
                onClick={handleUpgrade}
                disabled={upgrading}
                style={{
                  background: C.coral, color: "#fff", border: "none", borderRadius: 12,
                  padding: "16px 40px", fontFamily: "'DM Sans Variable',sans-serif",
                  fontWeight: 700, fontSize: 16, cursor: "pointer",
                  display: "flex", alignItems: "center", gap: 10,
                  opacity: upgrading ? 0.75 : 1,
                }}
              >
                {upgrading
                  ? <><Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} /> Starting checkout…</>
                  : <><ArrowRight size={16} /> Get Foundation — $79/mo</>
                }
              </button>
              <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: "rgba(255,255,255,0.45)" }}>
                Cancel anytime · 7-day refund guarantee
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return null;
}

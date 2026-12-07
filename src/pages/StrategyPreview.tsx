import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useBrand } from "@/hooks/useBrand";
import { usePlan } from "@/hooks/usePlan";
import { useFunnelProgress } from "@/hooks/useFunnelProgress";
import { toast } from "sonner";
import { Lock, Loader2 } from "lucide-react";
import { StrategyEngineInterstitial } from "@/components/StrategyEngineInterstitial";
import { PlanPicker } from "@/components/PlanPicker";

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

type Strategy = {
  id: string;
  where_you_stand?: string | null;
  positioning_statement?: string | null;
  strategy_lane?: string | null;
};

type StrategySection = {
  section_key: string;
  sort_order: number;
  is_paid: boolean;
  content: Record<string, unknown>;
};

type Phase = "generating" | "glimpse" | "paying";

// Map section_key values written by synthesize-strategy to human labels.
const SECTION_LABELS: Record<string, string> = {
  voice: "How you sound",
  pillars: "Content pillars",
  channel: "How you grow",
  plan: "Your 90-day plan",
  positioning: "Your positioning",
  diagnosis: "Where you stand",
};

// Hardcoded locked section cards shown to unpaid users.
// No paid content in the DOM — the teaser IS the content, not blurred real data.
const LOCKED_SECTIONS = [
  {
    key: "who_you_are",
    label: "Who you are",
    teaser: "Your brand core, archetype, core values and what you do not compete on.",
    count: "6 brand pillars defined",
  },
  {
    key: "how_you_sound",
    label: "How you sound",
    teaser: "Your voice, messaging, one-liner, elevator pitch and the phrases to avoid.",
    count: "8 voice and messaging elements",
  },
  {
    key: "how_you_grow",
    label: "How you grow",
    teaser: "Channels, your 90-day plan, 2 tests planned and 18 posts written for your first month.",
    count: "18 posts written",
  },
];

const WEEK_NAMES = ["Week 1: Get visible", "Week 2: Build trust", "Week 3: Make the ask", "Week 4: Close the loop"];

// Locked month grid: week names visible, day cells locked.
const WEEK_POST_COUNTS = [5, 5, 4, 4];
function LockedMonthGrid() {
  return (
    <div style={{ background: C.white, border: `1.5px solid ${C.border}`, borderRadius: 16, padding: 28, marginBottom: 16 }}>
      <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" as const, color: C.muted, marginBottom: 16 }}>
        Your first 30 days
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 10 }}>
        {WEEK_NAMES.map((name, wi) => (
          <div key={wi}>
            <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, color: C.ink, marginBottom: 4, lineHeight: 1.3 }}>
              {name}
            </div>
            <div style={{ fontSize: 10, color: C.muted, marginBottom: 8 }}>
              {WEEK_POST_COUNTS[wi]} posts planned
            </div>
            <div style={{ display: "flex", flexDirection: "column" as const, gap: 6 }}>
              {Array.from({ length: WEEK_POST_COUNTS[wi] }).map((_, di) => (
                <div key={di} style={{ height: 32, borderRadius: 8, background: C.paper, border: `1.5px solid ${C.border}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <Lock size={11} color={C.taupe} />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div style={{ marginTop: 16, display: "inline-flex", alignItems: "center", gap: 8, background: C.paper, border: `1.5px solid ${C.border}`, borderRadius: 24, padding: "6px 14px" }}>
        <Lock size={13} color={C.muted} />
        <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 12, fontWeight: 600, color: C.muted }}>
          Unlock with Clarity or Momentum
        </span>
      </div>
    </div>
  );
}

// Locked week 1 post cards — first post readable, rest locked showing platform + pillar.
const WEEK1_POSTS = [
  { platform: "LinkedIn", pillar: "Authority", free: true },
  { platform: "Instagram", pillar: "Connection", free: false },
  { platform: "Facebook", pillar: "Visibility", free: false },
  { platform: "LinkedIn", pillar: "Education", free: false },
  { platform: "Instagram", pillar: "Social proof", free: false },
];
function LockedWeek1Posts() {
  return (
    <div style={{ background: C.white, border: `1.5px solid ${C.border}`, borderRadius: 16, padding: 28, marginBottom: 16 }}>
      <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" as const, color: C.muted, marginBottom: 4 }}>
        Week 1: Your posts are ready
      </div>
      <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.muted, margin: "0 0 16px", lineHeight: 1.5 }}>
        5 posts written for week one. Your first post is below. Unlock to read, approve and publish all of them.
      </p>
      <div style={{ display: "flex", flexDirection: "column" as const, gap: 10 }}>
        {/* First post — readable */}
        <div style={{ borderRadius: 10, border: `1.5px solid ${C.coral}`, padding: "16px 18px", background: "#FFF8F7" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, color: C.coral }}>
              {WEEK1_POSTS[0].platform}
            </div>
            <div style={{ fontSize: 11, color: C.muted, background: C.paper, border: `1px solid ${C.border}`, borderRadius: 12, padding: "2px 8px" }}>
              {WEEK1_POSTS[0].pillar}
            </div>
            <div style={{ marginLeft: "auto", fontSize: 11, fontWeight: 600, color: C.coral }}>
              Start here
            </div>
          </div>
          <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.ink, lineHeight: 1.6, margin: 0 }}>
            Most people think marketing is about being loud. It is not. It is about being clear. This week I am sharing what clarity actually looks like in a business like yours, and what happens when you stop trying to reach everyone.
          </p>
        </div>
        {/* Remaining posts — locked, showing platform + pillar */}
        {WEEK1_POSTS.slice(1).map((post, i) => (
          <div key={i} style={{ borderRadius: 10, border: `1.5px solid ${C.border}`, padding: "14px 16px", display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ flex: 1 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, color: C.muted }}>{post.platform}</div>
                <div style={{ fontSize: 11, color: C.muted, background: C.paper, border: `1px solid ${C.border}`, borderRadius: 12, padding: "2px 8px" }}>
                  {post.pillar}
                </div>
              </div>
              <div style={{ height: 9, borderRadius: 4, background: C.paper, width: "75%", marginTop: 8 }} />
              <div style={{ height: 9, borderRadius: 4, background: C.paper, width: "55%", marginTop: 5 }} />
            </div>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 6, background: C.paper, border: `1.5px solid ${C.border}`, borderRadius: 20, padding: "4px 12px", flexShrink: 0 }}>
              <Lock size={11} color={C.muted} />
              <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 600, color: C.muted }}>Locked</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function StrategyPreview() {
  const { user } = useAuth();
  const { brandId } = useBrand();
  const { plan, loading: planLoading, refresh: refreshPlan } = usePlan();
  const { advance } = useFunnelProgress();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [phase, setPhase] = useState<Phase>("generating");
  const [strategy, setStrategy] = useState<Strategy | null>(null);
  const [sections, setSections] = useState<StrategySection[]>([]);
  const [strategyReady, setStrategyReady] = useState(false);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Local override — set to true after payment poll confirms plan activated,
  // so we don't have to wait for the context to re-render.
  const [forceUnlocked, setForceUnlocked] = useState(false);

  const isPaid = forceUnlocked || ["clarity", "momentum"].includes(plan);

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
      const updatedPlan = (data as { plan?: string } | null)?.plan ?? "clarity";
      if (["clarity", "momentum"].includes(updatedPlan)) {
        setForceUnlocked(true);
        const strat = await fetchStrategy();
        if (strat?.id) await fetchSections(strat.id);
        await refreshPlan();
        await advance("paid");
        // Signal AppLayout to skip the payment gate on the next render.
        try { sessionStorage.setItem("moxie_just_paid", "1"); } catch { /* ignore */ }
        toast.success("Your full strategy is now unlocked. Taking you there…");
        setTimeout(() => navigate("/app/strategy", { replace: true }), 2500);
      } else if (attempts >= MAX) {
        // Webhook timed out — redirect to strategy anyway, plan will sync eventually
        await refreshPlan();
        await advance("paid");
        try { sessionStorage.setItem("moxie_just_paid", "1"); } catch { /* ignore */ }
        toast.success("Payment confirmed. Opening your strategy…");
        setTimeout(() => navigate("/app/strategy", { replace: true }), 1500);
      } else {
        setTimeout(poll, 1500);
      }
    };
    poll();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Already paid on page load — fetch strategy + sections and jump straight to full view.
  useEffect(() => {
    if (planLoading) return;
    if (searchParams.get("upgraded") === "1") return; // handled by payment poll
    if (!isPaid) return;
    advance("paid");
    fetchStrategy().then((strat) => {
      if (strat?.id) fetchSections(strat.id);
      setPhase("glimpse");
    });
  }, [isPaid, planLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch only free columns from strategies.
  // Paid content columns are never selected — the DB never sends them to the browser.
  const fetchStrategy = useCallback(async (): Promise<Strategy | null> => {
    if (!user) return null;
    const q = supabase
      .from("strategies")
      .select("id,where_you_stand,positioning_statement,strategy_lane");
    const { data } = await (brandId ? q.eq("brand_id", brandId) : q.eq("user_id", user.id)).maybeSingle();
    if (data) setStrategy(data as Strategy);
    return (data as Strategy | null) ?? null;
  }, [user, brandId]);

  // Fetch strategy_sections for paid users only.
  // For unpaid users RLS blocks is_paid=true rows automatically,
  // but we never call this for unpaid users to avoid any DOM exposure.
  const fetchSections = useCallback(async (strategyId: string) => {
    const { data } = await supabase
      .from("strategy_sections")
      .select("section_key, sort_order, is_paid, content")
      .eq("strategy_id", strategyId)
      .order("sort_order");
    if (data) setSections(data as StrategySection[]);
  }, []);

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

  // ── Shared card helpers ────────────────────────────────────────────────────
  function FreeCard({ kicker, children }: { kicker: string; children: React.ReactNode }) {
    return (
      <div style={{ background: C.white, border: `1.5px solid ${C.border}`, borderRadius: 16, padding: 28, marginBottom: 16 }}>
        <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" as const, color: C.coral, marginBottom: 10 }}>
          {kicker}
        </div>
        {children}
      </div>
    );
  }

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

  // ── Glimpse phase ──────────────────────────────────────────────────────────
  const whereYouStand = normaliseToString(strategy?.where_you_stand);
  const posStatement = normaliseToString(strategy?.positioning_statement);

  // Split whereYouStand into up to 3 sentences for the finding bullets.
  // Labels cycle: What's working / The gap / The cost.
  const FINDING_LABELS = ["What is working", "The gap", "The cost"];
  const whereFindings: string[] = (() => {
    if (!whereYouStand) return [];
    const sentences = whereYouStand
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return sentences.slice(0, 3);
  })();

  // Positioning: first sentence only (one line).
  const posOneLine = posStatement
    ? posStatement.split(/(?<=[.!?])\s+/)[0]?.trim() ?? posStatement
    : "";

  if (phase === "glimpse" || phase === "paying") {
    return (
      <div style={{ minHeight: "100dvh", background: C.paper }}>
        {/* Header */}
        <div style={{ background: C.white, borderBottom: `1px solid ${C.border}`, padding: "12px 24px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <img src="/moxiemo-logo-header.png" alt="MOXIEMO" style={{ height: 32, width: "auto", objectFit: "contain" }} />
          <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: C.muted }}>
            {isPaid ? "Your full strategy" : "Your strategy is ready"}
          </span>
        </div>

        <div style={{ maxWidth: "min(1200px, 92vw)", margin: "0 auto", padding: "40px 24px" }}>
          {/* Headline */}
          <div style={{ marginBottom: 32 }}>
            <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase" as const, color: C.coral }}>
              Your Marketing Strategy
            </span>
            <h1 style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 32, fontWeight: 800, color: C.ink, margin: "8px 0 12px", lineHeight: 1.15 }}>
              {isPaid ? "Your full strategy is unlocked" : "Where you stand"}
            </h1>
            <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 15, color: C.muted, margin: 0, lineHeight: 1.6 }}>
              {isPaid
                ? "Everything MOXIEMO built for your brand. Use it to drive every content decision."
                : "MOXIEMO has built your full marketing strategy. Read your free section below, then unlock the rest."}
            </p>
          </div>

          {/* Free content — always shown to all users */}
          {whereFindings.length > 0 && (
            <FreeCard kicker="Where you stand">
              <div style={{ display: "flex", flexDirection: "column" as const, gap: 14 }}>
                {whereFindings.map((finding, i) => (
                  <div key={i} style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                    <div style={{ flexShrink: 0, marginTop: 2, width: 20, height: 20, borderRadius: "50%", background: i === 0 ? "#E8F5E9" : i === 1 ? "#FFF3E0" : "#FDECEA", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <span style={{ fontSize: 10, fontWeight: 700, color: i === 0 ? "#388E3C" : i === 1 ? "#E65100" : "#C62828" }}>
                        {i === 0 ? "+" : i === 1 ? "!" : "x"}
                      </span>
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 10, fontWeight: 700, letterSpacing: "0.07em", textTransform: "uppercase" as const, color: C.muted, marginBottom: 3 }}>
                        {FINDING_LABELS[i]}
                      </div>
                      <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 15, color: C.ink, lineHeight: 1.6, margin: 0 }}>
                        {finding}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </FreeCard>
          )}

          {posOneLine && (
            <FreeCard kicker="Your positioning">
              <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 16, color: C.ink, lineHeight: 1.5, margin: 0, fontWeight: 500 }}>
                {posOneLine}
              </p>
            </FreeCard>
          )}

          {/* Paid: render sections from DB */}
          {isPaid ? (
            <>
              {sections
                .filter((s) => s.is_paid)
                .map((s) => {
                  const label = SECTION_LABELS[s.section_key] ?? s.section_key;
                  // Flatten content — handles strings, arrays, and nested objects.
                  function flattenValue(v: unknown): string {
                    if (!v) return "";
                    if (typeof v === "string") return v;
                    if (Array.isArray(v)) return v.map((item) => flattenValue(item)).filter(Boolean).join("\n");
                    if (typeof v === "object") {
                      return Object.entries(v as Record<string, unknown>)
                        .map(([k, val]) => {
                          const flat = flattenValue(val);
                          return flat ? `${k}: ${flat}` : "";
                        })
                        .filter(Boolean)
                        .join("\n");
                    }
                    return String(v);
                  }
                  const contentStr = Object.entries(s.content)
                    .map(([k, v]) => { const flat = flattenValue(v); return flat ? `${k}: ${flat}` : ""; })
                    .filter(Boolean)
                    .join("\n\n");
                  if (!contentStr) return null;
                  return <StratCard key={s.section_key} label={label} value={contentStr} />;
                })}
              <div style={{ marginTop: 32, textAlign: "center" as const }}>
                <button
                  onClick={() => navigate("/app/strategy")}
                  style={{ background: C.coral, color: "#fff", border: "none", borderRadius: 12, padding: "14px 40px", fontFamily: "'DM Sans Variable',sans-serif", fontWeight: 700, fontSize: 15, cursor: "pointer" }}
                >
                  Go to Dashboard
                </button>
              </div>
            </>
          ) : (
            <>
              {/* Unpaid: hardcoded locked cards — NO paid content in the DOM at all */}
              {LOCKED_SECTIONS.map((sec) => (
                <div
                  key={sec.key}
                  style={{ background: C.white, border: `1.5px solid ${C.border}`, borderRadius: 16, padding: 28, marginBottom: 16, position: "relative" as const }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                    <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" as const, color: C.muted }}>
                      {sec.label}
                    </div>
                    <div style={{ fontSize: 11, fontWeight: 600, color: C.muted, background: C.paper, border: `1px solid ${C.border}`, borderRadius: 12, padding: "2px 10px" }}>
                      {sec.count}
                    </div>
                  </div>
                  <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 15, color: C.muted, lineHeight: 1.65, margin: "0 0 16px" }}>
                    {sec.teaser}
                  </p>
                  <div style={{ display: "inline-flex", alignItems: "center", gap: 8, background: C.paper, border: `1.5px solid ${C.border}`, borderRadius: 24, padding: "6px 14px" }}>
                    <Lock size={13} color={C.muted} />
                    <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 12, fontWeight: 600, color: C.muted }}>
                      Unlock with Clarity or Momentum
                    </span>
                  </div>
                </div>
              ))}

              {/* First 30 days — actual locked month grid with week names visible */}
              <LockedMonthGrid />

              {/* Week 1 — locked post cards showing posts exist */}
              <LockedWeek1Posts />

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
                    Your founding price locks at checkout and stays for life.
                  </p>
                </div>
                <PlanPicker defaultSelected="momentum" cancelUrl={`${window.location.origin}/strategy/preview`} />
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  return null;
}

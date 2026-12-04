import { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useBrand } from "@/hooks/useBrand";
import { usePlan } from "@/hooks/usePlan";
import { useAppProgress } from "@/hooks/useAppProgress";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Download, Lock, Loader2 } from "lucide-react";
import { StrategyEditorProvider } from "@/hooks/useStrategyEditor";
import { CompetitiveAndMessagingSections } from "@/components/strategy/CompetitiveAndMessagingSections";
import { ChannelsTab } from "@/components/strategy/tabs/ChannelsTab";
import { ActionPlanTab } from "@/components/strategy/tabs/ActionPlanTab";
import { ContentTab } from "@/components/strategy/tabs/ContentTab";
import { MetricsTab } from "@/components/strategy/tabs/MetricsTab";
import { VoiceTab } from "@/components/strategy/tabs/VoiceTab";
import { StrategyStrengthCard } from "@/components/strategy/StrategyStrengthCard";
import { RefineProvider } from "@/components/strategy/RefineContext";

const C = {
  coral: "#FF6B5C", navy: "#14243D", paper: "#F7F5F1",
  white: "#FFFFFF", ink: "#15171C", muted: "#6B6B6B",
  border: "#E8E4DD", taupe: "#D8CEBD",
};

const btnPrimary: React.CSSProperties = {
  background: C.coral, color: "#fff", border: "none", borderRadius: 10,
  padding: "12px 24px", fontFamily: "'DM Sans Variable',sans-serif",
  fontWeight: 700, fontSize: 14, cursor: "pointer",
};
const btnSm: React.CSSProperties = {
  height: 32, padding: "0 14px", borderRadius: 8,
  border: `1.5px solid ${C.border}`, background: C.white,
  fontFamily: "'DM Sans Variable',sans-serif", fontSize: 12, fontWeight: 600,
  cursor: "pointer", display: "flex", alignItems: "center", gap: 4,
};

type RailSection = "positioning" | "messaging" | "voice" | "channels" | "content" | "plan" | "metrics";

const RAIL_ITEMS: { key: RailSection; label: string; paidOnly: boolean }[] = [
  { key: "positioning", label: "Positioning", paidOnly: false },
  { key: "messaging",   label: "Messaging",   paidOnly: true },
  { key: "voice",       label: "Voice",        paidOnly: true },
  { key: "channels",    label: "Channels",     paidOnly: true },
  { key: "content",     label: "Content plan", paidOnly: true },
  { key: "plan",        label: "Action plan",  paidOnly: true },
  { key: "metrics",     label: "Metrics",      paidOnly: true },
];

function SkeletonCard() {
  return (
    <div style={{
      background: C.border, borderRadius: 12, height: 80,
      marginBottom: 16, opacity: 0.5, animation: "pulse 1.5s ease-in-out infinite",
    }} />
  );
}

function PaywallSection({ onUpgrade, upgrading }: { onUpgrade: () => void; upgrading: boolean }) {
  return (
    <div style={{
      background: C.white, border: `1.5px solid ${C.border}`, borderRadius: 16,
      padding: 48, textAlign: "center",
    }}>
      <div style={{
        width: 48, height: 48, borderRadius: "50%", background: C.navy,
        display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px",
      }}>
        <Lock size={20} color="#fff" />
      </div>
      <p style={{ fontFamily: "'DM Sans Variable',sans-serif", fontWeight: 700, fontSize: 18, color: C.ink, margin: "0 0 8px" }}>
        Unlock your full strategy
      </p>
      <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.muted, margin: "0 0 24px", maxWidth: 320, marginLeft: "auto", marginRight: "auto" }}>
        Upgrade to see your complete brand strategy, voice, channels, and 90-day action plan.
      </p>
      <button
        onClick={onUpgrade}
        disabled={upgrading}
        style={{ ...btnPrimary, display: "inline-flex", alignItems: "center", gap: 8, opacity: upgrading ? 0.7 : 1 }}
      >
        {upgrading && <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} />}
        Unlock full strategy
      </button>
    </div>
  );
}

function PositioningSection({ strategy }: { strategy: any }) {
  const positioning = strategy?.positioning_statement || strategy?.ideal_client
    ? null : null;

  function InfoCard({ label, value }: { label: string; value: string }) {
    if (!value) return null;
    return (
      <div style={{ background: C.white, border: `1.5px solid ${C.border}`, borderRadius: 16, padding: 24, marginBottom: 16 }}>
        <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: C.muted, marginBottom: 10 }}>
          {label}
        </div>
        <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 15, color: C.ink, lineHeight: 1.65, margin: 0 }}>
          {value}
        </p>
      </div>
    );
  }

  const ef = (strategy?.enhanced_foundation || {}) as any;
  const breakdown = ef.positioningBreakdown || {};

  return (
    <div>
      <InfoCard label="Positioning statement" value={strategy?.positioning_statement || ""} />
      <InfoCard label="Who buys from you" value={strategy?.target_audience || strategy?.ideal_client || ""} />
      <InfoCard label="The pain you solve" value={strategy?.pain_point || breakdown.painPoint || ""} />
      <InfoCard label="The transformation you deliver" value={strategy?.transformation || breakdown.transformation || ""} />
      {(breakdown.uniqueApproach) && <InfoCard label="Solution" value={breakdown.uniqueApproach} />}
      {(breakdown.outcome) && <InfoCard label="Result" value={breakdown.outcome} />}
      {(breakdown.method) && <InfoCard label="Method" value={breakdown.method} />}
      {(strategy?.where_you_stand) && <InfoCard label="Where you stand today" value={strategy.where_you_stand} />}
      {(strategy?.success_definition) && <InfoCard label="Success looks like" value={strategy.success_definition} />}
      {(strategy?.business_goal) && <InfoCard label="Business goal" value={strategy.business_goal} />}
    </div>
  );
}

export default function Strategy() {
  const { user } = useAuth();
  const { brandId } = useBrand();
  const { plan, refresh: refreshPlan } = usePlan();
  const { discoveryComplete, loading: progressLoading } = useAppProgress();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [strategy, setStrategy] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [activeSection, setActiveSection] = useState<RailSection>("positioning");
  const [exporting, setExporting] = useState(false);
  const [upgrading, setUpgrading] = useState(false);
  const [strengthDismissed, setStrengthDismissed] = useState(false);
  const [synthesizing, setSynthesizing] = useState(false);
  const [synthesisTimedOut, setSynthesisTimedOut] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isLocked = false;

  useEffect(() => {
    if (!progressLoading && !discoveryComplete) {
      navigate("/app/discovery", { replace: true });
    }
  }, [progressLoading, discoveryComplete, navigate]);

  const fetchStrategy = useCallback(async () => {
    if (!user) return;
    const q = supabase.from("strategies").select(
      "id,user_id,updated_at,positioning_statement,target_audience,ideal_client,pain_point,transformation,brand_voice,tone_guidelines,avoid_phrases,primary_channel,posting_frequency,success_definition,business_goal,time_capacity,voice_attributes,content_pillars,anti_positioning,strategy_lane,where_you_stand,strength_score,weak_areas,strong_areas,enhanced_foundation,task_completion"
    );
    const { data, error } = await (brandId ? q.eq("brand_id", brandId) : q.eq("user_id", user.id)).maybeSingle();
    if (!error) setStrategy(data ?? null);
  }, [user, brandId]);

  // After Stripe checkout success: refresh plan → re-fetch strategy → stay on strategy page.
  useEffect(() => {
    if (searchParams.get("upgraded") === "1") {
      setSearchParams({}, { replace: true });
      refreshPlan().then(() => {
        try { sessionStorage.setItem("moxie_just_paid", "1"); } catch { /* ignore */ }
        toast.success("Payment confirmed — your full strategy is now unlocked.");
        fetchStrategy();
        setTimeout(() => navigate("/app/strategy", { replace: true }), 1800);
      });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const retrySynthesis = useCallback(async () => {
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

      setSynthesizing(true);
      toast.success("Rebuilding your strategy — stay on this page.");

      (async () => {
        try {
          const res = await fetch(`${supabaseUrl}/functions/v1/synthesize-strategy`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Accept": "text/event-stream",
              "Authorization": `Bearer ${authToken}`,
              "apikey": supabaseKey,
            },
            body: JSON.stringify({ transcript, sessionId: sess.id }),
          });
          if (!res.ok || !res.body) throw new Error(`${res.status}`);
          const reader = res.body.getReader();
          const dec = new TextDecoder();
          let buf = "";
          let done = false;
          while (!done) {
            const { done: d, value } = await reader.read();
            if (d) break;
            buf += dec.decode(value, { stream: true });
            const lines = buf.split("\n");
            buf = lines.pop() ?? "";
            for (const line of lines) {
              if (!line.startsWith("data: ")) continue;
              let evt: any;
              try { evt = JSON.parse(line.slice(6).trim()); } catch { continue; }
              if (evt.type === "complete") { done = true; break; }
              if (evt.type === "error") throw new Error(evt.message || "error");
            }
          }
          reader.cancel().catch(() => {});
          setSynthesizing(false);
          await fetchStrategy();
        } catch {
          setSynthesizing(false);
          setSynthesisTimedOut(true);
        }
      })();
    } catch {
      toast.error("Could not start retry. Try refreshing.");
    } finally {
      setRetrying(false);
    }
  }, [retrying, user, brandId, fetchStrategy]);

  const handleUpgrade = async () => {
    setUpgrading(true);
    try {
      const { data, error } = await supabase.functions.invoke("stripe-checkout", {
        body: { plan: "clarity" },
      });
      if (error || data?.error) { toast.error(data?.error ?? "Could not start checkout"); return; }
      if (data?.url) window.location.href = data.url;
    } finally {
      setUpgrading(false);
    }
  };

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const stopPoll = () => {
      if (pollRef.current) { clearTimeout(pollRef.current); pollRef.current = null; }
    };

    (async () => {
      setLoading(true);
      await fetchStrategy();
      if (cancelled) return;
      setLoading(false);

      const sessQ = supabase.from("discovery_sessions").select("synthesis_status,updated_at,messages");
      const { data: sess } = await (brandId ? sessQ.eq("brand_id", brandId) : sessQ.eq("user_id", user.id))
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const status = sess?.synthesis_status;
      const sessionHasMessages = Array.isArray(sess?.messages) && (sess.messages as unknown[]).some((m: any) => m?.role === "user");

      const checkQ = supabase.from("strategies").select("id");
      const { data: existingStrategy } = await (brandId
        ? checkQ.eq("brand_id", brandId)
        : checkQ.eq("user_id", user.id)
      ).maybeSingle();

      if (existingStrategy || !sess || !sessionHasMessages) return;

      if (status === "failed" || status === null || status === undefined) {
        if (!cancelled) { setSynthesizing(true); retrySynthesis(); }
        return;
      }

      const updatedAt = sess?.updated_at ? new Date(sess.updated_at).getTime() : null;
      const isStuck = (status === "in_progress" || status === "pending")
        && updatedAt != null && (Date.now() - updatedAt > 480_000);

      if (isStuck) {
        if (!cancelled) retrySynthesis();
      } else if (status === "pending" || status === "in_progress") {
        if (!cancelled) setSynthesizing(true);

        const POLL_INTERVAL = 10_000;
        const MAX_ELAPSED = 600_000;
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
            const s2Stuck = (s2status === "in_progress") && s2Updated != null && (Date.now() - s2Updated > 480_000);

            if (s2status === "completed" || s2status === "failed" || !s2status) {
              if (!cancelled) { setSynthesizing(false); await fetchStrategy(); }
            } else if (s2Stuck || Date.now() - startedAt >= MAX_ELAPSED) {
              if (!cancelled) { setSynthesizing(false); setSynthesisTimedOut(true); }
            } else {
              schedulePoll();
            }
          }, POLL_INTERVAL);
        };

        schedulePoll();
      }
    })();

    return () => {
      cancelled = true;
      stopPoll();
    };
  }, [user, brandId, fetchStrategy]); // eslint-disable-line react-hooks/exhaustive-deps

  const buildPdfData = (s: any) => {
    const ef = s?.enhanced_foundation || {};
    const vg = ef.voiceGuidelines || {};
    const arch = ef.brandArchetype || {};
    const cp = ef.competitivePositioning || {};
    const sm = ef.successMetrics || {};
    const ap = ef.actionPlan || {};
    const cs = ef.channelStrategy || {};
    const qt = ef.quarterlyThemes || [];
    const cal = ef.contentCalendar || [];
    const mv = ef.messagingVariations || {};

    // weeks from actionPlan (week1..week4 objects)
    const weeks = [1, 2, 3, 4].map((n) => {
      const w = ap[`week${n}`] || {};
      return { week: `WEEK ${n}`, label: w.title, theme: w.title, tasks: w.tasks || [] };
    }).filter((w) => w.theme);

    // channels
    const mapChannel = (c: any) => !c ? null : ({
      name: c.platform || c.name,
      fullName: c.platform,
      freq: c.contentStrategy?.frequency,
      tone: c.contentStrategy?.tone,
      rationale: c.rationale,
      contentTypes: c.contentStrategy?.types,
      schedule: (c.postingSchedule || []).map((p: any) => ({ day: p.day, time: p.time, type: p.type, example: p.example })),
      metrics: c.successMetrics,
      hrs: c.timeAllocation?.total,
      timeBreakdown: c.timeAllocation?.breakdown || {},
    });

    return {
      meta: {
        preparedFor: s?.full_name || s?.business_name || user?.email?.split("@")[0] || "Founder",
        date: new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
      },
      positioning: {
        statement: s?.positioning_statement,
        breakdown: {
          who: ef.positioningBreakdown?.idealClient || s?.ideal_client,
          problem: ef.positioningBreakdown?.painPoint || s?.pain_point,
          solution: ef.positioningBreakdown?.uniqueApproach,
          result: ef.positioningBreakdown?.outcome || s?.transformation,
          method: ef.positioningBreakdown?.method,
          transformation: ef.positioningBreakdown?.transformation || s?.transformation,
        },
      },
      archetype: {
        primary: arch.name || arch.primary,
        secondary: arch.secondary,
        description: arch.description,
        whyThisFits: arch.whyThisFits || [],
        howToApply: arch.howToApply || [],
        brandInspiration: arch.brandInspiration || [],
        values: arch.coreValues || [],
        contentApproach: arch.contentApproach,
      },
      coreValues: ef.coreValues || [],
      voice: {
        attributes: Array.isArray(vg.attributes)
          ? vg.attributes.map((a: any) => (typeof a === "string" ? a : a?.trait || a?.name || ""))
          : (s?.voice_attributes || []),
        attributesRich: Array.isArray(vg.attributes)
          ? vg.attributes.filter((a: any) => typeof a === "object")
          : [],
        sentenceStructure: Array.isArray(vg.sentenceStructure?.rules)
          ? vg.sentenceStructure.rules
          : typeof vg.sentenceStructure === "string"
          ? [vg.sentenceStructure]
          : [],
        fullExample: vg.sentenceStructure?.example || "",
        wordsToUse: Array.isArray(vg.vocabulary?.use) ? vg.vocabulary.use : [],
        wordsToAvoid: Array.isArray(vg.vocabulary?.avoid) ? vg.vocabulary.avoid : (s?.avoid_phrases || []),
        toneByPlatform: vg.toneByPlatform || {},
        voiceExamples: vg.voiceExamples || {},
        neverSoundLikeRich: vg.neverSoundLike || [],
      },
      contentStrategy: {
        pillars: s?.content_pillars || [],
        quarters: qt.map((q: any) => ({
          label: q.quarter,
          theme: q.theme,
          arc: q.overview,
          rationale: q.strategicRationale,
          contentTopics: q.contentTopics || [],
          metric: q.successMetric,
          cta: q.cta,
          businessGoal: q.businessGoal,
        })),
      },
      calendar: cal.map((e: any) => ({
        date: e.date,
        dayName: e.day,
        channel: e.channel || e.platform,
        type: e.contentType,
        title: e.topic,
      })),
      channels: {
        primary: mapChannel(cs.primary),
        secondary: mapChannel(cs.secondary),
        tertiary: mapChannel(cs.tertiary),
      },
      metrics: {
        businessGoals: Array.isArray(sm.businessGoalMetrics) && sm.businessGoalMetrics.length > 0
          ? sm.businessGoalMetrics
          : [
              sm.businessGoals?.revenueGrowth && { label: "Revenue Growth", value: sm.businessGoals.revenueGrowth },
              sm.businessGoals?.scalingPlan && { label: "Scaling Plan", value: sm.businessGoals.scalingPlan },
            ].filter(Boolean),
        leadSources: sm.primary?.leadSources || [],
        qualification: sm.primary?.qualification || {},
        contentPerformance: sm.contentPerformance || {},
        brandHealth: {
          archetypeAlignment: sm.brandHealth?.archetypeAlignment ?? 0,
          voiceConsistency: sm.brandHealth?.voiceConsistency ?? sm.brandHealth?.voiceConsistencyScore ?? 0,
          notes: sm.brandHealth?.notes,
        },
      },
      competitive: {
        headline: cp.yourPosition,
        landscape: cp.marketGap,
        differentiators: cp.differentiators || [],
        competitiveAdvantages: cp.competitiveAdvantages || [],
        doNotCompeteOn: cp.doNotCompeteOn || [],
        antiClient: s?.anti_positioning,
        whyYouWin: cp.whyYouWin,
      },
      messagingFormats: {
        oneLiner: mv.oneliner || mv.oneLiner,
        short: mv.short,
        elevator: mv.elevator,
      },
      actionPlan: {
        weeks,
        ongoingRoutine: ap.ongoingRoutine || {},
      },
    };
  };

  const handleDownload = async () => {
    if (!strategy) return;
    setExporting(true);
    try {
      const { downloadStrategyPdf } = await import("@/lib/strategyPdf");
      await downloadStrategyPdf(buildPdfData(strategy), "MOXIEMO-Strategy.pdf");
    } catch {
      toast.error("PDF export failed");
    } finally {
      setExporting(false);
    }
  };

  if (loading) {
    return (
      <div style={{ background: C.paper, minHeight: "100vh", padding: "40px 48px" }}>
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  if (!strategy) {
    if (synthesizing) {
      return (
        <div style={{ background: C.paper, minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, padding: "40px 24px" }}>
          <Loader2 size={32} style={{ color: C.coral, animation: "spin 1s linear infinite" }} />
          <p style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 20, fontWeight: 700, color: C.ink, margin: 0 }}>
            Building your strategy…
          </p>
          <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.muted, margin: 0, textAlign: "center", maxWidth: 400 }}>
            MOXIEMO is writing your full strategy. This takes 1–2 minutes. Stay on the page — it will update automatically when done.
          </p>
        </div>
      );
    }
    if (synthesisTimedOut) {
      return (
        <div style={{ background: C.paper, minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, padding: "40px 24px" }}>
          <div style={{ width: 48, height: 48, borderRadius: "50%", background: "#FEF2F0", border: `1.5px solid ${C.coral}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <span style={{ fontSize: 20 }}>⚠️</span>
          </div>
          <p style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 20, fontWeight: 700, color: C.ink, margin: 0 }}>
            Strategy is taking longer than expected
          </p>
          <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.muted, margin: 0, textAlign: "center", maxWidth: 400 }}>
            MOXIEMO hit a timeout. This happens occasionally on detailed conversations. One tap retries — usually works immediately.
          </p>
          <div style={{ display: "flex", gap: 12, marginTop: 8, flexWrap: "wrap", justifyContent: "center" }}>
            <button onClick={retrySynthesis} disabled={retrying} style={{ ...btnPrimary, opacity: retrying ? 0.7 : 1, display: "flex", alignItems: "center", gap: 8 }}>
              {retrying && <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} />}
              {retrying ? "Restarting…" : "Retry now"}
            </button>
            <button onClick={() => navigate("/app/discovery")} style={{ ...btnPrimary, background: "transparent", color: C.ink, border: `1.5px solid ${C.border}` }}>
              Back to Discovery
            </button>
          </div>
        </div>
      );
    }
    return (
      <div style={{ background: C.paper, minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "40px 24px" }}>
        <p style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 18, color: C.ink, marginBottom: 24 }}>
          No strategy yet. Complete Discovery to build yours.
        </p>
        <button onClick={() => navigate("/app/discovery")} style={btnPrimary}>
          Begin Discovery
        </button>
      </div>
    );
  }

  const updatedAt = strategy.updated_at
    ? new Date(strategy.updated_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
    : null;

  const visibleRail = isLocked
    ? RAIL_ITEMS.filter((i) => !i.paidOnly)
    : RAIL_ITEMS;

  const handleRefineApply = async ({ patch }: { refineKey: string; newValue: string; patch: Record<string, any> }) => {
    await supabase.from("strategies").update(patch as never).eq("id", strategy.id);
    await fetchStrategy();
  };

  return (
    <StrategyEditorProvider initial={strategy} userId={user!.id}>
    <RefineProvider apply={handleRefineApply} defaultContext={strategy}>
      <div style={{ background: C.paper, minHeight: "100vh", padding: "40px 48px" }}>
        {/* Top bar */}
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 32 }}>
          <div>
            <h1 style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 28, fontWeight: 700, color: C.ink, marginBottom: 4 }}>
              Your Marketing Strategy
            </h1>
            {updatedAt && (
              <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.muted, margin: 0 }}>
                Updated {updatedAt}
              </p>
            )}
          </div>
          <button onClick={handleDownload} disabled={exporting} style={{ ...btnSm, opacity: exporting ? 0.6 : 1 }}>
            <Download size={13} /> {exporting ? "Exporting…" : "Download PDF"}
          </button>
        </div>

        {/* Strategy Strength Card */}
        {!strengthDismissed && strategy?.strength_score != null && (
          <StrategyStrengthCard
            score={strategy.strength_score}
            strongAreas={Array.isArray(strategy.strong_areas) ? strategy.strong_areas : []}
            weakAreas={Array.isArray(strategy.weak_areas) ? strategy.weak_areas : []}
            onRefine={(area) => {
              setActiveSection("positioning");
            }}
            onDismiss={() => setStrengthDismissed(true)}
          />
        )}

        {/* Layout: left rail + right content */}
        <div style={{ display: "flex", gap: 32, alignItems: "flex-start" }}>
          {/* Left rail */}
          <div style={{ width: 200, flexShrink: 0, position: "sticky", top: 32 }}>
            {RAIL_ITEMS.map((item) => {
              const locked = isLocked && item.paidOnly;
              return (
                <button
                  key={item.key}
                  onClick={() => !locked && setActiveSection(item.key)}
                  style={{
                    display: "flex", alignItems: "center", justifyContent: "space-between",
                    width: "100%", textAlign: "left", padding: "10px 14px", marginBottom: 4,
                    borderRadius: 10, border: "none",
                    background: activeSection === item.key ? C.white : "transparent",
                    fontFamily: "'DM Sans Variable',sans-serif", fontSize: 13,
                    fontWeight: activeSection === item.key ? 700 : 500,
                    color: locked ? C.taupe : activeSection === item.key ? C.navy : C.muted,
                    cursor: locked ? "default" : "pointer",
                    boxShadow: activeSection === item.key ? `0 0 0 1.5px ${C.border}` : "none",
                  }}
                >
                  {item.label}
                  {locked && <Lock size={11} style={{ opacity: 0.4 }} />}
                </button>
              );
            })}
          </div>

          {/* Right content */}
          <div style={{ flex: 1, maxWidth: 760 }}>
            {activeSection === "positioning" && (
              <PositioningSection strategy={strategy} />
            )}

            {activeSection === "messaging" && (
              isLocked
                ? <PaywallSection onUpgrade={handleUpgrade} upgrading={upgrading} />
                : <CompetitiveAndMessagingSections />
            )}

            {activeSection === "voice" && (
              isLocked
                ? <PaywallSection onUpgrade={handleUpgrade} upgrading={upgrading} />
                : <VoiceTab />
            )}

            {activeSection === "channels" && (
              isLocked
                ? <PaywallSection onUpgrade={handleUpgrade} upgrading={upgrading} />
                : <ChannelsTab />
            )}

            {activeSection === "content" && (
              isLocked
                ? <PaywallSection onUpgrade={handleUpgrade} upgrading={upgrading} />
                : <ContentTab />
            )}

            {activeSection === "plan" && (
              isLocked
                ? <PaywallSection onUpgrade={handleUpgrade} upgrading={upgrading} />
                : <ActionPlanTab />
            )}

            {activeSection === "metrics" && (
              isLocked
                ? <PaywallSection onUpgrade={handleUpgrade} upgrading={upgrading} />
                : <MetricsTab />
            )}
          </div>
        </div>
      </div>
    </RefineProvider>
    </StrategyEditorProvider>
  );
}

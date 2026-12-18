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
import { VoiceTab } from "@/components/strategy/tabs/VoiceTab";
import { GrowTab } from "@/components/strategy/tabs/GrowTab";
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

type PRDGroup = "where-you-stand" | "who-you-are" | "how-you-sound" | "how-you-grow";

const GROUPS: { key: PRDGroup; label: string; paidOnly: boolean }[] = [
  { key: "where-you-stand", label: "Where you stand", paidOnly: false },
  { key: "who-you-are",     label: "Who you are",     paidOnly: true },
  { key: "how-you-sound",   label: "How you sound",   paidOnly: true },
  { key: "how-you-grow",    label: "How you grow",    paidOnly: true },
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
  const { plan, subscriptionStatus, refresh: refreshPlan } = usePlan();
  const { discoveryComplete, loading: progressLoading, verified: progressVerified } = useAppProgress();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [strategy, setStrategy] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [upgrading, setUpgrading] = useState(false);
  const [strengthDismissed, setStrengthDismissed] = useState(false);
  const [synthesizing, setSynthesizing] = useState(false);
  const [synthesisTimedOut, setSynthesisTimedOut] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // After payment: treat as unlocked immediately (before usePlan async refetch catches up)
  // and land on "how-you-grow" so the 30-day plan is the first thing the user sees.
  const [justPaidUnlocked] = useState(() => {
    try {
      const v = sessionStorage.getItem("moxie_strategy_new_unlock");
      if (v) { sessionStorage.removeItem("moxie_strategy_new_unlock"); return true; }
    } catch { /* ignore */ }
    return false;
  });

  const VALID_TABS: PRDGroup[] = ["where-you-stand", "who-you-are", "how-you-sound", "how-you-grow"];
  const tabParam = searchParams.get("tab") as PRDGroup | null;
  const [activeSection, setActiveSection] = useState<PRDGroup>(
    justPaidUnlocked ? "how-you-grow"
    : tabParam && VALID_TABS.includes(tabParam) ? tabParam
    : "where-you-stand"
  );

  const isLocked = !justPaidUnlocked && subscriptionStatus !== "active";

  useEffect(() => {
    // Only redirect after DB verify completes — not on stale cache.
    if (progressVerified && !discoveryComplete) {
      navigate("/app/discovery", { replace: true });
    }
  }, [progressVerified, discoveryComplete, navigate]);

  const fetchStrategy = useCallback(async () => {
    if (!user) return;
    const q = supabase.from("strategies").select(
      "id,user_id,updated_at,positioning_statement,target_audience,ideal_client,pain_point,transformation,brand_voice,tone_guidelines,avoid_phrases,primary_channel,posting_frequency,success_definition,business_goal,time_capacity,voice_attributes,content_pillars,anti_positioning,strategy_lane,where_you_stand,strength_score,weak_areas,strong_areas,enhanced_foundation,task_completion"
    );
    const { data, error } = await (brandId ? q.eq("brand_id", brandId) : q.eq("user_id", user.id)).maybeSingle();
    if (!error) setStrategy(data ?? null);
  }, [user, brandId]);

  // After Stripe checkout success: clean up the ?upgraded=1 param and refresh data.
  useEffect(() => {
    if (searchParams.get("upgraded") === "1") {
      setSearchParams({}, { replace: true });
      refreshPlan().then(() => {
        try { sessionStorage.setItem("moxie_just_paid", "1"); } catch { /* ignore */ }
        toast.success("Payment confirmed — your full strategy is now unlocked.");
        fetchStrategy();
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
        body: { plan: "clarity", cancel_url: `${window.location.origin}/app/strategy` },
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
    const dist = ef.distribution || {};

    // weeks from actionPlan (week1..week4 objects)
    const weeks = [1, 2, 3, 4].map((n) => {
      const w = ap[`week${n}`] || {};
      return { week: `WEEK ${n}`, label: w.title, theme: w.title, tasks: w.tasks || [] };
    }).filter((w) => w.theme);

    // ── Fallback weeks derived from base strategy when execution plan not yet generated ──
    const fallbackWeeks = weeks.length > 0 ? weeks : (() => {
      const primary = s?.primary_channel || (dist.recommendedChannels?.[0]?.name) || "your primary channel";
      const pillars = (s?.content_pillars || []).map((p: any) => typeof p === "string" ? p : p?.name).filter(Boolean);
      return [
        { week: "WEEK 1", theme: "Foundation & Visibility", tasks: [
          { task: `Optimise your ${primary} profile with updated positioning statement`, estimatedTime: "2 hrs" },
          { task: "Write and schedule your first 3 posts using your top content pillar", estimatedTime: "3 hrs" },
          { task: "Send a re-engagement message to your top 10 past clients", estimatedTime: "1 hr" },
          { task: "Set up a simple referral ask template for warm contacts", estimatedTime: "1 hr" },
        ]},
        { week: "WEEK 2", theme: "Build Momentum", tasks: [
          { task: "Publish 3 posts focused on client outcomes and proof", estimatedTime: "2 hrs" },
          { task: "Start daily 30-min engagement on comments and DMs", estimatedTime: "3.5 hrs" },
          { task: `Reach out to 5 target decision-makers on ${primary}`, estimatedTime: "1.5 hrs" },
          { task: "Draft your monthly email newsletter and send to list", estimatedTime: "2 hrs" },
        ]},
        { week: "WEEK 3", theme: "Activate Outreach", tasks: [
          { task: `Publish ${pillars[1] || "educational"} content — behind-the-scenes or case study`, estimatedTime: "2 hrs" },
          { task: "Follow up on Week 1–2 DM conversations", estimatedTime: "1 hr" },
          { task: "Collect one testimonial or client win and post it", estimatedTime: "1.5 hrs" },
          { task: "Research and pitch 3 podcast or collaboration opportunities", estimatedTime: "2 hrs" },
        ]},
        { week: "WEEK 4", theme: "Review & Optimise", tasks: [
          { task: "Review Week 1–3 engagement metrics and note top-performing content", estimatedTime: "1 hr" },
          { task: "Adjust messaging based on what resonated most", estimatedTime: "1 hr" },
          { task: "Plan next month content calendar using winning formats", estimatedTime: "1.5 hrs" },
          { task: "Re-activate referral outreach with updated client win", estimatedTime: "1 hr" },
        ]},
      ];
    })();

    const fallbackOngoingRoutine = Object.keys(ap.ongoingRoutine || {}).length > 0 ? ap.ongoingRoutine : {
      daily: [
        { task: "Proactive engagement (comments, reactions)", time: "30 min" },
        { task: "DM nurturing & outreach", time: "30 min" },
      ],
      weekly: [
        { task: `Batch-create posts for ${s?.primary_channel || "primary channel"}`, time: "3 hrs" },
        { task: "Write & send newsletter or email update", time: "1.5 hrs" },
        { task: "Review success metrics and adjust", time: "30 min" },
      ],
      monthly: [
        { task: "Content performance review", time: "2 hrs" },
        { task: "Referral outreach to past clients", time: "1 hr" },
      ],
    };

    // channels — use generated channelStrategy or fall back to distribution.recommendedChannels
    const mapChannel = (c: any) => !c ? null : ({
      name: c.platform || c.name,
      fullName: c.platform || c.name,
      freq: c.contentStrategy?.frequency,
      tone: c.contentStrategy?.tone,
      rationale: Array.isArray(c.rationale) ? c.rationale : c.why ? [c.why] : [],
      contentTypes: c.contentStrategy?.types,
      schedule: (c.postingSchedule || []).map((p: any) => ({ day: p.day, time: p.time, type: p.type, example: p.example })),
      metrics: c.successMetrics,
      hrs: c.timeAllocation?.total,
      timeBreakdown: c.timeAllocation?.breakdown || {},
    });

    // Fallback channels from distribution.recommendedChannels
    const recChannels: any[] = Array.isArray(dist.recommendedChannels) ? dist.recommendedChannels : [];
    const fallbackChannels = {
      primary: cs.primary ? mapChannel(cs.primary) : recChannels[0] ? mapChannel({ platform: recChannels[0].name, rationale: [recChannels[0].why], contentStrategy: { frequency: s?.posting_frequency } }) : null,
      secondary: cs.secondary ? mapChannel(cs.secondary) : recChannels[1] ? mapChannel({ platform: recChannels[1].name, rationale: [recChannels[1].why] }) : null,
      tertiary: cs.tertiary ? mapChannel(cs.tertiary) : recChannels[2] ? mapChannel({ platform: recChannels[2].name, rationale: [recChannels[2].why] }) : null,
    };

    // Fallback metrics from base strategy fields
    const fallbackMetrics = {
      primaryGoal: sm.primary?.name || sm.primary?.target
        ? { name: sm.primary?.name, target: sm.primary?.target }
        : s?.success_definition
        ? { name: s.success_definition }
        : null,
      businessGoals: Array.isArray(sm.businessGoalMetrics) && sm.businessGoalMetrics.length > 0
        ? sm.businessGoalMetrics
        : sm.businessGoals?.revenueGrowth
        ? [
            { label: "Revenue Goal", value: sm.businessGoals.revenueGrowth },
            { label: "Scaling Plan", value: sm.businessGoals.scalingPlan || "" },
          ].filter((g) => g.value)
        : s?.business_goal
        ? [{ label: "Business Goal", value: s.business_goal }]
        : [],
      leadSources: sm.primary?.leadSources || recChannels.map((c: any, i: number) => ({
        source: c.name,
        percentage: i === 0 ? 50 : i === 1 ? 30 : 20,
        perWeek: i === 0 ? "2–3 leads" : "1–2 leads",
      })).slice(0, 3),
      qualification: sm.primary?.qualification || {},
      contentPerformance: sm.contentPerformance || {},
      brandHealth: {
        archetypeAlignment: sm.brandHealth?.archetypeAlignment ?? 0,
        voiceConsistency: sm.brandHealth?.voiceConsistency ?? sm.brandHealth?.voiceConsistencyScore ?? 0,
        notes: sm.brandHealth?.notes,
      },
    };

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
        wordsToUse: Array.isArray(vg.vocabulary?.use) && vg.vocabulary.use.length > 0
          ? vg.vocabulary.use
          : Array.isArray(ef.vocabulary?.use) && ef.vocabulary.use.length > 0
          ? ef.vocabulary.use
          : [],
        wordsToAvoid: Array.isArray(vg.vocabulary?.avoid) && vg.vocabulary.avoid.length > 0
          ? vg.vocabulary.avoid
          : Array.isArray(ef.vocabulary?.avoid) && ef.vocabulary.avoid.length > 0
          ? ef.vocabulary.avoid
          : Array.isArray(s?.avoid_phrases)
          ? s.avoid_phrases
          : typeof s?.avoid_phrases === "string" && s.avoid_phrases
          ? s.avoid_phrases.split(/[,;]+/).map((x: string) => x.trim()).filter(Boolean)
          : [],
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
      channels: fallbackChannels,
      metrics: fallbackMetrics,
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
        oneLiner: mv.oneliner || mv.oneLiner || (ef.positioningVariations?.tweet) || "",
        short: mv.short || ef.positioningVariations?.short || (s?.positioning_statement ? s.positioning_statement.slice(0, 160) : ""),
        elevator: mv.elevator || ef.positioningVariations?.elevator || (() => {
          const ic = s?.ideal_client || s?.target_audience || "";
          const pain = s?.pain_point || ef.positioningBreakdown?.painPoint || "";
          const transform = s?.transformation || ef.positioningBreakdown?.transformation || "";
          const ps = s?.positioning_statement || "";
          if (ps && ic) return `I work with ${ic.toLowerCase()}${pain ? ` who struggle with ${pain.toLowerCase()}` : ""}. ${transform ? `I help them ${transform.toLowerCase()}. ` : ""}${ps}`;
          return ps || "";
        })(),
      },
      actionPlan: {
        weeks: fallbackWeeks,
        ongoingRoutine: fallbackOngoingRoutine,
      },
    };
  };

  const handleDownload = async () => {
    if (!strategy) return;
    if (isLocked) {
      toast.error("Upgrade to Clarity or Momentum to download your strategy PDF.");
      return;
    }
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
      <div className="px-4 sm:px-6 lg:px-10 py-8 max-w-7xl mx-auto" style={{ background: C.paper, minHeight: "100vh" }}>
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

  const handleRefineApply = async ({ patch }: { refineKey: string; newValue: string; patch: Record<string, any> }) => {
    await supabase.from("strategies").update(patch as never).eq("id", strategy.id);
    await fetchStrategy();
  };

  return (
    <StrategyEditorProvider initial={strategy} userId={user!.id}>
    <RefineProvider apply={handleRefineApply} defaultContext={strategy}>
      <div className="px-4 sm:px-6 lg:px-10 py-8 max-w-7xl mx-auto" style={{ background: C.paper, minHeight: "100vh" }}>
        {/* Top bar */}
        <div className="flex flex-wrap items-start justify-between gap-3 mb-8">
          <div>
            <h1 style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: "clamp(20px,4vw,28px)", fontWeight: 700, color: C.ink, marginBottom: 4 }}>
              Your Marketing Strategy
            </h1>
            {updatedAt && (
              <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.muted, margin: 0 }}>
                Updated {updatedAt}
              </p>
            )}
          </div>
          <button onClick={handleDownload} disabled={exporting} style={{ ...btnSm, opacity: exporting ? 0.6 : 1, flexShrink: 0 }}>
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
              setActiveSection("where-you-stand");
            }}
            onDismiss={() => setStrengthDismissed(true)}
          />
        )}

        {/* Layout: left rail + right content */}
        <style>{`
          @media (max-width: 700px) {
            .strategy-layout { flex-direction: column !important; }
            .strategy-left-rail {
              width: 100% !important; position: static !important;
              display: flex !important; flex-direction: row !important;
              overflow-x: auto !important; gap: 6px !important;
              padding-bottom: 4px !important; margin-bottom: 8px !important;
            }
            .strategy-left-rail button { flex-shrink: 0 !important; width: auto !important; margin-bottom: 0 !important; }
          }
        `}</style>
        <div className="strategy-layout" style={{ display: "flex", gap: 32, alignItems: "flex-start" }}>
          {/* Left rail */}
          <div className="strategy-left-rail" style={{ width: 200, flexShrink: 0, position: "sticky", top: 32 }}>
            {GROUPS.map((group) => {
              const locked = isLocked && group.paidOnly;
              return (
                <button
                  key={group.key}
                  onClick={() => !locked && setActiveSection(group.key)}
                  style={{
                    display: "flex", alignItems: "center", justifyContent: "space-between",
                    width: "100%", textAlign: "left", padding: "10px 14px", marginBottom: 4,
                    borderRadius: 10, border: "none",
                    background: activeSection === group.key ? C.white : "transparent",
                    fontFamily: "'DM Sans Variable',sans-serif", fontSize: 13,
                    fontWeight: activeSection === group.key ? 700 : 500,
                    color: locked ? C.taupe : activeSection === group.key ? C.navy : C.muted,
                    cursor: locked ? "default" : "pointer",
                    boxShadow: activeSection === group.key ? `0 0 0 1.5px ${C.border}` : "none",
                    whiteSpace: "nowrap",
                  }}
                >
                  {group.label}
                  {locked && <Lock size={11} style={{ opacity: 0.4 }} />}
                </button>
              );
            })}
          </div>

          {/* Right content */}
          <div style={{ flex: 1, minWidth: 0, maxWidth: 960 }}>
            {activeSection === "where-you-stand" && (
              <PositioningSection strategy={strategy} />
            )}

            {activeSection === "who-you-are" && (
              isLocked
                ? <PaywallSection onUpgrade={handleUpgrade} upgrading={upgrading} />
                : <CompetitiveAndMessagingSections />
            )}

            {activeSection === "how-you-sound" && (
              isLocked
                ? <PaywallSection onUpgrade={handleUpgrade} upgrading={upgrading} />
                : <VoiceTab />
            )}

            {activeSection === "how-you-grow" && (
              isLocked
                ? <PaywallSection onUpgrade={handleUpgrade} upgrading={upgrading} />
                : <GrowTab autoGenerate={searchParams.get("autoGenerate") === "1"} />
            )}
          </div>
        </div>
      </div>
    </RefineProvider>
    </StrategyEditorProvider>
  );
}

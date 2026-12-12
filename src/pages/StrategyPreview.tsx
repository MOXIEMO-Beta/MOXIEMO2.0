import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useBrand } from "@/hooks/useBrand";
import { usePlan } from "@/hooks/usePlan";
import { useFunnelProgress } from "@/hooks/useFunnelProgress";
import { toast } from "sonner";
import { Lock, ArrowRight, Loader2 } from "lucide-react";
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
  enhanced_foundation?: Record<string, unknown> | null;
};

type DiagnosisSection = {
  where_you_stand: string;
  positioning_line: string;
};

// Paid section content fetched from strategy_sections after unlock
type PaidSections = {
  voice: Record<string, unknown> | null;
  pillars: Record<string, unknown> | null;
  channel: Record<string, unknown> | null;
  plan: Record<string, unknown> | null;
};

type Phase = "generating" | "glimpse" | "paying";

// Locked section cards shown to unpaid users.
const LOCKED_SECTIONS = [
  {
    key: "who_you_are",
    label: "Who you are",
    teaser: "Your brand archetype, core values, anti-positioning and 6 brand pillars — defined from your answers.",
    count: "6 brand pillars defined",
  },
  {
    key: "how_you_sound",
    label: "How you sound",
    teaser: "Your voice attributes, one-liner, elevator pitch, words to use and phrases to avoid.",
    count: "8 voice and messaging elements",
  },
  {
    key: "how_you_grow",
    label: "How you grow",
    teaser: "Your recommended channels, a 30-day action plan and 18 posts written for your first month.",
    count: "18 posts written, 2 tests planned",
  },
];

const WEEK_NAMES = ["Week 1: Get visible", "Week 2: Build trust", "Week 3: Make the ask", "Week 4: Close the loop"];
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

// Locked Week 1 post placeholders — platform/pillar from real content calendar if available
const WEEK1_POST_PLACEHOLDERS = [
  { platform: "Instagram", pillar: "Connection" },
  { platform: "Facebook", pillar: "Visibility" },
  { platform: "LinkedIn", pillar: "Education" },
  { platform: "Instagram", pillar: "Social proof" },
];

type FirstPostData = { platform?: string; pillar?: string; body?: string } | null;

function LockedWeek1Posts({ firstPost }: { firstPost: FirstPostData }) {
  const fp = firstPost ?? {};
  const fpPlatform = fp.platform ?? "LinkedIn";
  const fpPillar = fp.pillar ?? "Authority";
  const fpBody = fp.body ?? "";

  return (
    <div style={{ background: C.white, border: `1.5px solid ${C.border}`, borderRadius: 16, padding: 28, marginBottom: 16 }}>
      <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" as const, color: C.muted, marginBottom: 4 }}>
        Week 1: Your posts are ready
      </div>
      <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.muted, margin: "0 0 16px", lineHeight: 1.5 }}>
        {fpBody
          ? "5 posts written for week one. Your first post is fully readable below. Unlock to read, approve and publish all of them."
          : "5 posts written for week one. Unlock to read, approve and publish all of them."}
      </p>
      <div style={{ display: "flex", flexDirection: "column" as const, gap: 10 }}>
        {/* First post — fully readable, only shown when AI has generated real copy */}
        {fpBody && (
          <div style={{ borderRadius: 10, border: `1.5px solid ${C.coral}`, padding: "16px 18px", background: "#FFF8F7" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, color: C.coral }}>
                {fpPlatform}
              </div>
              <div style={{ fontSize: 11, color: C.muted, background: C.paper, border: `1px solid ${C.border}`, borderRadius: 12, padding: "2px 8px" }}>
                {fpPillar}
              </div>
              <div style={{ marginLeft: "auto", fontSize: 11, fontWeight: 600, color: C.coral }}>
                Post 1 of 5
              </div>
            </div>
            <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.ink, lineHeight: 1.65, margin: 0, whiteSpace: "pre-wrap" as const }}>
              {fpBody}
            </p>
          </div>
        )}
        {/* Posts 2–5 — locked, platform + pillar visible */}
        {WEEK1_POST_PLACEHOLDERS.map((post, i) => (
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

// ── Paid content renderers ─────────────────────────────────────────────────────

function InfoCard({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <div style={{ background: C.white, border: `1.5px solid ${C.border}`, borderRadius: 16, padding: 24, marginBottom: 16 }}>
      <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" as const, color: C.muted, marginBottom: 10 }}>
        {label}
      </div>
      <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 15, color: C.ink, lineHeight: 1.65, margin: 0 }}>
        {value}
      </p>
    </div>
  );
}

function TagList({ label, items }: { label: string; items: string[] }) {
  if (!items?.length) return null;
  return (
    <div style={{ background: C.white, border: `1.5px solid ${C.border}`, borderRadius: 16, padding: 24, marginBottom: 16 }}>
      <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" as const, color: C.muted, marginBottom: 12 }}>
        {label}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap" as const, gap: 8 }}>
        {items.map((item, i) => (
          <span key={i} style={{ background: C.paper, border: `1px solid ${C.border}`, borderRadius: 20, padding: "5px 14px", fontSize: 13, color: C.ink, fontFamily: "'DM Sans',sans-serif" }}>
            {typeof item === "string" ? item : (item as any)?.name ?? (item as any)?.trait ?? String(item)}
          </span>
        ))}
      </div>
    </div>
  );
}

function SectionCard({ kicker, children }: { kicker: string; children: React.ReactNode }) {
  return (
    <div style={{ background: C.white, border: `1.5px solid ${C.border}`, borderRadius: 16, padding: 28, marginBottom: 16 }}>
      <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" as const, color: C.coral, marginBottom: 16 }}>
        {kicker}
      </div>
      {children}
    </div>
  );
}

function PaidContent({ sections }: { sections: PaidSections }) {
  const voice = sections.voice ?? {};
  const pillars = sections.pillars ?? {};
  const channel = sections.channel ?? {};
  const plan = sections.plan ?? {};

  const guidelines = (voice.guidelines ?? {}) as any;
  const archetype = (voice.archetype ?? {}) as any;
  const coreValues: string[] = Array.isArray(voice.coreValues) ? (voice.coreValues as string[]) : [];
  const voiceAttributes: string[] = Array.isArray(voice.attributes) ? (voice.attributes as string[]) : [];
  const wordsToUse: string[] = Array.isArray(guidelines?.vocabulary?.use) ? guidelines.vocabulary.use : [];
  const wordsToAvoid: string[] = Array.isArray(guidelines?.vocabulary?.avoid) ? guidelines.vocabulary.avoid : [];
  // messaging is stored as messagingVariations (new) or messagingFormats (legacy key)
  const messagingFormats = (pillars.messaging ?? {}) as any;
  const contentPillars: string[] = Array.isArray(pillars.pillars)
    ? (pillars.pillars as any[]).map((p) => (typeof p === "string" ? p : p?.name ?? "")).filter(Boolean)
    : [];
  const dist = (channel.distribution ?? {}) as any;
  const channels: any[] = Array.isArray(dist.recommendedChannels) ? dist.recommendedChannels : [];
  const competitive = (channel.competitive ?? {}) as any;
  const ap = (plan.actionPlan ?? {}) as any;
  const rawWeeks = [1, 2, 3, 4].map((n) => {
    const w = ap[`week${n}`] ?? {};
    return { n, title: w.title ?? "", tasks: Array.isArray(w.tasks) ? w.tasks : [] };
  });
  // Fallback weeks when actionPlan is absent (older strategies pre-schema fix)
  const hasWeeks = rawWeeks.some((w) => w.title || w.tasks.length > 0);
  const FALLBACK_WEEK_TITLES = ["Foundation & Visibility", "Build Momentum", "Activate Outreach", "Review & Optimise"];
  const weeks = hasWeeks ? rawWeeks : FALLBACK_WEEK_TITLES.map((title, i) => ({ n: i + 1, title, tasks: [] }));

  return (
    <>
      {/* Who you are */}
      <div style={{ marginBottom: 8 }}>
        <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase" as const, color: C.coral, marginBottom: 12, marginTop: 32 }}>
          Who you are
        </div>
        {archetype?.name && (
          <SectionCard kicker="Brand archetype">
            <p style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 18, fontWeight: 700, color: C.ink, margin: "0 0 8px" }}>
              {archetype.name}{archetype.secondary ? ` + ${archetype.secondary}` : ""}
            </p>
            {archetype.description && (
              <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.muted, lineHeight: 1.6, margin: 0 }}>
                {archetype.description}
              </p>
            )}
          </SectionCard>
        )}
        {coreValues.length > 0 && <TagList label="Core values" items={coreValues} />}
        {competitive?.doNotCompeteOn?.length > 0 && <TagList label="What you do not compete on" items={competitive.doNotCompeteOn} />}
      </div>

      {/* How you sound */}
      <div style={{ marginBottom: 8 }}>
        <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase" as const, color: C.coral, marginBottom: 12, marginTop: 32 }}>
          How you sound
        </div>
        {voiceAttributes.length > 0 && <TagList label="Voice attributes" items={voiceAttributes} />}
        {messagingFormats?.oneliner && <InfoCard label="One-liner" value={messagingFormats.oneliner} />}
        {messagingFormats?.elevator && <InfoCard label="Elevator pitch" value={messagingFormats.elevator} />}
        {wordsToUse.length > 0 && <TagList label="Words to use" items={wordsToUse} />}
        {wordsToAvoid.length > 0 && <TagList label="Words to avoid" items={wordsToAvoid} />}
        {contentPillars.length > 0 && <TagList label="Content pillars" items={contentPillars} />}
      </div>

      {/* How you grow */}
      <div style={{ marginBottom: 8 }}>
        <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase" as const, color: C.coral, marginBottom: 12, marginTop: 32 }}>
          How you grow
        </div>
        {channels.length > 0 && (
          <SectionCard kicker="Your channels">
            <div style={{ display: "flex", flexDirection: "column" as const, gap: 10 }}>
              {channels.map((ch: any, i: number) => (
                <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
                  <div style={{ width: 8, height: 8, borderRadius: "50%", background: C.coral, flexShrink: 0, marginTop: 6 }} />
                  <div>
                    <p style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 14, fontWeight: 700, color: C.ink, margin: "0 0 2px" }}>
                      {ch.name}
                    </p>
                    {ch.why && (
                      <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.muted, lineHeight: 1.5, margin: 0 }}>
                        {ch.why}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>
        )}
        {weeks.some((w) => w.tasks.length > 0) && (
          <SectionCard kicker="Your 30-day action plan">
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 20 }}>
              {weeks.map((w) => (
                <div key={w.n}>
                  <p style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 13, fontWeight: 700, color: C.ink, margin: "0 0 10px" }}>
                    Week {w.n}: {w.title}
                  </p>
                  <div style={{ display: "flex", flexDirection: "column" as const, gap: 8 }}>
                    {w.tasks.map((t: any, ti: number) => (
                      <div key={ti} style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                        <div style={{ width: 6, height: 6, borderRadius: "50%", background: C.coral, flexShrink: 0, marginTop: 5 }} />
                        <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: C.muted, lineHeight: 1.5, margin: 0 }}>
                          {typeof t === "string" ? t : t?.task ?? ""}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>
        )}
        {plan?.businessGoal && <InfoCard label="Business goal" value={String(plan.businessGoal)} />}
        {plan?.successDefinition && <InfoCard label="Success looks like" value={String(plan.successDefinition)} />}
      </div>
    </>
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
  const [diagnosis, setDiagnosis] = useState<DiagnosisSection | null>(null);
  const [strategyReady, setStrategyReady] = useState(false);
  const [paidSections, setPaidSections] = useState<PaidSections | null>(null);
  const [fetchFailed, setFetchFailed] = useState(false);
  const [activatingPlan, setActivatingPlan] = useState(false);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isPaid = ["clarity", "momentum"].includes(plan);

  // Handle Stripe success redirect: ?upgraded=1
  // Stay on this page — do NOT navigate away. Poll webhook until plan activates,
  // then fetch paid sections and re-render in-place with full unlocked content.
  useEffect(() => {
    if (searchParams.get("upgraded") !== "1") return;
    setSearchParams({}, { replace: true });
    setActivatingPlan(true);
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
      const updatedPlan = (data as { plan?: string } | null)?.plan ?? "";
      if (["clarity", "momentum"].includes(updatedPlan) || attempts >= MAX) {
        await refreshPlan();
        await advance("paid");
        try { sessionStorage.setItem("moxie_just_paid", "1"); } catch { /* ignore */ }
        setActivatingPlan(false);
        toast.success("Your plan is active — your full strategy is unlocked.");
      } else {
        setTimeout(poll, 1500);
      }
    };
    poll();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Paid user already has a strategy — skip generating screen, go straight to glimpse.
  useEffect(() => {
    if (planLoading) return;
    if (searchParams.get("upgraded") === "1") return;
    if (!isPaid) return;
    advance("paid");
    fetchStrategy().then((strat) => {
      if (strat?.id) fetchPaidSections(strat.id);
      setPhase("glimpse");
    });
  }, [isPaid, planLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch free columns + diagnosis section. Called on first load.
  const fetchStrategy = useCallback(async (): Promise<Strategy | null> => {
    if (!user) return null;
    // Always query by user_id — it always exists and covers all brand cases.
    const { data } = await supabase
      .from("strategies")
      .select("id,where_you_stand,positioning_statement,strategy_lane,enhanced_foundation")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!data) return null;
    setStrategy(data as Strategy);

    const { data: diagRow } = await supabase
      .from("strategy_sections")
      .select("content")
      .eq("strategy_id", data.id)
      .eq("section_key", "diagnosis")
      .maybeSingle();
    if (diagRow?.content) {
      const c = diagRow.content as Record<string, unknown>;
      const ws = typeof c.where_you_stand === "string" ? c.where_you_stand.trim() : "";
      const pl = typeof c.positioning_line === "string" ? c.positioning_line.trim() : "";
      if (ws || pl) setDiagnosis({ where_you_stand: ws, positioning_line: pl });
    }

    return data as Strategy;
  }, [user, brandId]);

  // Fetch all paid strategy_sections. Called when isPaid becomes true.
  // Polls every 3s for up to 45s. If nothing arrives, sets fetchFailed so the
  // effect auto-retries after a short cooldown — user never has to do anything.
  const fetchPaidSections = useCallback(async (strategyId: string) => {
    setFetchFailed(false);
    const PAID_KEYS = ["voice", "pillars", "channel", "plan"] as const;
    for (let attempt = 0; attempt < 15; attempt++) {
      const { data: rows } = await supabase
        .from("strategy_sections")
        .select("section_key,content")
        .eq("strategy_id", strategyId)
        .in("section_key", PAID_KEYS as unknown as string[]);
      if (rows && rows.length > 0) {
        const map: PaidSections = { voice: null, pillars: null, channel: null, plan: null };
        for (const row of rows) {
          const key = row.section_key as keyof PaidSections;
          if (key in map) map[key] = row.content as Record<string, unknown>;
        }
        setPaidSections(map);
        return;
      }
      if (attempt < 14) await new Promise((r) => setTimeout(r, 3000));
    }
    // Nothing after 45s — flag so the effect below auto-retries after cooldown.
    setFetchFailed(true);
  }, []);

  // When plan becomes active (either on load or after payment), fetch paid content.
  // If the previous round timed out (fetchFailed), wait 10s then retry automatically.
  useEffect(() => {
    if (!isPaid || !strategy?.id || paidSections) return;
    if (fetchFailed) {
      const t = setTimeout(() => {
        setFetchFailed(false);
        fetchPaidSections(strategy.id!);
      }, 10000);
      return () => clearTimeout(t);
    }
    fetchPaidSections(strategy.id);
  }, [isPaid, strategy?.id, paidSections, fetchFailed, fetchPaidSections]);

  // Fire synthesis edge function.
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

  // Poll until strategy row exists.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    let lastFiredAt = 0;

    const stopPoll = () => {
      if (pollRef.current) { clearTimeout(pollRef.current); pollRef.current = null; }
    };

    const POLL_INTERVAL = 8_000;
    const STUCK_MS = 90_000;
    const MIN_REFIRE_MS = 85_000;

    (async () => {
      console.log("[SP] poll start — user:", user.id, "brandId:", brandId);

      await new Promise((r) => setTimeout(r, 1500));
      if (cancelled) return;

      const existing = await fetchStrategy();
      console.log("[SP] initial fetchStrategy →", existing ? `found id=${existing.id}` : "null");
      if (cancelled) return;
      if (existing) {
        setStrategyReady(true);
        setTimeout(() => { if (!cancelled) setPhase("glimpse"); }, 400);
        return;
      }

      const { data: initSess } = await supabase
        .from("discovery_sessions")
        .select("synthesis_status,updated_at")
        .eq("user_id", user.id)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (cancelled) return;

      const initStatus = initSess?.synthesis_status;
      const initUpdated = initSess?.updated_at ? new Date(initSess.updated_at).getTime() : null;
      const initStuck = initUpdated != null && (Date.now() - initUpdated > 90_000);
      console.log("[SP] session synthesis_status:", initStatus, "updated_at:", initSess?.updated_at, "stuck:", initStuck);

      if (!initStatus || initStatus === "pending" || (initStatus === "in_progress" && initStuck)) {
        console.log("[SP] firing synthesis — reason: status=" + initStatus + " stuck=" + initStuck);
        const fired = await fireSynthesis();
        console.log("[SP] fireSynthesis returned:", fired);
        lastFiredAt = Date.now();
      } else {
        console.log("[SP] synthesis already running, waiting for strategy row...");
      }

      let fastPollCount = 0;
      const MAX_FAST_POLLS = 10;

      const poll = async () => {
        if (cancelled) return;

        const strat = await fetchStrategy();
        console.log(`[SP] poll #${fastPollCount} fetchStrategy →`, strat ? `found id=${strat.id}` : "null");
        if (cancelled) return;
        if (strat) {
          setStrategyReady(true);
          setTimeout(() => { if (!cancelled) setPhase("glimpse"); }, 400);
          return;
        }

        const sQ = supabase.from("discovery_sessions").select("synthesis_status,updated_at");
        const { data: s } = await (brandId ? sQ.eq("brand_id", brandId) : sQ.eq("user_id", user.id))
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (cancelled) return;

        const sUpdated = s?.updated_at ? new Date(s.updated_at).getTime() : null;
        const frozenTooLong = sUpdated != null && (Date.now() - sUpdated > STUCK_MS);
        const canRefire = Date.now() - lastFiredAt > MIN_REFIRE_MS;
        console.log("[SP] session status:", s?.synthesis_status, "frozenTooLong:", frozenTooLong, "canRefire:", canRefire);

        if (frozenTooLong && canRefire) {
          console.log("[SP] REFIRE — session frozen too long");
          await fireSynthesis();
          lastFiredAt = Date.now();
          fastPollCount = 0;
        }

        const interval = fastPollCount < MAX_FAST_POLLS ? 2_000 : POLL_INTERVAL;
        fastPollCount++;
        pollRef.current = setTimeout(poll, interval);
      };

      pollRef.current = setTimeout(poll, 2_000);
    })();

    return () => {
      cancelled = true;
      stopPoll();
    };
  }, [user, brandId, fetchStrategy, fireSynthesis]);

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

  const diagnosisText = diagnosis?.where_you_stand || normaliseToString(strategy?.where_you_stand);
  const posOneLine = diagnosis?.positioning_line || (() => {
    const s = normaliseToString(strategy?.positioning_statement);
    return s ? (s.split(/(?<=[.!?])\s+/)[0]?.trim() ?? s) : "";
  })();

  // Parse diagnosisText into 3 short findings: what's working / the gap / cost of the gap.
  // If the text has 3+ sentences split by sentence boundaries, use them directly.
  // Otherwise fall back to the full paragraph.
  function parseDiagnosisFindings(text: string): string[] {
    if (!text) return [];
    const sentences = text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
    if (sentences.length >= 3) return [sentences[0], sentences[1], sentences[2]];
    if (sentences.length === 2) return [sentences[0], sentences[1]];
    return [text];
  }
  const diagnosisFindings = parseDiagnosisFindings(diagnosisText);
  const findingLabels = ["What is working", "The gap", "What it is costing you"];

  // Extract first move from enhanced_foundation
  const ef = strategy?.enhanced_foundation as Record<string, any> | null | undefined;
  const firstMove = ef?.firstMove as { type?: string; copy?: string; audience?: string; why?: string } | undefined;

  // Extract first post from AI-generated firstMove — the only real post copy available pre-payment.
  // No fallback to hardcoded text: if the AI hasn't generated it yet, show nothing.
  const firstPostData: FirstPostData = firstMove?.copy
    ? {
        platform: firstMove.type === "dm" ? "Direct Message" : firstMove.type === "email" ? "Email" : "LinkedIn",
        pillar: "Authority",
        body: firstMove.copy,
      }
    : null;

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

        {/* Activating overlay */}
        {activatingPlan && (
          <div style={{ background: C.white, border: `1.5px solid ${C.border}`, borderRadius: 16, padding: "24px 28px", marginBottom: 24, display: "flex", alignItems: "center", gap: 16 }}>
            <Loader2 size={20} style={{ color: C.coral, animation: "spin 1s linear infinite", flexShrink: 0 }} />
            <div>
              <p style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 15, fontWeight: 700, color: C.ink, margin: "0 0 2px" }}>
                Activating your plan…
              </p>
              <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.muted, margin: 0 }}>
                Confirming payment with Stripe. This takes a few seconds.
              </p>
            </div>
          </div>
        )}

        {/* Headline */}
        <div style={{ marginBottom: 32 }}>
          <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase" as const, color: C.coral }}>
            Your Marketing Strategy
          </span>
          <h1 style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 32, fontWeight: 800, color: C.ink, margin: "8px 0 12px", lineHeight: 1.15 }}>
            {isPaid ? "Your full strategy is unlocked." : "Your strategy is built."}
          </h1>
          <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 15, color: C.muted, margin: 0, lineHeight: 1.6 }}>
            {isPaid
              ? "Everything MOXIEMO built for your brand. Use it to drive every content decision."
              : "MOXIEMO read your answers and built a full marketing strategy. Here is what it found, and what is waiting for you inside."}
          </p>
        </div>

        {/* Free content — always shown */}
        {diagnosisFindings.length > 0 && (
          <FreeCard kicker="Where you stand">
            <div style={{ display: "flex", flexDirection: "column" as const, gap: 14 }}>
              {diagnosisFindings.map((finding, i) => (
                <div key={i} style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                  <div style={{ flexShrink: 0, marginTop: 3, width: 20, height: 20, borderRadius: "50%", background: i === 0 ? "#E8F5E9" : i === 1 ? "#FFF3E0" : "#FDECEA", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <span style={{ fontSize: 11 }}>{i === 0 ? "✓" : i === 1 ? "→" : "!"}</span>
                  </div>
                  <div>
                    <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 10, fontWeight: 700, letterSpacing: "0.07em", textTransform: "uppercase" as const, color: C.muted, marginBottom: 3 }}>
                      {findingLabels[i] ?? ""}
                    </div>
                    <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.ink, lineHeight: 1.65, margin: 0 }}>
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
            <p style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 16, color: C.ink, lineHeight: 1.4, margin: 0, fontWeight: 700 }}>
              {posOneLine}
            </p>
          </FreeCard>
        )}

        {/* First move — shown free for all users */}
        {firstMove?.copy && !isPaid && (
          <FreeCard kicker="Your first move">
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 5, background: "#FFF8F7", border: `1px solid ${C.coral}`, borderRadius: 12, padding: "3px 10px" }}>
                <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, color: C.coral }}>High impact</span>
              </div>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 5, background: C.paper, border: `1px solid ${C.border}`, borderRadius: 12, padding: "3px 10px" }}>
                <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 600, color: C.muted }}>Low effort</span>
              </div>
              <div style={{ marginLeft: "auto", fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, color: C.coral }}>
                Start here
              </div>
            </div>
            {firstMove.why && (
              <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: C.muted, margin: "0 0 10px", lineHeight: 1.5, fontStyle: "italic" as const }}>
                {firstMove.why}
              </p>
            )}
            <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.ink, lineHeight: 1.65, margin: 0, whiteSpace: "pre-wrap" as const }}>
              {firstMove.copy}
            </p>
          </FreeCard>
        )}

        {/* ── PAID: show full unlocked content ── */}
        {isPaid && (
          <>
            {paidSections
              ? <PaidContent sections={paidSections} />
              : (
                <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "32px 0" }}>
                  <Loader2 size={20} style={{ color: C.coral, animation: "spin 1s linear infinite" }} />
                  <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.muted }}>
                    {fetchFailed
                      ? "Still working on your strategy — checking again shortly…"
                      : "Loading your full strategy…"}
                  </span>
                </div>
              )
            }

            {/* CTA to dashboard */}
            <div style={{ marginTop: 48, padding: "32px 28px", background: C.navy, borderRadius: 20, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" as const, gap: 20 }}>
              <div>
                <p style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 20, fontWeight: 800, color: "#fff", margin: "0 0 6px" }}>
                  Ready to put it into action?
                </p>
                <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: "rgba(255,255,255,0.65)", margin: 0 }}>
                  Your dashboard has everything — content, publishing, and your 90-day plan.
                </p>
              </div>
              <button
                onClick={() => navigate("/app")}
                style={{ background: C.coral, color: "#fff", border: "none", borderRadius: 12, padding: "14px 28px", fontFamily: "'DM Sans Variable',sans-serif", fontWeight: 700, fontSize: 15, cursor: "pointer", display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}
              >
                Go to dashboard <ArrowRight size={16} />
              </button>
            </div>
          </>
        )}

        {/* ── UNPAID: locked cards + plan picker ── */}
        {!isPaid && (
          <>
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

            <LockedMonthGrid />
            <LockedWeek1Posts firstPost={firstPostData} />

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

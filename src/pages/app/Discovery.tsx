import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams, useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useBrand } from "@/hooks/useBrand";
import { useAppProgress } from "@/hooks/useAppProgress";
import { useFunnelProgress } from "@/hooks/useFunnelProgress";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { MoxieLogo } from "@/components/MoxieLogo";
import { Sparkles, CheckCircle2, Loader2, RotateCcw, X, Lightbulb, HelpCircle } from "lucide-react";
import { toast } from "sonner";
import { aiErrorMessage } from "@/lib/aiErrors";
import { cn } from "@/lib/utils";
import { StrategyEngineInterstitial } from "@/components/StrategyEngineInterstitial";
import { DiscoveryUploadGate, DiscoveryPrefillSummary, type PrefillResult } from "@/components/discovery/DiscoveryUploadGate";
import { HINTS_LANE1, HINTS_LANE2 } from "@/components/discovery/NeedHelpButton";
import {
  OfferReadinessGate,
  OfferIntakeForm,
  OfferGtmHoldingState,
  emptyIntake,
  type OfferGateAnswers,
  type OfferIntake,
} from "@/components/discovery/OfferGtmFlow";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

type Msg = { role: "user" | "assistant"; content: string };

const SECTIONS = [
  "Business Foundation",
  "Positioning",
  "Voice",
  "Content & Channel",
  "Goals & Capacity",
  "Final Context (optional)",
];
const TOTAL_QUESTIONS = 15;
const REQUIRED_QUESTIONS = 13;
const LANE2_REQUIRED = 12;
const LANE3_REQUIRED = 5;

const LANE2_SECTIONS = [
  "Business Foundation",
  "Market & Customer",
  "Differentiation & Brand",
  "Growth & Current State",
  "Vision",
];
const LANE2_TOTAL = 15;

const LANE3_SECTIONS = [
  "Sharpen the offer",
  "Sharpen the buyer",
  "Sharpen the differentiation",
  "Sharpen the goal",
];
const LANE3_TOTAL = 6;

type Lane = "lane1" | "lane2" | "offer_gtm";
type OfferStage = "gate" | "intake" | "chat" | "done";

// Strip the hidden mode-tracking tag from assistant messages before displaying.
// Tags can appear anywhere (start, middle, end) depending on how Claude orders them.
const MODE_TAG_RE = /\n?\[MODE:(standard|coaching|placeholder)\]\s*\[Q:\d+\]\s*/gi;
const MD_BOLD_RE = /\*\*([^*]*)\*\*/g;
const stripModeTag = (text: string) =>
  text.replace(MODE_TAG_RE, "").replace(MD_BOLD_RE, "$1").trimEnd();

type UserContext = { firstName?: string; role?: string; businessName?: string; businessType?: string };

const REVENUE_OPTIONS = ["Under $100K", "$100K–$300K", "$300K–$600K", "$600K–$1M", "$1M–$2M", "$2M+"];
const CHALLENGE_OPTIONS = [
  "Getting visible to the right people",
  "Converting leads into clients",
  "Creating content consistently",
  "Clarifying my message",
  "Managing too many marketing tools",
  "Not enough time for marketing",
  "Not sure where to focus",
];

function isSkip(text: string) {
  return /^\s*skip\b/i.test(text.trim());
}

// Q-number → stable_key (matches sort_order in prd3_question_bank seed)
const Q_TO_STABLE_KEY: Record<number, string> = {
  1: "q_transformation", 2: "q_ideal_client", 3: "q_pain_point",
  4: "q_differentiation", 5: "q_post_feeling", 6: "q_proof",
  7: "q_revenue_model", 8: "q_competitors", 9: "q_current_channels",
  10: "q_geography", 11: "q_business_stage", 12: "q_voice_sample",
  13: "q_never_sound", 14: "q_topics", 15: "q_channel", 16: "q_format",
  17: "q_c1_success_metric", 18: "q_c2_business_goal", 19: "q_c3_time_capacity",
  20: "q_c4_revenue_range", 21: "q_c5_biggest_challenge", 22: "q_c6_guardrails",
};

function normalizeBusinessType(raw?: string): "E" | "G" | "R" {
  if (!raw) return "E";
  const v = raw.toUpperCase();
  if (v === "E" || v === "G" || v === "R") return v;
  if (v.includes("EXPERT") || v.includes("SOLO") || v.includes("CONSULT")) return "E";
  if (v.includes("RESTAURANT") || v.includes("RETAIL") || v.includes("HOSPIT")) return "R";
  return "G";
}

// Map prefill question_id → Q number used in the [Q:N] tag in assistant messages.
const PREFILL_ID_TO_Q: Record<string, number> = {
  transformation: 1,
  ideal_client: 2,
  pain_point: 3,
  differentiation: 4,
  post_feeling: 5,
  voice_sample: 6,
  never_sound: 7,
  topics: 8,
  channel: 9,
  format: 10,
  success_metric: 11,
  business_goal: 12,
  time_capacity: 13,
  revenue_range: 14,
  biggest_challenge: 15,
};
const Q_TAG_RE = /\[Q:(\d+)\]/i;

function matchOption(text: string, options: string[]): string | undefined {
  const t = text.toLowerCase().trim();
  for (const opt of options) {
    if (t.includes(opt.toLowerCase())) return opt;
  }
  return undefined;
}

// Walk the transcript: when an assistant message contains a Q14/Q15 cue,
// the next user reply (if not a skip) is the answer.
function extractOptionalAnswers(history: Msg[]): { revenueRange?: string; biggestChallenge?: string } {
  let revenueRange: string | undefined;
  let biggestChallenge: string | undefined;
  for (let i = 0; i < history.length - 1; i++) {
    const m = history[i];
    if (m.role !== "assistant") continue;
    const content = stripModeTag(m.content).toLowerCase();
    const next = history[i + 1];
    if (next?.role !== "user") continue;
    const reply = next.content;
    if (isSkip(reply)) continue;
    if (!revenueRange && /annual revenue|revenue range|approximate annual/.test(content)) {
      revenueRange = matchOption(reply, REVENUE_OPTIONS) || reply.trim().slice(0, 60);
    }
    if (!biggestChallenge && /biggest (marketing )?challenge/.test(content)) {
      biggestChallenge = matchOption(reply, CHALLENGE_OPTIONS) || reply.trim().slice(0, 120);
    }
  }
  return { revenueRange, biggestChallenge };
}

export default function Discovery() {
  const { user } = useAuth();
  const { brandId } = useBrand();
  const { refresh: refreshProgress } = useAppProgress();
  const { advance: advanceFunnel } = useFunnelProgress();
  const userId = user?.id;
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // When Discovery is mounted at /discovery (funnel), go to preview page after synthesis.
  // When mounted at /app/discovery (paid returning user), go to full strategy page.
  const strategyPath = pathname.startsWith("/app/") ? "/app/strategy" : "/strategy/preview";
  const [searchParams, setSearchParams] = useSearchParams();
  const [welcomeName, setWelcomeName] = useState<string>("");
  const [showWelcome, setShowWelcome] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [synthesizing, setSynthesizing] = useState(false);
  const [strategyReady, setStrategyReady] = useState(false);
  const [showHangTight, setShowHangTight] = useState(false);
  const [showBuildReview, setShowBuildReview] = useState(false);
  const pendingSynthHistoryRef = useRef<Msg[] | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);
  const [uploadStage, setUploadStage] = useState<"gate" | "summary" | "chat">("chat");
  const [prefillResult, setPrefillResult] = useState<PrefillResult | null>(null);
  const [lane, setLane] = useState<Lane | null>(null);
  const [suggestedLane, setSuggestedLane] = useState<Lane | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(false);
  const [otherDetectorText, setOtherDetectorText] = useState("");
  const [showOtherDetector, setShowOtherDetector] = useState(false);
  const laneRef = useRef<Lane | null>(null);
  const [offerStage, setOfferStage] = useState<OfferStage>("gate");
  const [offerGate, setOfferGate] = useState<OfferGateAnswers>({
    can_deliver: null,
    has_demand: null,
    is_priced: null,
  });
  const [offerIntake, setOfferIntake] = useState<OfferIntake>(emptyIntake);
  const offerIntakeRef = useRef<OfferIntake>(emptyIntake);
  const prefillByQRef = useRef<Record<number, string>>({});
  const lastPrefilledQRef = useRef<number | null>(null);
  const brandDataRef = useRef<Record<string, any> | null>(null);
  const [userContext, setUserContext] = useState<UserContext | null>(null);
  const userContextRef = useRef<UserContext | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const lastHistoryRef = useRef<Msg[] | null>(null);
  const [synthFailed, setSynthFailed] = useState(false);
  const lastSynthHistoryRef = useRef<Msg[] | null>(null);
  const [cooldown, setCooldown] = useState(false);
  const autoRetryRef = useRef<number | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const lastStandardQuestionRef = useRef<string>("");
  const synthCancelledRef = useRef(false);

  // One-question-per-screen UI state
  const [exampleText, setExampleText] = useState<string | null>(null);
  const [showHelpPanel, setShowHelpPanel] = useState(false);
  // stable_key → example_text for this user's business type, loaded once on session start
  const [examplesByKey, setExamplesByKey] = useState<Map<string, string>>(new Map());

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const next = Math.min(el.scrollHeight, 300);
    el.style.height = `${next}px`;
  }, [input]);

  const isLane2 = lane === "lane2";
  const isLane3 = lane === "offer_gtm";
  const total = isLane3 ? LANE3_TOTAL : isLane2 ? LANE2_TOTAL : TOTAL_QUESTIONS;
  const sections = isLane3 ? LANE3_SECTIONS : isLane2 ? LANE2_SECTIONS : SECTIONS;
  // Latest [Q:N] tag from the most recent assistant message — source of truth
  // for which question the user is looking at right now.
  let latestAssistantQ = 0;
  let currentMode: "standard" | "coaching" | "placeholder" | null = null;
  let coachingNudge: string | null = null;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role !== "assistant") continue;
    const qm = Q_TAG_RE.exec(messages[i].content);
    if (qm) {
      latestAssistantQ = parseInt(qm[1], 10) || 0;
      const mm = /\[MODE:(standard|coaching|placeholder)\]/i.exec(messages[i].content);
      currentMode = (mm?.[1]?.toLowerCase() as typeof currentMode) ?? null;
      if (currentMode === "coaching" || currentMode === "placeholder") {
        coachingNudge = stripModeTag(messages[i].content);
      } else {
        // Standard turn — update the last-seen question text ref
        lastStandardQuestionRef.current = stripModeTag(messages[i].content);
      }
      break;
    }
  }
  const isCoachingTurn = currentMode === "coaching" || currentMode === "placeholder";
  const showRevenueOptions   = latestAssistantQ === 20 && !isCoachingTurn;
  const showChallengeOptions = latestAssistantQ === 21 && !isCoachingTurn;
  const currentHintMap = isLane3 ? {} : isLane2 ? HINTS_LANE2 : HINTS_LANE1;
  const currentHint = (currentHintMap as Record<number, string>)[latestAssistantQ] ?? null;
  // For Lane 2 the chat's Q tag is authoritative, drive the tracker from it
  // so the "N/15" counter and section label match the chat bubble exactly.
  // For Lane 1 we keep the historical user-message count.
  const userMsgCount = messages.filter((m) => m.role === "user").length;
  const answered = isLane2 ? latestAssistantQ : userMsgCount;
  const answeredDisplay = Math.min(answered, total);
  const progress = Math.min(100, Math.round((answered / total) * 100));
  // Lane 1: Sections 1-5 cover Q1-Q13 (~3 each); section 6 covers Q14-Q15 (optional).
  // Lane 2: 5 sections, Q1-3 §1, Q4-7 §2, Q8-11 §3, Q12-14 §4, Q15 §5.
  // The Q-tag in the transition message reflects the LAST completed question, so thresholds
  // fire one Q early: §2 when Q3 tag seen, §3 when Q7, §4 when Q11, §5 when Q14.
  const currentSection = isLane3
    ? Math.min(4, Math.max(1, Math.ceil(Math.max(1, latestAssistantQ) / 2)))
    : isLane2
    ? (latestAssistantQ >= 14 ? 5 : latestAssistantQ >= 11 ? 4 : latestAssistantQ >= 7 ? 3 : latestAssistantQ >= 3 ? 2 : 1)
    : (userMsgCount >= REQUIRED_QUESTIONS ? 6 : Math.min(5, Math.floor(userMsgCount / 3) + 1));


  useEffect(() => {
    if (!user) return;
    const flag = searchParams.get("welcome") === "true";
    const dismissed = sessionStorage.getItem("welcome_dismissed") === "true";
    if (flag && !dismissed) {
      setShowWelcome(true);
      supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle().then(({ data }) => {
        setWelcomeName((data?.full_name || "").split(" ")[0] || "");
      });
    }
  }, [userId, searchParams]);

  function dismissWelcome() {
    sessionStorage.setItem("welcome_dismissed", "true");
    setShowWelcome(false);
    const next = new URLSearchParams(searchParams);
    next.delete("welcome");
    setSearchParams(next, { replace: true });
  }

  // load or start session
  useEffect(() => {
    if (!userId) return;
    // Reset session state synchronously so stale brand data never bleeds through
    // while the new brand's session is loading.
    setMessages([]);
    setSessionId(null);
    setSessionLoaded(false);
    setStrategyReady(false);
    setSynthFailed(false);
    setSynthesizing(false);
    (async () => {
      // Fire profile + session queries in parallel — neither depends on the other.
      const sessQ = supabase.from("discovery_sessions").select("*");
      const [{ data: profile }, { data }] = await Promise.all([
        supabase
          .from("profiles")
          .select("role, full_name, business_name, onboarding_goal, onboarding_business_type")
          .eq("id", user.id)
          .maybeSingle(),
        (brandId ? sessQ.eq("brand_id", brandId) : sessQ.eq("user_id", user.id)).maybeSingle(),
      ]);

      // Prefetch all examples for this user's business type in one query.
      // Stores stable_key → example_text so fetchExample needs zero DB calls.
      // Runs in background — does not block session load.
      const bizType = normalizeBusinessType((profile as any)?.onboarding_business_type);
      (supabase as any)
        .from("question_examples")
        .select("example_text, questions(stable_key)")
        .eq("business_type", bizType)
        .then(({ data: exRows }: { data: Array<{ example_text: string; questions: { stable_key: string } | null }> | null }) => {
          if (!exRows) return;
          const map = new Map<string, string>();
          for (const r of exRows) {
            const key = r.questions?.stable_key;
            if (key && r.example_text) map.set(key, r.example_text);
          }
          setExamplesByKey(map);
        })
        .catch(() => { /* silent — button won't show */ });

      const ctx: UserContext = {
        firstName: (profile?.full_name || "").split(" ")[0] || "there",
        role: profile?.role || undefined,
        businessName: profile?.business_name || undefined,
        businessType: (profile as any)?.onboarding_business_type || undefined,
      };
      setUserContext(ctx);
      userContextRef.current = ctx;

      // Derive a lane suggestion from onboarding answers so the member does
      // not have to re-declare what they already told us in M1.
      // E → lane1 (expertise), G/R → lane2 (team/service), launch_offer → offer_gtm.
      // Only used when the session has no saved lane yet.
      const obGoal = (profile as any)?.onboarding_goal as string | null | undefined;
      const obBiz  = (profile as any)?.onboarding_business_type as string | null | undefined;
      let derived: Lane | null = null;
      if (obGoal === "launch_offer") derived = "offer_gtm";
      else if (obGoal === "grow_visibility") derived = "lane1";
      else if (obBiz === "E") derived = "lane1";
      else if (obBiz === "G" || obBiz === "R") derived = "lane2";
      if (data) {
        setSessionId(data.id);
        setMessages((data.messages as Msg[]) || []);
        if ((data as any).brand_data) brandDataRef.current = (data as any).brand_data;
        const savedLane = (data as any).lane as Lane | null | undefined;
        if (savedLane === "lane1" || savedLane === "lane2" || savedLane === "offer_gtm") {
          setLane(savedLane);
          laneRef.current = savedLane;
        } else if (derived) {
          // Session exists but lane was never saved — pre-select from onboarding.
          setSuggestedLane(derived);
        }
        // Rehydrate offer-lane intake + gate from answers jsonb so a returning
        // Lane 3 user does not lose their worksheet or gate progress.
        const ans = (data as any).answers as Record<string, any> | null | undefined;
        if (ans && typeof ans === "object") {
          if (ans.offer_intake && typeof ans.offer_intake === "object") {
            const merged = { ...emptyIntake, ...(ans.offer_intake as Partial<OfferIntake>) };
            setOfferIntake(merged);
            offerIntakeRef.current = merged;
          }
          if (ans.offer_gate && typeof ans.offer_gate === "object") {
            setOfferGate({
              can_deliver: ans.offer_gate.can_deliver ?? null,
              has_demand: ans.offer_gate.has_demand ?? null,
              is_priced: ans.offer_gate.is_priced ?? null,
            });
          }
        }
        // Pick the right offer stage for a returning Lane 3 user. A completed
        // Lane 3 session now flows into the normal strategy page, send them there.
        if (savedLane === "offer_gtm") {
          if (data.status === "completed") {
            navigate(strategyPath, { replace: true });
            return;
          }
          if ((data.messages as any[])?.length > 0) {
            setOfferStage("chat");
          } else if (ans?.offer_intake) {
            setOfferStage("intake");
          } else {
            setOfferStage("gate");
          }
        }
        if (data.status === "completed") {
          navigate(strategyPath, { replace: true });
          return;
        }
        if (!data.messages || (data.messages as any[]).length === 0) {
          // New / empty session, show the upload gate before starting the conversation.
          setUploadStage("gate");
        } else {
          setUploadStage("chat");
        }
        setSessionLoaded(true);
      } else {
        const { data: created, error } = await supabase.from("discovery_sessions").insert({ user_id: user.id, ...(brandId ? { brand_id: brandId } : {}) }).select().single();
        if (error || !created) return toast.error(error?.message ?? "Failed to create session");
        setSessionId(created.id);
        if (derived) setSuggestedLane(derived);
        setUploadStage("gate");
        setSessionLoaded(true);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return () => {
      streamAbortRef.current?.abort();
      synthCancelledRef.current = true;
      setSynthesizing(false);
    };
  }, [userId, brandId]);

  // Prefill the input with the extracted answer only on STANDARD (new question) turns.
  // Coaching and placeholder turns carry the same [Q:N] but must never overwrite input.
  useEffect(() => {
    if (uploadStage !== "chat") return;
    if (loading) return;
    if (input.trim()) return;
    const last = [...messages].reverse().find((m) => m.role === "assistant" && m.content);
    if (!last) return;
    // Only prefill on standard mode — coaching turns ask a follow-up on the same Q.
    const modeMatch = /\[MODE:(standard)\]/i.exec(last.content);
    if (!modeMatch) return;
    const qMatch = Q_TAG_RE.exec(last.content);
    if (!qMatch) return;
    const qn = parseInt(qMatch[1], 10);
    if (!qn || lastPrefilledQRef.current === qn) return;
    const value = prefillByQRef.current[qn];
    if (value) {
      setInput(value);
      lastPrefilledQRef.current = qn;
    }
  }, [messages, uploadStage, loading]);

  // Reset example and help panel on every new message (new Q or coaching nudge)
  useEffect(() => {
    setExampleText(null);
    setShowHelpPanel(false);
  }, [messages]);

  function startWithPrefill(result: PrefillResult) {
    const map: Record<number, string> = {};
    for (const [id, ans] of Object.entries(result.answers)) {
      const q = PREFILL_ID_TO_Q[id];
      if (q && ans) map[q] = ans;
    }
    prefillByQRef.current = map;
    brandDataRef.current = result.brand_data ?? null;
    // Persist brand_data to the session so it survives reloads and feeds synth.
    if (sessionId && result.brand_data) {
      supabase
        .from("discovery_sessions")
        .update({ brand_data: result.brand_data as any })
        .eq("id", sessionId)
        .then(() => { /* silent: brand_data is a perf optimisation, not critical path */ });
    }
    setPrefillResult(result);
    setUploadStage("summary");
  }

  function beginChat() {
    setUploadStage("chat");
    // Chat only starts after the lane detector resolves. If the lane is
    // already chosen (returning user mid-session), kick off the first message.
    if (sessionId && messages.length === 0 && laneRef.current) {
      startConversation(sessionId);
    }
  }

  async function chooseLane(next: Lane) {
    setLane(next);
    laneRef.current = next;
    if (sessionId) {
      await supabase
        .from("discovery_sessions")
        .update({ lane: next } as any)
        .eq("id", sessionId);
    }
    // Lane 3 has its own pre-chat flow (offer readiness gate + intake).
    // It skips the expertise-shaped upload gate entirely.
    if (next === "offer_gtm") {
      setOfferStage("gate");
      return;
    }
    // Only auto-start the conversation if we're already past the upload
    // gate (returning user mid-session). For new users, the upload gate
    // renders next and starts the conversation when they skip or complete.
    if (sessionId && messages.length === 0 && uploadStage === "chat") {
      await startConversation(sessionId);
    }
  }

  async function persistOfferAnswers(patch: {
    offer_gate?: OfferGateAnswers;
    offer_intake?: OfferIntake;
  }) {
    if (!sessionId) return;
    const { data } = await supabase
      .from("discovery_sessions")
      .select("answers")
      .eq("id", sessionId)
      .maybeSingle();
    const prev = ((data as any)?.answers as Record<string, unknown>) || {};
    const next = { ...prev, ...patch } as Record<string, unknown>;
    await supabase
      .from("discovery_sessions")
      .update({ answers: next as any })
      .eq("id", sessionId);
  }

  async function submitOfferIntake() {
    offerIntakeRef.current = offerIntake;
    await persistOfferAnswers({ offer_gate: offerGate, offer_intake: offerIntake });
    setOfferStage("chat");
    if (sessionId && messages.length === 0) {
      await startConversation(sessionId);
    }
  }

  async function switchOffer() {
    setOfferGate({ can_deliver: null, has_demand: null, is_priced: null });
    setOfferIntake(emptyIntake);
    offerIntakeRef.current = emptyIntake;
    if (sessionId) {
      const { error } = await supabase
        .from("discovery_sessions")
        .update({ answers: {} as any })
        .eq("id", sessionId);
      if (error) console.error("switchOffer update failed:", error.message);
    }
  }

  function classifyOtherText(text: string): "lane1" | "lane2" {
    const t = text.toLowerCase();
    // Solo expertise patterns → Lane 1.
    if (/(1[:\-]1|one[\s-]on[\s-]one|coach|consult|advisor|advisory|fractional|solo practitioner|just me|i am the|i'm the only)/.test(t)) {
      return "lane1";
    }
    return "lane2";
  }

  async function startConversation(sid: string) {
    await streamReply([], sid);
  }

  async function persist(next: Msg[], sid: string, completed = false) {
    await supabase
      .from("discovery_sessions")
      .update({ messages: next as any, status: completed ? "completed" : "in_progress", completed_at: completed ? new Date().toISOString() : null })
      .eq("id", sid);
  }

  async function streamReply(history: Msg[], sid: string) {
    // Abort any in-flight stream before starting a new one
    streamAbortRef.current?.abort();
    const controller = new AbortController();
    streamAbortRef.current = controller;

    setLoading(true);
    setInlineError(null);
    lastHistoryRef.current = history;
    // Track whether we've already added the placeholder assistant message,
    // so we can roll it back on error.
    let placeholderAdded = false;
    try {
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY
        ?? import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

      if (!supabaseUrl || !supabaseKey) {
        throw new Error("Missing Supabase environment variables");
      }

      const endpoint =
        laneRef.current === "offer_gtm"
          ? "discovery-chat-lane3"
          : laneRef.current === "lane2"
            ? "discovery-chat-lane2"
            : "discovery-chat";
      const callUrl = `${supabaseUrl}/functions/v1/${endpoint}`;
      const { data: sessionData } = await supabase.auth.getSession();
      const authToken = sessionData?.session?.access_token ?? supabaseKey;

      const resp = await fetch(callUrl, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${authToken}`,
          "apikey": supabaseKey,
        },
        body: JSON.stringify({
          messages: history,
          userContext: userContextRef.current ?? undefined,
          offerIntake: laneRef.current === "offer_gtm" ? offerIntakeRef.current : undefined,
          brandContext: laneRef.current !== "lane2" && brandDataRef.current
            ? {
                voice_tone: brandDataRef.current.voice_tone ?? null,
                transformation_language: brandDataRef.current.transformation_language ?? null,
                social_proof: brandDataRef.current.social_proof ?? null,
              }
            : undefined,
        }),
      });

      if (!resp.ok) {
        const errorText = await resp.text();
        console.error("Discovery chat error:", resp.status, errorText);
        throw new Error(`Connection failed: ${resp.status}, ${errorText}`);
      }

      if (!resp.body) {
        throw new Error("No response body received");
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let assistantText = "";
      let streamError: string | null = null;
      setMessages((prev) => [...prev, { role: "assistant", content: "" }]);
      placeholderAdded = true;

      while (true) {
        if (controller.signal.aborted) return;
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const data = line.slice(6).trim();
          if (data === "[DONE]") continue;

          try {
            const parsed = JSON.parse(data);
            if (parsed?.type === "error") {
              streamError = parsed.message || "MOXIEMO had a moment, tap Send again to continue.";
              continue;
            }
            const chunk = parsed?.choices?.[0]?.delta?.content ?? "";
            if (chunk) {
              assistantText += chunk;
              if (!controller.signal.aborted) {
                setMessages((prev) => {
                  const updated = [...prev];
                  updated[updated.length - 1] = { role: "assistant", content: assistantText };
                  return updated;
                });
              }
            }
          } catch {
            // Skip malformed lines
          }
        }
        if (streamError) throw new Error(streamError);
      }

      const rawCompleteQMatch = Q_TAG_RE.exec(assistantText);
      const isComplete = assistantText.includes("<STRATEGY_COMPLETE>") || assistantText.includes("<DISCOVERY_COMPLETE>");
      // When complete: keep only the text before the token — the AI sometimes dumps
      // strategy content after it. Strip all tokens and trailing internal metadata.
      let cleanText: string;
      if (isComplete) {
        const tokenIdx = Math.min(
          assistantText.includes("<STRATEGY_COMPLETE>") ? assistantText.indexOf("<STRATEGY_COMPLETE>") : Infinity,
          assistantText.includes("<DISCOVERY_COMPLETE>") ? assistantText.indexOf("<DISCOVERY_COMPLETE>") : Infinity,
        );
        const beforeToken = assistantText.slice(0, tokenIdx).replace(/\[MODE:[^\]]*\]\s*\[Q:\d+\]/g, "").trim();
        cleanText = beforeToken || "Your answers are locked in. I am building your strategy now.";
      } else {
        cleanText = assistantText.replace(/<STRATEGY_COMPLETE>|<DISCOVERY_COMPLETE>/g, "").trim();
      }
      const finalAssistant: Msg = { role: "assistant", content: cleanText };
      const newHistory = [...history, finalAssistant];
      if (isComplete) {
        setMessages((prev) => {
          const copy = [...prev];
          copy[copy.length - 1] = finalAssistant;
          return copy;
        });
      } else {
        setMessages(newHistory);
      }
      await persist(newHistory, sid, isComplete);
      if (isComplete) {
        // Hard gate: MOXIEMO must not trigger synthesis before minimum questions answered.
        const currentLane = laneRef.current;
        let latestQ = rawCompleteQMatch ? parseInt(rawCompleteQMatch[1], 10) || 0 : 0;
        if (!latestQ) {
          for (let i = newHistory.length - 1; i >= 0; i--) {
            if (newHistory[i].role !== "assistant") continue;
            const qm = Q_TAG_RE.exec(newHistory[i].content);
            if (qm) { latestQ = parseInt(qm[1], 10) || 0; break; }
          }
        }
        const userAnswerCount = newHistory.filter((m) => m.role === "user").length;
        const answeredCount = currentLane === "lane2" ? latestQ : userAnswerCount;
        const minRequired = currentLane === "offer_gtm"
          ? LANE3_REQUIRED
          : currentLane === "lane2"
          ? LANE2_REQUIRED
          : REQUIRED_QUESTIONS;

        if (answeredCount < minRequired) {
          // MOXIEMO fired <STRATEGY_COMPLETE> too early — ignore it, keep conversation going.
          setCompleted(false);
          await supabase.from("discovery_sessions").update({ status: "in_progress", completed_at: null } as any).eq("id", sid);
          return;
        }

        // PRD 3: Show a review screen and let the member choose the moment
        // to trigger synthesis — do NOT auto-fire it.
        pendingSynthHistoryRef.current = newHistory;
        setShowBuildReview(true);
      }
      lastHistoryRef.current = null;
    } catch (e: any) {
      // Silently ignore aborted fetches — user navigated away or sent a new message
      if (e?.name === "AbortError") return;
      // Roll back the empty assistant placeholder so the UI doesn't show a blank bubble.
      if (placeholderAdded) {
        setMessages((prev) => {
          if (prev.length && prev[prev.length - 1].role === "assistant") {
            return prev.slice(0, -1);
          }
          return prev;
        });
      }
      // Silent auto-retry once on transient error — keep loading spinner visible.
      // Only show an error after the retry also fails.
      if (lastHistoryRef.current && sid && !autoRetryRef.current) {
        const retryHistory = lastHistoryRef.current;
        autoRetryRef.current = window.setTimeout(async () => {
          autoRetryRef.current = null;
          try {
            await streamReply(retryHistory, sid);
          } catch {
            setInlineError("MOXIEMO is thinking, just a moment...");
            setLoading(false);
            setCooldown(true);
            window.setTimeout(() => setCooldown(false), 800);
          }
        }, 3000);
        // Keep loading=true so spinner stays visible during the 3s wait
        return;
      }
      setInlineError("MOXIEMO is thinking, just a moment...");
    } finally {
      if (!autoRetryRef.current) {
        setLoading(false);
        // 800ms cooldown so users can't fire the next question before the previous call clears.
        setCooldown(true);
        window.setTimeout(() => setCooldown(false), 800);
      }
    }
  }

  async function send() {
    if (loading || cooldown || !sessionId) return;
    const text = input.trim();

    // Cancel any pending auto-retry before processing new input.
    if (autoRetryRef.current) {
      window.clearTimeout(autoRetryRef.current);
      autoRetryRef.current = null;
    }

    // Retry path: previous attempt failed and the user message is already in history.
    if (!text && lastHistoryRef.current) {
      setInlineError(null);
      await streamReply(lastHistoryRef.current, sessionId);
      return;
    }

    if (!text) return;
    setInput("");
    setInlineError(null);
    const next: Msg[] = [...messages, { role: "user", content: text }];
    setMessages(next);
    await streamReply(next, sessionId);
  }

  function skipQuestion() {
    if (loading || cooldown || !sessionId) return;
    setInput("");
    setInlineError(null);
    const next: Msg[] = [...messages, { role: "user", content: "skip" }];
    setMessages(next);
    streamReply(next, sessionId);
  }

  function fetchExample() {
    if (exampleText) return;
    const stableKey = Q_TO_STABLE_KEY[latestAssistantQ];
    if (!stableKey) return;
    const text = examplesByKey.get(stableKey) ?? null;
    setExampleText(text);
  }

  async function synthesize(history: Msg[], hasRetried = false) {
    synthCancelledRef.current = false;
    setSynthesizing(true);
    setSynthFailed(false);
    lastSynthHistoryRef.current = history;

    // Save latest transcript WITHOUT locking status='completed' before synthesis succeeds.
    try {
      await persist(history, sessionId!, false);
    } catch (saveErr) {
      console.error("pre-synth persist failed:", saveErr);
    }

    try {
      const transcript = history.map((m) => `${m.role === "user" ? "USER" : "MOXIEMO"}: ${m.content}`).join("\n\n");
      const optional = extractOptionalAnswers(history);

      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY ?? import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
      if (!supabaseUrl || !supabaseKey) throw new Error("Missing Supabase env");
      const { data: sd } = await supabase.auth.getSession();
      const authToken = sd?.session?.access_token ?? supabaseKey;

      const response = await fetch(`${supabaseUrl}/functions/v1/synthesize-strategy`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "text/event-stream",
          "Authorization": `Bearer ${authToken}`,
          "apikey": supabaseKey,
        },
        body: JSON.stringify({
          transcript,
          sessionId: sessionId ?? undefined,
          lane: laneRef.current ?? "lane1",
          revenueRange: optional.revenueRange,
          biggestChallenge: optional.biggestChallenge,
          brandContext: brandDataRef.current ? {
            mission_or_values: brandDataRef.current.mission_or_values ?? null,
            founder_background: brandDataRef.current.founder_background ?? null,
            pricing_signals: brandDataRef.current.pricing_signals ?? null,
            social_proof: brandDataRef.current.social_proof ?? null,
          } : undefined,
        }),
      });

      if (!response.ok || !response.body) {
        if (response.status === 409) {
          // Duplicate in-flight — a synthesis for this session is already running.
          // Poll DB until it completes (up to 8 min) rather than showing a failure screen.
          // 409 duplicate in-flight — poll DB until it completes
          for (let i = 0; i < 48; i++) {
            await new Promise((r) => setTimeout(r, 10_000));
            if (synthCancelledRef.current) return;
            const { data: poll } = await supabase
              .from("discovery_sessions")
              .select("synthesis_status")
              .eq("id", sessionId!)
              .maybeSingle();
            if (synthCancelledRef.current) return;
            const st = (poll as any)?.synthesis_status;
            if (st === "completed") {
              if (synthCancelledRef.current) return;
              refreshProgress();
              setStrategyReady(true);
              return;
            }
            if (st === "failed") {
              throw new Error("Strategy generation failed. Please retry.");
            }
          }
          throw new Error("Strategy generation timed out waiting for in-flight run.");
        }
        throw new Error(`synthesize-strategy returned ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let completed = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const dataStr = line.slice(6).trim();
          if (!dataStr || dataStr === "[DONE]") continue;
          let evt: any;
          try { evt = JSON.parse(dataStr); } catch { continue; }
          if (evt.type === "complete") { completed = true; break; }
          if (evt.type === "error") throw new Error(evt.message || "synthesis error");
        }
        if (completed) break;
      }
      reader.cancel().catch(() => {});

      if (!completed) {
        // Stream closed without a complete event — edge function may have written
        // the strategy to DB before the SSE close raced ahead. Poll DB once before
        // giving up. This handles the rare flush race and hard Supabase isolate kill.
        await new Promise((r) => setTimeout(r, 1500));
        const { data: stratCheck } = await supabase
          .from("discovery_sessions")
          .select("synthesis_status, synthesis_last_error")
          .eq("id", sessionId!)
          .maybeSingle();
        const synthStatus = (stratCheck as any)?.synthesis_status;
        const synthError = (stratCheck as any)?.synthesis_last_error;
        if (synthStatus === "completed") {
          if (synthCancelledRef.current) return;
          refreshProgress();
          setStrategyReady(true);
          return;
        }
        throw new Error(synthError || "Stream ended without completion");
      }

      refreshProgress();
      await persist(history, sessionId!, true).catch(() => null);
      setStrategyReady(true);
    } catch (e: any) {
      console.error("synthesize error:", e);
      // Poll DB for background completion; auto-retry AT MOST ONCE via hasRetried parameter.
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 10_000));
        if (synthCancelledRef.current) return;
        const { data: poll } = await supabase
          .from("discovery_sessions")
          .select("synthesis_status")
          .eq("id", sessionId!)
          .maybeSingle();
        const st = (poll as any)?.synthesis_status;
        if (st === "completed") {
          if (synthCancelledRef.current) return;
          refreshProgress();
          await persist(history, sessionId!, true).catch(() => null);
          if (synthCancelledRef.current) return;
          setStrategyReady(true);
          return;
        }
        if ((st === "failed" || st === null || st === undefined) && !hasRetried) {
          await synthesize(lastSynthHistoryRef.current ?? messages, true);
          return;
        }
        if (st === "failed" && hasRetried) {
          break;
        }
      }
      setSynthFailed(true);
      setSynthesizing(false);
    }
  }

  async function retrySynthesize() {
    const h = lastSynthHistoryRef.current ?? messages;
    setSynthFailed(false);
    await synthesize(h);
  }

  async function restart() {
    if (!user || !sessionId) return;
    // Cancel any in-flight stream and pending retries before wiping state.
    if (streamAbortRef.current) { streamAbortRef.current.abort(); streamAbortRef.current = null; }
    if (autoRetryRef.current) { window.clearTimeout(autoRetryRef.current); autoRetryRef.current = null; }
    pendingSynthHistoryRef.current = null;
    lastSynthHistoryRef.current = null;
    lastHistoryRef.current = null;
    setCompleted(false);
    setShowBuildReview(false);
    setSynthFailed(false);
    setInlineError(null);
    setMessages([]);
    await supabase
      .from("discovery_sessions")
      .update({ messages: [] as any, status: "in_progress", completed_at: null })
      .eq("id", sessionId);
    toast.success("New discovery session started");
    await streamReply([], sessionId);
  }

  return (
    <div className="flex flex-col h-[calc(100vh-3.5rem)]" style={{ backgroundColor: "#FAFAF8" }}>
      <StrategyEngineInterstitial
        active={synthesizing || strategyReady}
        done={strategyReady}
        onFadedOut={() => {
          advanceFunnel("strategy").catch(() => {});
          navigate(strategyPath, { replace: true });
        }}
      />
      {showHangTight && !synthesizing && !strategyReady && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center px-6"
          style={{ backgroundColor: "rgba(250, 250, 248, 0.96)" }}
        >
          <div className="max-w-md text-center">
            <div className="inline-flex items-center gap-2 mb-3">
              <Sparkles className="h-4 w-4 text-accent" />
              <span className="text-xs font-semibold uppercase tracking-wider text-accent">MOXIEMO</span>
            </div>
            <h2 className="text-2xl font-semibold text-foreground" style={{ letterSpacing: "-0.01em" }}>
              That is everything I need.
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              I am about to build your strategy now. Hang tight.
            </p>
          </div>
        </div>
      )}
      {lane === null && !completed && !showBuildReview && (
        <div className="flex-1 overflow-y-auto px-4 lg:px-10 py-10" style={{ backgroundColor: "#FAFAF8" }}>
          <div className="max-w-4xl xl:max-w-5xl mx-auto">
            <div className="rounded-2xl border border-border bg-background p-6 lg:p-8 shadow-sm">
              <div className="flex items-center gap-2 mb-2">
                <Sparkles className="h-4 w-4 text-accent" />
                <span className="text-xs font-semibold uppercase tracking-wider text-accent">First, a quick question</span>
              </div>
              <h2 className="text-xl font-semibold mb-1">How would you describe your business model?</h2>
              <p className="text-sm text-muted-foreground mb-5">This helps MOXIEMO tailor the discovery to your business.</p>

              {/* Wait for profile+session to load before showing picker or suggestion */}
              {!sessionLoaded && (
                <div className="space-y-2">
                  {[1,2,3,4,5].map((i) => (
                    <div key={i} className="h-14 rounded-xl bg-muted/40 animate-pulse" />
                  ))}
                </div>
              )}

              {/* Pre-selection from onboarding — show confirm card, member can still change */}
              {sessionLoaded && suggestedLane && !showOtherDetector && (
                <div className="mb-4 rounded-xl border border-accent bg-accent/5 px-4 py-4">
                  <p className="text-sm font-medium mb-0.5">
                    Based on your onboarding answers, I have pre-selected:
                  </p>
                  <p className="text-base font-semibold text-accent mb-3">
                    {suggestedLane === "lane1" && "I sell my expertise directly"}
                    {suggestedLane === "lane2" && "I run a service-based business"}
                    {suggestedLane === "offer_gtm" && "I have an offer to launch"}
                  </p>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      className="bg-accent text-accent-foreground hover:bg-accent/90"
                      onClick={() => chooseLane(suggestedLane)}
                    >
                      Yes, that is right
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setSuggestedLane(null)}
                    >
                      Change it
                    </Button>
                  </div>
                </div>
              )}

              {/* Full picker — shown either when no suggestion or member clicked Change it */}
              {sessionLoaded && (!suggestedLane || showOtherDetector) && (
                !showOtherDetector ? (
                  <div className="grid gap-2">
                    <button
                      onClick={() => chooseLane("lane1")}
                      className="text-left rounded-xl border border-border hover:border-accent hover:bg-accent/5 px-4 py-3 transition"
                    >
                      <div className="font-medium text-sm">I sell my expertise directly</div>
                      <div className="text-xs text-muted-foreground mt-0.5">Coaching, consulting, advisory, or fractional services</div>
                    </button>
                    <button
                      onClick={() => chooseLane("lane2")}
                      className="text-left rounded-xl border border-border hover:border-accent hover:bg-accent/5 px-4 py-3 transition"
                    >
                      <div className="font-medium text-sm">I run a service-based business</div>
                      <div className="text-xs text-muted-foreground mt-0.5">Services delivered through a team or providers</div>
                    </button>
                    <button
                      onClick={() => chooseLane("lane2")}
                      className="text-left rounded-xl border border-border hover:border-accent hover:bg-accent/5 px-4 py-3 transition"
                    >
                      <div className="font-medium text-sm">I operate a platform or marketplace</div>
                      <div className="text-xs text-muted-foreground mt-0.5">Connecting customers with service providers</div>
                    </button>
                    <button
                      onClick={() => chooseLane("offer_gtm")}
                      className="text-left rounded-xl border border-border hover:border-accent hover:bg-accent/5 px-4 py-3 transition"
                    >
                      <div className="font-medium text-sm">I have an offer to launch</div>
                      <div className="text-xs text-muted-foreground mt-0.5">You built the offer. Now we build the go to market that sells it.</div>
                    </button>
                    <button
                      onClick={() => setShowOtherDetector(true)}
                      className="text-left rounded-xl border border-border hover:border-accent hover:bg-accent/5 px-4 py-3 transition"
                    >
                      <div className="font-medium text-sm">Other</div>
                      <div className="text-xs text-muted-foreground mt-0.5">Tell us a bit more about how your business works</div>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <label className="text-sm font-medium">Tell us a little more about how your business works</label>
                    <Textarea
                      value={otherDetectorText}
                      onChange={(e) => setOtherDetectorText(e.target.value)}
                      placeholder="e.g. A 10-person agency delivering branding for retail clients…"
                      className="min-h-[110px]"
                    />
                    <div className="flex items-center gap-2">
                      <Button
                        onClick={() => chooseLane(classifyOtherText(otherDetectorText))}
                        disabled={otherDetectorText.trim().length < 4}
                        className="bg-foreground text-background hover:bg-foreground/90"
                      >
                        Continue
                      </Button>
                      <Button variant="ghost" onClick={() => setShowOtherDetector(false)}>Back</Button>
                    </div>
                  </div>
                )
              )}
            </div>
          </div>
        </div>
      )}
      {lane === "offer_gtm" && offerStage === "gate" && (
        <OfferReadinessGate
          value={offerGate}
          onChange={(next) => {
            setOfferGate(next);
            persistOfferAnswers({ offer_gate: next });
          }}
          onProceed={() => setOfferStage("intake")}
          onSwitchOffer={switchOffer}
        />
      )}
      {lane === "offer_gtm" && offerStage === "intake" && (
        <OfferIntakeForm
          value={offerIntake}
          onChange={setOfferIntake}
          onSubmit={submitOfferIntake}
        />
      )}
      {lane === "offer_gtm" && offerStage === "done" && (
        <OfferGtmHoldingState />
      )}
      {lane !== null && lane !== "offer_gtm" && uploadStage === "gate" && sessionId && (
        <DiscoveryUploadGate
          onSkip={beginChat}
          onComplete={startWithPrefill}
        />
      )}
      {lane !== null && lane !== "offer_gtm" && uploadStage === "summary" && prefillResult && (
        <DiscoveryPrefillSummary
          result={prefillResult}
          onContinue={(edited) => {
            // Merge user edits back into prefillByQRef before chat starts
            const map: Record<number, string> = {};
            for (const [id, ans] of Object.entries(edited)) {
              const q = (PREFILL_ID_TO_Q as Record<string, number>)[id];
              if (q && ans) map[q] = ans;
            }
            prefillByQRef.current = map;
            beginChat();
          }}
          onSkip={beginChat}
          onRetry={() => { setPrefillResult(null); setUploadStage("gate"); }}
        />
      )}
      {lane !== null && (
        (lane === "offer_gtm" ? offerStage === "chat" : uploadStage === "chat")
      ) && (
        <>
      {showWelcome && (
        <div className="border-b border-border bg-accent/5 px-6 lg:px-10 py-4">
          <div className="max-w-4xl xl:max-w-5xl mx-auto flex items-start gap-3">
            <Sparkles className="h-5 w-5 text-accent mt-0.5 flex-shrink-0" />
            <div className="flex-1">
              <p className="font-medium">Welcome to MOXIEMO{welcomeName ? `, ${welcomeName}` : ""}!</p>
              <p className="text-sm text-muted-foreground mt-1">
                Your account is ready. Your best place to start is your marketing strategy. Everything in MOXIEMO flows from here.
              </p>
            </div>
            <button onClick={dismissWelcome} className="text-muted-foreground hover:text-foreground" aria-label="Dismiss">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
      {/* Top progress */}
      <div className="border-b border-border bg-background px-6 lg:px-10 py-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-3">
            <Sparkles className="h-4 w-4 text-accent" />
            <span className="text-sm font-medium">MOXIEMO Discovery</span>
            <span className="text-xs text-muted-foreground">
              {showBuildReview
                ? `All ${sections.length} sections complete`
                : `Section ${currentSection} of ${sections.length}, ${sections[currentSection - 1]}`}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="ghost" size="sm" className="h-7 text-xs gap-1.5">
                  <RotateCcw className="h-3 w-3" /> Restart
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Restart discovery?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This clears your current conversation and starts a fresh discovery using the latest MOXIEMO coaching flow. Your existing strategy (if any) will not be deleted until you complete and synthesize a new one.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={restart}>Restart discovery</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>
        <div className="h-1 w-full rounded-full bg-muted overflow-hidden">
          <div className="h-full bg-accent transition-all duration-500" style={{ width: `${showBuildReview ? 100 : progress}%` }} />
        </div>
      </div>

      {/* One-question-per-screen card area */}
      <div className="flex-1 overflow-y-auto px-4 lg:px-10 pt-6 pb-4" style={{ backgroundColor: "#FAFAF8" }}>
        <div className="mx-auto space-y-4" style={{ maxWidth: 520, minWidth: 0 }}>

          {/* Loading spinner before first question */}
          {messages.length === 0 && loading && (
            <div className="flex items-center gap-3 justify-center py-16">
              <Loader2 className="h-5 w-5 animate-spin text-accent" />
              <span className="text-sm text-muted-foreground">MOXIEMO is getting ready…</span>
            </div>
          )}

          {/* Build-review card (shown when discovery complete, before synthesis) */}
          {showBuildReview && !completed && !synthesizing && (
            <div style={{
              background: "#fff", border: "1.5px solid #E8E4DD", borderRadius: 16,
              padding: "32px 28px", textAlign: "center"
            }}>
              <div style={{
                width: 44, height: 44, borderRadius: "50%", background: "rgba(255,107,92,0.1)",
                display: "flex", alignItems: "center", justifyContent: "center",
                margin: "0 auto 16px"
              }}>
                <CheckCircle2 className="h-5 w-5" style={{ color: "#FF6B5C" }} />
              </div>
              <h3 style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 20, fontWeight: 700, color: "#15171C", margin: "0 0 8px" }}>
                Discovery complete
              </h3>
              <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: "#6B6B6B", margin: "0 0 24px", lineHeight: 1.6 }}>
                MOXIEMO has everything it needs. Tap below to freeze your answers and build your strategy. This cannot be undone.
              </p>
              <button
                onClick={() => { if (pendingSynthHistoryRef.current) synthesize(pendingSynthHistoryRef.current); }}
                style={{
                  background: "#FF6B5C", color: "#fff", border: "none", borderRadius: 10,
                  padding: "12px 28px", fontFamily: "'DM Sans Variable',sans-serif",
                  fontWeight: 700, fontSize: 15, cursor: "pointer",
                  display: "inline-flex", alignItems: "center", gap: 8
                }}
              >
                <CheckCircle2 size={16} /> Build my strategy
              </button>
            </div>
          )}

          {/* Active question card */}
          {messages.length > 0 && !showBuildReview && (
            <div className="rounded-2xl bg-background shadow-sm p-6 space-y-4">

              {/* MOXIEMO badge */}
              <span style={{
                fontSize: "9px", letterSpacing: "0.1em", color: "#FF6B5C",
                backgroundColor: "rgba(255,107,92,0.10)", border: "1px solid rgba(255,107,92,0.25)",
                borderRadius: "999px", padding: "4px 10px", fontWeight: 600,
                textTransform: "uppercase" as const, display: "inline-block",
              }}>
                ◈ MOXIEMO DISCOVERY
              </span>

              {/* Coaching nudge banner */}
              {isCoachingTurn && coachingNudge && (
                <div className="rounded-xl border border-accent/25 px-4 py-3" style={{ backgroundColor: "rgba(255,107,92,0.06)" }}>
                  <p className="text-[10px] font-semibold uppercase tracking-widest mb-1" style={{ color: "#FF6B5C" }}>
                    Let me push you a little further
                  </p>
                  <p className="text-sm leading-relaxed text-foreground">{coachingNudge}</p>
                </div>
              )}

              {/* Question text — MOXIEMO streaming or settled */}
              {loading && messages[messages.length - 1]?.role === "assistant" && !messages[messages.length - 1]?.content ? (
                <div className="flex items-center gap-2 py-2">
                  <span className="inline-block h-2 w-2 rounded-full bg-accent animate-bounce" style={{ animationDelay: "0ms" }} />
                  <span className="inline-block h-2 w-2 rounded-full bg-accent animate-bounce" style={{ animationDelay: "150ms" }} />
                  <span className="inline-block h-2 w-2 rounded-full bg-accent animate-bounce" style={{ animationDelay: "300ms" }} />
                </div>
              ) : (
                <h2 className="text-lg font-semibold leading-snug text-foreground">
                  {isCoachingTurn
                    ? lastStandardQuestionRef.current
                    : stripModeTag(messages.filter(m => m.role === "assistant" && m.content).slice(-1)[0]?.content ?? "")}
                </h2>
              )}

              {/* Option buttons for Q20 (revenue range) */}
              {showRevenueOptions && !loading && (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    {REVENUE_OPTIONS.map((opt) => (
                      <button
                        key={opt}
                        onClick={() => setInput(opt)}
                        className={cn(
                          "px-3 py-2 text-sm rounded-lg border transition-colors",
                          input === opt
                            ? "border-accent bg-accent text-accent-foreground"
                            : "border-border hover:border-accent/60 hover:bg-accent/5"
                        )}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={skipQuestion}
                    className="text-xs text-muted-foreground hover:text-foreground hover:underline underline-offset-2"
                  >
                    Skip this question
                  </button>
                </div>
              )}

              {/* Option buttons for Q21 (biggest challenge) */}
              {showChallengeOptions && !loading && (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    {CHALLENGE_OPTIONS.map((opt) => (
                      <button
                        key={opt}
                        onClick={() => setInput(opt)}
                        className={cn(
                          "px-3 py-2 text-sm rounded-lg border transition-colors",
                          input === opt
                            ? "border-accent bg-accent text-accent-foreground"
                            : "border-border hover:border-accent/60 hover:bg-accent/5"
                        )}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={skipQuestion}
                    className="text-xs text-muted-foreground hover:text-foreground hover:underline underline-offset-2"
                  >
                    Skip this question
                  </button>
                </div>
              )}

              {/* Free-text textarea for all other questions */}
              {!showRevenueOptions && !showChallengeOptions && (
                <Textarea
                  ref={textareaRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
                  placeholder={loading ? "MOXIEMO is responding…" : "Type your answer…"}
                  disabled={loading}
                  rows={4}
                  className="resize-none focus-visible:ring-accent/30 min-h-[140px] text-[15px]"
                />
              )}

              {/* Inline error */}
              {inlineError && (
                <div role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-700">
                  {inlineError}
                </div>
              )}

              {/* Example block */}
              {exampleText && (
                <div className="rounded-xl border bg-background px-4 py-3 relative" style={{ borderColor: "rgba(255,107,92,0.25)", backgroundColor: "rgba(255,107,92,0.03)" }}>
                  <button
                    onClick={() => setExampleText(null)}
                    className="absolute top-2 right-2 p-0.5 rounded hover:bg-black/5"
                    aria-label="Dismiss example"
                  >
                    <X className="h-3.5 w-3.5 text-muted-foreground" />
                  </button>
                  <p className="text-[10px] font-semibold uppercase tracking-widest mb-1.5" style={{ color: "#FF6B5C" }}>
                    Example answer
                  </p>
                  <p className="text-sm leading-relaxed text-foreground pr-5">{exampleText}</p>
                </div>
              )}

              {/* Help panel */}
              {showHelpPanel && currentHint && (
                <div className="rounded-xl border bg-background px-4 py-3 relative">
                  <button
                    onClick={() => setShowHelpPanel(false)}
                    className="absolute top-2 right-2 p-0.5 rounded hover:bg-black/5"
                    aria-label="Dismiss help"
                  >
                    <X className="h-3.5 w-3.5 text-muted-foreground" />
                  </button>
                  <p className="text-[10px] font-semibold uppercase tracking-widest mb-1.5" style={{ color: "#FF6B5C" }}>
                    How to think about this
                  </p>
                  <p className="text-sm leading-relaxed text-foreground pr-5">{currentHint}</p>
                </div>
              )}

              {/* Skip optional — shown when all 15 core questions are done but AI hasn't fired STRATEGY_COMPLETE yet */}
              {!isLane2 && !isLane3 && answered >= TOTAL_QUESTIONS && !loading && (
                <div className="rounded-xl px-4 py-3 flex items-center justify-between" style={{ backgroundColor: "rgba(255,107,92,0.06)", border: "1px solid rgba(255,107,92,0.2)" }}>
                  <p className="text-sm text-foreground">
                    This question is optional. Ready to build your strategy?
                  </p>
                  <button
                    onClick={() => {
                      const h: Msg[] = [...messages, { role: "user", content: "skip" }];
                      setMessages(h);
                      pendingSynthHistoryRef.current = h;
                      setShowBuildReview(true);
                    }}
                    className="ml-4 flex-shrink-0 text-sm font-semibold px-4 py-2 rounded-full"
                    style={{ backgroundColor: "#FF6B5C", color: "#fff" }}
                  >
                    Build my strategy →
                  </button>
                </div>
              )}

              {/* Action row */}
              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-4">
                  {examplesByKey.has(Q_TO_STABLE_KEY[latestAssistantQ]) && !isCoachingTurn && !loading && !exampleText && (
                    <button
                      onClick={fetchExample}
                      className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
                    >
                      <Lightbulb className="h-3.5 w-3.5" />
                      Show me an example
                    </button>
                  )}
                  {currentHint && !loading && !showHelpPanel && (
                    <button
                      onClick={() => setShowHelpPanel(true)}
                      className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
                    >
                      <HelpCircle className="h-3.5 w-3.5" />
                      How to think about this
                    </button>
                  )}
                </div>
                <Button
                  onClick={send}
                  disabled={loading || cooldown || (!input.trim() && !inlineError)}
                  className="h-9 px-5 rounded-full text-sm font-medium"
                  style={{ backgroundColor: "#FF6B5C", color: "#fff" }}
                >
                  {loading
                    ? <Loader2 className="h-4 w-4 animate-spin" />
                    : "Continue →"}
                </Button>
              </div>

            </div>
          )}

        </div>
      </div>
        </>
      )}
    </div>
  );
}
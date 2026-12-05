import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams, useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useBrand } from "@/hooks/useBrand";
import { useAppProgress } from "@/hooks/useAppProgress";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { MoxieLogo } from "@/components/MoxieLogo";
import { ArrowUp, Sparkles, CheckCircle2, Loader2, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { aiErrorMessage } from "@/lib/aiErrors";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { StrategyEngineInterstitial } from "@/components/StrategyEngineInterstitial";
import { DiscoveryUploadGate, DiscoveryPrefillSummary, type PrefillResult } from "@/components/discovery/DiscoveryUploadGate";
import { NeedHelpButton } from "@/components/discovery/NeedHelpButton";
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
const TOTAL_QUESTIONS = 16;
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

type UserContext = { firstName?: string; role?: string; businessName?: string };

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
  const scrollRef = useRef<HTMLDivElement>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const lastHistoryRef = useRef<Msg[] | null>(null);
  const [synthFailed, setSynthFailed] = useState(false);
  const lastSynthHistoryRef = useRef<Msg[] | null>(null);
  const [cooldown, setCooldown] = useState(false);
  const autoRetryRef = useRef<number | null>(null);
  const autoRetryCountRef = useRef<number>(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const streamAbortRef = useRef<AbortController | null>(null);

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
  // Latest [Q:N] tag from the most recent assistant message, this is the
  // source of truth for "which question is the user looking at right now".
  let latestAssistantQ = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role !== "assistant") continue;
    const m = Q_TAG_RE.exec(messages[i].content);
    if (m) { latestAssistantQ = parseInt(m[1], 10) || 0; break; }
  }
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
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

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

      const ctx: UserContext = {
        firstName: (profile?.full_name || "").split(" ")[0] || "there",
        role: profile?.role || undefined,
        businessName: profile?.business_name || undefined,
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
            navigate(strategyPath);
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
        if (data.status === "completed") setCompleted(true);
        if (!data.messages || (data.messages as any[]).length === 0) {
          // New / empty session, show the upload gate before starting the conversation.
          setUploadStage("gate");
        } else {
          setUploadStage("chat");
        }
      } else {
        const { data: created, error } = await supabase.from("discovery_sessions").insert({ user_id: user.id, ...(brandId ? { brand_id: brandId } : {}) }).select().single();
        if (error || !created) return toast.error(error?.message ?? "Failed to create session");
        setSessionId(created.id);
        if (derived) setSuggestedLane(derived);
        setUploadStage("gate");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return () => { streamAbortRef.current?.abort(); };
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

  function switchOffer() {
    setOfferGate({ can_deliver: null, has_demand: null, is_priced: null });
    setOfferIntake(emptyIntake);
    offerIntakeRef.current = emptyIntake;
    if (sessionId) {
      supabase
        .from("discovery_sessions")
        .update({ answers: {} as any })
        .eq("id", sessionId);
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
              setMessages((prev) => {
                const updated = [...prev];
                updated[updated.length - 1] = { role: "assistant", content: assistantText };
                return updated;
              });
            }
          } catch {
            // Skip malformed lines
          }
        }
        if (streamError) throw new Error(streamError);
      }

      const isComplete = assistantText.includes("<STRATEGY_COMPLETE>") || assistantText.includes("<DISCOVERY_COMPLETE>");
      const cleanText = assistantText.replace(/<STRATEGY_COMPLETE>|<DISCOVERY_COMPLETE>/g, "").trim();
      const finalAssistant: Msg = { role: "assistant", content: cleanText };
      const newHistory = [...history, finalAssistant];
      if (isComplete) {
        setMessages((prev) => {
          const copy = [...prev];
          copy[copy.length - 1] = finalAssistant;
          return copy;
        });
        setCompleted(true);
      } else {
        setMessages(newHistory);
      }
      await persist(newHistory, sid, isComplete);
      if (isComplete) {
        // Hard gate: MOXIEMO must not trigger synthesis before minimum questions answered.
        // Lane 2 uses latestAssistantQ (Q-tag in assistant messages) as the authoritative
        // question counter — same logic as the progress bar. Lane 1 uses user message count.
        // Lane 3 (offer_gtm) uses user message count.
        const currentLane = laneRef.current;
        let latestQ = 0;
        for (let i = newHistory.length - 1; i >= 0; i--) {
          if (newHistory[i].role !== "assistant") continue;
          const qm = Q_TAG_RE.exec(newHistory[i].content);
          if (qm) { latestQ = parseInt(qm[1], 10) || 0; break; }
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
      autoRetryCountRef.current = 0; // reset on success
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
      const raw = typeof e?.message === "string" ? e.message : "";
      const message = raw.includes("MOXIEMO")
        ? raw
        : "MOXIEMO is thinking, just a moment...";
      setInlineError(message);
      // Auto-retry with 15s delay, max 2 attempts — then ask user to tap Send.
      if (message.includes("thinking") && lastHistoryRef.current && sid && autoRetryCountRef.current < 2) {
        autoRetryCountRef.current += 1;
        if (autoRetryRef.current) window.clearTimeout(autoRetryRef.current);
        autoRetryRef.current = window.setTimeout(() => {
          autoRetryRef.current = null;
          if (lastHistoryRef.current) {
            setInlineError(null);
            streamReply(lastHistoryRef.current, sid);
          }
        }, 15000);
      } else if (autoRetryCountRef.current >= 2) {
        // Reset counter and show a persistent message asking user to retry manually.
        autoRetryCountRef.current = 0;
        setInlineError("MOXIEMO is taking longer than usual. Tap Send to try again.");
      }
    } finally {
      setLoading(false);
      // 800ms cooldown so users can't fire the next question before the previous call clears.
      setCooldown(true);
      window.setTimeout(() => setCooldown(false), 800);
    }
  }

  async function send() {
    if (loading || cooldown || !sessionId) return;
    const text = input.trim();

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

  async function synthesize(history: Msg[]) {
    setSynthesizing(true);
    setSynthFailed(false);
    lastSynthHistoryRef.current = history;

    try {
      await persist(history, sessionId!, true);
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
          console.log("[synthesize] 409 duplicate in-flight — polling for completion");
          for (let i = 0; i < 48; i++) {
            await new Promise((r) => setTimeout(r, 10_000));
            const { data: poll } = await supabase
              .from("discovery_sessions")
              .select("synthesis_status")
              .eq("id", sessionId!)
              .maybeSingle();
            const st = (poll as any)?.synthesis_status;
            if (st === "completed") {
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
        console.log("[synthesize] stream ended without complete — DB synthesis_status:", synthStatus, "last_error:", synthError);
        if (synthStatus === "completed") {
          refreshProgress();
          setStrategyReady(true);
          return;
        }
        throw new Error(synthError || "Stream ended without completion");
      }

      refreshProgress();
      setStrategyReady(true);
    } catch (e: any) {
      console.error("synthesize error:", e);
      // Don't show a failure screen — stay on the interstitial and poll DB.
      // Synthesis may have succeeded in the background even if the SSE connection dropped.
      // Poll every 10s for up to 10 minutes; auto-retry once if still failed.
      let retried = false;
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 10_000));
        const { data: poll } = await supabase
          .from("discovery_sessions")
          .select("synthesis_status")
          .eq("id", sessionId!)
          .maybeSingle();
        const st = (poll as any)?.synthesis_status;
        if (st === "completed") {
          refreshProgress();
          setStrategyReady(true);
          return;
        }
        if ((st === "failed" || st === null || st === undefined) && !retried) {
          retried = true;
          // Auto-retry once silently — edge function will be in a new 5-min idempotency window
          synthesize(lastSynthHistoryRef.current ?? messages);
          return;
        }
      }
      // 10 minutes passed with no result — only now show something went wrong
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
    setCompleted(false);
    setMessages([]);
    await supabase
      .from("discovery_sessions")
      .update({ messages: [] as any, status: "in_progress", completed_at: null })
      .eq("id", sessionId);
    toast.success("New discovery session started", {
      description: `Session ${sessionId.slice(0, 8)} · 3-attempt coaching flow active`,
    });
    await streamReply([], sessionId);
  }

  return (
    <div className="flex flex-col h-[calc(100vh-3.5rem)]" style={{ backgroundColor: "#FAFAF8" }}>
      <StrategyEngineInterstitial
        active={synthesizing || strategyReady}
        done={strategyReady}
        onFadedOut={() => { setSynthesizing(false); setStrategyReady(false); }}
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
      {lane === null && !completed && (
        <div className="flex-1 overflow-y-auto px-4 lg:px-10 py-10" style={{ backgroundColor: "#FAFAF8" }}>
          <div className="max-w-4xl xl:max-w-5xl mx-auto">
            <div className="rounded-2xl border border-border bg-background p-6 lg:p-8 shadow-sm">
              <div className="flex items-center gap-2 mb-2">
                <Sparkles className="h-4 w-4 text-accent" />
                <span className="text-xs font-semibold uppercase tracking-wider text-accent">First, a quick question</span>
              </div>
              <h2 className="text-xl font-semibold mb-1">How would you describe your business model?</h2>
              <p className="text-sm text-muted-foreground mb-5">This helps MOXIEMO tailor the discovery to your business.</p>

              {/* Pre-selection from onboarding — show confirm card, member can still change */}
              {suggestedLane && !showOtherDetector && (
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
              {(!suggestedLane || showOtherDetector) && (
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
        />
      )}
      {lane !== null && (
        (lane === "offer_gtm" ? offerStage === "chat" : uploadStage === "chat")
      ) && (
        <>
      <NeedHelpButton
        currentQuestion={Math.min(answered + 1, total)}
        totalQuestions={total}
        firstName={userContext?.firstName}
        lane={lane}
      />
      {(
        <>
      {showWelcome && (
        <div className="border-b border-border bg-accent/5 px-6 lg:px-10 py-4">
          <div className="max-w-4xl xl:max-w-5xl mx-auto flex items-start gap-3">
            <span className="text-xl">🎉</span>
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
              {completed || showBuildReview
                ? `All ${sections.length} sections complete`
                : `Section ${currentSection} of ${sections.length}, ${sections[currentSection - 1]}`}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs font-medium text-muted-foreground">
              {completed || showBuildReview
                ? `${total}/${total} answered`
                : `${answeredDisplay}/${total} answered${!isLane2 && answered >= REQUIRED_QUESTIONS && answered < TOTAL_QUESTIONS ? " · bonus questions" : ""}`}
            </span>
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
                    This clears your current conversation and starts a fresh discovery using the latest MOXIEMO coaching flow. Your existing strategy (if any) won't be deleted until you complete and synthesize a new one.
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
          <div className="h-full bg-accent transition-all duration-500" style={{ width: `${completed || showBuildReview ? 100 : progress}%` }} />
        </div>
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 lg:px-10 py-8" style={{ backgroundColor: "#FAFAF8" }}>
        <div className="max-w-4xl xl:max-w-5xl mx-auto space-y-5">
          {messages.length > 0 && (
            <div className="flex justify-start mb-1">
              <span
                style={{
                  fontSize: "9px",
                  letterSpacing: "0.1em",
                  color: "#FF6B5C",
                  backgroundColor: "rgba(255,107,92,0.10)",
                  border: "1px solid rgba(255,107,92,0.25)",
                  borderRadius: "999px",
                  padding: "4px 10px",
                  fontWeight: 600,
                  textTransform: "uppercase",
                }}
              >
                ◈ MOXIEMO DISCOVERY
              </span>
            </div>
          )}
          {messages.filter((m, i) => m.role === "user" || m.content || (i === messages.length - 1 && !completed)).map((m, i) => {
            const isUser = m.role === "user";
            const isEmpty = !m.content;
            return (
              <div key={i} className={cn("flex gap-2 items-end", isUser ? "justify-end" : "justify-start")}>
                {!isUser && (
                  <div
                    className="flex items-center justify-center flex-shrink-0"
                    style={{
                      height: 28,
                      width: 28,
                      borderRadius: "9999px",
                      backgroundColor: "#FF6B5C",
                      color: "#fff",
                      fontSize: 13,
                      fontWeight: 600,
                      lineHeight: 1,
                    }}
                  >
                    M
                  </div>
                )}
                <div
                  className="px-4 py-3 text-[15px] leading-relaxed whitespace-pre-wrap"
                  style={{
                    maxWidth: "72%",
                    backgroundColor: isUser ? "#FF6B5C" : "#FFFFFF",
                    color: isUser ? "#FFFFFF" : "#15171C",
                    borderRadius: isUser ? "16px 16px 4px 16px" : "4px 16px 16px 16px",
                    boxShadow: isUser ? "none" : "0 1px 6px rgba(0,0,0,0.07)",
                  }}
                >
                  {isEmpty && !isUser ? (
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="inline-block rounded-full"
                        style={{ height: 6, width: 6, backgroundColor: "#FF6B5C", animation: "bounce 1.2s ease-in-out infinite", animationDelay: "0s" }}
                      />
                      <span
                        className="inline-block rounded-full"
                        style={{ height: 6, width: 6, backgroundColor: "#FF6B5C", animation: "bounce 1.2s ease-in-out infinite", animationDelay: "0.2s" }}
                      />
                      <span
                        className="inline-block rounded-full"
                        style={{ height: 6, width: 6, backgroundColor: "#FF6B5C", animation: "bounce 1.2s ease-in-out infinite", animationDelay: "0.4s" }}
                      />
                    </span>
                  ) : isUser ? m.content : stripModeTag(m.content)}
                </div>
              </div>
            );
          })}
          {synthesizing && (
            <div className="flex items-center gap-3 justify-center text-sm text-muted-foreground py-6">
              <Loader2 className="h-4 w-4 animate-spin text-accent" />
              <span className="inline-flex items-center gap-1">
                MOXIEMO is building your strategy
                <span className="inline-flex gap-0.5 ml-1">
                  <span className="h-1 w-1 rounded-full bg-muted-foreground animate-bounce" style={{ animationDelay: "0ms" }} />
                  <span className="h-1 w-1 rounded-full bg-muted-foreground animate-bounce" style={{ animationDelay: "150ms" }} />
                  <span className="h-1 w-1 rounded-full bg-muted-foreground animate-bounce" style={{ animationDelay: "300ms" }} />
                </span>
              </span>
            </div>
          )}
          {completed && !showBuildReview && !synthesizing && !synthFailed && (
            <div className="flex items-center justify-center pt-4">
              <Button onClick={() => navigate("/app/strategy")} className="bg-foreground text-background hover:bg-foreground/90 h-11 rounded-lg">
                <CheckCircle2 className="mr-2 h-4 w-4 text-accent" /> View your strategy
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Review screen: shown after discovery completes, before synthesis fires */}
      {showBuildReview && !synthesizing && (
        <div
          className="border-t border-border px-4 lg:px-10 py-8"
          style={{ backgroundColor: "#FAFAF8" }}
        >
          <div className="max-w-4xl xl:max-w-5xl mx-auto flex flex-col items-center gap-4 text-center">
            <div
              style={{
                width: 48, height: 48, borderRadius: "9999px",
                backgroundColor: "rgba(255,107,92,0.12)",
                display: "flex", alignItems: "center", justifyContent: "center",
              }}
            >
              <CheckCircle2 style={{ color: "#FF6B5C" }} className="h-6 w-6" />
            </div>
            <div>
              <p className="font-semibold text-[17px]" style={{ color: "#15171C" }}>
                Discovery complete
              </p>
              <p className="mt-1 text-sm" style={{ color: "rgba(21,23,28,0.60)", maxWidth: 360 }}>
                MOXIEMO has everything it needs. When you are ready, press the button below and your strategy will be built in about 30 seconds.
              </p>
            </div>
            <button
              onClick={async () => {
                const history = pendingSynthHistoryRef.current;
                if (!history) return;
                setShowBuildReview(false);
                setShowHangTight(true);
                await new Promise((res) => setTimeout(res, 1800));
                setShowHangTight(false);
                await synthesize(history);
              }}
              style={{
                marginTop: 4,
                padding: "12px 32px",
                borderRadius: 10,
                backgroundColor: "#FF6B5C",
                color: "#fff",
                fontWeight: 700,
                fontSize: 15,
                border: "none",
                cursor: "pointer",
              }}
            >
              Build my strategy
            </button>
          </div>
        </div>
      )}

      {/* Composer */}
      {!completed && !showBuildReview && (
        <div className="border-t border-border px-4 lg:px-10 py-4" style={{ backgroundColor: "#FAFAF8" }}>
          <div className="max-w-4xl xl:max-w-5xl mx-auto">
            {inlineError && (
              <div
                role="status"
                className="mb-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300"
              >
                {inlineError}
              </div>
            )}
            <div
              className="flex items-end gap-2 rounded-2xl p-2 transition bg-white"
              style={{
                border: "1px solid #FF6B5C",
                boxShadow: "0 0 0 3px rgba(255,107,92,0.10)",
              }}
            >
              <Textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={loading ? "MOXIEMO is responding…" : "Type your answer…"}
                disabled={loading}
                rows={1}
                className="resize-none border-0 bg-transparent focus-visible:ring-0 min-h-[120px] lg:min-h-[100px] max-h-[300px] overflow-y-auto text-[15px] flex-1"
              />
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    onClick={send}
                    disabled={loading || cooldown || (!input.trim() && !inlineError)}
                    size="icon"
                    className="h-9 w-9 rounded-full flex-shrink-0 self-end hover:opacity-90"
                    style={{ backgroundColor: "#FF6B5C", color: "#FFFFFF" }}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent className="hidden lg:block">Click to submit</TooltipContent>
              </Tooltip>
            </div>
            <p
              className="mt-2 text-center"
              style={{ fontSize: "11px", color: "rgba(21,23,28,0.50)" }}
            >
              Press → to submit your answer
            </p>
          </div>
        </div>
      )}
        </>
      )}
        </>
      )}
    </div>
  );
}
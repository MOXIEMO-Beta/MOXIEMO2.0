import { useState, useEffect, useCallback } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Loader2, RotateCcw, History, ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { PageLoader } from "@/components/ui/PageLoader";

// ─── Design tokens (matches brand, keeps Admin self-contained) ────────────────
const C = {
  coral: "#FF6B5C", navy: "#14243D", paper: "#F7F5F1",
  warmPaper: "#F4F2ED", white: "#FFFFFF", ink: "#15171C",
  muted: "#6B6B6B", sage: "#B8C5A6", border: "#E8E4DD",
  green: "#22C55E", red: "#EF4444", amber: "#F59E0B",
};

// ─── Types ────────────────────────────────────────────────────────────────────

type AdminTab = "members" | "strategies" | "health" | "flags" | "reservations" | "playbook" | "content" | "questions";

type Member = {
  id: string;
  full_name: string | null;
  business_name: string | null;
  email: string | null;
  plan: string | null;
  subscription_status: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  current_period_end: string | null;
  is_admin: boolean | null;
  created_at: string | null;
};

type FlagRow = {
  key: string;
  enabled: boolean;
  description: string | null;
};

type PlaybookRule = {
  id: string;
  version: number;
  rule_key: string;
  rule_text: string;
  why_line: string;
  conflict_priority: number;
  is_active: boolean;
  updated_at: string;
};

type PlaybookRuleVersion = {
  id: string;
  rule_id: string;
  version: number;
  rule_text: string;
  why_line: string;
  conflict_priority: number;
  is_active: boolean;
  saved_at: string;
};

type PlaybookEditState = {
  rule_text: string;
  why_line: string;
  conflict_priority: number;
  is_active: boolean;
};

type GateCoachingRow = {
  id: string;
  goal_key: string;
  question_number: number;
  heading: string;
  body: string;
  action_line: string;
  return_line: string;
  updated_at: string;
};

type CoachingEditState = {
  heading: string;
  body: string;
  action_line: string;
  return_line: string;
};

type QuestionRow = {
  id: string;
  stable_key: string;
  sort_order: number;
  is_active: boolean;
};

type QuestionExample = {
  id: string;
  question_id: string;
  business_type: "E" | "G" | "R";
  example_text: string;
};

type ExampleEditState = {
  E: string;
  G: string;
  R: string;
};

// ─── Static label maps ────────────────────────────────────────────────────────

const PLAN_LABELS: Record<string, { label: string; color: string }> = {
  clarity:  { label: "Clarity",  color: C.coral },
  momentum: { label: "Momentum", color: C.navy  },
};

const SUB_LABELS: Record<string, { label: string; color: string }> = {
  active:    { label: "Active",    color: C.green },
  trialing:  { label: "Trialing",  color: C.amber },
  inactive:  { label: "Inactive",  color: C.muted },
  canceled:  { label: "Canceled",  color: C.red   },
  cancelled: { label: "Canceled",  color: C.red   },
  past_due:  { label: "Past due",  color: C.amber },
};

const GOAL_LABELS: Record<string, string> = {
  first_100:       "First 100 customers",
  grow_visibility: "Grow my visibility",
  launch_offer:    "Launch an offer",
};

const QUESTION_LABELS: Record<string, string> = {
  q_transformation:   "What transformation do you deliver?",
  q_ideal_client:     "Who is your ideal client?",
  q_pain_point:       "What pain point do you solve?",
  q_differentiation:  "How are you different?",
  q_c6_guardrails:    "What do you NOT do (guardrails)?",
};

const Q_LABELS: Record<number, { first_100: string; launch_offer: string }> = {
  1: {
    first_100:    "Can a stranger sign up / download / buy it this week?",
    launch_offer: "Can you deliver this offer right now?",
  },
  2: {
    first_100:    'Can you finish: "It helps ___ do ___"?',
    launch_offer: "Has anyone paid for it or committed to it yet?",
  },
  3: {
    first_100:    "Can you name ten real people (or places full of them) who have this problem?",
    launch_offer: "Does it have a price?",
  },
};

// ─── Shared style primitives ──────────────────────────────────────────────────

const card: React.CSSProperties  = { background: C.white, border: `1.5px solid ${C.border}`, borderRadius: 14, padding: 20 };
const th: React.CSSProperties    = { fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.07em", textTransform: "uppercase" as const, color: C.muted, padding: "10px 16px", textAlign: "left" as const, borderBottom: `1.5px solid ${C.border}`, background: C.warmPaper };
const td: React.CSSProperties    = { fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.ink, padding: "12px 16px", borderBottom: `1px solid ${C.border}` };
const label: React.CSSProperties = { fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase" as const, color: C.muted, display: "block", marginBottom: 4 };
const inputStyle: React.CSSProperties = { width: "100%", fontFamily: "'DM Sans',sans-serif", fontSize: 13, border: `1.5px solid ${C.border}`, borderRadius: 8, padding: "8px 12px", background: C.white, outline: "none", boxSizing: "border-box" as const };
const textareaStyle: React.CSSProperties = { ...inputStyle, resize: "vertical" as const };

function pill(text: string, color: string) {
  return (
    <span style={{ background: color + "22", color, border: `1px solid ${color}44`, borderRadius: 20, padding: "2px 10px", fontSize: 11, fontWeight: 700, fontFamily: "'DM Sans Variable',sans-serif", whiteSpace: "nowrap" as const }}>
      {text}
    </span>
  );
}

function relativeTime(iso: string | null) {
  if (!iso) return "—";
  const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diff < 60)         return "just now";
  if (diff < 3600)       return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400)      return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)}d ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function Admin() {
  const { user, isAdmin, loading: authLoading } = useAuth();

  const [tab, setTab]               = useState<AdminTab>("members");
  const [pageLoading, setPageLoading] = useState(true);

  // Members
  const [members, setMembers]       = useState<Member[]>([]);
  const [search, setSearch]         = useState("");
  const [changingPlan, setChangingPlan] = useState<string | null>(null);

  // Feature flags
  const [flags, setFlags]           = useState<FlagRow[]>([]);
  const [savingFlag, setSavingFlag] = useState<string | null>(null);

  // Reservations
  const [reservations, setReservations] = useState<unknown[]>([]);

  // Playbook rules
  const [playbookRules, setPlaybookRules]   = useState<PlaybookRule[]>([]);
  const [editingRuleId, setEditingRuleId]   = useState<string | null>(null);
  const [editState, setEditState]           = useState<PlaybookEditState | null>(null);
  const [savingRule, setSavingRule]         = useState<string | null>(null);
  const [restoringRule, setRestoringRule]   = useState<string | null>(null);
  const [deletingRule, setDeletingRule]     = useState<string | null>(null);
  const [ruleHistory, setRuleHistory]       = useState<Record<string, PlaybookRuleVersion[]>>({});
  const [openHistoryId, setOpenHistoryId]   = useState<string | null>(null);
  const [loadingHistoryId, setLoadingHistoryId] = useState<string | null>(null);
  const [addingRule, setAddingRule]         = useState(false);
  const [savingNewRule, setSavingNewRule]   = useState(false);
  const [newRule, setNewRule]               = useState({ rule_key: "", rule_text: "", why_line: "", conflict_priority: 10, is_active: true });

  // Strategies
  const [strategies, setStrategies] = useState<unknown[]>([]);
  const [resynthesizing, setResynthesizing] = useState<string | null>(null);

  // Health
  const [healthJobs, setHealthJobs] = useState<unknown[]>([]);

  // Gate coaching
  const [coachingRows, setCoachingRows]           = useState<GateCoachingRow[]>([]);
  const [editingCoachingId, setEditingCoachingId] = useState<string | null>(null);
  const [coachingEditState, setCoachingEditState] = useState<CoachingEditState | null>(null);
  const [savingCoaching, setSavingCoaching]       = useState<string | null>(null);
  const [deletingCoaching, setDeletingCoaching]   = useState<string | null>(null);
  const [addingCoaching, setAddingCoaching]       = useState(false);
  const [savingNewCoaching, setSavingNewCoaching] = useState(false);
  const [newCoaching, setNewCoaching]             = useState({ goal_key: "", question_number: 1, heading: "", body: "", action_line: "", return_line: "" });

  // Questions + examples
  const [questions, setQuestions]               = useState<QuestionRow[]>([]);
  const [questionExamples, setQuestionExamples] = useState<QuestionExample[]>([]);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [exampleEditState, setExampleEditState]   = useState<ExampleEditState | null>(null);
  const [savingExample, setSavingExample]         = useState<string | null>(null);

  // ── Data loaders ─────────────────────────────────────────────────────────────

  const loadMembers = useCallback(async () => {
    const { data, error } = await supabase
      .from("profiles")
      .select("id,email,full_name,business_name,plan,subscription_status,stripe_customer_id,stripe_subscription_id,current_period_end,is_admin,created_at")
      .order("created_at", { ascending: false });
    if (error) toast.error("Failed to load members.");
    setMembers((data ?? []) as Member[]);
  }, []);

  const loadFlags = useCallback(async () => {
    const { data, error } = await supabase.from("feature_flags").select("*").order("key");
    if (error) toast.error("Failed to load feature flags.");
    setFlags((data ?? []) as FlagRow[]);
  }, []);

  const loadReservations = useCallback(async () => {
    const { data, error } = await supabase
      .from("reservations")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) toast.error("Failed to load reservations.");
    setReservations(data ?? []);
  }, []);

  const loadPlaybookRules = useCallback(async () => {
    const { data, error } = await (supabase.from("playbook_rules") as ReturnType<typeof supabase.from>)
      .select("id,version,rule_key,rule_text,why_line,conflict_priority,is_active,updated_at")
      .order("conflict_priority", { ascending: true });
    if (error) toast.error("Failed to load playbook rules.");
    setPlaybookRules((data ?? []) as PlaybookRule[]);
  }, []);

  const loadStrategies = useCallback(async () => {
    const { data, error } = await (supabase.from("strategies") as ReturnType<typeof supabase.from>)
      .select("id,user_id,brand_id,strategy_lane,created_at,updated_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) toast.error("Failed to load strategies.");
    setStrategies(data ?? []);
  }, []);

  const resynthesizeStrategy = useCallback(async (strategyUserId: string, strategyId: string) => {
    setResynthesizing(strategyId);
    try {
      // Find the most recent completed discovery session for this user
      const { data: sessions } = await (supabase.from("discovery_sessions") as ReturnType<typeof supabase.from>)
        .select("id,messages")
        .eq("user_id", strategyUserId)
        .eq("status", "completed")
        .order("updated_at", { ascending: false })
        .limit(1);
      const session = (sessions ?? [])[0] as { id: string; messages: unknown } | undefined;
      if (!session) {
        toast.error("No completed discovery session found for this user.");
        return;
      }
      const msgs = Array.isArray(session.messages) ? session.messages : [];
      const transcript = msgs.map((m: any) => `${m.role}: ${m.content}`).join("\n");
      const { data: sd } = await supabase.auth.getSession();
      const token = sd?.session?.access_token;
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
      const supabaseKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY) as string;
      const resp = await fetch(`${supabaseUrl}/functions/v1/synthesize-strategy`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "text/event-stream",
          ...(supabaseKey ? { apikey: supabaseKey } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ sessionId: session.id, transcript }),
      });
      if (!resp.ok || !resp.body) {
        toast.error(`Re-synthesize failed (${resp.status}).`);
        return;
      }
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let errMsg: string | null = null;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        for (const line of buf.split("\n")) {
          if (!line.startsWith("data: ")) continue;
          const raw = line.slice(6).trim();
          if (!raw || raw === "[DONE]") continue;
          try {
            const evt = JSON.parse(raw);
            if (evt.type === "error") errMsg = evt.message || "synthesis error";
          } catch { /* ignore partial */ }
        }
        buf = buf.split("\n").pop() ?? "";
      }
      if (errMsg) {
        toast.error("Re-synthesize failed: " + errMsg);
        return;
      }
      toast.success("Strategy re-synthesized.");
      await loadStrategies();
    } catch (e: any) {
      toast.error(e?.message ?? "Re-synthesize failed");
    } finally {
      setResynthesizing(null);
    }
  }, [loadStrategies]);

  const loadHealth = useCallback(async () => {
    const { data, error } = await (supabase.from("generation_jobs") as ReturnType<typeof supabase.from>)
      .select("id,job_type,status,model,cost_usd,duration_ms,created_at,error_detail")
      .in("status", ["failed", "running"])
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) toast.error("Failed to load health jobs.");
    setHealthJobs(data ?? []);
  }, []);

  const loadQuestions = useCallback(async () => {
    const [{ data: qs }, { data: exs }] = await Promise.all([
      (supabase.from("questions") as ReturnType<typeof supabase.from>)
        .select("id,stable_key,sort_order,is_active")
        .eq("is_active", true)
        .order("sort_order"),
      (supabase.from("question_examples") as ReturnType<typeof supabase.from>)
        .select("id,question_id,business_type,example_text"),
    ]);
    setQuestions((qs ?? []) as QuestionRow[]);
    setQuestionExamples((exs ?? []) as QuestionExample[]);
  }, []);

  const loadCoaching = useCallback(async () => {
    const { data, error } = await (supabase.from("gate_coaching") as ReturnType<typeof supabase.from>)
      .select("id,goal_key,question_number,heading,body,action_line,return_line,updated_at")
      .order("goal_key")
      .order("question_number");
    if (error) toast.error("Failed to load coaching copy.");
    setCoachingRows((data ?? []) as GateCoachingRow[]);
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    setPageLoading(true);
    Promise.all([
      loadMembers(),
      loadFlags(),
      loadReservations(),
      loadPlaybookRules(),
      loadCoaching(),
      loadQuestions(),
      loadStrategies(),
      loadHealth(),
    ]).finally(() => setPageLoading(false));
  }, [isAdmin, loadMembers, loadFlags, loadReservations, loadPlaybookRules, loadCoaching, loadQuestions, loadStrategies, loadHealth]);

  // ── Auth guard ────────────────────────────────────────────────────────────────

  if (authLoading) return <PageLoader variant="fullscreen" />;
  if (!isAdmin)    return <Navigate to="/app" replace />;
  if (pageLoading) return <PageLoader variant="fullscreen" label="Loading admin…" />;

  // ── Members actions ───────────────────────────────────────────────────────────

  const changePlan = async (memberId: string, newPlan: string) => {
    setChangingPlan(memberId);
    // accounts.plan is the source of truth (usePlan reads accounts); mirror to profiles.
    const [acctRes, profRes] = await Promise.all([
      (supabase as any).from("accounts").update({ plan: newPlan }).eq("owner_id", memberId),
      supabase.from("profiles").update({ plan: newPlan } as never).eq("id", memberId),
    ]);
    if (acctRes.error || profRes.error) {
      toast.error("Failed to change plan.", {
        description: acctRes.error?.message ?? profRes.error?.message,
      });
    } else {
      setMembers((prev) => prev.map((m) => m.id === memberId ? { ...m, plan: newPlan } : m));
      toast.success("Plan updated.");
    }
    setChangingPlan(null);
  };

  // ── Feature flag actions ──────────────────────────────────────────────────────

  const toggleFlag = async (key: string, current: boolean) => {
    setSavingFlag(key);
    const { error } = await supabase.from("feature_flags").update({ enabled: !current, updated_at: new Date().toISOString() } as never).eq("key", key);
    if (error) { toast.error("Failed to update flag."); }
    else {
      setFlags((prev) => prev.map((f) => f.key === key ? { ...f, enabled: !current } : f));
      toast.success(`${key} → ${!current ? "ON" : "OFF"}`);
    }
    setSavingFlag(null);
  };

  // ── Playbook actions ──────────────────────────────────────────────────────────

  const startEditRule = (rule: PlaybookRule) => {
    setEditingRuleId(rule.id);
    setOpenHistoryId(null);
    setEditState({
      rule_text:         rule.rule_text,
      why_line:          rule.why_line,
      conflict_priority: rule.conflict_priority,
      is_active:         rule.is_active,
    });
  };

  const cancelEditRule = () => { setEditingRuleId(null); setEditState(null); };

  const savePlaybookRule = async (ruleId: string, currentVersion: number) => {
    if (!editState) return;
    setSavingRule(ruleId);
    // The DB trigger snapshot_playbook_rule() captures the OLD row automatically
    // before the UPDATE, so the history is preserved without an explicit insert here.
    const { error } = await (supabase.from("playbook_rules") as ReturnType<typeof supabase.from>)
      .update({
        rule_text:         editState.rule_text,
        why_line:          editState.why_line,
        conflict_priority: editState.conflict_priority,
        is_active:         editState.is_active,
        version:           currentVersion + 1,
        updated_at:        new Date().toISOString(),
      } as Record<string, unknown>)
      .eq("id", ruleId);
    if (error) {
      toast.error("Failed to save rule.");
    } else {
      setPlaybookRules((prev) =>
        prev.map((r) => r.id === ruleId ? { ...r, ...editState, version: currentVersion + 1 } : r),
      );
      // Invalidate cached history so next open reflects the new snapshot
      setRuleHistory((prev) => { const next = { ...prev }; delete next[ruleId]; return next; });
      toast.success("Rule saved. Previous version archived.");
      setEditingRuleId(null);
      setEditState(null);
    }
    setSavingRule(null);
  };

  const loadRuleHistory = async (ruleId: string) => {
    if (ruleHistory[ruleId]) {
      setOpenHistoryId((prev) => prev === ruleId ? null : ruleId);
      return;
    }
    setLoadingHistoryId(ruleId);
    const { data, error } = await (supabase.from("playbook_rule_versions") as ReturnType<typeof supabase.from>)
      .select("id,rule_id,version,rule_text,why_line,conflict_priority,is_active,saved_at")
      .eq("rule_id", ruleId)
      .order("saved_at", { ascending: false })
      .limit(20);
    setLoadingHistoryId(null);
    if (error) { toast.error("Could not load version history."); return; }
    setRuleHistory((prev) => ({ ...prev, [ruleId]: (data ?? []) as PlaybookRuleVersion[] }));
    setOpenHistoryId(ruleId);
  };

  const restoreRuleVersion = async (rule: PlaybookRule, version: PlaybookRuleVersion) => {
    const confirmed = window.confirm(`Restore version ${version.version} of "${rule.rule_key}"? The current version will be archived first.`);
    if (!confirmed) return;
    setRestoringRule(rule.id);
    const { error } = await (supabase.from("playbook_rules") as ReturnType<typeof supabase.from>)
      .update({
        rule_text:         version.rule_text,
        why_line:          version.why_line,
        conflict_priority: version.conflict_priority,
        is_active:         version.is_active,
        version:           rule.version + 1,
        updated_at:        new Date().toISOString(),
      } as Record<string, unknown>)
      .eq("id", rule.id);
    if (error) {
      toast.error("Restore failed.");
    } else {
      await loadPlaybookRules();
      setRuleHistory((prev) => { const next = { ...prev }; delete next[rule.id]; return next; });
      setOpenHistoryId(null);
      toast.success(`Restored to version ${version.version}. Previous version archived.`);
    }
    setRestoringRule(null);
  };

  const createPlaybookRule = async () => {
    if (!newRule.rule_key.trim() || !newRule.rule_text.trim()) {
      toast.error("Rule key and rule text are required.");
      return;
    }
    setSavingNewRule(true);
    const { error } = await (supabase.from("playbook_rules") as ReturnType<typeof supabase.from>)
      .insert({
        rule_key:          newRule.rule_key.trim().toLowerCase().replace(/\s+/g, "_"),
        rule_text:         newRule.rule_text.trim(),
        why_line:          newRule.why_line.trim(),
        conflict_priority: newRule.conflict_priority,
        is_active:         newRule.is_active,
        version:           1,
      } as Record<string, unknown>);
    if (error) {
      toast.error(error.code === "23505" ? "A rule with that key already exists." : "Failed to create rule.");
    } else {
      toast.success("Rule created.");
      setNewRule({ rule_key: "", rule_text: "", why_line: "", conflict_priority: 10, is_active: true });
      setAddingRule(false);
      await loadPlaybookRules();
    }
    setSavingNewRule(false);
  };

  const deletePlaybookRule = async (rule: PlaybookRule) => {
    const confirmed = window.confirm(`Delete rule "${rule.rule_key}"? This cannot be undone. Version history will also be deleted.`);
    if (!confirmed) return;
    setDeletingRule(rule.id);
    const { error } = await (supabase.from("playbook_rules") as ReturnType<typeof supabase.from>)
      .delete()
      .eq("id", rule.id);
    if (error) {
      toast.error("Failed to delete rule.");
    } else {
      setPlaybookRules((prev) => prev.filter((r) => r.id !== rule.id));
      setRuleHistory((prev) => { const next = { ...prev }; delete next[rule.id]; return next; });
      if (editingRuleId === rule.id) { setEditingRuleId(null); setEditState(null); }
      toast.success("Rule deleted.");
    }
    setDeletingRule(null);
  };

  // ── Coaching copy actions ─────────────────────────────────────────────────────

  const startEditCoaching = (row: GateCoachingRow) => {
    setEditingCoachingId(row.id);
    setCoachingEditState({
      heading:     row.heading,
      body:        row.body,
      action_line: row.action_line,
      return_line: row.return_line,
    });
  };

  const cancelEditCoaching = () => { setEditingCoachingId(null); setCoachingEditState(null); };

  const saveCoaching = async (rowId: string) => {
    if (!coachingEditState || !user) return;
    setSavingCoaching(rowId);
    const { error } = await (supabase.from("gate_coaching") as ReturnType<typeof supabase.from>)
      .update({
        heading:     coachingEditState.heading.trim(),
        body:        coachingEditState.body.trim(),
        action_line: coachingEditState.action_line.trim(),
        return_line: coachingEditState.return_line.trim(),
        updated_by:  user.id,
        updated_at:  new Date().toISOString(),
      } as Record<string, unknown>)
      .eq("id", rowId);
    if (error) {
      toast.error("Failed to save coaching copy.");
    } else {
      setCoachingRows((prev) =>
        prev.map((r) => r.id === rowId ? { ...r, ...coachingEditState } : r),
      );
      toast.success("Coaching copy saved. Live immediately.");
      setEditingCoachingId(null);
      setCoachingEditState(null);
    }
    setSavingCoaching(null);
  };

  const createCoaching = async () => {
    if (!newCoaching.goal_key.trim() || !newCoaching.body.trim()) {
      toast.error("Goal key and body are required.");
      return;
    }
    setSavingNewCoaching(true);
    const { error } = await (supabase.from("gate_coaching") as ReturnType<typeof supabase.from>)
      .insert({
        goal_key:        newCoaching.goal_key.trim().toLowerCase().replace(/\s+/g, "_"),
        question_number: newCoaching.question_number,
        heading:         newCoaching.heading.trim(),
        body:            newCoaching.body.trim(),
        action_line:     newCoaching.action_line.trim(),
        return_line:     newCoaching.return_line.trim(),
        updated_by:      user?.id,
      } as Record<string, unknown>);
    if (error) {
      toast.error(error.code === "23505" ? "A coaching row with that goal key already exists." : "Failed to create coaching row.");
    } else {
      toast.success("Coaching row created.");
      setNewCoaching({ goal_key: "", question_number: 1, heading: "", body: "", action_line: "", return_line: "" });
      setAddingCoaching(false);
      await loadCoaching();
    }
    setSavingNewCoaching(false);
  };

  const deleteCoaching = async (row: GateCoachingRow) => {
    const confirmed = window.confirm(`Delete coaching row "${row.goal_key} / Q${row.question_number}"? This cannot be undone.`);
    if (!confirmed) return;
    setDeletingCoaching(row.id);
    const { error } = await (supabase.from("gate_coaching") as ReturnType<typeof supabase.from>)
      .delete()
      .eq("id", row.id);
    if (error) {
      toast.error("Failed to delete coaching row.");
    } else {
      setCoachingRows((prev) => prev.filter((r) => r.id !== row.id));
      toast.success("Coaching row deleted.");
    }
    setDeletingCoaching(null);
  };

  // ── Derived values ────────────────────────────────────────────────────────────

  const filtered      = members.filter((m) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return m.full_name?.toLowerCase().includes(q) || m.business_name?.toLowerCase().includes(q) || m.email?.toLowerCase().includes(q);
  });
  const activeCount   = members.filter((m) => m.subscription_status === "active").length;
  const clarityCount  = members.filter((m) => m.plan === "clarity").length;
  const momentumCount = members.filter((m) => m.plan === "momentum").length;
  const paidCount     = members.filter((m) => m.plan !== null).length;

  const coachingComplete = coachingRows.length > 0 && coachingRows.every((r) => r.body.trim().length > 0);

  const startEditExamples = (q: QuestionRow) => {
    const ex = questionExamples.filter((e) => e.question_id === q.id);
    setEditingQuestionId(q.id);
    setExampleEditState({
      E: ex.find((e) => e.business_type === "E")?.example_text ?? "",
      G: ex.find((e) => e.business_type === "G")?.example_text ?? "",
      R: ex.find((e) => e.business_type === "R")?.example_text ?? "",
    });
  };

  const cancelEditExamples = () => { setEditingQuestionId(null); setExampleEditState(null); };

  const saveExamples = async (q: QuestionRow) => {
    if (!exampleEditState) return;
    setSavingExample(q.id);
    try {
      const results = await Promise.all((["E", "G", "R"] as const).map(async (biz) => {
        const text = exampleEditState[biz].trim();
        const existing = questionExamples.find((e) => e.question_id === q.id && e.business_type === biz);
        if (existing) {
          if (text) {
            return await (supabase.from("question_examples") as ReturnType<typeof supabase.from>)
              .update({ example_text: text } as never)
              .eq("id", existing.id);
          } else {
            return await (supabase.from("question_examples") as ReturnType<typeof supabase.from>)
              .delete()
              .eq("id", existing.id);
          }
        } else if (text) {
          return await (supabase.from("question_examples") as ReturnType<typeof supabase.from>)
            .insert({ question_id: q.id, business_type: biz, example_text: text } as never);
        }
        return { error: null };
      }));
      const firstErr = results.find((r) => r?.error)?.error;
      if (firstErr) {
        toast.error("Failed to save examples.", { description: firstErr.message });
        return;
      }
      await loadQuestions();
      setEditingQuestionId(null);
      setExampleEditState(null);
      toast.success("Examples saved.");
    } catch {
      toast.error("Failed to save examples.");
    } finally {
      setSavingExample(null);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────────

  return (
    <div className="px-4 sm:px-6 lg:px-10 py-8" style={{ background: C.paper, minHeight: "100vh" }}>
      <div style={{ maxWidth: 1100, margin: "0 auto" }}>

        {/* Header */}
        <div style={{ marginBottom: 28 }}>
          <h1 style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 24, fontWeight: 700, color: C.ink, margin: 0 }}>
            Admin
          </h1>
          <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.muted, margin: "4px 0 0" }}>
            Only visible to Karee.
          </p>
        </div>

        {/* Stats */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 16, marginBottom: 32 }}>
          {[
            { label: "Total members", value: members.length  },
            { label: "Active paid",   value: activeCount     },
            { label: "Clarity",       value: clarityCount    },
            { label: "Momentum",      value: momentumCount   },
          ].map((s) => (
            <div key={s.label} style={card}>
              <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.07em", textTransform: "uppercase", color: C.muted, marginBottom: 8 }}>
                {s.label}
              </div>
              <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 32, fontWeight: 800, color: C.ink }}>
                {s.value}
              </div>
            </div>
          ))}
        </div>

        {/* Tabs */}
        <div style={{ display: "flex", gap: 0, borderBottom: `1.5px solid ${C.border}`, marginBottom: 24, flexWrap: "wrap" }}>
          {(["members", "strategies", "health", "flags", "reservations", "playbook", "content", "questions"] as AdminTab[]).map((t) => {
            const labels: Record<AdminTab, string> = {
              members: "Members", strategies: "Strategies", health: "Health",
              flags: "Feature flags", reservations: "Reservations",
              playbook: "Playbook rules", content: "Gate coaching", questions: "Question examples",
            };
            const hasAlert = t === "content" && !coachingComplete;
            return (
              <button
                key={t}
                onClick={() => setTab(t)}
                style={{
                  padding: "10px 20px", border: "none", background: "transparent",
                  fontFamily: "'DM Sans Variable',sans-serif", fontSize: 13, fontWeight: 700,
                  color: tab === t ? C.navy : C.muted, cursor: "pointer",
                  borderBottom: tab === t ? `2px solid ${C.coral}` : "2px solid transparent",
                  marginBottom: -1.5, display: "flex", alignItems: "center", gap: 6,
                }}
              >
                {labels[t]}
                {hasAlert && (
                  <span style={{ width: 7, height: 7, borderRadius: "50%", background: C.amber, display: "inline-block" }} />
                )}
              </button>
            );
          })}
        </div>

        {/* ── MEMBERS ── */}
        {tab === "members" && (
          <div style={card}>
            <div style={{ marginBottom: 16 }}>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, email or business…"
                style={{ ...inputStyle, width: 340 }}
              />
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    <th style={th}>Name / Business</th>
                    <th style={th}>Email</th>
                    <th style={th}>Plan</th>
                    <th style={th}>Sub status</th>
                    <th style={th}>Strategy</th>
                    <th style={th}>Joined</th>
                    <th style={th}>Change plan</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((m) => {
                    const planInfo = PLAN_LABELS[m.plan ?? ""] ?? { label: m.plan ?? "—", color: C.muted };
                    const subInfo  = SUB_LABELS[m.subscription_status ?? ""] ?? { label: m.subscription_status ?? "—", color: C.muted };
                    const memberStrategy = (strategies as Record<string, unknown>[]).find((s) => String(s.user_id ?? "") === m.id);
                    const synthColor = memberStrategy ? C.green : C.muted;
                    const synthLabel = memberStrategy ? "Ready" : "None";
                    return (
                      <tr key={m.id} style={{ background: m.is_admin ? C.warmPaper : C.white }}>
                        <td style={td}>
                          <div style={{ fontWeight: 600 }}>{m.full_name ?? "—"}</div>
                          <div style={{ color: C.muted, fontSize: 12 }}>{m.business_name ?? "—"}</div>
                          {m.is_admin && <span style={{ fontSize: 10, color: C.coral, fontWeight: 700 }}>ADMIN</span>}
                        </td>
                        <td style={{ ...td, color: C.muted, fontSize: 12 }}>{m.email ?? "—"}</td>
                        <td style={td}>{pill(planInfo.label, planInfo.color)}</td>
                        <td style={td}>{pill(subInfo.label, subInfo.color)}</td>
                        <td style={td}>{pill(synthLabel, synthColor)}</td>
                        <td style={{ ...td, color: C.muted }}>{relativeTime(m.created_at)}</td>
                        <td style={td}>
                          <select
                            value={m.plan ?? "clarity"}
                            onChange={(e) => changePlan(m.id, e.target.value)}
                            disabled={changingPlan === m.id}
                            style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, border: `1.5px solid ${C.border}`, borderRadius: 6, padding: "5px 10px", background: C.white, cursor: "pointer" }}
                          >
                            <option value="clarity">Clarity</option>
                            <option value="momentum">Momentum</option>
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                  {filtered.length === 0 && (
                    <tr>
                      <td colSpan={7} style={{ ...td, color: C.muted, fontStyle: "italic", textAlign: "center" }}>
                        No members found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ── STRATEGIES ── */}
        {tab === "strategies" && (
          <div style={card}>
            <div style={{ marginBottom: 12, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 13, color: C.muted }}>
                {(strategies as any[]).length} strategies (latest 100)
              </span>
              <button onClick={loadStrategies} style={{ background: "none", border: `1.5px solid ${C.border}`, borderRadius: 7, padding: "5px 14px", fontFamily: "'DM Sans',sans-serif", fontSize: 12, cursor: "pointer", color: C.muted }}>
                Refresh
              </button>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    <th style={th}>Member</th>
                    <th style={th}>Lane</th>
                    <th style={th}>Created</th>
                    <th style={th}>Last updated</th>
                    <th style={th}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {(strategies as Record<string, unknown>[]).map((s, i) => {
                    const stratId = String(s.id ?? "");
                    const stratUserId = String(s.user_id ?? "");
                    const member = members.find((m) => m.id === stratUserId);
                    return (
                      <tr key={stratId || i}>
                        <td style={td}>
                          <div style={{ fontWeight: 600, fontSize: 13 }}>{member?.full_name ?? member?.business_name ?? "Unknown"}</div>
                          <div style={{ color: C.muted, fontSize: 11 }}>{member?.email ?? stratUserId.slice(0, 8) + "…"}</div>
                        </td>
                        <td style={td}>{pill(String(s.strategy_lane ?? "—"), C.navy)}</td>
                        <td style={{ ...td, color: C.muted }}>{relativeTime(String(s.created_at ?? ""))}</td>
                        <td style={{ ...td, color: C.muted }}>{relativeTime(String(s.updated_at ?? ""))}</td>
                        <td style={td}>
                          <button
                            disabled={resynthesizing === stratId}
                            onClick={() => resynthesizeStrategy(stratUserId, stratId)}
                            style={{ display: "flex", alignItems: "center", gap: 4, background: "none", border: `1.5px solid ${C.border}`, borderRadius: 6, padding: "4px 10px", fontFamily: "'DM Sans',sans-serif", fontSize: 11, cursor: resynthesizing === stratId ? "default" : "pointer", color: C.muted, opacity: resynthesizing === stratId ? 0.5 : 1 }}
                          >
                            <RotateCcw size={11} style={{ display: "inline", animation: resynthesizing === stratId ? "spin 1s linear infinite" : "none" }} />
                            {resynthesizing === stratId ? "Running…" : "Re-synthesize"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {strategies.length === 0 && (
                    <tr><td colSpan={5} style={{ ...td, color: C.muted, fontStyle: "italic", textAlign: "center" }}>No strategies yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ── HEALTH ── */}
        {tab === "health" && (
          <div>
            <div style={{ marginBottom: 12, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 13, color: C.muted }}>
                Failed and stuck jobs — requires investigation
              </span>
              <button onClick={loadHealth} style={{ background: "none", border: `1.5px solid ${C.border}`, borderRadius: 7, padding: "5px 14px", fontFamily: "'DM Sans',sans-serif", fontSize: 12, cursor: "pointer", color: C.muted }}>
                Refresh
              </button>
            </div>
            {healthJobs.length === 0 ? (
              <div style={{ ...card, textAlign: "center", color: C.green, fontFamily: "'DM Sans Variable',sans-serif", fontSize: 14, fontWeight: 700, padding: 32 }}>
                All clear — no failed or stuck jobs.
              </div>
            ) : (
              <div style={{ ...card, padding: 0, overflow: "hidden" }}>
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead>
                      <tr>
                        <th style={th}>Job ID</th>
                        <th style={th}>Type</th>
                        <th style={th}>Status</th>
                        <th style={th}>Model</th>
                        <th style={th}>Cost</th>
                        <th style={th}>Duration</th>
                        <th style={th}>Created</th>
                        <th style={th}>Error</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(healthJobs as Record<string, unknown>[]).map((j, i) => {
                        const st = String(j.status ?? "—");
                        const stColor = st === "failed" ? C.red : C.amber;
                        return (
                          <tr key={String(j.id ?? i)}>
                            <td style={{ ...td, fontFamily: "'JetBrains Mono Variable',monospace", fontSize: 11, color: C.muted }}>
                              {String(j.id ?? "—").slice(0, 8)}…
                            </td>
                            <td style={td}>{String(j.job_type ?? "—")}</td>
                            <td style={td}>{pill(st, stColor)}</td>
                            <td style={{ ...td, fontSize: 12, color: C.muted }}>{String(j.model ?? "—")}</td>
                            <td style={{ ...td, color: C.coral }}>
                              {j.cost_usd ? `$${Number(j.cost_usd).toFixed(4)}` : "—"}
                            </td>
                            <td style={{ ...td, color: C.muted }}>
                              {j.duration_ms ? `${Math.round(Number(j.duration_ms) / 1000)}s` : "—"}
                            </td>
                            <td style={{ ...td, color: C.muted }}>{relativeTime(String(j.created_at ?? ""))}</td>
                            <td style={{ ...td, fontSize: 11, color: C.red, maxWidth: 200, wordBreak: "break-all" }}>
                              {String(j.error_detail ?? "").slice(0, 120) || "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── FEATURE FLAGS ── */}
        {tab === "flags" && (
          <div style={card}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={th}>Flag</th>
                  <th style={th}>Description</th>
                  <th style={th}>State</th>
                </tr>
              </thead>
              <tbody>
                {flags.map((f) => (
                  <tr key={f.key}>
                    <td style={{ ...td, fontWeight: 700, fontFamily: "'DM Sans Variable',sans-serif", fontSize: 13 }}>{f.key}</td>
                    <td style={{ ...td, color: C.muted }}>{f.description ?? "—"}</td>
                    <td style={td}>
                      <button
                        onClick={() => toggleFlag(f.key, f.enabled)}
                        disabled={savingFlag === f.key}
                        aria-label={`${f.key} ${f.enabled ? "on" : "off"}`}
                        style={{ width: 48, height: 26, borderRadius: 13, border: "none", background: f.enabled ? C.coral : C.border, cursor: "pointer", position: "relative", transition: "background 0.2s" }}
                      >
                        <span style={{ position: "absolute", top: 3, left: f.enabled ? 25 : 3, width: 20, height: 20, borderRadius: "50%", background: C.white, transition: "left 0.2s", boxShadow: "0 1px 4px rgba(0,0,0,0.2)" }} />
                      </button>
                      <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 12, color: f.enabled ? C.coral : C.muted, marginLeft: 10, fontWeight: 700 }}>
                        {f.enabled ? "ON" : "OFF"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* ── RESERVATIONS ── */}
        {tab === "reservations" && (
          <div style={card}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={th}>Email</th>
                  <th style={th}>Business type</th>
                  <th style={th}>Session</th>
                  <th style={th}>UTM source</th>
                  <th style={th}>Date</th>
                </tr>
              </thead>
              <tbody>
                {(reservations as Record<string, unknown>[]).map((r, i) => (
                  <tr key={String(r.id ?? i)}>
                    <td style={td}>{String(r.email ?? "—")}</td>
                    <td style={{ ...td, color: C.muted }}>{String(r.business_type ?? "—")}</td>
                    <td style={{ ...td, color: C.muted }}>{String(r.session_picked ?? "—")}</td>
                    <td style={{ ...td, color: C.muted }}>{String(r.utm_source ?? "—")}</td>
                    <td style={{ ...td, color: C.muted }}>{relativeTime(String(r.created_at ?? ""))}</td>
                  </tr>
                ))}
                {reservations.length === 0 && (
                  <tr>
                    <td colSpan={5} style={{ ...td, color: C.muted, fontStyle: "italic", textAlign: "center" }}>
                      No reservations yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* ── PLAYBOOK RULES ── */}
        {tab === "playbook" && (
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
              <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.muted, margin: 0 }}>
                Lowest conflict priority runs first. Every save auto-archives the previous version.
              </p>
              <Button
                size="sm"
                onClick={() => { setAddingRule((v) => !v); }}
                style={{ background: C.coral, color: C.white, border: "none", display: "flex", alignItems: "center", gap: 6 }}
              >
                {addingRule ? "Cancel" : "+ Add rule"}
              </Button>
            </div>

            {/* ── New rule form ── */}
            {addingRule && (
              <div style={{ ...card, marginBottom: 16, background: C.warmPaper }}>
                <SectionLabel>New playbook rule</SectionLabel>
                <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 10 }}>
                  <div>
                    <span style={label}>Rule key <span style={{ color: C.coral }}>*</span></span>
                    <input
                      placeholder="e.g. tone_formal"
                      value={newRule.rule_key}
                      onChange={(e) => setNewRule({ ...newRule, rule_key: e.target.value })}
                      style={inputStyle}
                    />
                    <span style={{ fontSize: 11, color: C.muted }}>Lowercase, underscores only. Must be unique.</span>
                  </div>
                  <div>
                    <span style={label}>Rule text <span style={{ color: C.coral }}>*</span></span>
                    <textarea
                      placeholder="Describe what MOXIEMO should always / never do..."
                      value={newRule.rule_text}
                      onChange={(e) => setNewRule({ ...newRule, rule_text: e.target.value })}
                      rows={3}
                      style={textareaStyle}
                    />
                  </div>
                  <div>
                    <span style={label}>Why line</span>
                    <input
                      placeholder="One sentence explaining why this rule exists"
                      value={newRule.why_line}
                      onChange={(e) => setNewRule({ ...newRule, why_line: e.target.value })}
                      style={inputStyle}
                    />
                  </div>
                  <div style={{ display: "flex", gap: 24, alignItems: "center" }}>
                    <div>
                      <span style={label}>Conflict priority</span>
                      <input
                        type="number"
                        value={newRule.conflict_priority}
                        onChange={(e) => setNewRule({ ...newRule, conflict_priority: parseInt(e.target.value, 10) || 0 })}
                        style={{ ...inputStyle, width: 90 }}
                      />
                    </div>
                    <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontFamily: "'DM Sans',sans-serif", fontSize: 13 }}>
                      <input
                        type="checkbox"
                        checked={newRule.is_active}
                        onChange={(e) => setNewRule({ ...newRule, is_active: e.target.checked })}
                      />
                      Active immediately
                    </label>
                  </div>
                  <div style={{ display: "flex", gap: 10 }}>
                    <Button
                      size="sm"
                      disabled={savingNewRule}
                      onClick={createPlaybookRule}
                      style={{ background: C.coral, color: C.white, border: "none" }}
                    >
                      {savingNewRule ? <><Loader2 size={13} style={{ animation: "spin 1s linear infinite", marginRight: 6 }} />Creating…</> : "Create rule"}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setAddingRule(false)}>Cancel</Button>
                  </div>
                </div>
              </div>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {playbookRules.map((rule) => (
                <div key={rule.id} style={{ ...card, padding: 0, overflow: "hidden" }}>

                  {/* Rule header row */}
                  <div style={{ display: "flex", alignItems: "flex-start", gap: 16, padding: "16px 20px" }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
                        <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 12, fontWeight: 700, color: C.navy }}>{rule.rule_key}</span>
                        {pill(rule.is_active ? "Active" : "Inactive", rule.is_active ? C.green : C.muted)}
                        <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 11, color: C.muted }}>v{rule.version} · updated {relativeTime(rule.updated_at)}</span>
                      </div>
                      <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.ink, margin: 0, whiteSpace: "pre-wrap" }}>{rule.rule_text}</p>
                      <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: C.muted, margin: "4px 0 0", fontStyle: "italic" }}>Why: {rule.why_line}</p>
                    </div>
                    <div style={{ display: "flex", gap: 8, flexShrink: 0, marginTop: 2 }}>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => editingRuleId === rule.id ? cancelEditRule() : startEditRule(rule)}
                      >
                        {editingRuleId === rule.id ? "Cancel" : "Edit"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={loadingHistoryId === rule.id || restoringRule === rule.id}
                        onClick={() => loadRuleHistory(rule.id)}
                        style={{ display: "flex", alignItems: "center", gap: 4 }}
                      >
                        {loadingHistoryId === rule.id
                          ? <Loader2 size={12} style={{ animation: "spin 1s linear infinite" }} />
                          : <History size={12} />
                        }
                        History
                        {openHistoryId === rule.id ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={deletingRule === rule.id}
                        onClick={() => deletePlaybookRule(rule)}
                        style={{ color: "#E85A46", borderColor: "#E85A46", display: "flex", alignItems: "center", gap: 4 }}
                      >
                        {deletingRule === rule.id
                          ? <Loader2 size={12} style={{ animation: "spin 1s linear infinite" }} />
                          : <Trash2 size={12} />
                        }
                        Delete
                      </Button>
                    </div>
                  </div>

                  {/* Inline edit form */}
                  {editingRuleId === rule.id && editState && (
                    <div style={{ background: C.warmPaper, borderTop: `1.5px solid ${C.border}`, padding: "16px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
                      <SectionLabel>Edit rule</SectionLabel>
                      <div>
                        <span style={label}>Rule text</span>
                        <textarea
                          value={editState.rule_text}
                          onChange={(e) => setEditState({ ...editState, rule_text: e.target.value })}
                          rows={3}
                          style={textareaStyle}
                        />
                      </div>
                      <div>
                        <span style={label}>Why line</span>
                        <input
                          value={editState.why_line}
                          onChange={(e) => setEditState({ ...editState, why_line: e.target.value })}
                          style={inputStyle}
                        />
                      </div>
                      <div style={{ display: "flex", gap: 24, alignItems: "center" }}>
                        <div>
                          <span style={label}>Conflict priority</span>
                          <input
                            type="number"
                            value={editState.conflict_priority}
                            onChange={(e) => setEditState({ ...editState, conflict_priority: parseInt(e.target.value, 10) || 0 })}
                            style={{ ...inputStyle, width: 90 }}
                          />
                        </div>
                        <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontFamily: "'DM Sans',sans-serif", fontSize: 13 }}>
                          <input
                            type="checkbox"
                            checked={editState.is_active}
                            onChange={(e) => setEditState({ ...editState, is_active: e.target.checked })}
                          />
                          Active
                        </label>
                      </div>
                      <div style={{ display: "flex", gap: 10 }}>
                        <Button
                          size="sm"
                          disabled={savingRule === rule.id}
                          onClick={() => savePlaybookRule(rule.id, rule.version)}
                          style={{ background: C.coral, color: C.white, border: "none" }}
                        >
                          {savingRule === rule.id
                            ? <><Loader2 size={13} style={{ animation: "spin 1s linear infinite", marginRight: 6 }} />Saving…</>
                            : "Save — archives current version"
                          }
                        </Button>
                        <Button size="sm" variant="outline" onClick={cancelEditRule}>Cancel</Button>
                      </div>
                    </div>
                  )}

                  {/* Version history panel */}
                  {openHistoryId === rule.id && ruleHistory[rule.id] && (
                    <div style={{ borderTop: `1.5px solid ${C.border}`, background: C.warmPaper }}>
                      <div style={{ padding: "12px 20px 8px", fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.07em", textTransform: "uppercase", color: C.muted }}>
                        Version history ({ruleHistory[rule.id].length} archived)
                      </div>
                      {ruleHistory[rule.id].length === 0 && (
                        <p style={{ padding: "0 20px 16px", fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.muted, fontStyle: "italic" }}>
                          No archived versions yet. The first save will create one.
                        </p>
                      )}
                      {ruleHistory[rule.id].map((v) => (
                        <div key={v.id} style={{ borderTop: `1px solid ${C.border}`, padding: "12px 20px", display: "flex", gap: 16, alignItems: "flex-start" }}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, color: C.muted, marginBottom: 4 }}>
                              v{v.version} · saved {relativeTime(v.saved_at)}
                            </div>
                            <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: C.ink, margin: 0, whiteSpace: "pre-wrap" }}>{v.rule_text}</p>
                            <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 11, color: C.muted, margin: "2px 0 0", fontStyle: "italic" }}>Why: {v.why_line}</p>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={restoringRule === rule.id}
                            onClick={() => restoreRuleVersion(rule, v)}
                            style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 4 }}
                          >
                            <RotateCcw size={12} />
                            Restore
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {playbookRules.length === 0 && (
                <div style={{ ...card, color: C.muted, fontStyle: "italic", textAlign: "center", padding: 32 }}>
                  No playbook rules found.
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── GATE COACHING ── */}
        {tab === "content" && (
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
              <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.muted, margin: 0 }}>
                Coaching copy shown to founders who answer "Not yet" on the readiness gate.
              </p>
              <Button
                size="sm"
                onClick={() => setAddingCoaching((v) => !v)}
                style={{ background: C.coral, color: C.white, border: "none", display: "flex", alignItems: "center", gap: 6 }}
              >
                {addingCoaching ? "Cancel" : "+ Add coaching row"}
              </Button>
            </div>

            {/* ── New coaching form ── */}
            {addingCoaching && (
              <div style={{ ...card, marginBottom: 16, background: C.warmPaper }}>
                <SectionLabel>New coaching row</SectionLabel>
                <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 10 }}>
                  <div style={{ display: "flex", gap: 12 }}>
                    <div style={{ flex: 1 }}>
                      <span style={label}>Goal key <span style={{ color: C.coral }}>*</span></span>
                      <input placeholder="e.g. revenue" value={newCoaching.goal_key} onChange={(e) => setNewCoaching({ ...newCoaching, goal_key: e.target.value })} style={inputStyle} />
                    </div>
                    <div>
                      <span style={label}>Question #</span>
                      <input type="number" value={newCoaching.question_number} onChange={(e) => setNewCoaching({ ...newCoaching, question_number: parseInt(e.target.value, 10) || 1 })} style={{ ...inputStyle, width: 90 }} />
                    </div>
                  </div>
                  <div>
                    <span style={label}>Heading</span>
                    <input placeholder="Bold first line (optional)" value={newCoaching.heading} onChange={(e) => setNewCoaching({ ...newCoaching, heading: e.target.value })} style={inputStyle} />
                  </div>
                  <div>
                    <span style={label}>Body copy <span style={{ color: C.coral }}>*</span></span>
                    <textarea placeholder="MOXIE's voice — say what is missing and why it matters…" value={newCoaching.body} onChange={(e) => setNewCoaching({ ...newCoaching, body: e.target.value })} rows={4} style={textareaStyle} />
                  </div>
                  <div>
                    <span style={label}>This week: one action</span>
                    <input placeholder="e.g. Write down five names of people who have this problem." value={newCoaching.action_line} onChange={(e) => setNewCoaching({ ...newCoaching, action_line: e.target.value })} style={inputStyle} />
                  </div>
                  <div>
                    <span style={label}>How to come back</span>
                    <input placeholder="e.g. When you have your answer, come back and try again." value={newCoaching.return_line} onChange={(e) => setNewCoaching({ ...newCoaching, return_line: e.target.value })} style={inputStyle} />
                  </div>
                  <div style={{ display: "flex", gap: 10 }}>
                    <Button size="sm" disabled={savingNewCoaching} onClick={createCoaching} style={{ background: C.coral, color: C.white, border: "none" }}>
                      {savingNewCoaching ? <><Loader2 size={13} style={{ animation: "spin 1s linear infinite", marginRight: 6 }} />Creating…</> : "Create row"}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setAddingCoaching(false)}>Cancel</Button>
                  </div>
                </div>
              </div>
            )}

            {!coachingComplete && (
              <div style={{ background: C.amber + "22", border: `1.5px solid ${C.amber}`, borderRadius: 10, padding: "10px 16px", marginBottom: 20, fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.ink }}>
                <strong>Action needed:</strong> Some coaching copy is still empty. The gate will show a placeholder until these are filled.
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {coachingRows.map((row) => {
                const goalLabel = GOAL_LABELS[row.goal_key] ?? row.goal_key;
                const qLabel    = Q_LABELS[row.question_number]?.[row.goal_key as keyof typeof Q_LABELS[1]] ?? `Question ${row.question_number}`;
                const isEmpty   = !row.body.trim();
                const isEditing = editingCoachingId === row.id;

                return (
                  <div key={row.id} style={{ ...card, padding: 0, overflow: "hidden", border: isEmpty ? `1.5px solid ${C.amber}` : `1.5px solid ${C.border}` }}>
                    {/* Row header */}
                    <div style={{ padding: "14px 20px", display: "flex", alignItems: "flex-start", gap: 16 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                          <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: C.navy }}>
                            {goalLabel} · Q{row.question_number}
                          </span>
                          {isEmpty ? pill("Empty", C.amber) : pill("Live", C.green)}
                          {!isEmpty && (
                            <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 11, color: C.muted }}>
                              updated {relativeTime(row.updated_at)}
                            </span>
                          )}
                        </div>
                        <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: C.muted, margin: 0, fontStyle: "italic" }}>
                          Gate question: {qLabel}
                        </p>
                        {!isEmpty && !isEditing && (
                          <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 4 }}>
                            {row.heading && <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, fontWeight: 600, color: C.ink, margin: 0 }}>{row.heading}</p>}
                            <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.ink, margin: 0, whiteSpace: "pre-wrap" }}>{row.body}</p>
                            {row.action_line && <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: C.navy, margin: 0 }}>This week: {row.action_line}</p>}
                            {row.return_line && <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: C.muted, margin: 0, fontStyle: "italic" }}>{row.return_line}</p>}
                          </div>
                        )}
                      </div>
                      <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
                        <Button size="sm" variant="outline" onClick={() => isEditing ? cancelEditCoaching() : startEditCoaching(row)}>
                          {isEditing ? "Cancel" : isEmpty ? "Add copy" : "Edit"}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={deletingCoaching === row.id}
                          onClick={() => deleteCoaching(row)}
                          style={{ color: "#E85A46", borderColor: "#E85A46", display: "flex", alignItems: "center", gap: 4 }}
                        >
                          {deletingCoaching === row.id ? <Loader2 size={12} style={{ animation: "spin 1s linear infinite" }} /> : <Trash2 size={12} />}
                          Delete
                        </Button>
                      </div>
                    </div>

                    {/* Inline edit form */}
                    {isEditing && coachingEditState && (
                      <div style={{ background: C.warmPaper, borderTop: `1.5px solid ${C.border}`, padding: "16px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
                        <SectionLabel>Edit coaching copy</SectionLabel>
                        <div>
                          <span style={label}>Heading <span style={{ fontWeight: 400, textTransform: "none", letterSpacing: 0 }}>(bold first line, optional)</span></span>
                          <input
                            value={coachingEditState.heading}
                            onChange={(e) => setCoachingEditState({ ...coachingEditState, heading: e.target.value })}
                            placeholder="e.g. Here is what is missing."
                            style={inputStyle}
                          />
                        </div>
                        <div>
                          <span style={label}>Body copy <span style={{ fontWeight: 400, textTransform: "none", letterSpacing: 0 }}>(MOXIE's voice — required)</span></span>
                          <textarea
                            value={coachingEditState.body}
                            onChange={(e) => setCoachingEditState({ ...coachingEditState, body: e.target.value })}
                            rows={4}
                            placeholder="Explain what is missing and why it matters for the strategy…"
                            style={textareaStyle}
                          />
                        </div>
                        <div>
                          <span style={label}>This week: one action <span style={{ fontWeight: 400, textTransform: "none", letterSpacing: 0 }}>(required)</span></span>
                          <input
                            value={coachingEditState.action_line}
                            onChange={(e) => setCoachingEditState({ ...coachingEditState, action_line: e.target.value })}
                            placeholder="e.g. Write down five names of people who have this problem."
                            style={inputStyle}
                          />
                        </div>
                        <div>
                          <span style={label}>How to come back <span style={{ fontWeight: 400, textTransform: "none", letterSpacing: 0 }}>(optional)</span></span>
                          <input
                            value={coachingEditState.return_line}
                            onChange={(e) => setCoachingEditState({ ...coachingEditState, return_line: e.target.value })}
                            placeholder="e.g. When you have your answer, come back and try this question again."
                            style={inputStyle}
                          />
                        </div>
                        <div style={{ display: "flex", gap: 10 }}>
                          <Button
                            size="sm"
                            disabled={savingCoaching === row.id || !coachingEditState.body.trim() || !coachingEditState.action_line.trim()}
                            onClick={() => saveCoaching(row.id)}
                            style={{ background: C.coral, color: C.white, border: "none" }}
                          >
                            {savingCoaching === row.id
                              ? <><Loader2 size={13} style={{ animation: "spin 1s linear infinite", marginRight: 6 }} />Saving…</>
                              : "Save — goes live immediately"
                            }
                          </Button>
                          <Button size="sm" variant="outline" onClick={cancelEditCoaching}>Cancel</Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── QUESTION EXAMPLES ── */}
        {tab === "questions" && (
          <div style={card}>
            <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.muted, marginBottom: 20 }}>
              Write one example answer per question per business type (E = Expertise founder, G = Growing business, R = Restaurant/hospitality).
              These appear when a member taps "Show me an example" during Discovery.
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {questions.map((q) => {
                const exs = questionExamples.filter((e) => e.question_id === q.id);
                const filledCount = exs.filter((e) => e.example_text.trim()).length;
                const isEditing = editingQuestionId === q.id;
                return (
                  <div key={q.id} style={{ border: `1.5px solid ${C.border}`, borderRadius: 10, overflow: "hidden" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 16px", background: C.warmPaper }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 10, flex: 1, minWidth: 0 }}>
                        <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 12, fontWeight: 700, color: C.muted, minWidth: 24, flexShrink: 0 }}>
                          #{q.sort_order}
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 13, fontWeight: 700, color: C.ink }}>
                            {QUESTION_LABELS[q.stable_key] ?? q.stable_key}
                          </div>
                          <div style={{ fontFamily: "'JetBrains Mono Variable',monospace", fontSize: 10, color: C.muted, marginTop: 1 }}>
                            {q.stable_key}
                          </div>
                        </div>
                        {filledCount === 3
                          ? pill("All 3 done", C.green)
                          : filledCount > 0
                          ? pill(`${filledCount}/3`, C.amber)
                          : pill("Empty", C.red)}
                      </div>
                      <Button size="sm" variant="outline" onClick={() => isEditing ? cancelEditExamples() : startEditExamples(q)}>
                        {isEditing ? "Cancel" : filledCount > 0 ? "Edit" : "Add examples"}
                      </Button>
                    </div>
                    {!isEditing && filledCount > 0 && (
                      <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
                        {(["E", "G", "R"] as const).map((biz) => {
                          const bizLabel = biz === "E" ? "Expertise" : biz === "G" ? "Growing" : "Hospitality";
                          const ex = exs.find((e) => e.business_type === biz);
                          return ex ? (
                            <div key={biz} style={{ display: "flex", gap: 10 }}>
                              <span style={{ fontSize: 11, fontWeight: 700, color: C.muted, minWidth: 72, flexShrink: 0, paddingTop: 2 }}>{bizLabel}</span>
                              <span style={{ fontSize: 13, color: C.ink, lineHeight: 1.5 }}>{ex.example_text}</span>
                            </div>
                          ) : (
                            <div key={biz} style={{ display: "flex", gap: 10 }}>
                              <span style={{ fontSize: 11, fontWeight: 700, color: C.muted, minWidth: 72, flexShrink: 0, paddingTop: 2 }}>{bizLabel}</span>
                              <span style={{ fontSize: 12, color: C.muted, fontStyle: "italic" }}>Not written yet</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {isEditing && exampleEditState && (
                      <div style={{ padding: "16px", display: "flex", flexDirection: "column", gap: 14 }}>
                        {(["E", "G", "R"] as const).map((biz) => {
                          const bizLabel = biz === "E" ? "E — Expertise founder" : biz === "G" ? "G — Growing business" : "R — Restaurant / hospitality";
                          return (
                            <div key={biz}>
                              <span style={label}>{bizLabel}</span>
                              <textarea
                                value={exampleEditState[biz]}
                                onChange={(e) => setExampleEditState({ ...exampleEditState, [biz]: e.target.value })}
                                rows={3}
                                placeholder={`Write a realistic example answer for ${biz} business type…`}
                                style={textareaStyle}
                              />
                            </div>
                          );
                        })}
                        <div style={{ display: "flex", gap: 10 }}>
                          <Button
                            size="sm"
                            disabled={savingExample === q.id}
                            onClick={() => saveExamples(q)}
                            style={{ background: C.coral, color: C.white, border: "none" }}
                          >
                            {savingExample === q.id
                              ? <><Loader2 size={13} style={{ animation: "spin 1s linear infinite", marginRight: 6 }} />Saving…</>
                              : "Save — goes live immediately"
                            }
                          </Button>
                          <Button size="sm" variant="outline" onClick={cancelEditExamples}>Cancel</Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

      </div>
    </div>
  );
}

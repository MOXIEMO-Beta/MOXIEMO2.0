import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { markOnboardingDone } from "@/components/ProtectedRoute";
import { friendlyAuthError } from "@/lib/authErrors";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { MoxieLogo } from "@/components/MoxieLogo";
import { Loader2, ArrowLeft, ArrowRight, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

const TOTAL_STEPS = 7;

type GoalKey = "first_100" | "launch_offer" | "grow_visibility";
type BusinessType = "E" | "G" | "R";
type GateAnswer = "yes" | "not_yet";

interface GateState {
  q1: GateAnswer | null;
  q2: GateAnswer | null;
  q3: GateAnswer | null;
}

const GATE_QUESTIONS: Record<GoalKey, Array<{ question: string; helper: string }>> = {
  first_100: [
    {
      question: "Do you have a clear description of who you help?",
      helper: "Could you write one sentence right now describing exactly who your best customer is?",
    },
    {
      question: "Do you have something to offer them today?",
      helper: "A product, service, or program someone could buy from you this week.",
    },
    {
      question: "Do you have a way to reach potential customers?",
      helper: "An audience, a network, a platform, or a channel where your buyers already gather.",
    },
  ],
  grow_visibility: [
    {
      question: "Can you name the one thing you want to be known for?",
      helper: "One specific area of expertise or point of view — not a list, not a category. The thing.",
    },
    {
      question: "Do you have proof people can see?",
      helper: "Results, client words, press or a body of work. Something a stranger can read or watch right now.",
    },
    {
      question: "Can you show up somewhere at least once a week for the next 90 days?",
      helper: "One platform, one format, one consistent cadence. Not a campaign — a habit.",
    },
  ],
  launch_offer: [
    {
      question: "Can you deliver this offer right now?",
      helper:
        "If someone paid you today, could you fulfill it this week without building something new first?",
    },
    {
      question: "Has someone already paid for it, or told you they would?",
      helper:
        "Real demand, not polite interest. A past sale, a waitlist, or a direct expression of intent.",
    },
    {
      question: "Is it priced?",
      helper: "One clear price or price range. It depends is not a price yet.",
    },
  ],
};

export default function Onboarding() {
  const { user, loading: authLoading } = useAuth();
  const [step, setStep] = useState(0); // 0 = resuming, 1–7 = active steps
  const [saving, setSaving] = useState(false);

  // Step 1 — business name
  const [businessName, setBusinessName] = useState("");

  // Step 2
  const [goal, setGoal] = useState<GoalKey | null>(null);

  // Step 3
  const [timeframeDays, setTimeframeDays] = useState<number | null>(null);
  const [customDate, setCustomDate] = useState<string>("");
  const [pickingDate, setPickingDate] = useState(false);

  // Step 4
  const [gateAnswers, setGateAnswers] = useState<GateState>({ q1: null, q2: null, q3: null });
  const [resolvedQuestions, setResolvedQuestions] = useState<Record<number, boolean>>({});

  // Step 5
  const [businessType, setBusinessType] = useState<BusinessType | null>(null);

  // Step 6
  const [firstMoveText, setFirstMoveText] = useState<string | null>(null);
  const [firstMoveLoading, setFirstMoveLoading] = useState(false);
  const [generationCount, setGenerationCount] = useState(0);
  const firstMoveForType = useRef<BusinessType | null>(null);

  // Step 7
  const [finalizing, setFinalizing] = useState(false);

  useEffect(() => {
    if (!user) return;

    async function resume() {
      const { data, error } = await (supabase.from("profiles") as ReturnType<typeof supabase.from>)
        .select(
          "business_name,onboarding_goal,onboarding_timeframe_days,onboarding_timeframe_custom_date,onboarding_business_type,onboarding_gate_passed,onboarding_gate_answers,onboarding_first_move",
        )
        .eq("id", user!.id)
        .maybeSingle();

      if (error || !data) { setStep(1); return; }

      const d = data as Record<string, unknown>;
      const hasBusinessName = !!(d.business_name as string)?.trim();
      const hasGoal         = !!d.onboarding_goal;
      const hasTimeframe    = !!(d.onboarding_timeframe_days);
      const gatePassed      = !!(d.onboarding_gate_passed);
      const hasBusinessType = !!d.onboarding_business_type;
      const hasFirstMove    = !!d.onboarding_first_move;

      if (hasBusinessName) setBusinessName(d.business_name as string);
      if (hasGoal)         setGoal(d.onboarding_goal as GoalKey);
      if (hasTimeframe)    setTimeframeDays(d.onboarding_timeframe_days as number);
      if (d.onboarding_timeframe_custom_date)
                           setCustomDate(d.onboarding_timeframe_custom_date as string);
      if (hasBusinessType) setBusinessType(d.onboarding_business_type as BusinessType);
      if (hasFirstMove)    setFirstMoveText(d.onboarding_first_move as string);

      // Restore gate answers and coaching state from gate_answers table
      if (hasGoal && d.onboarding_gate_answers) {
        const saved = d.onboarding_gate_answers as Record<string, string>;
        if (saved.q1_answer && saved.q2_answer && saved.q3_answer) {
          setGateAnswers({
            q1: (saved.q1_answer as GateAnswer) ?? null,
            q2: (saved.q2_answer as GateAnswer) ?? null,
            q3: (saved.q3_answer as GateAnswer) ?? null,
          });
          if (gatePassed) {
            setResolvedQuestions({ 0: true, 1: true, 2: true });
          }
        }
      }

      // Restore generation count from DB so the 3-call limit survives refresh.
      if (hasGoal) {
        const { count } = await (supabase.from("first_moves") as ReturnType<typeof supabase.from>)
          .select("id", { count: "exact", head: true })
          .eq("user_id", user!.id);
        if (typeof count === "number") setGenerationCount(count);
      }

      // Resume to the furthest step reached (steps shifted by 1 — business name is now step 1)
      if (hasFirstMove)         setStep(6);
      else if (hasBusinessType) setStep(6); // go to 6 so first move generates
      else if (gatePassed)      setStep(5);
      else if (hasTimeframe)    setStep(4);
      else if (hasGoal)         setStep(3);
      else if (hasBusinessName) setStep(2);
      else                      setStep(1);
    }

    void resume();
  }, [user]);

  async function generateFirstMove() {
    if (!user || !goal || !businessType) return;
    if (generationCount >= 3) return;
    setFirstMoveLoading(true);
    const timeout = setTimeout(() => {
      setFirstMoveLoading(false);
      toast.error("MOXIE is taking longer than usual. Use 'Skip for now' to continue — your first move will be ready on the next screen.");
    }, 60_000);
    try {
      const { data, error } = await supabase.functions.invoke("generate-first-move", {
        body: { goal_key: goal, business_type: businessType },
      });
      clearTimeout(timeout);
      if (data?.limit_reached === true) {
        toast.error("You have reached the generation limit for your first move.");
        setGenerationCount(3);
        return;
      }
      if (error || !data?.text) throw error ?? new Error("No text returned");
      setFirstMoveText(data.text as string);
      firstMoveForType.current = businessType;
      const profileWriteErr = (await (supabase.from("profiles") as ReturnType<typeof supabase.from>)
        .update({ onboarding_first_move: data.text } as Record<string, unknown>)
        .eq("id", user.id)).error;
      if (profileWriteErr) console.error("[generateFirstMove] profile cache write failed", profileWriteErr);
      // Increment only after DB write so count stays in sync on timeout/retry
      setGenerationCount((c) => c + 1);
    } catch {
      clearTimeout(timeout);
      toast.error(friendlyAuthError("generate_first_move"));
    } finally {
      setFirstMoveLoading(false);
    }
  }

  // Auto-generate when entering step 6 — must be before any early return
  useEffect(() => {
    if (step !== 6) return;
    if (firstMoveText || firstMoveLoading) return;
    if (!user || !goal || !businessType) return;
    void generateFirstMove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, businessType]);

  if (authLoading || step === 0) {
    return (
      <div className="min-h-dvh flex items-center justify-center text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  const progress = Math.round((step / TOTAL_STEPS) * 100);

  function back() {
    if (step > 1) setStep(step - 1);
  }

  function computeDaysFromDate(isoDate: string): number {
    const target = new Date(isoDate);
    const now = new Date();
    const diffMs = target.getTime() - now.getTime();
    return Math.max(1, Math.round(diffMs / (1000 * 60 * 60 * 24)));
  }

  async function goToStep2() {
    const name = businessName.trim();
    if (!name || saving) return;
    setSaving(true);
    try {
      // Write to profiles.business_name and brands.name in parallel.
      const profileUpdate = (supabase.from("profiles") as ReturnType<typeof supabase.from>)
        .update({ business_name: name } as Record<string, unknown>)
        .eq("id", user!.id);
      const brandUpdate = (supabase.from("brands") as ReturnType<typeof supabase.from>)
        .update({ name } as Record<string, unknown>)
        .eq("owner_id", user!.id)
        .eq("is_primary", true);
      const [{ error: pe }, { error: be }] = await Promise.all([profileUpdate, brandUpdate]);
      if (pe) console.warn("[onboarding] save business_name to profiles failed", pe);
      if (be) console.warn("[onboarding] save business_name to brands failed", be);
      setStep(2);
    } finally {
      setSaving(false);
    }
  }

  async function goToStep3() {
    if (!goal || saving) return;
    setSaving(true);
    try {
      const { error } = await (supabase.from("profiles") as ReturnType<typeof supabase.from>).update({ onboarding_goal: goal } as Record<string, unknown>).eq("id", user!.id);
      if (error) console.warn("[onboarding] save goal failed (migrations not run?)", error);
      setStep(3);
    } finally {
      setSaving(false);
    }
  }

  async function goToStep4() {
    if (!timeframeDays || saving) return;
    setSaving(true);
    try {
      const update: Record<string, unknown> = { onboarding_timeframe_days: timeframeDays };
      if (customDate) update.onboarding_timeframe_custom_date = customDate;
      const { error } = await (supabase.from("profiles") as ReturnType<typeof supabase.from>).update(update).eq("id", user!.id);
      if (error) console.warn("[onboarding] save timeframe failed (migrations not run?)", error);
      setStep(4);
    } finally {
      setSaving(false);
    }
  }

  async function goToStep5() {
    if (!user || !goal || saving) return;
    const q1 = gateAnswers.q1;
    const q2 = gateAnswers.q2;
    const q3 = gateAnswers.q3;
    if (q1 !== "yes" || q2 !== "yes" || q3 !== "yes") return;

    setSaving(true);
    try {
      const { error } = await supabase.rpc("complete_gate" as any, {
        p_goal_key:       goal,
        p_q1:             q1,
        p_q2:             q2,
        p_q3:             q3,
        p_coaching_shown: Object.keys(resolvedQuestions).length > 0,
      });
      if (error) console.warn("[onboarding] complete_gate rpc failed (migrations not run?)", error);
      setStep(5);
    } finally {
      setSaving(false);
    }
  }

  async function goToStep6() {
    if (!businessType || saving) return;
    setSaving(true);
    try {
      const { error } = await (supabase.from("profiles") as ReturnType<typeof supabase.from>).update({ onboarding_business_type: businessType } as Record<string, unknown>).eq("id", user!.id);
      if (error) console.warn("[onboarding] save business type failed (migrations not run?)", error);
      // Only clear first move if business type changed since last generation
      if (firstMoveForType.current !== businessType) setFirstMoveText(null);
      setStep(6);
    } finally {
      setSaving(false);
    }
  }

  async function finalize() {
    if (!user || !goal || !timeframeDays || !businessType) return;
    setFinalizing(true);
    try {
      const name = businessName.trim();
      const update: Record<string, unknown> = {
        onboarding_goal: goal,
        onboarding_timeframe_days: timeframeDays,
        onboarding_business_type: businessType,
        onboarding_gate_passed: true,
        onboarding_completed: true,
      };
      if (name) update.business_name = name;
      if (customDate) update.onboarding_timeframe_custom_date = customDate;
      if (firstMoveText) update.onboarding_first_move = firstMoveText;

      const profileUpsert = (supabase.from("profiles") as ReturnType<typeof supabase.from>)
        .upsert({ id: user.id, email: user.email, ...update }, { onConflict: "id" });

      // Also ensure brands.name, business_type, and slug are set at finalize time.
      const brandPatch: Record<string, unknown> = { business_type: businessType };
      if (name) {
        brandPatch.name = name;
        brandPatch.slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      }
      const brandUpdate = (supabase.from("brands") as ReturnType<typeof supabase.from>)
        .update(brandPatch)
        .eq("owner_id", user.id)
        .eq("is_primary", true);

      const [{ error }, { error: brandErr }] = await Promise.all([profileUpsert, brandUpdate]);

      if (error) {
        toast.error("Could not save your onboarding data. Please try again.");
        setFinalizing(false);
        return;
      }
      if (brandErr) console.warn("[onboarding] brand name update failed (non-blocking)", brandErr);

      markOnboardingDone(user.id);
      // Advance funnel cache optimistically so the gate doesn't bounce on the next page.
      try { localStorage.setItem(`moxie_funnel_${user.id}`, "discovery"); } catch { /* ignore */ }
      // Use location.href so the browser does a full reload — clears all stale React state.
      window.location.href = "/discovery?welcome=true";
    } catch (e: unknown) {
      toast.error(friendlyAuthError("complete_onboarding", e));
      setFinalizing(false);
    }
  }

  const allGateYes =
    gateAnswers.q1 === "yes" && gateAnswers.q2 === "yes" && gateAnswers.q3 === "yes";

  const canContinue =
    step === 1 ? businessName.trim().length >= 2
    : step === 2 ? !!goal
    : step === 3 ? !!timeframeDays
    : step === 4 ? allGateYes
    : step === 5 ? !!businessType
    : step === 6 ? !firstMoveLoading && (firstMoveText?.trim().length ?? 0) > 0
    : false;

  function handleContinue() {
    if (step === 1) goToStep2();
    else if (step === 2) goToStep3();
    else if (step === 3) goToStep4();
    else if (step === 4) goToStep5();
    else if (step === 5) goToStep6();
    else if (step === 6) setStep(7);
  }

  return (
    <div className="min-h-dvh bg-background flex flex-col">
      <header className="px-6 lg:px-10 py-5 border-b border-border">
        <div className="max-w-5xl xl:max-w-6xl mx-auto flex items-center justify-between">
          <MoxieLogo />
          <span className="text-sm text-muted-foreground">Step {step} of {TOTAL_STEPS}</span>
        </div>
        <div className="max-w-5xl xl:max-w-6xl mx-auto mt-3">
          <Progress value={progress} className="h-1.5 [&>div]:bg-accent" />
        </div>
      </header>

      <main className="flex-1 flex flex-col px-6 lg:px-10 py-10">
        <div className="max-w-5xl xl:max-w-6xl w-full mx-auto flex-1">
          {step === 1 && (
            <StepBusinessName businessName={businessName} setBusinessName={setBusinessName} />
          )}
          {step === 2 && <StepGoal goal={goal} setGoal={setGoal} />}
          {step === 3 && (
            <StepTimeframe
              goal={goal}
              timeframeDays={timeframeDays}
              setTimeframeDays={setTimeframeDays}
              customDate={customDate}
              setCustomDate={setCustomDate}
              pickingDate={pickingDate}
              setPickingDate={setPickingDate}
              computeDaysFromDate={computeDaysFromDate}
            />
          )}
          {step === 4 && goal && (
            <StepGate
              goalKey={goal}
              gateAnswers={gateAnswers}
              setGateAnswers={setGateAnswers}
              resolvedQuestions={resolvedQuestions}
              setResolvedQuestions={setResolvedQuestions}
            />
          )}
          {step === 5 && (
            <StepBusinessType businessType={businessType} setBusinessType={setBusinessType} />
          )}
          {step === 6 && (
            <StepFirstMove
              text={firstMoveText}
              loading={firstMoveLoading}
              generationCount={generationCount}
              onRegenerate={generateFirstMove}
              onSkip={() => setStep(7)}
            />
          )}
          {step === 7 && (
            <StepComplete
              businessName={businessName}
              goal={goal}
              timeframeDays={timeframeDays}
              businessType={businessType}
              finalizing={finalizing}
              onFinalize={finalize}
            />
          )}
        </div>

        <div className="max-w-5xl xl:max-w-6xl w-full mx-auto mt-10 flex items-center justify-between">
          {step > 1 && step < 7 ? (
            <Button variant="ghost" onClick={back} disabled={saving || finalizing || firstMoveLoading}>
              <ArrowLeft className="h-4 w-4 mr-1" /> Back
            </Button>
          ) : (
            <span />
          )}
          {step < 7 ? (
            <Button
              onClick={handleContinue}
              disabled={!canContinue || saving || firstMoveLoading}
              className="bg-accent text-accent-foreground hover:bg-accent/90"
            >
              {saving || firstMoveLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin mr-1" />
                  {firstMoveLoading ? "Generating…" : "Saving…"}
                </>
              ) : (
                <>
                  Continue <ArrowRight className="h-4 w-4 ml-1" />
                </>
              )}
            </Button>
          ) : (
            <span />
          )}
        </div>
      </main>
    </div>
  );
}

/* ─── Step 1: Business name ───────────────────────────────────────────────── */

function StepBusinessName({
  businessName,
  setBusinessName,
}: {
  businessName: string;
  setBusinessName: (v: string) => void;
}) {
  return (
    <div>
      <h1 className="text-3xl font-semibold tracking-tight">What is your business called?</h1>
      <p className="text-muted-foreground mt-2">
        This is what MOXIEMO will use as your brand name throughout the platform.
      </p>
      <div className="mt-8">
        <input
          type="text"
          autoFocus
          placeholder="e.g. Acme Consulting, The Wellness Studio, Smith & Co"
          value={businessName}
          onChange={(e) => setBusinessName(e.target.value)}
          className="w-full border-2 border-border rounded-2xl px-5 py-4 text-base bg-background focus:outline-none focus:border-accent transition placeholder:text-muted-foreground/60"
          maxLength={120}
        />
        {businessName.trim().length > 0 && businessName.trim().length < 2 && (
          <p className="mt-2 text-sm text-destructive">Please enter at least 2 characters.</p>
        )}
      </div>
    </div>
  );
}

/* ─── Step 2: Goal picker ─────────────────────────────────────────────────── */

function StepGoal({
  goal,
  setGoal,
}: {
  goal: GoalKey | null;
  setGoal: (g: GoalKey) => void;
}) {
  const goals: Array<{ key: GoalKey; title: string; subtitle: string }> = [
    {
      key: "first_100",
      title: "Get my first 100 customers",
      subtitle: "Build the foundation that turns strangers into buyers.",
    },
    {
      key: "grow_visibility",
      title: "Grow my visibility",
      subtitle: "Get known by the right people for what you do.",
    },
    {
      key: "launch_offer",
      title: "Launch a specific offer",
      subtitle: "Build a go-to-market plan for one offer you are ready to sell.",
    },
  ];

  return (
    <div>
      <h1 className="text-3xl font-semibold tracking-tight">What is your primary goal?</h1>
      <p className="text-muted-foreground mt-2">Pick one. You can build your next goal after you hit this one.</p>
      <div className="flex flex-col gap-4 mt-8">
        {goals.map((g) => (
          <button
            key={g.key}
            type="button"
            onClick={() => setGoal(g.key)}
            className={cn(
              "w-full text-left rounded-2xl border-2 px-6 py-6 transition",
              goal === g.key
                ? "border-accent bg-accent/5"
                : "border-border hover:border-foreground/20",
            )}
          >
            <div className="text-lg font-semibold">{g.title}</div>
            <div className="text-sm text-muted-foreground mt-1">{g.subtitle}</div>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ─── Step 2: Timeframe picker ────────────────────────────────────────────── */

// Per PDF spec: First 100 → 90/120/180/365 days; Launch offer → 30/60/90 days
const PRESET_DAYS_BY_GOAL: Record<GoalKey, readonly number[]> = {
  first_100:       [90, 120, 180, 365],
  grow_visibility: [90, 120, 180, 365],
  launch_offer:    [30, 60, 90],
};

function StepTimeframe({
  goal,
  timeframeDays,
  setTimeframeDays,
  customDate,
  setCustomDate,
  pickingDate,
  setPickingDate,
  computeDaysFromDate,
}: {
  goal: GoalKey | null;
  timeframeDays: number | null;
  setTimeframeDays: (d: number) => void;
  customDate: string;
  setCustomDate: (d: string) => void;
  pickingDate: boolean;
  setPickingDate: (v: boolean) => void;
  computeDaysFromDate: (iso: string) => number;
}) {
  const today = new Date().toISOString().split("T")[0];
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().split("T")[0];
  const presets = goal ? PRESET_DAYS_BY_GOAL[goal] : PRESET_DAYS_BY_GOAL.first_100;

  function handleCustomDate(value: string) {
    setCustomDate(value);
    if (value && value > today) {
      setTimeframeDays(computeDaysFromDate(value));
    } else {
      setTimeframeDays(null);
    }
  }

  return (
    <div>
      <h1 className="text-3xl font-semibold tracking-tight">When do you want to hit that goal?</h1>
      <p className="text-muted-foreground mt-2">Pick a window that feels achievable but not comfortable.</p>
      <div className="flex flex-wrap gap-3 mt-8">
        {presets.map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => {
              setTimeframeDays(d);
              setPickingDate(false);
              setCustomDate("");
            }}
            className={cn(
              "px-6 py-3 rounded-full border-2 font-medium transition text-sm",
              !pickingDate && timeframeDays === d
                ? "border-accent bg-accent/5 text-accent"
                : "border-border hover:border-foreground/20",
            )}
          >
            {d} days
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            setPickingDate(true);
            setTimeframeDays(null);
            setCustomDate("");
          }}
          className={cn(
            "px-6 py-3 rounded-full border-2 font-medium transition text-sm",
            pickingDate
              ? "border-accent bg-accent/5 text-accent"
              : "border-border hover:border-foreground/20",
          )}
        >
          Pick a date
        </button>
      </div>

      {pickingDate && (
        <div className="mt-5">
          <input
            type="date"
            min={tomorrow}
            value={customDate}
            onChange={(e) => handleCustomDate(e.target.value)}
            className="border border-border rounded-lg px-4 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-accent"
          />
          {customDate && customDate < tomorrow && (
            <p className="mt-2 text-sm text-destructive">Please pick a date in the future.</p>
          )}
          {customDate && customDate > today && (
            <p className="mt-2 text-sm text-muted-foreground">
              That is {computeDaysFromDate(customDate)} days from today.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/* ─── Step 3: Readiness gate ──────────────────────────────────────────────── */

type GateAnswerKey = "q1" | "q2" | "q3";

type GateCoachingRow = {
  goal_key: string;
  question_number: number;
  heading: string;
  body: string;
  action_line: string;
  return_line: string;
};

function StepGate({
  goalKey,
  gateAnswers,
  setGateAnswers,
  resolvedQuestions,
  setResolvedQuestions,
}: {
  goalKey: GoalKey;
  gateAnswers: GateState;
  setGateAnswers: (s: GateState) => void;
  resolvedQuestions: Record<number, boolean>;
  setResolvedQuestions: (r: Record<number, boolean>) => void;
}) {
  const questions = GATE_QUESTIONS[goalKey];
  const keys: GateAnswerKey[] = ["q1", "q2", "q3"];
  const [coaching, setCoaching] = useState<GateCoachingRow[]>([]);

  useEffect(() => {
    (supabase.from("gate_coaching") as ReturnType<typeof supabase.from>)
      .select("goal_key,question_number,heading,body,action_line,return_line")
      .eq("goal_key", goalKey)
      .order("question_number")
      .then(({ data }) => { if (data) setCoaching(data as GateCoachingRow[]); });
  }, [goalKey]);

  function setAnswer(key: GateAnswerKey, value: GateAnswer) {
    setGateAnswers({ ...gateAnswers, [key]: value });
  }

  function markResolved(index: number) {
    setAnswer(keys[index], "yes");
    setResolvedQuestions({ ...resolvedQuestions, [index]: true });
  }

  return (
    <div>
      <h1 className="text-3xl font-semibold tracking-tight">
        Before I build your strategy, I need to check three things.
      </h1>
      <p className="text-muted-foreground mt-2">
        All three must be true before I can build you a useful plan.
      </p>

      <div className="mt-8 flex flex-col gap-6">
        {questions.map((q, i) => {
          const key = keys[i];
          const answer = gateAnswers[key];
          const showCoaching = answer === "not_yet" && !resolvedQuestions[i];

          return (
            <div
              key={i}
              className={cn(
                "rounded-2xl border-2 px-6 py-5 transition",
                answer === "yes"
                  ? "border-accent bg-accent/5"
                  : answer === "not_yet"
                  ? "border-destructive/50 bg-destructive/5"
                  : "border-border",
              )}
            >
              <p className="font-semibold text-base">{q.question}</p>
              <p className="text-sm text-muted-foreground mt-1">{q.helper}</p>

              <div className="flex gap-3 mt-4">
                <button
                  type="button"
                  onClick={() => setAnswer(key, "yes")}
                  className={cn(
                    "px-5 py-2 rounded-full border-2 text-sm font-medium transition",
                    answer === "yes"
                      ? "border-accent bg-accent text-accent-foreground"
                      : "border-border hover:border-foreground/20",
                  )}
                >
                  Yes
                </button>
                <button
                  type="button"
                  onClick={() => setAnswer(key, "not_yet")}
                  className={cn(
                    "px-5 py-2 rounded-full border-2 text-sm font-medium transition",
                    answer === "not_yet"
                      ? "border-destructive bg-destructive/10 text-destructive"
                      : "border-border hover:border-foreground/20",
                  )}
                >
                  Not yet
                </button>
              </div>

              {showCoaching && (() => {
                const c = coaching.find((r) => r.question_number === i + 1);
                const hasBody = c?.body?.trim();
                return (
                  <div className="mt-4 rounded-xl bg-muted/50 border border-border px-5 py-4">
                    {hasBody ? (
                      <div className="flex flex-col gap-1.5">
                        {c!.heading && (
                          <p className="text-sm font-semibold text-foreground">{c!.heading}</p>
                        )}
                        <p className="text-sm text-muted-foreground whitespace-pre-wrap">{c!.body}</p>
                        {c!.action_line && (
                          <p className="text-sm text-foreground font-medium mt-1">
                            This week: {c!.action_line}
                          </p>
                        )}
                        {c!.return_line && (
                          <p className="text-xs text-muted-foreground italic mt-0.5">{c!.return_line}</p>
                        )}
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground italic">
                        More guidance coming soon. Take your time and come back when you are ready.
                      </p>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-3"
                      onClick={() => markResolved(i)}
                    >
                      I have resolved this
                    </Button>
                  </div>
                );
              })()}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ─── Step 4: Business type selector ─────────────────────────────────────── */

function StepBusinessType({
  businessType,
  setBusinessType,
}: {
  businessType: BusinessType | null;
  setBusinessType: (t: BusinessType) => void;
}) {
  const types: Array<{ key: BusinessType; label: string; description: string }> = [
    {
      key: "E",
      label: "Expertise Business",
      description:
        "You sell knowledge, advice, coaching, consulting, or a methodology. Your name is part of the brand.",
    },
    {
      key: "G",
      label: "Growing Business",
      description:
        "You run a team-based service or product business. The brand is bigger than one person.",
    },
    {
      key: "R",
      label: "Restaurant or Hospitality",
      description:
        "You run a physical location where customers come to you.",
    },
  ];

  return (
    <div>
      <h1 className="text-3xl font-semibold tracking-tight">What best describes your business?</h1>
      <p className="text-muted-foreground mt-2">This shapes every recommendation we make.</p>
      <div className="flex flex-col gap-4 mt-8">
        {types.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setBusinessType(t.key)}
            className={cn(
              "w-full text-left rounded-2xl border-2 px-6 py-5 transition",
              businessType === t.key
                ? "border-accent bg-accent/5"
                : "border-border hover:border-foreground/20",
            )}
          >
            <div className="font-semibold">{t.label}</div>
            <div className="text-sm text-muted-foreground mt-1">{t.description}</div>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ─── Step 5: First move generation ─────────────────────────────────────── */

function StepFirstMove({
  text,
  loading,
  generationCount,
  onRegenerate,
  onSkip,
}: {
  text: string | null;
  loading: boolean;
  generationCount: number;
  onRegenerate: () => void;
  onSkip: () => void;
}) {
  return (
    <div>
      <h1 className="text-3xl font-semibold tracking-tight">Here is your first move.</h1>
      <p className="text-muted-foreground mt-2">
        One action. This week. That is how momentum starts.
      </p>

      <div className="mt-8">
        {loading && (
          <div className="rounded-2xl border border-border bg-muted/30 px-6 py-8 flex items-center gap-3 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin flex-shrink-0" />
            <span className="text-sm">MOXIEMO is thinking about your first move...</span>
          </div>
        )}

        {!loading && text && (
          <div className="rounded-2xl border-2 border-accent bg-accent/5 px-6 py-6">
            <div className="flex items-center gap-2 mb-3">
              <div className="h-6 w-6 rounded-full bg-accent flex items-center justify-center">
                <span className="text-accent-foreground text-xs font-bold">M</span>
              </div>
              <span className="text-xs font-semibold uppercase tracking-wider text-accent">
                MOXIEMO
              </span>
            </div>
            <p className="text-base leading-relaxed">{text}</p>
          </div>
        )}

        {!loading && text && (
          <div className="mt-4 flex items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={onRegenerate}
              disabled={generationCount >= 3}
            >
              <RefreshCw className="h-4 w-4 mr-2" />
              {generationCount >= 3 ? "No more regenerations" : "Regenerate"}
            </Button>
            {generationCount >= 3 && (
              <span className="text-xs text-muted-foreground">
                3 of 3 used — this is your first move.
              </span>
            )}
          </div>
        )}

        {!loading && !text && (
          <div className="mt-4 flex flex-col gap-2">
            <Button variant="outline" size="sm" onClick={onRegenerate}>
              <RefreshCw className="h-4 w-4 mr-2" /> Try again
            </Button>
            <button
              type="button"
              onClick={onSkip}
              className="text-xs text-muted-foreground underline underline-offset-2 text-left"
            >
              Skip for now — I will come back to this
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ─── Step 6: Complete & enter ───────────────────────────────────────────── */

const GOAL_LABELS: Record<GoalKey, string> = {
  first_100:       "Get my first 100 customers",
  grow_visibility: "Grow my visibility",
  launch_offer:    "Launch a specific offer",
};

const BUSINESS_LABELS: Record<BusinessType, string> = {
  E: "Expertise Business",
  G: "Growing Business",
  R: "Restaurant or Hospitality",
};

function StepComplete({
  businessName,
  goal,
  timeframeDays,
  businessType,
  finalizing,
  onFinalize,
}: {
  businessName: string;
  goal: GoalKey | null;
  timeframeDays: number | null;
  businessType: BusinessType | null;
  finalizing: boolean;
  onFinalize: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);

  return (
    <div>
      <h1 className="text-3xl font-semibold tracking-tight">You are ready to begin.</h1>
      <p className="text-muted-foreground mt-2">
        MOXIEMO will ask a few quick questions to build your strategy around this.
      </p>

      <div className="mt-8 rounded-2xl border border-border bg-card px-6 py-6 space-y-4">
        {businessName.trim() && (
          <>
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                Business
              </div>
              <div className="font-medium">{businessName.trim()}</div>
            </div>
            <div className="border-t border-border" />
          </>
        )}
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1">
            Goal
          </div>
          <div className="font-medium">{goal ? GOAL_LABELS[goal] : "—"}</div>
        </div>
        <div className="border-t border-border" />
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1">
            Timeframe
          </div>
          <div className="font-medium">{timeframeDays ? `${timeframeDays} days` : "—"}</div>
        </div>
        <div className="border-t border-border" />
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1">
            Business type
          </div>
          <div className="font-medium">{businessType ? BUSINESS_LABELS[businessType] : "—"}</div>
        </div>
      </div>

      {!confirmed ? (
        <div className="mt-8 space-y-3">
          <Button
            onClick={() => setConfirmed(true)}
            className="bg-accent text-accent-foreground hover:bg-accent/90 text-base px-8 py-5"
          >
            Start Discovery <ArrowRight className="h-4 w-4 ml-2" />
          </Button>
          <p className="text-xs text-muted-foreground">
            This locks your goal, timeframe, and business type. You will not be able to change them without contacting support.
          </p>
        </div>
      ) : (
        <div className="mt-8 rounded-2xl border-2 border-accent bg-accent/5 px-6 py-5 space-y-4">
          <p className="font-semibold text-base">Ready to lock this in?</p>
          <p className="text-sm text-muted-foreground">
            Once you confirm, MOXIEMO will begin your Discovery session to build your strategy. This cannot be undone.
          </p>
          <div className="flex gap-3">
            <Button
              onClick={onFinalize}
              disabled={finalizing}
              className="bg-accent text-accent-foreground hover:bg-accent/90"
            >
              {finalizing ? (
                <><Loader2 className="h-4 w-4 animate-spin mr-1" /> Starting…</>
              ) : (
                <>Yes, start Discovery</>
              )}
            </Button>
            <Button
              variant="outline"
              onClick={() => setConfirmed(false)}
              disabled={finalizing}
            >
              Go back
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

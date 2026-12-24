import { PlanPicker } from "@/components/PlanPicker";
import { usePlan } from "@/hooks/usePlan";
import { PLAN_LABEL } from "@/lib/planConfig";

export default function Upgrade() {
  const { plan: currentPlan } = usePlan();
  const isPaid = currentPlan === "momentum";

  return (
    <div style={{ minHeight: "100dvh", background: "#F7F5F1", padding: "40px 20px 60px" }}>
      <div style={{ maxWidth: "min(1200px, 92vw)", margin: "0 auto 32px", textAlign: "center" }}>
        <p style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: "#E85A46", marginBottom: 10 }}>
          Plans &amp; Pricing
        </p>
        <h1 style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 32, fontWeight: 800, color: "#0E0F10", margin: "0 0 10px", letterSpacing: "-0.5px" }}>
          {isPaid ? "Upgrade your plan" : "Unlock your full strategy"}
        </h1>
        <p style={{ fontSize: 15, color: "#6B6860", margin: 0 }}>
          {isPaid
            ? `You're on ${PLAN_LABEL[currentPlan]}. Pick a higher plan to unlock more.`
            : "Pick the plan that fits where you are. Cancel anytime."}
        </p>
      </div>
      <div style={{ maxWidth: "min(1200px, 92vw)", margin: "0 auto" }}>
        <PlanPicker
          defaultSelected="momentum"
          cancelUrl={`${window.location.origin}/app/upgrade`}
          successUrl={`${window.location.origin}/app/settings?upgraded=1`}
        />
      </div>
    </div>
  );
}

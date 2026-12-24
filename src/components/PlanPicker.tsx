import { useEffect, useState } from "react";
import { Check, ArrowRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { usePlan } from "@/hooks/usePlan";
import type { PlanId } from "@/lib/planConfig";

const C = {
  coral: "#E85A46",
  navy: "#15171C",
  ink: "#0E0F10",
  muted: "#6B6860",
  border: "#E5E0D8",
  white: "#FFFFFF",
  paper: "#F7F5F1",
  sage: "#7A8C6E",
};

const TOTAL_FOUNDING_SEATS = 100;

const PLANS: {
  plan: PlanId;
  label: string;
  regularPrice: string;
  foundingPrice: string;
  period: string;
  tagline: string;
  features: string[];
  recommended: boolean;
}[] = [
  {
    plan: "clarity",
    label: "Clarity",
    regularPrice: "$99",
    foundingPrice: "$49.50",
    period: "/mo",
    tagline: "Best for: Solo owners with one brand.",
    features: [
      "1 brand",
      "1 social account (LinkedIn)",
      "2 tests per month",
      "Brand discovery and diagnosis",
      "Positioning and content pillars",
      "Strategy-linked action plan",
      "Content creation in your voice",
      "Publishing and workflows",
      "Basic optimization and testing",
      "Performance reporting",
      "30-day money-back guarantee",
    ],
    recommended: false,
  },
  {
    plan: "momentum",
    label: "Momentum",
    regularPrice: "$149",
    foundingPrice: "$74.50",
    period: "/mo",
    tagline: "Best for: Growing operators with more on the go.",
    features: [
      "2 brands",
      "Up to 6 social accounts (LinkedIn, Facebook, Instagram)",
      "4 tests per month",
      "Everything in Clarity, plus:",
      "Full 90-day action plan",
      "More content, more formats",
      "Multi-channel publishing and workflows",
      "A/B testing with recommendations",
      "Full performance reporting and insights",
      "30-day money-back guarantee",
    ],
    recommended: true,
  },
];

function useSeatCount() {
  const [taken, setTaken] = useState<number | null>(null);
  useEffect(() => {
    supabase
      .rpc("get_founding_seats_taken")
      .then(({ data }) => setTaken(typeof data === "number" ? data : 0));
  }, []);
  return taken;
}

type Props = {
  defaultSelected?: PlanId;
  recommendedPlan?: PlanId;
  onSuccess?: (plan: PlanId) => void;
  cancelUrl?: string;
  successUrl?: string;
};

export function PlanPicker({ defaultSelected = "momentum", recommendedPlan, onSuccess, cancelUrl, successUrl }: Props) {
  const { plan: currentPlan, subscriptionStatus } = usePlan();
  const isActivePaid = ["clarity", "momentum"].includes(currentPlan) && subscriptionStatus === "active";
  const [selectedPlan, setSelectedPlan] = useState<string>(defaultSelected);
  const [upgradingPlan, setUpgradingPlan] = useState<string | null>(null);
  const [transitionCode, setTransitionCode] = useState("");
  const [codeError, setCodeError] = useState("");
  const seatsTaken = useSeatCount();
  const seatsLeft = seatsTaken !== null ? TOTAL_FOUNDING_SEATS - seatsTaken : null;
  const foundingFull = seatsLeft !== null && seatsLeft <= 0;
  const nextSeat = seatsTaken !== null ? seatsTaken + 1 : null;

  const handleUpgrade = async (plan: string) => {
    setCodeError("");
    setUpgradingPlan(plan);
    try {
      const body: Record<string, string> = { plan };
      if (cancelUrl) body.cancel_url = cancelUrl;
      if (successUrl) body.success_url = successUrl;
      if (transitionCode.trim()) body.coupon_code = transitionCode.trim().toUpperCase();
      const { data, error } = await supabase.functions.invoke("stripe-checkout", { body });
      const errMsg = (data as { error?: string })?.error;
      if (error || errMsg) {
        const msg = errMsg ?? "Could not start checkout";
        if (msg.toLowerCase().includes("coupon") || msg.toLowerCase().includes("code") || msg.toLowerCase().includes("promotion")) {
          setCodeError("That code is not valid or has already been used.");
        } else {
          toast.error(msg);
        }
        return;
      }
      if ((data as { url?: string })?.url) {
        onSuccess?.(plan as PlanId);
        window.location.href = (data as { url: string }).url;
      }
    } finally {
      setUpgradingPlan(null);
    }
  };

  return (
    <>
      <style>{`
        .moxi-plan-grid {
          display: grid;
          grid-template-columns: repeat(2, 1fr);
          gap: 20px;
        }
        @media (max-width: 540px) {
          .moxi-plan-grid { grid-template-columns: 1fr; }
        }
      `}</style>

      {/* Founding seat counter */}
      <div style={{ textAlign: "center", marginBottom: 24 }}>
        {foundingFull ? (
          <div style={{ display: "inline-block", background: C.paper, border: `1.5px solid ${C.border}`, borderRadius: 24, padding: "10px 20px" }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: C.muted }}>All 100 founding seats are taken. Standard prices apply.</span>
          </div>
        ) : nextSeat !== null ? (
          <div style={{ display: "inline-block", background: "#FFF8F7", border: `1.5px solid ${C.coral}`, borderRadius: 24, padding: "10px 24px" }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: C.coral }}>Seat {nextSeat} of {TOTAL_FOUNDING_SEATS}</span>
            <span style={{ fontSize: 13, color: C.muted, marginLeft: 8 }}>50% off for life. Locks at checkout.</span>
          </div>
        ) : (
          <div style={{ display: "inline-block", background: "#FFF8F7", border: `1.5px solid ${C.coral}`, borderRadius: 24, padding: "10px 24px" }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: C.coral }}>100 founding seats</span>
            <span style={{ fontSize: 13, color: C.muted, marginLeft: 8 }}>50% off for life. Locks at checkout.</span>
          </div>
        )}
      </div>

      <div className="moxi-plan-grid">
        {PLANS.map((p) => {
          const isLoading = upgradingPlan === p.plan;
          const isAnyLoading = upgradingPlan !== null;
          const isSelected = selectedPlan === p.plan;
          const isCurrent = isActivePaid && currentPlan === p.plan;
          const isRecommended = recommendedPlan ? p.plan === recommendedPlan : p.recommended;

          return (
            <div
              key={p.plan}
              onClick={() => !isCurrent && setSelectedPlan(p.plan)}
              style={{
                background: isSelected ? C.navy : C.white,
                border: isSelected ? `2px solid ${C.coral}` : `1.5px solid ${C.border}`,
                borderRadius: 20,
                padding: "28px 24px",
                display: "flex",
                flexDirection: "column",
                position: "relative",
                cursor: isCurrent ? "default" : "pointer",
                transition: "border-color 150ms, background 150ms",
                opacity: isCurrent ? 0.5 : 1,
              }}
            >
              {isRecommended && !isCurrent && (
                <div style={{
                  position: "absolute", top: -13, left: "50%", transform: "translateX(-50%)",
                  background: C.coral, color: "#fff", borderRadius: 20,
                  padding: "4px 16px", fontSize: 11, fontWeight: 700,
                  letterSpacing: "0.06em", textTransform: "uppercase", whiteSpace: "nowrap",
                }}>
                  Recommended
                </div>
              )}
              {isCurrent && (
                <div style={{
                  position: "absolute", top: -13, left: "50%", transform: "translateX(-50%)",
                  background: C.muted, color: "#fff", borderRadius: 20,
                  padding: "4px 16px", fontSize: 11, fontWeight: 700,
                  letterSpacing: "0.06em", textTransform: "uppercase", whiteSpace: "nowrap",
                }}>
                  Current Plan
                </div>
              )}

              <div style={{ marginBottom: 6 }}>
                <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: C.coral }}>
                  {p.label}
                </span>
              </div>

              {/* Founding price prominent, regular struck through */}
              {!foundingFull ? (
                <div style={{ marginBottom: 4 }}>
                  <div style={{ display: "flex", alignItems: "baseline", gap: 4 }}>
                    <span style={{ fontSize: 38, fontWeight: 800, color: isSelected ? "#fff" : C.ink, lineHeight: 1 }}>
                      {p.foundingPrice}
                    </span>
                    <span style={{ fontSize: 14, color: isSelected ? "rgba(255,255,255,0.6)" : C.muted }}>
                      {p.period}
                    </span>
                  </div>
                  <div style={{ marginTop: 4 }}>
                    <span style={{ fontSize: 13, color: isSelected ? "rgba(255,255,255,0.4)" : C.muted, textDecoration: "line-through" }}>
                      {p.regularPrice}{p.period}
                    </span>
                    <span style={{ fontSize: 12, color: C.coral, marginLeft: 8, fontWeight: 600 }}>
                      50% off for life
                    </span>
                  </div>
                </div>
              ) : (
                <div style={{ display: "flex", alignItems: "baseline", gap: 4, marginBottom: 4 }}>
                  <span style={{ fontSize: 38, fontWeight: 800, color: isSelected ? "#fff" : C.ink, lineHeight: 1 }}>
                    {p.regularPrice}
                  </span>
                  <span style={{ fontSize: 14, color: isSelected ? "rgba(255,255,255,0.6)" : C.muted }}>
                    {p.period}
                  </span>
                </div>
              )}

              <p style={{ fontSize: 13, color: isSelected ? "rgba(255,255,255,0.6)" : C.muted, margin: "0 0 20px", lineHeight: 1.4 }}>
                {p.tagline}
              </p>

              <ul style={{ listStyle: "none", padding: 0, margin: "0 0 24px", display: "flex", flexDirection: "column", gap: 10, flexGrow: 1 }}>
                {p.features.map((f) => (
                  <li key={f} style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                    <Check size={14} style={{ color: C.coral, flexShrink: 0, marginTop: 2 }} />
                    <span style={{ fontSize: 13, color: isSelected ? "rgba(255,255,255,0.85)" : C.ink, lineHeight: 1.4 }}>
                      {f}
                    </span>
                  </li>
                ))}
              </ul>

              <button
                onClick={(e) => { e.stopPropagation(); if (!isCurrent) handleUpgrade(p.plan); }}
                disabled={isAnyLoading || isCurrent}
                style={{
                  background: isCurrent ? C.muted : isSelected ? C.coral : C.navy,
                  color: "#fff",
                  border: "none",
                  borderRadius: 10,
                  padding: "14px 0",
                  width: "100%",
                  fontWeight: 700,
                  fontSize: 14,
                  cursor: (isAnyLoading || isCurrent) ? "not-allowed" : "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  opacity: (isAnyLoading && !isLoading) ? 0.7 : 1,
                  transition: "opacity 150ms, background 150ms",
                }}
              >
                {isCurrent
                  ? "Current plan"
                  : isLoading
                    ? <><Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} /> Starting…</>
                    : <><ArrowRight size={14} /> {foundingFull ? `Get ${p.label}` : `Claim seat ${nextSeat ?? ""}`}</>
                }
              </button>
            </div>
          );
        })}
      </div>

      {/* Transition code — 1.0 member entry */}
      <div style={{ marginTop: 20, display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", maxWidth: 340 }}>
          <input
            type="text"
            value={transitionCode}
            onChange={(e) => { setTransitionCode(e.target.value); setCodeError(""); }}
            placeholder="Have a 1.0 member code? Enter it here"
            maxLength={20}
            style={{
              flex: 1, fontSize: 13, padding: "9px 12px", borderRadius: 8,
              border: `1.5px solid ${codeError ? "#E85A46" : C.border}`,
              background: C.white, color: C.ink, outline: "none",
              fontFamily: "inherit",
            }}
          />
        </div>
        {codeError && (
          <p style={{ fontSize: 12, color: C.coral, margin: 0 }}>{codeError}</p>
        )}
        {transitionCode.trim() && !codeError && (
          <p style={{ fontSize: 12, color: C.sage, margin: 0 }}>Code applied — select a plan above to continue.</p>
        )}
      </div>

      <p style={{ fontSize: 12, color: C.muted, textAlign: "center", marginTop: 16 }}>
        30-day money-back guarantee on your first payment · Billed monthly · Cancel anytime
      </p>
      <p style={{ fontSize: 11, color: C.muted, textAlign: "center", marginTop: 8, opacity: 0.7 }}>
        LinkedIn, Facebook and Instagram only at launch.
      </p>
    </>
  );
}

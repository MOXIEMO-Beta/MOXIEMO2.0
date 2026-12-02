import { useState } from "react";
import { Check, ArrowRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { usePlan } from "@/hooks/usePlan";
import { GENERATION_LIMIT } from "@/lib/planConfig";
import type { PlanId } from "@/lib/planConfig";

const C = {
  coral: "#E85A46",
  navy: "#15171C",
  ink: "#0E0F10",
  muted: "#6B6860",
  border: "#E5E0D8",
  white: "#FFFFFF",
};

const PLANS: {
  plan: PlanId;
  label: string;
  price: string;
  period: string;
  tagline: string;
  features: { text: string; soon: boolean }[];
  popular: boolean;
}[] = [
  {
    plan: "foundation",
    label: "Foundation",
    price: "$79",
    period: "/mo",
    tagline: "Build your brand strategy",
    features: [
      { text: "Full strategy unlocked", soon: false },
      { text: `${GENERATION_LIMIT.foundation} content generations/mo`, soon: false },
      { text: "LinkedIn, Facebook & Instagram", soon: false },
      { text: "Email publishing", soon: false },
    ],
    popular: false,
  },
  {
    plan: "growth",
    label: "Growth",
    price: "$129",
    period: "/mo",
    tagline: "Scale your content output",
    features: [
      { text: "Everything in Foundation", soon: false },
      { text: `${GENERATION_LIMIT.growth} content generations/mo`, soon: false },
      { text: "Pinterest & Threads publishing", soon: true },
      { text: "Priority support", soon: false },
    ],
    popular: true,
  },
  {
    plan: "scale",
    label: "Scale",
    price: "$249",
    period: "/mo",
    tagline: "Every channel, no limits",
    features: [
      { text: "Everything in Growth", soon: false },
      { text: `${GENERATION_LIMIT.scale} content generations/mo`, soon: false },
      { text: "X (Twitter) publishing", soon: true },
      { text: "Advanced analytics", soon: false },
    ],
    popular: false,
  },
  {
    plan: "founding_annual",
    label: "Founding Annual",
    price: "$790",
    period: "/yr",
    tagline: "Best value · Save 2+ months",
    features: [
      { text: "Everything in Scale", soon: false },
      { text: `${GENERATION_LIMIT.founding_annual} content generations/mo`, soon: false },
      { text: "All platforms + X (Twitter)", soon: false },
      { text: "Founding member pricing locked", soon: false },
    ],
    popular: false,
  },
];

type Props = {
  defaultSelected?: PlanId;
  onSuccess?: (plan: PlanId) => void;
};

export function PlanPicker({ defaultSelected = "growth", onSuccess }: Props) {
  const { plan: currentPlan } = usePlan();
  const [selectedPlan, setSelectedPlan] = useState<string>(defaultSelected);
  const [upgradingPlan, setUpgradingPlan] = useState<string | null>(null);

  const handleUpgrade = async (plan: string) => {
    setUpgradingPlan(plan);
    try {
      const { data, error } = await supabase.functions.invoke("stripe-checkout", {
        body: { plan },
      });
      if (error || (data as { error?: string })?.error) {
        toast.error((data as { error?: string })?.error ?? "Could not start checkout");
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
          grid-template-columns: repeat(4, 1fr);
          gap: 16px;
        }
        @media (max-width: 900px) {
          .moxi-plan-grid { grid-template-columns: repeat(2, 1fr); }
        }
        @media (max-width: 540px) {
          .moxi-plan-grid { grid-template-columns: 1fr; }
        }
      `}</style>

      <div className="moxi-plan-grid">
        {PLANS.map((p) => {
          const isLoading = upgradingPlan === p.plan;
          const isAnyLoading = upgradingPlan !== null;
          const isSelected = selectedPlan === p.plan;
          const isCurrent = currentPlan === p.plan;

          return (
            <div
              key={p.plan}
              onClick={() => !isCurrent && setSelectedPlan(p.plan)}
              style={{
                background: isSelected ? C.navy : C.white,
                border: isSelected ? `2px solid ${C.coral}` : `1.5px solid ${C.border}`,
                borderRadius: 20,
                padding: "22px 18px",
                display: "flex",
                flexDirection: "column",
                position: "relative",
                cursor: isCurrent ? "default" : "pointer",
                transition: "border-color 150ms, background 150ms",
                opacity: isCurrent ? 0.5 : 1,
              }}
            >
              {p.popular && !isCurrent && (
                <div style={{
                  position: "absolute", top: -12, left: "50%", transform: "translateX(-50%)",
                  background: C.coral, color: "#fff", borderRadius: 20,
                  padding: "4px 14px", fontSize: 11, fontWeight: 700,
                  letterSpacing: "0.06em", textTransform: "uppercase", whiteSpace: "nowrap",
                }}>
                  Most Popular
                </div>
              )}
              {isCurrent && (
                <div style={{
                  position: "absolute", top: -12, left: "50%", transform: "translateX(-50%)",
                  background: C.muted, color: "#fff", borderRadius: 20,
                  padding: "4px 14px", fontSize: 11, fontWeight: 700,
                  letterSpacing: "0.06em", textTransform: "uppercase", whiteSpace: "nowrap",
                }}>
                  Current Plan
                </div>
              )}

              <div style={{ marginBottom: 4 }}>
                <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: C.coral }}>
                  {p.label}
                </span>
              </div>
              <div style={{ display: "flex", alignItems: "baseline", gap: 2, marginBottom: 4 }}>
                <span style={{ fontSize: 36, fontWeight: 800, color: isSelected ? "#fff" : C.ink, lineHeight: 1 }}>
                  {p.price}
                </span>
                <span style={{ fontSize: 14, color: isSelected ? "rgba(255,255,255,0.6)" : C.muted }}>
                  {p.period}
                </span>
              </div>
              <p style={{ fontSize: 13, color: isSelected ? "rgba(255,255,255,0.6)" : C.muted, margin: "0 0 20px", lineHeight: 1.4 }}>
                {p.tagline}
              </p>
              <ul style={{ listStyle: "none", padding: 0, margin: "0 0 24px", display: "flex", flexDirection: "column", gap: 10, flexGrow: 1 }}>
                {p.features.map((f) => (
                  <li key={f.text} style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                    <Check size={14} style={{ color: C.coral, flexShrink: 0, marginTop: 2 }} />
                    <span style={{ fontSize: 13, color: isSelected ? "rgba(255,255,255,0.85)" : C.ink, lineHeight: 1.4 }}>
                      {f.text}
                      {f.soon && (
                        <span style={{
                          marginLeft: 6, fontSize: 10, fontWeight: 700,
                          background: isSelected ? "rgba(255,255,255,0.15)" : "#F0EDE8",
                          color: isSelected ? "rgba(255,255,255,0.7)" : C.muted,
                          borderRadius: 4, padding: "1px 5px", verticalAlign: "middle",
                          letterSpacing: "0.04em",
                        }}>
                          SOON
                        </span>
                      )}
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
                  padding: "13px 0",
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
                    : <><ArrowRight size={14} /> Get {p.label}</>
                }
              </button>
            </div>
          );
        })}
      </div>

      <p style={{ fontSize: 12, color: C.muted, textAlign: "center", marginTop: 20 }}>
        Cancel anytime · 7-day refund guarantee · Billed monthly
      </p>
    </>
  );
}

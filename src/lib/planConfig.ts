export type PlanId = "clarity" | "momentum";

export const PLAN_LABEL: Record<PlanId, string> = {
  clarity: "Clarity",
  momentum: "Momentum",
};

export const GENERATION_LIMIT: Record<PlanId, number> = {
  clarity: 25,
  momentum: 50,
};

export const PUBLISH_PLATFORMS: Record<PlanId, string[]> = {
  clarity: ["linkedin"],
  momentum: ["linkedin", "facebook", "instagram"],
};

export const EMAIL_SEND_ENABLED: Record<PlanId, boolean> = {
  clarity: false,
  momentum: false,
};

export const PLAN_BRANDS: Record<PlanId, number> = {
  clarity: 1,
  momentum: 2,
};

export const PLAN_SOCIAL_ACCOUNTS: Record<PlanId, number> = {
  clarity: 1,
  momentum: 6,
};

/** Which plan unlocks a given platform */
export function requiredPlanForPlatform(platform: string): PlanId | null {
  const p = platform.toLowerCase();
  if (p === "linkedin") return "clarity";
  if (["facebook", "instagram"].includes(p)) return "momentum";
  return null;
}

export function canPublishOn(plan: PlanId, platform: string): boolean {
  return PUBLISH_PLATFORMS[plan]?.includes(platform.toLowerCase()) ?? false;
}

export function currentMonthKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

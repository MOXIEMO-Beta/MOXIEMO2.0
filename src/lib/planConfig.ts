export type PlanId = "clarity" | "momentum" | "founding_member" | "foundation" | "growth" | "scale" | "founding_annual";

export const PLAN_LABEL: Record<PlanId, string> = {
  clarity: "Clarity",
  momentum: "Momentum",
  founding_member: "Founding Member",
  foundation: "Foundation",
  growth: "Growth",
  scale: "Scale",
  founding_annual: "Founding Annual",
};

export const GENERATION_LIMIT: Record<PlanId, number> = {
  clarity: 2,
  momentum: 4,
  founding_member: 10,
  foundation: 25,
  growth: 50,
  scale: 75,
  founding_annual: 200,
};

export const PUBLISH_PLATFORMS: Record<PlanId, string[]> = {
  clarity: ["linkedin", "facebook", "instagram"],
  momentum: ["linkedin", "facebook", "instagram"],
  founding_member: ["linkedin", "facebook", "instagram"],
  foundation: ["linkedin", "facebook", "instagram"],
  growth: ["linkedin", "facebook", "instagram"],
  scale: ["linkedin", "facebook", "instagram"],
  founding_annual: ["linkedin", "facebook", "instagram"],
};

export const EMAIL_SEND_ENABLED: Record<PlanId, boolean> = {
  clarity: false,
  momentum: false,
  founding_member: false,
  foundation: false,
  growth: false,
  scale: false,
  founding_annual: false,
};

export const PLAN_BRANDS: Record<PlanId, number> = {
  clarity: 1,
  momentum: 2,
  founding_member: 1,
  foundation: 1,
  growth: 2,
  scale: 2,
  founding_annual: 2,
};

export const PLAN_SOCIAL_ACCOUNTS: Record<PlanId, number> = {
  clarity: 3,
  momentum: 6,
  founding_member: 3,
  foundation: 3,
  growth: 6,
  scale: 6,
  founding_annual: 6,
};

/** Which plan unlocks a given platform */
export function requiredPlanForPlatform(platform: string): PlanId | null {
  const p = platform.toLowerCase();
  if (["linkedin", "facebook", "instagram"].includes(p)) return "clarity";
  return null;
}

export function canPublishOn(plan: PlanId, platform: string): boolean {
  return PUBLISH_PLATFORMS[plan]?.includes(platform.toLowerCase()) ?? false;
}

export function currentMonthKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

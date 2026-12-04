import { describe, it, expect } from "vitest";
import {
  GENERATION_LIMIT,
  PUBLISH_PLATFORMS,
  EMAIL_SEND_ENABLED,
  PLAN_LABEL,
  requiredPlanForPlatform,
  canPublishOn,
  currentMonthKey,
  type PlanId,
} from "./planConfig";

// ─── GENERATION_LIMIT ───────────────────────────────────────────
describe("GENERATION_LIMIT", () => {
  it("clarity has a limit of 25", () => {
    expect(GENERATION_LIMIT.clarity).toBe(25);
  });

  it("momentum has a limit of 50", () => {
    expect(GENERATION_LIMIT.momentum).toBe(50);
  });
});

// ─── PUBLISH_PLATFORMS ──────────────────────────────────────────
describe("PUBLISH_PLATFORMS", () => {
  it("clarity has linkedin, facebook, and instagram", () => {
    expect(PUBLISH_PLATFORMS.clarity).toContain("linkedin");
    expect(PUBLISH_PLATFORMS.clarity).toContain("facebook");
    expect(PUBLISH_PLATFORMS.clarity).toContain("instagram");
    expect(PUBLISH_PLATFORMS.clarity).toHaveLength(3);
  });

  it("momentum has linkedin, facebook, and instagram", () => {
    expect(PUBLISH_PLATFORMS.momentum).toContain("linkedin");
    expect(PUBLISH_PLATFORMS.momentum).toContain("facebook");
    expect(PUBLISH_PLATFORMS.momentum).toContain("instagram");
    expect(PUBLISH_PLATFORMS.momentum).toHaveLength(3);
  });
});

// ─── EMAIL_SEND_ENABLED ─────────────────────────────────────────
describe("EMAIL_SEND_ENABLED", () => {
  it("clarity has email sending disabled", () => {
    expect(EMAIL_SEND_ENABLED.clarity).toBe(false);
  });

  it("momentum has email sending disabled", () => {
    expect(EMAIL_SEND_ENABLED.momentum).toBe(false);
  });
});

// ─── PLAN_LABEL ─────────────────────────────────────────────────
describe("PLAN_LABEL", () => {
  it("clarity label is 'Clarity'", () => {
    expect(PLAN_LABEL.clarity).toBe("Clarity");
  });

  it("momentum label is 'Momentum'", () => {
    expect(PLAN_LABEL.momentum).toBe("Momentum");
  });

  it("all plans have string labels", () => {
    const plans: PlanId[] = ["clarity", "momentum"];
    for (const plan of plans) {
      expect(typeof PLAN_LABEL[plan]).toBe("string");
      expect(PLAN_LABEL[plan].length).toBeGreaterThan(0);
    }
  });
});

// ─── requiredPlanForPlatform ─────────────────────────────────────
describe("requiredPlanForPlatform", () => {
  it("linkedin requires clarity", () => {
    expect(requiredPlanForPlatform("linkedin")).toBe("clarity");
  });

  it("facebook requires clarity", () => {
    expect(requiredPlanForPlatform("facebook")).toBe("clarity");
  });

  it("instagram requires clarity", () => {
    expect(requiredPlanForPlatform("instagram")).toBe("clarity");
  });

  it("unknown platform returns null", () => {
    expect(requiredPlanForPlatform("tiktok")).toBeNull();
    expect(requiredPlanForPlatform("youtube")).toBeNull();
    expect(requiredPlanForPlatform("")).toBeNull();
    expect(requiredPlanForPlatform("snapchat")).toBeNull();
  });

  it("is case-insensitive: 'LinkedIn' returns clarity", () => {
    expect(requiredPlanForPlatform("LinkedIn")).toBe("clarity");
  });

  it("is case-insensitive: 'FACEBOOK' returns clarity", () => {
    expect(requiredPlanForPlatform("FACEBOOK")).toBe("clarity");
  });
});

// ─── canPublishOn ────────────────────────────────────────────────
describe("canPublishOn", () => {
  it("clarity can publish on linkedin", () => {
    expect(canPublishOn("clarity", "linkedin")).toBe(true);
  });

  it("clarity can publish on facebook", () => {
    expect(canPublishOn("clarity", "facebook")).toBe(true);
  });

  it("clarity can publish on instagram", () => {
    expect(canPublishOn("clarity", "instagram")).toBe(true);
  });

  it("momentum can publish on linkedin, facebook, instagram", () => {
    expect(canPublishOn("momentum", "linkedin")).toBe(true);
    expect(canPublishOn("momentum", "facebook")).toBe(true);
    expect(canPublishOn("momentum", "instagram")).toBe(true);
  });

  it("unknown platform returns false for any plan", () => {
    expect(canPublishOn("momentum", "tiktok")).toBe(false);
    expect(canPublishOn("clarity", "youtube")).toBe(false);
    expect(canPublishOn("clarity", "snapchat")).toBe(false);
  });

  it("is case-insensitive: 'LINKEDIN' works for clarity", () => {
    expect(canPublishOn("clarity", "LINKEDIN")).toBe(true);
  });

  it("is case-insensitive: 'Facebook' works for clarity", () => {
    expect(canPublishOn("clarity", "Facebook")).toBe(true);
  });

  it("is case-insensitive: mixed case unknown still returns false", () => {
    expect(canPublishOn("momentum", "TikTok")).toBe(false);
  });
});

// ─── currentMonthKey ─────────────────────────────────────────────
describe("currentMonthKey", () => {
  it("returns a string in YYYY-MM format", () => {
    const key = currentMonthKey();
    expect(key).toMatch(/^\d{4}-\d{2}$/);
  });

  it("month is zero-padded for single-digit months", () => {
    const jan = new Date(2026, 0, 15);
    expect(currentMonthKey(jan)).toBe("2026-01");
  });

  it("month is zero-padded: February is '02'", () => {
    const feb = new Date(2026, 1, 1);
    expect(currentMonthKey(feb)).toBe("2026-02");
  });

  it("double-digit months are not padded incorrectly", () => {
    const nov = new Date(2026, 10, 8);
    expect(currentMonthKey(nov)).toBe("2026-11");
  });

  it("December returns '12'", () => {
    const dec = new Date(2026, 11, 1);
    expect(currentMonthKey(dec)).toBe("2026-12");
  });

  it("accepts a custom date and returns the correct key", () => {
    const custom = new Date(2024, 2, 20);
    expect(currentMonthKey(custom)).toBe("2024-03");
  });

  it("year component is always 4 digits", () => {
    const key = currentMonthKey(new Date(2026, 5, 1));
    const [year] = key.split("-");
    expect(year).toHaveLength(4);
  });
});

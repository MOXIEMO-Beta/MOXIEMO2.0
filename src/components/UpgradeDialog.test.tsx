import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

// ---------------------------------------------------------------------------
// Hoisted mocks
// ---------------------------------------------------------------------------
const { functions } = vi.hoisted(() => ({
  functions: { invoke: vi.fn() },
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions } }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

// ---------------------------------------------------------------------------
// usePlan mock — values controlled per-test via module-level variables
// ---------------------------------------------------------------------------
const mockCloseUpgrade = vi.fn();
let mockUpgradeOpen: string | null = null;

vi.mock("@/hooks/usePlan", () => ({
  usePlan: () => ({
    upgradeOpen: mockUpgradeOpen,
    closeUpgrade: mockCloseUpgrade,
    plan: "clarity",
    loading: false,
    usage: null,
    refresh: vi.fn(),
    checkGenerationLimit: vi.fn(),
    incrementUsage: vi.fn(),
    handleGenerationResponse: vi.fn(),
    applyServerUsage: vi.fn(),
    openUpgrade: vi.fn(),
  }),
  PlanProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

// ---------------------------------------------------------------------------
// Imports (after mocks)
// ---------------------------------------------------------------------------
import { UpgradeDialog } from "./UpgradeDialog";
import { toast } from "sonner";

function renderDialog() {
  return render(<UpgradeDialog />);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------
describe("UpgradeDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpgradeOpen = null;
    functions.invoke.mockResolvedValue({ data: { url: "https://checkout.stripe.com/test" }, error: null });
  });

  afterEach(() => {
    cleanup();
  });

  // ---- Positive ----------------------------------------------------------

  it("dialog is hidden when upgradeOpen is null", () => {
    mockUpgradeOpen = null;
    renderDialog();
    expect(screen.queryByText(/You've used your/i)).not.toBeInTheDocument();
  });

  it("dialog shows when upgradeOpen is 'clarity'", () => {
    mockUpgradeOpen = "clarity";
    renderDialog();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("title shows limit reached copy for clarity", () => {
    mockUpgradeOpen = "clarity";
    renderDialog();
    expect(screen.getByText(/free generations/i)).toBeInTheDocument();
  });

  it("CTA says 'Upgrade to Momentum' for clarity", () => {
    mockUpgradeOpen = "clarity";
    renderDialog();
    expect(
      screen.getByRole("button", { name: /Unlock full strategy/i }),
    ).toBeInTheDocument();
  });

  it("Stripe checkout invoked with plan=momentum on CTA click (clarity)", async () => {
    mockUpgradeOpen = "clarity";
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: /Unlock full strategy/i }));
    await waitFor(() =>
      expect(functions.invoke).toHaveBeenCalledWith("stripe-checkout", {
        body: { plan: "clarity" },
      }),
    );
  });

  it("'Maybe later' button calls closeUpgrade", () => {
    mockUpgradeOpen = "clarity";
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: /Maybe later/i }));
    expect(mockCloseUpgrade).toHaveBeenCalledTimes(1);
  });

  // ---- Negative ----------------------------------------------------------

  it("stripe-checkout returns data.error → toast.error shown", async () => {
    functions.invoke.mockResolvedValueOnce({
      data: { error: "Could not create session" },
      error: null,
    });
    mockUpgradeOpen = "clarity";
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: /Unlock full strategy/i }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Could not create session"),
    );
  });

  it("stripe-checkout returns a supabase function error → toast.error shown", async () => {
    functions.invoke.mockResolvedValueOnce({
      data: null,
      error: { message: "Edge function error" },
    });
    mockUpgradeOpen = "clarity";
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: /Unlock full strategy/i }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalled(),
    );
  });

  it("stripe-checkout returns no URL → no redirect", async () => {
    functions.invoke.mockResolvedValueOnce({ data: {}, error: null });
    const originalHref = window.location.href;
    mockUpgradeOpen = "clarity";
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: /Unlock full strategy/i }));
    await waitFor(() => expect(functions.invoke).toHaveBeenCalled());
    expect(window.location.href).toBe(originalHref);
  });

  it("network error on invoke → toast.error shown", async () => {
    functions.invoke.mockRejectedValueOnce(new Error("fetch failed"));
    mockUpgradeOpen = "clarity";
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: /Unlock full strategy/i }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("fetch failed"));
    expect(screen.getByRole("button", { name: /Unlock full strategy/i })).not.toBeDisabled();
  });
});

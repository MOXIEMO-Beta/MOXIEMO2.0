import { useState, useEffect } from "react";
import { Navigate, Outlet, useLocation, useSearchParams } from "react-router-dom";
import { Bell, X, AlertTriangle } from "lucide-react";
import { AppSidebar, APP_NAV_ITEMS } from "@/components/AppSidebar";
import { MoxieFloatButton } from "@/components/MoxieFloatButton";
import { useAuth } from "@/hooks/useAuth";
import { useAppProgress } from "@/hooks/useAppProgress";
import { usePlan } from "@/hooks/usePlan";
import { PageLoader } from "@/components/ui/PageLoader";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

function initialsFromUser(name?: string | null, email?: string | null): string {
  const src = (name && name.trim()) || (email && email.split("@")[0]) || "";
  if (!src) return "?";
  const parts = src.replace(/[._-]+/g, " ").trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? "").join("") || src[0].toUpperCase();
}

// Routes always accessible regardless of payment/funnel status.
const ALWAYS_ALLOWED = ["/app/settings", "/app/admin", "/app/discovery", "/app/upgrade"];

export default function AppLayout() {
  const { pathname } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, isAdmin, adminLoading } = useAuth();
  const { discoveryComplete, strategyExists, synthesizing, loading: progressLoading, verified: progressVerified } = useAppProgress();
  const { plan, subscriptionStatus, loading: planLoading, verified: planVerified, refresh } = usePlan();
  const [notifOpen, setNotifOpen] = useState(false);
  const [resending, setResending] = useState(false);

  // Global handler: Stripe success redirect returns with ?upgraded=1
  useEffect(() => {
    if (searchParams.get("upgraded") !== "1") return;
    setSearchParams((prev) => { prev.delete("upgraded"); return prev; }, { replace: true });
    refresh().then(() => toast.success("Plan upgraded! Welcome to Momentum."));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Peek at the just-paid flag without consuming it — usePlan clears it after
  // its fresh DB fetch completes. AppLayout just uses it to hold the gate open
  // while usePlan is still loading.
  const [justPaid] = useState(() => {
    try { return !!sessionStorage.getItem("moxie_just_paid"); } catch { return false; }
  });

  // Block until BOTH hooks have made a real DB round-trip, not just read cache.
  // verified = true only after the first fetch() completes. This prevents stale
  // localStorage cache from bouncing a paid user back to /strategy/preview when
  // they open the app days/weeks later or from a new device.
  if (progressLoading || planLoading || !progressVerified || !planVerified) return <PageLoader />;

  // Admin check: if still loading AND we don't yet know if admin, let them through
  // to allowed routes. Admin nav only appears once adminLoading resolves.
  const knownAdmin = !adminLoading && isAdmin;
  const onAllowedRoute = ALWAYS_ALLOWED.some((p) => pathname.startsWith(p));

  const isActivePaid =
    ["clarity", "momentum"].includes(plan) &&
    ["active"].includes(subscriptionStatus);

  // Funnel gate — only for non-admins on non-allowed routes.
  if (!knownAdmin && !onAllowedRoute && !justPaid) {
    if (!discoveryComplete) return <Navigate to="/discovery" replace />;
    if (!strategyExists && !synthesizing) return <Navigate to="/strategy/preview" replace />;
    if (!isActivePaid) return <Navigate to="/strategy/preview" replace />;
  }

  const current =
    [...APP_NAV_ITEMS].sort((a, b) => b.url.length - a.url.length).find((i) =>
      i.end ? pathname === i.url : pathname.startsWith(i.url),
    ) || APP_NAV_ITEMS[0];
  const Icon = current.icon;

  const fullName =
    (user?.user_metadata?.full_name as string | undefined) ||
    (user?.user_metadata?.name as string | undefined) ||
    null;
  const initials = initialsFromUser(fullName, user?.email ?? null);

  const emailUnconfirmed = user && !user.email_confirmed_at;

  async function resendConfirmation() {
    if (!user?.email || resending) return;
    setResending(true);
    try {
      const { error } = await supabase.auth.resend({ type: "signup", email: user.email });
      if (error) toast.error("Could not resend — try again shortly.");
      else toast.success("Confirmation email sent — check your inbox.");
    } finally {
      setResending(false);
    }
  }

  return (
    <div className="moxie-app-shell min-h-dvh w-full" style={{ background: "#F7F5F1" }}>
      <AppSidebar />
      <div className="flex flex-col min-h-dvh" style={{ marginLeft: "var(--sidebar-offset, 0px)" }}>
        <header
          className="flex items-center justify-between px-4 lg:px-6 sticky top-0 z-30"
          style={{ height: 52, background: "#FFFFFF", borderBottom: "1px solid #ECEAE5" }}
        >
          <div className="flex items-center gap-2.5" style={{ color: "#0E0F10", paddingLeft: "var(--hamburger-offset, 0px)" }}>
            <Icon className="h-4 w-4" />
            <span style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-0.3px", color: "#0E0F10" }}>
              {current.title}
            </span>
          </div>
          <div className="flex items-center gap-4">
            <div style={{ position: "relative" }}>
              <button
                aria-label="Notifications"
                className="rounded-full p-1.5 transition-colors hover:bg-[#F2F0EB]"
                style={{ color: "#6B6860" }}
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
              >
                <Bell className="h-[18px] w-[18px]" />
              </button>
              {notifOpen && (
                <>
                  {/* Click-outside overlay */}
                  <div
                    style={{ position: "fixed", inset: 0, zIndex: 99 }}
                    onClick={() => setNotifOpen(false)}
                  />
                  <div
                    style={{
                      position: "absolute", top: 40, right: 0,
                      width: "min(280px, calc(100vw - 24px))",
                      background: "#fff", border: "1px solid #ECEAE5",
                      borderRadius: 12, boxShadow: "0 8px 32px rgba(0,0,0,0.12)",
                      zIndex: 100, overflow: "hidden",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 16px", borderBottom: "1px solid #ECEAE5" }}>
                      <span style={{ fontSize: 13, fontWeight: 700, color: "#15171C" }}>Notifications</span>
                      <button onClick={() => setNotifOpen(false)} style={{ background: "none", border: "none", cursor: "pointer", color: "#6B6860", display: "flex", alignItems: "center" }}>
                        <X size={16} />
                      </button>
                    </div>
                    <div style={{ padding: "24px 16px", textAlign: "center" }}>
                      <Bell size={24} style={{ color: "#D8CEBD", margin: "0 auto 10px" }} />
                      <p style={{ fontSize: 13, color: "#6B6860", margin: 0 }}>No notifications yet.</p>
                      <p style={{ fontSize: 12, color: "#aaa", margin: "4px 0 0" }}>We'll alert you when your strategy is ready or posts need approval.</p>
                    </div>
                  </div>
                </>
              )}
            </div>
            <div
              className="flex items-center justify-center rounded-full"
              style={{ width: 32, height: 32, background: "#E85A46", color: "#FFFFFF", fontSize: 12, fontWeight: 600, letterSpacing: "0.02em" }}
              aria-label={fullName ?? user?.email ?? "Account"}
            >
              {initials}
            </div>
          </div>
        </header>
        {emailUnconfirmed && (
          <div className="flex flex-wrap items-center gap-2.5 px-4 sm:px-6 py-2.5" style={{ background: "#FFF3CD", borderBottom: "1px solid #FDDFA0" }}>
            <AlertTriangle size={15} style={{ color: "#92710A", flexShrink: 0 }} />
            <span style={{ fontSize: 13, color: "#6B5109", flex: 1 }}>
              Please confirm your email address. Without it, you will be locked out when your session expires.
            </span>
            <button
              onClick={resendConfirmation}
              disabled={resending}
              style={{ fontSize: 12, fontWeight: 700, color: "#92710A", background: "none", border: "1.5px solid #FDDFA0", borderRadius: 8, padding: "4px 12px", cursor: resending ? "not-allowed" : "pointer", flexShrink: 0, opacity: resending ? 0.6 : 1 }}
            >
              {resending ? "Sending…" : "Resend email"}
            </button>
          </div>
        )}
        <main className="flex-1">
          <Outlet />
        </main>
      </div>
      <MoxieFloatButton />
    </div>
  );
}

import { useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { Bell, X } from "lucide-react";
import { AppSidebar, APP_NAV_ITEMS } from "@/components/AppSidebar";
import { MoxieFloatButton } from "@/components/MoxieFloatButton";
import { useAuth } from "@/hooks/useAuth";
import { useAppProgress } from "@/hooks/useAppProgress";
import { usePlan } from "@/hooks/usePlan";
import { PageLoader } from "@/components/ui/PageLoader";

function initialsFromUser(name?: string | null, email?: string | null): string {
  const src = (name && name.trim()) || (email && email.split("@")[0]) || "";
  if (!src) return "?";
  const parts = src.replace(/[._-]+/g, " ").trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? "").join("") || src[0].toUpperCase();
}

// Routes that are always accessible regardless of funnel progress.
// Admin, settings, and the funnel pages themselves must never redirect to themselves.
const ALWAYS_ALLOWED = ["/app/settings", "/app/admin", "/app/discovery", "/app/strategy"];

export default function AppLayout() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const { discoveryComplete, strategyExists, loading: progressLoading } = useAppProgress();
  const { plan, loading: planLoading } = usePlan();
  const [notifOpen, setNotifOpen] = useState(false);

  // Wait until we know where in the funnel the user is.
  if (progressLoading || planLoading) return <PageLoader />;

  const isPaid = plan !== "founding_member";
  const onAllowedRoute = ALWAYS_ALLOWED.some((p) => pathname.startsWith(p));

  if (!onAllowedRoute) {
    // Funnel gate: redirect forward to the next incomplete step.
    // Once fully paid + strategy exists → user stays on whatever page they navigated to.
    if (!discoveryComplete) return <Navigate to="/app/discovery" replace />;
    if (!strategyExists) return <Navigate to="/app/strategy" replace />;
    if (!isPaid) return <Navigate to="/app/strategy" replace />;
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

  return (
    <div className="moxie-app-shell min-h-dvh w-full" style={{ background: "#F7F5F1" }}>
      <AppSidebar />
      <div className="flex flex-col min-h-dvh" style={{ marginLeft: "var(--sidebar-offset, 0px)" }}>
        <header
          className="flex items-center justify-between px-4 lg:px-6 sticky top-0 z-30"
          style={{
            height: 52,
            background: "#FFFFFF",
            borderBottom: "1px solid #ECEAE5",
          }}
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
                <div
                  style={{
                    position: "absolute",
                    top: 40,
                    right: 0,
                    width: 280,
                    background: "#fff",
                    border: "1px solid #ECEAE5",
                    borderRadius: 12,
                    boxShadow: "0 8px 32px rgba(0,0,0,0.12)",
                    zIndex: 100,
                    overflow: "hidden",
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
                    <p style={{ fontSize: 12, color: "#aaa", margin: "4px 0 0" }}>We will alert you when your strategy is ready or posts need approval.</p>
                  </div>
                </div>
              )}
            </div>
            <div
              className="flex items-center justify-center rounded-full"
              style={{
                width: 32,
                height: 32,
                background: "#E85A46",
                color: "#FFFFFF",
                fontSize: 12,
                fontWeight: 600,
                letterSpacing: "0.02em",
              }}
              aria-label={fullName ?? user?.email ?? "Account"}
            >
              {initials}
            </div>
          </div>
        </header>
        <main className="flex-1">
          <Outlet />
        </main>
      </div>
      <MoxieFloatButton />
    </div>
  );
}
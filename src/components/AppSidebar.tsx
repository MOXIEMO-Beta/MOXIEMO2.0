import {
  LayoutDashboard,
  Compass,
  FileText,
  CalendarDays,
  BarChart3,
  Settings,
  Sparkles,
  Share2,
  Target,
  ShieldCheck,
  Images,
  ShieldAlert,
  X,
  Menu,
  type LucideIcon,
} from "lucide-react";
import { NavLink, Link } from "react-router-dom";
import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { usePlan } from "@/hooks/usePlan";
import { useAppProgress } from "@/hooks/useAppProgress";
import { GENERATION_LIMIT, PLAN_LABEL } from "@/lib/planConfig";
const LOGO_HEADER = "/moxiemo-logo-header.png";
import { FeedbackButton } from "./FeedbackButton";

export type AppNavItem = {
  title: string;
  url: string;
  icon: LucideIcon;
  end?: boolean;
};

const workspace: AppNavItem[] = [
  { title: "Dashboard", url: "/app", icon: LayoutDashboard, end: true },
  { title: "Strategy", url: "/app/strategy", icon: Compass },
];
const execute: AppNavItem[] = [
  { title: "Content", url: "/app/content", icon: FileText },
  { title: "Campaign Planner", url: "/app/calendar", icon: CalendarDays },
  { title: "Social", url: "/app/social", icon: Share2 },
  { title: "Media Library", url: "/app/media", icon: Images },
  { title: "Brand Hub", url: "/app/brand-hub", icon: ShieldCheck },
];
const analyze: AppNavItem[] = [
  { title: "Analytics", url: "/app/analytics", icon: BarChart3 },
  { title: "Goals", url: "/app/goals", icon: Target },
];
const setup: AppNavItem[] = [
  { title: "Start Here", url: "/app/discovery", icon: Sparkles },
  { title: "Settings", url: "/app/settings", icon: Settings },
];

const GROUPS: { label: string; items: AppNavItem[] }[] = [
  { label: "Workspace", items: workspace },
  { label: "Execute", items: execute },
  { label: "Analyze", items: analyze },
  { label: "Setup", items: setup },
];

export const APP_NAV_ITEMS: AppNavItem[] = GROUPS.flatMap((g) => g.items);

const SIDEBAR_BG = "#F7F5F1";
const CORAL = "#FF6B5C";
const INK = "#15171C";

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
function resetLabel(resetDate?: string | null): string {
  const d = resetDate ? new Date(resetDate) : null;
  if (!d || isNaN(d.getTime())) {
    const fb = new Date();
    fb.setDate(fb.getDate() + 30);
    return `Resets ${fb.toLocaleString(undefined, { month: "long" })} ${ordinal(fb.getDate())}`;
  }
  return `Resets ${d.toLocaleString(undefined, { month: "long" })} ${ordinal(d.getDate())}`;
}

function PlanCard() {
  const { plan, usage, loading } = usePlan();
  if (loading) return null;
  const limit = GENERATION_LIMIT[plan];
  const used = usage?.generations_used ?? 0;
  const unlimited = limit === null;
  const remaining = unlimited ? null : Math.max(0, (limit ?? 0) - used);
  return (
    <div style={{ background: "rgba(0,0,0,0.08)", borderRadius: 8, padding: 12, color: INK }}>
      <div className="flex items-center justify-between" style={{ marginBottom: 6 }}>
        <span style={{ fontSize: 9.5, textTransform: "uppercase", letterSpacing: "0.1em", color: "rgba(0,0,0,0.5)", fontWeight: 600 }}>
          Plan
        </span>
        <span style={{ fontSize: 11, fontWeight: 600, color: CORAL }}>{PLAN_LABEL[plan]}</span>
      </div>
      <div style={{ fontSize: 12, color: "rgba(0,0,0,0.7)", lineHeight: 1.35 }}>
        {unlimited ? (
          <>Unlimited AI generations</>
        ) : (
          <>
            <span style={{ color: INK, fontWeight: 600 }}>{remaining}</span> AI generation{remaining === 1 ? "" : "s"} left this month
          </>
        )}
      </div>
      {!unlimited && (
        <div style={{ fontSize: 10.5, color: "rgba(0,0,0,0.5)", marginTop: 4 }}>
          {resetLabel(usage?.reset_date)}
        </div>
      )}
      {!unlimited && (
        <Link to="/pricing" style={{ marginTop: 8, display: "inline-block", fontSize: 11, fontWeight: 600, color: CORAL }}>
          Upgrade your plan →
        </Link>
      )}
    </div>
  );
}

function SidebarContent({ onClose }: { onClose?: () => void }) {
  const { isAdmin } = useAuth();
  const { discoveryComplete } = useAppProgress();

  // Hide Strategy until Discovery is complete — prevents spinner/timeout
  // on a page that cannot produce results without prior Discovery answers.
  const visibleGroups = GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => {
      if (item.url === "/app/strategy") return discoveryComplete;
      return true;
    }),
  }));

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      {/* Logo */}
      <div style={{ padding: "20px 16px 14px", borderBottom: "1px solid rgba(21,23,28,0.07)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <img src={LOGO_HEADER} alt="MOXIEMO" style={{ width: "80%", height: "auto", display: "block" }} draggable={false} />
        {onClose && (
          <button onClick={onClose} aria-label="Close menu" style={{ background: "transparent", border: "none", cursor: "pointer", color: INK, padding: 4, display: "flex", alignItems: "center" }}>
            <X size={20} />
          </button>
        )}
      </div>

      {/* Nav */}
      <nav style={{ flex: 1, overflowY: "auto", padding: "8px 10px 12px" }}>
        {visibleGroups.map((group) => (
          <div key={group.label} style={{ marginTop: 14 }}>
            <div style={{ fontSize: 9.5, textTransform: "uppercase", letterSpacing: "0.1em", color: "rgba(0,0,0,0.38)", fontWeight: 700, padding: "0 10px 6px" }}>
              {group.label}
            </div>
            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.title}>
                    <NavLink
                      to={item.url}
                      end={item.end}
                      onClick={onClose}
                      className="moxie-app-nav-item"
                      style={({ isActive }) => ({
                        display: "flex", alignItems: "center", gap: 10,
                        height: 44, padding: "0 10px", margin: "2px 0", borderRadius: 6,
                        borderLeft: isActive ? `2px solid ${CORAL}` : "2px solid transparent",
                        fontSize: 13, fontWeight: isActive ? 600 : 400,
                        color: isActive ? INK : "rgba(21,23,28,0.52)",
                        background: isActive ? "rgba(255,107,92,0.09)" : "transparent",
                        textDecoration: "none", transition: "background 120ms ease, color 120ms ease",
                      })}
                    >
                      <Icon className="h-[16px] w-[16px]" />
                      <span>{item.title}</span>
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {isAdmin && (
        <div style={{ padding: "0 10px 8px" }}>
          <NavLink
            to="/app/admin"
            onClick={onClose}
            className="moxie-app-nav-item"
            style={({ isActive }) => ({
              display: "flex", alignItems: "center", gap: 10, height: 44,
              padding: "0 10px", borderRadius: 6,
              borderLeft: isActive ? `2px solid ${CORAL}` : "2px solid transparent",
              fontSize: 13, fontWeight: isActive ? 600 : 400,
              color: isActive ? "#1A2010" : "rgba(0,0,0,0.52)",
              background: isActive ? "rgba(255,255,255,0.38)" : "transparent",
              textDecoration: "none",
            })}
          >
            <ShieldAlert className="h-[16px] w-[16px]" />
            <span>Admin</span>
          </NavLink>
        </div>
      )}

      <div style={{ padding: "0 14px 10px" }}><PlanCard /></div>

      <div style={{ padding: "10px 14px 16px", borderTop: "1px solid rgba(0,0,0,0.08)", display: "flex", flexDirection: "column", gap: 6 }}>
        <div className="moxie-app-feedback-slot"><FeedbackButton /></div>
        <button
          type="button"
          onClick={() => supabase.auth.signOut()}
          style={{ background: "transparent", border: "none", padding: "6px 4px", textAlign: "left", fontSize: 12, color: "rgba(0,0,0,0.45)", cursor: "pointer" }}
        >
          Sign out
        </button>
      </div>
    </div>
  );
}

// Sidebar is visible (desktop mode) when viewport width >= SIDEBAR_BREAKPOINT.
const SIDEBAR_BREAKPOINT = 900;

function useIsDesktop() {
  const [desktop, setDesktop] = useState(() => window.innerWidth >= SIDEBAR_BREAKPOINT);
  useEffect(() => {
    const mq = window.matchMedia(`(min-width: ${SIDEBAR_BREAKPOINT}px)`);
    const handler = (e: MediaQueryListEvent) => setDesktop(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);
  return desktop;
}

export function AppSidebar() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const isDesktop = useIsDesktop();

  // Close mobile menu when switching to desktop
  useEffect(() => { if (isDesktop) setMobileOpen(false); }, [isDesktop]);

  // Sync CSS vars so AppLayout can offset content without Tailwind breakpoints
  useEffect(() => {
    document.documentElement.style.setProperty("--sidebar-offset", isDesktop ? "220px" : "0px");
    document.documentElement.style.setProperty("--hamburger-offset", isDesktop ? "0px" : "44px");
    document.documentElement.style.setProperty("--sidebar-side", isDesktop ? "left" : "unset");
  }, [isDesktop]);

  // Lock body scroll when mobile menu open
  useEffect(() => {
    document.body.style.overflow = mobileOpen ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [mobileOpen]);

  return (
    <>
      {/* Desktop sidebar — fixed LEFT */}
      {isDesktop && (
        <aside style={{ position: "fixed", top: 0, left: 0, bottom: 0, width: 220, background: SIDEBAR_BG, boxShadow: "2px 0 8px rgba(0,0,0,0.06)", display: "flex", flexDirection: "column", zIndex: 40 }}>
          <SidebarContent />
        </aside>
      )}

      {/* Mobile hamburger — top left */}
      {!isDesktop && (
        <button
          onClick={() => setMobileOpen(true)}
          aria-label="Open menu"
          style={{ position: "fixed", top: 10, left: 12, zIndex: 50, background: SIDEBAR_BG, border: "1px solid rgba(0,0,0,0.1)", borderRadius: 8, padding: "6px 8px", cursor: "pointer", display: "flex", alignItems: "center" }}
        >
          <Menu size={20} color={INK} />
        </button>
      )}

      {/* Mobile overlay */}
      {!isDesktop && mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)", zIndex: 45 }}
        />
      )}

      {/* Mobile slide-in sidebar — from the LEFT */}
      {!isDesktop && (
        <aside
          style={{
            position: "fixed", top: 0, left: 0, bottom: 0, width: 260,
            background: SIDEBAR_BG, boxShadow: "4px 0 20px rgba(0,0,0,0.15)",
            display: "flex", flexDirection: "column", zIndex: 50,
            transform: mobileOpen ? "translateX(0)" : "translateX(-100%)",
            transition: "transform 250ms ease",
          }}
        >
          <SidebarContent onClose={() => setMobileOpen(false)} />
        </aside>
      )}
    </>
  );
}

if (typeof document !== "undefined" && !document.getElementById("moxie-app-nav-hover")) {
  const s = document.createElement("style");
  s.id = "moxie-app-nav-hover";
  s.textContent = `
    .moxie-app-nav-item:hover { background: rgba(255,255,255,0.38) !important; color: #1A2010 !important; }
    .moxie-app-feedback-slot button { background: transparent !important; border: none !important; box-shadow: none !important; padding: 6px 4px !important; height: auto !important; width: auto !important; justify-content: flex-start !important; font-size: 12px !important; color: rgba(0,0,0,0.45) !important; font-weight: 400 !important; }
    .moxie-app-feedback-slot button:hover { color: #1A2010 !important; }
    .moxie-app-feedback-slot button svg { display: none !important; }
    .moxie-app-feedback-slot button span { font-size: 12px !important; }
  `;
  document.head.appendChild(s);
}

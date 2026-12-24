import {
  LayoutDashboard,
  Compass,
  FileText,
  CalendarDays,
  BarChart3,
  History,
  Mail,
  Settings,
  Sparkles,
  Share2,
  Target,
  ShieldCheck,
  Images,
  ShieldAlert,
  X,
  Menu,
  ChevronDown,
  Plus,
  type LucideIcon,
} from "lucide-react";
import { NavLink, Link } from "react-router-dom";
import { useState, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { usePlan } from "@/hooks/usePlan";
import { useBrand } from "@/hooks/useBrand";
import { GENERATION_LIMIT, PLAN_BRANDS, PLAN_LABEL } from "@/lib/planConfig";
import { toast } from "sonner";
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
  { title: "Email", url: "/app/email", icon: Mail },
  { title: "Media Library", url: "/app/media", icon: Images },
  { title: "Brand Hub", url: "/app/brand-hub", icon: ShieldCheck },
];
const analyze: AppNavItem[] = [
  { title: "Analytics", url: "/app/analytics", icon: BarChart3 },
  { title: "Monthly Retro", url: "/app/retro", icon: History },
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

function BrandSwitcher() {
  const { user } = useAuth();
  const { plan, openUpgrade } = usePlan();
  const { brandId, allBrands, switchBrand, refreshBrands } = useBrand();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [saving, setSaving] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  if (plan !== "momentum" && allBrands.length <= 1) return null;

  const activeBrand = allBrands.find((b) => b.id === brandId) ?? allBrands[0];
  const planLimit = PLAN_BRANDS[plan] ?? 1;
  const canAddBrand = allBrands.length < planLimit;

  async function createBrand() {
    if (!newName.trim()) return;
    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke("ensure-brand", { body: { name: newName.trim() } });
      if (error || (data as any)?.error) {
        const msg = (data as any)?.message ?? "Could not create brand";
        if ((data as any)?.error === "plan_limit") {
          toast.error(msg);
          openUpgrade("momentum");
        } else {
          toast.error(msg);
        }
        return;
      }
      // Set new brand as active AND bust the brand-list cache before refreshBrands().
      // Without busting the cache, a page refresh re-initialises useState from the
      // stale 1-brand localStorage entry and the new brand never appears until the
      // async resolve() completes — which is after the initial render flash.
      const newBrandId: string | null = (data as any)?.brandId ?? null;
      if (user?.id) {
        try {
          // Bust list cache so resolve() fetches fresh from DB.
          localStorage.removeItem(`moxie_brand_${user.id}`);
          if (newBrandId) {
            localStorage.setItem(`moxie_active_brand_${user.id}`, newBrandId);
          }
        } catch { /* ignore */ }
      }
      // Refresh brand list from DB, then immediately switch to the new brand.
      await refreshBrands();
      if (newBrandId) switchBrand(newBrandId);
      setCreating(false);
      setNewName("");
      setOpen(false);
      toast.success(`"${newName.trim()}" brand created — switched`);
    } catch {
      toast.error("Could not create brand");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div ref={ref} style={{ padding: "8px 10px 4px", position: "relative" }}>
      {/* Active brand button */}
      <button
        onClick={() => { setOpen((v) => !v); setCreating(false); }}
        style={{
          width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between",
          background: "rgba(0,0,0,0.06)", border: "none", borderRadius: 8,
          padding: "7px 10px", cursor: "pointer", gap: 6,
        }}
      >
        <span style={{ fontSize: 12, fontWeight: 600, color: INK, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {activeBrand?.name ?? "My Brand"}
        </span>
        <ChevronDown size={13} color="rgba(21,23,28,0.45)" style={{ flexShrink: 0, transform: open ? "rotate(180deg)" : "none", transition: "transform 180ms" }} />
      </button>

      {/* Dropdown */}
      {open && (
        <div style={{
          position: "absolute", left: 10, right: 10, top: "calc(100% - 2px)", zIndex: 60,
          background: "#fff", borderRadius: 10, boxShadow: "0 4px 20px rgba(0,0,0,0.12)",
          border: "1px solid rgba(0,0,0,0.08)", overflow: "hidden",
        }}>
          {allBrands.map((b) => (
            <button
              key={b.id}
              onClick={() => { switchBrand(b.id); setOpen(false); }}
              style={{
                width: "100%", textAlign: "left", padding: "9px 12px", border: "none",
                background: b.id === brandId ? "rgba(232,90,70,0.07)" : "transparent",
                fontSize: 12, fontWeight: b.id === brandId ? 600 : 400,
                color: b.id === brandId ? CORAL : INK, cursor: "pointer",
                borderBottom: "1px solid rgba(0,0,0,0.05)",
              }}
            >
              {b.name}
            </button>
          ))}

          {/* Add brand — Momentum only */}
          {canAddBrand && !creating && (
            <button
              onClick={() => setCreating(true)}
              style={{
                width: "100%", textAlign: "left", padding: "9px 12px", border: "none",
                background: "transparent", fontSize: 12, color: CORAL, cursor: "pointer",
                display: "flex", alignItems: "center", gap: 6, fontWeight: 600,
              }}
            >
              <Plus size={12} /> Add brand
            </button>
          )}

          {!canAddBrand && plan !== "momentum" && (
            <button
              onClick={() => { setOpen(false); openUpgrade("momentum"); }}
              style={{
                width: "100%", textAlign: "left", padding: "9px 12px", border: "none",
                background: "transparent", fontSize: 11, color: "rgba(0,0,0,0.4)", cursor: "pointer",
              }}
            >
              Upgrade to Momentum for 2 brands →
            </button>
          )}

          {creating && (
            <div style={{ padding: "10px 12px", borderTop: "1px solid rgba(0,0,0,0.06)" }}>
              <input
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") createBrand(); if (e.key === "Escape") setCreating(false); }}
                placeholder="Brand name"
                style={{
                  width: "100%", border: "1px solid rgba(0,0,0,0.15)", borderRadius: 6,
                  padding: "5px 8px", fontSize: 12, outline: "none", marginBottom: 6,
                }}
              />
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  onClick={createBrand}
                  disabled={!newName.trim() || saving}
                  style={{
                    flex: 1, background: CORAL, color: "#fff", border: "none", borderRadius: 6,
                    padding: "5px 0", fontSize: 11, fontWeight: 600, cursor: "pointer",
                    opacity: !newName.trim() || saving ? 0.5 : 1,
                  }}
                >
                  {saving ? "Creating…" : "Create"}
                </button>
                <button
                  onClick={() => { setCreating(false); setNewName(""); }}
                  style={{ background: "transparent", border: "1px solid rgba(0,0,0,0.12)", borderRadius: 6, padding: "5px 10px", fontSize: 11, cursor: "pointer", color: "rgba(0,0,0,0.5)" }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PlanCard() {
  const { plan, usage, loading, openUpgrade } = usePlan();
  const { isAdmin } = useAuth();
  if (loading || isAdmin) return null;
  const limit = GENERATION_LIMIT[plan] ?? 25;
  const used = usage?.generations_used ?? 0;
  const remaining = Math.max(0, limit - used);
  const isMaxPlan = plan === "momentum";
  return (
    <div style={{ background: "rgba(0,0,0,0.08)", borderRadius: 8, padding: 12, color: INK }}>
      <div className="flex items-center justify-between" style={{ marginBottom: 6 }}>
        <span style={{ fontSize: 9.5, textTransform: "uppercase", letterSpacing: "0.1em", color: "rgba(0,0,0,0.5)", fontWeight: 600 }}>
          Plan
        </span>
        <span style={{ fontSize: 11, fontWeight: 600, color: CORAL }}>{PLAN_LABEL[plan] ?? plan}</span>
      </div>
      <div style={{ fontSize: 12, color: "rgba(0,0,0,0.7)", lineHeight: 1.35 }}>
        <span style={{ color: INK, fontWeight: 600 }}>{remaining}</span> generation{remaining === 1 ? "" : "s"} left this month
      </div>
      <div style={{ fontSize: 10.5, color: "rgba(0,0,0,0.5)", marginTop: 4 }}>
        {resetLabel(usage?.reset_date)}
      </div>
      {!isMaxPlan && (
        <button
          onClick={() => openUpgrade("momentum")}
          style={{ marginTop: 8, display: "inline-block", fontSize: 11, fontWeight: 600, color: CORAL, background: "none", border: "none", padding: 0, cursor: "pointer" }}
        >
          Upgrade plan →
        </button>
      )}
    </div>
  );
}

function SidebarContent({ onClose }: { onClose?: () => void }) {
  const { isAdmin } = useAuth();

  // All users reaching AppLayout are paid — show the full nav.
  const visibleGroups = GROUPS;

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

      {/* Brand switcher — only visible to Momentum users or users with 2+ brands */}
      <BrandSwitcher />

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
                      className={({ isActive }) => `moxie-app-nav-item${isActive ? " moxie-app-nav-active" : ""}`}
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
            className={({ isActive }) => `moxie-app-nav-item${isActive ? " moxie-app-nav-active" : ""}`}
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
    .moxie-app-nav-item {
      display: flex; align-items: center; gap: 10px;
      height: 44px; padding: 0 10px; margin: 2px 0; border-radius: 6px;
      border-left: 2px solid transparent;
      font-size: 13px; font-weight: 400;
      color: rgba(21,23,28,0.52);
      background: transparent;
      text-decoration: none;
      transition: background 220ms ease, color 220ms ease, border-color 220ms ease, font-weight 220ms ease;
    }
    .moxie-app-nav-item:hover {
      background: rgba(255,255,255,0.38);
      color: #15171C;
    }
    .moxie-app-nav-active {
      border-left-color: #E85A46 !important;
      font-weight: 600 !important;
      color: #15171C !important;
      background: rgba(232,90,70,0.09) !important;
    }
    .moxie-app-feedback-slot button { background: transparent !important; border: none !important; box-shadow: none !important; padding: 6px 4px !important; height: auto !important; width: auto !important; justify-content: flex-start !important; font-size: 12px !important; color: rgba(0,0,0,0.45) !important; font-weight: 400 !important; }
    .moxie-app-feedback-slot button:hover { color: #1A2010 !important; }
    .moxie-app-feedback-slot button svg { display: none !important; }
    .moxie-app-feedback-slot button span { font-size: 12px !important; }
  `;
  document.head.appendChild(s);
}

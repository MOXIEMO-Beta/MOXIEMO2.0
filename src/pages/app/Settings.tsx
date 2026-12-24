import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { usePlan } from "@/hooks/usePlan";
import { useBrand } from "@/hooks/useBrand";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { PLAN_LABEL, PLAN_SOCIAL_ACCOUNTS } from "@/lib/planConfig";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { Loader2 } from "lucide-react";

type Profile = {
  full_name: string | null;
  business_name: string | null;
  business_type: string | null;
  location: string | null;
  website_url: string | null;
};

type Connection = {
  id: string;
  platform: string;
  profile_name: string | null;
  connection_type: string | null;
  organization_id: string | null;
  organization_name: string | null;
  expires_at: string | null;
};

type ZernioPlatform = "instagram" | "facebook" | "x";

function ChannelRow({
  emoji,
  name,
  connected,
  profileName,
  onConnect,
  onDisconnect,
  connecting,
  note,
}: {
  emoji: string;
  name: string;
  connected: boolean;
  profileName?: string | null;
  onConnect: () => void;
  onDisconnect: () => void;
  connecting: boolean;
  note?: string;
}) {
  return (
    <div className="flex items-center justify-between py-3.5 border-b border-border last:border-0">
      <div className="flex items-center gap-3">
        <span className="text-xl">{emoji}</span>
        <div>
          <div className="font-semibold text-sm text-foreground">{name}</div>
          {connected && profileName && (
            <div className="text-xs text-muted-foreground">{profileName}</div>
          )}
          {!connected && note && (
            <div className="text-xs text-muted-foreground">{note}</div>
          )}
        </div>
      </div>
      <div className="flex items-center gap-2.5">
        {connected ? (
          <>
            <span className="text-xs font-bold text-brand-sage">Connected ✓</span>
            <Button
              variant="outline"
              size="sm"
              onClick={onDisconnect}
              disabled={connecting}
            >
              Disconnect
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            onClick={onConnect}
            disabled={connecting}
            className="bg-accent text-white hover:bg-accent/90"
          >
            {connecting ? <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />Connecting…</> : `Connect ${name}`}
          </Button>
        )}
      </div>
    </div>
  );
}

export default function Settings() {
  const { user } = useAuth();
  const { plan, subscriptionStatus, openUpgrade } = usePlan();
  const { brandId } = useBrand();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [connections, setConnections] = useState<Connection[]>([]);
  const [name, setName] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [connecting, setConnecting] = useState<string | null>(null);
  const [disconnecting, setDisconnecting] = useState<string | null>(null);
  const [smsPhone, setSmsPhone] = useState("");
  const [smsAgreed, setSmsAgreed] = useState(false);
  const [smsSubmitting, setSmsSubmitting] = useState(false);
  const [smsEnrolled, setSmsEnrolled] = useState(false);
  const [portalLoading, setPortalLoading] = useState(false);

  useEffect(() => {
    if (!user) return;
    const signal = { cancelled: false };
    Promise.all([
      supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
      supabase.from("social_connections").select("id,platform,profile_name,connection_type,organization_id,organization_name,expires_at").eq("user_id", user.id),
      supabase.from("sms_consent").select("id,phone,consented").eq("user_id", user.id).maybeSingle(),
    ]).then(([profileRes, connRes, smsRes]) => {
      if (signal.cancelled) return;
      if (profileRes.data) {
        setName(profileRes.data.full_name ?? "");
        setBusinessName(profileRes.data.business_name ?? "");
      }
      setConnections((connRes.data ?? []) as Connection[]);
      if ((smsRes.data as { consented?: boolean } | null)?.consented) setSmsEnrolled(true);
    }).catch((err) => {
      if (!signal.cancelled) console.error("Settings load failed:", err);
    });
    return () => { signal.cancelled = true; };
  }, [user?.id]);

  const openPortal = async () => {
    setPortalLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("stripe-portal", {
        body: { return_url: window.location.href },
      });
      if (error || (data as { error?: string })?.error) {
        toast.error((data as { error?: string })?.error ?? "Could not open billing portal");
        return;
      }
      if ((data as { url?: string })?.url) window.location.href = (data as { url: string }).url;
    } finally {
      setPortalLoading(false);
    }
  };

  const submitSms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!smsAgreed) { toast.error("Tick the consent box to continue."); return; }
    const digits = smsPhone.replace(/\D/g, "");
    if (digits.length !== 10) { toast.error("Enter a valid 10-digit US number."); return; }
    setSmsSubmitting(true);
    try {
      const { error } = await supabase.from("sms_consent").insert({
        user_id: user!.id, phone: `+1${digits}`, consented: true,
        source: "settings", consented_at: new Date().toISOString(),
      } as { user_id: string; phone: string; consented: boolean; source: string; consented_at: string });
      if (error) throw error;
      setSmsEnrolled(true);
      toast.success("You're enrolled in MOXIE texts.");
    } catch {
      toast.error("Could not save SMS consent. Try again.");
    } finally {
      setSmsSubmitting(false);
    }
  };

  const formatPhone = (v: string) => {
    const d = v.replace(/\D/g, "").slice(0, 10);
    if (d.length <= 3) return d;
    if (d.length <= 6) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
    return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  };

  const saveField = async (field: "full_name" | "business_name", value: string) => {
    if (!user) return;
    const { error } = await supabase.from("profiles").update({ [field]: value } as { full_name?: string; business_name?: string }).eq("id", user.id);
    if (error) { toast.error("Save failed. Please try again."); return; }
    toast.success("Saved");
  };

  const reloadConnections = async () => {
    if (!user) return;
    const { data, error } = await supabase
      .from("social_connections")
      .select("id,platform,profile_name,connection_type,organization_id,organization_name,expires_at")
      .eq("user_id", user.id);
    if (error) { console.error("Reload connections failed:", error); return; }
    setConnections((data ?? []) as Connection[]);
  };

  // Handle OAuth redirect params: ?connected=linkedin|instagram|facebook|x, ?pages_connected, ?pages_error
  useEffect(() => {
    const connected = searchParams.get("connected");
    const pagesConnected = searchParams.get("pages_connected");
    const pagesError = searchParams.get("pages_error");
    const error = searchParams.get("error");

    const ZERNIO_PLATFORMS = new Set(["instagram", "facebook", "x", "twitter"]);

    if (connected === "linkedin" || pagesConnected) {
      setSearchParams({}, { replace: true });
      reloadConnections();
      toast.success("LinkedIn connected successfully.");
    } else if (connected && ZERNIO_PLATFORMS.has(connected)) {
      // Zernio OAuth callback — sync first, then show result based on what was actually saved
      setSearchParams({}, { replace: true });
      const label = connected === "x" || connected === "twitter" ? "X (Twitter)" : connected.charAt(0).toUpperCase() + connected.slice(1);
      supabase.functions.invoke("zernio-connect", { body: { action: "sync", brand_id: brandId } })
        .then(({ data }) => {
          reloadConnections();
          // Only show success if at least one account was synced for this platform
          const synced: Array<{ platform: string }> = data?.accounts ?? [];
          const thisOne = synced.find((a) => a.platform === connected || (connected === "x" && a.platform === "twitter"));
          if (thisOne) {
            toast.success(`${label} connected successfully.`);
          } else if ((data?.count ?? 0) === 0) {
            toast.error(`${label} was not connected. Please try again.`);
          } else {
            toast.success(`${label} connected successfully.`);
          }
        })
        .catch(() => {
          reloadConnections();
          toast.error(`${label} connection could not be confirmed. Please check your connections.`);
        });
    } else if (pagesError) {
      setSearchParams({}, { replace: true });
      const pagesDetail = searchParams.get("pages_detail") ?? "";
      const msg: Record<string, string> = {
        not_configured: "LinkedIn Pages is not configured. Contact support.",
        token_exchange_failed: "LinkedIn authentication failed. Please try again.",
        acl_lookup_failed: "Could not read your LinkedIn pages. Please try again.",
        acl_forbidden: "LinkedIn did not grant page access. Make sure you approved all permissions and are a Page Admin.",
        no_pages_found: "No LinkedIn Pages found. Make sure you're an admin of a page.",
        save_failed: "Could not save LinkedIn connection. Please try again.",
        callback_failed: `LinkedIn connection failed${pagesDetail ? `: ${pagesDetail}` : ""}. Please try again.`,
      };
      toast.error(msg[pagesError] ?? "LinkedIn connection failed. Please try again.");
    } else if (error) {
      setSearchParams({}, { replace: true });
      toast.error("LinkedIn connection failed. Please try again.");
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Direct LinkedIn OAuth — bypasses Zernio entirely
  const connectLinkedIn = async () => {
    if (!user) return;
    const limit = PLAN_SOCIAL_ACCOUNTS[plan];
    const alreadyConnected = connections.length;
    if (alreadyConnected >= limit) {
      toast.error(`${PLAN_LABEL[plan]} allows up to ${limit} social account${limit === 1 ? "" : "s"}. Upgrade to Momentum to connect more.`);
      return;
    }
    setConnecting("linkedin");
    try {
      const redirectUri = `${window.location.origin}/auth/linkedin/callback`;
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token ?? SUPABASE_ANON_KEY;
      const res = await fetch(`${SUPABASE_URL}/functions/v1/social-oauth-start`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
          apikey: SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({ platform: "linkedin", user_id: user.id, redirect_uri: redirectUri, brand_id: brandId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.url) throw new Error(data?.error ?? "Could not start LinkedIn connection");
      window.location.href = data.url;
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Could not start LinkedIn connection");
      setConnecting(null);
    }
  };

  const disconnectLinkedIn = async () => {
    setDisconnecting("linkedin");
    try {
      const { error } = await supabase
        .from("social_connections")
        .delete()
        .eq("user_id", user!.id)
        .eq("platform", "linkedin");
      if (error) throw error;
      await reloadConnections();
      toast.success("LinkedIn disconnected.");
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Could not disconnect LinkedIn");
    } finally {
      setDisconnecting(null);
    }
  };

  // Zernio for Instagram / Facebook / X
  const connectViaZernio = async (platform: ZernioPlatform) => {
    if (!user) return;
    // Instagram and Facebook require Momentum plan
    if ((platform === "instagram" || platform === "facebook") && plan !== "momentum") {
      toast.error("Instagram and Facebook publishing require the Momentum plan. Upgrade to connect.");
      openUpgrade("momentum");
      return;
    }
    const limit = PLAN_SOCIAL_ACCOUNTS[plan];
    const alreadyConnected = connections.length;
    if (alreadyConnected >= limit) {
      toast.error(`${PLAN_LABEL[plan]} allows up to ${limit} social account${limit === 1 ? "" : "s"}. Upgrade to Momentum to connect more.`);
      return;
    }
    setConnecting(platform);
    try {
      const { data, error } = await supabase.functions.invoke("zernio-connect", {
        body: { action: "auth_url", platform, brand_id: brandId },
      });
      const dataErr = (data as { error?: string } | null)?.error;
      if (dataErr) throw new Error(dataErr);
      if (error) throw new Error(`Could not start ${platform} connection. Please try again.`);
      if (!(data as { url?: string })?.url) throw new Error("Could not start connection. Please try again.");
      window.location.href = (data as { url: string }).url;
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : `Could not start ${platform} connection`);
      setConnecting(null);
    }
  };

  const disconnectViaZernio = async (platform: ZernioPlatform) => {
    setDisconnecting(platform);
    try {
      const { data, error } = await supabase.functions.invoke("zernio-connect", {
        body: { action: "disconnect", platform, brand_id: brandId },
      });
      if (error) throw error;
      if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error);
      await reloadConnections();
      toast.success("Disconnected");
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Could not disconnect");
    } finally {
      setDisconnecting(null);
    }
  };

  // LinkedIn Company Page — uses MOXIEMO Pages app (separate OAuth app)
  const connectLinkedInPages = async () => {
    if (!user) return;
    setConnecting("linkedin-pages");
    try {
      const redirectUri = `${SUPABASE_URL}/functions/v1/social-oauth-pages-callback`;
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token ?? SUPABASE_ANON_KEY;
      const res = await fetch(`${SUPABASE_URL}/functions/v1/social-oauth-pages-start`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
          apikey: SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({ user_id: user.id, redirect_uri: redirectUri, intent: "company", brand_id: brandId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.url) throw new Error(data?.error ?? "Could not start LinkedIn Pages connection");
      window.location.href = data.url;
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Could not start LinkedIn Pages connection");
      setConnecting(null);
    }
  };

  const disconnectLinkedInPages = async () => {
    setDisconnecting("linkedin-pages");
    try {
      const { error } = await supabase
        .from("social_connections")
        .delete()
        .eq("user_id", user!.id)
        .eq("platform", "linkedin")
        .eq("connection_type", "company");
      if (error) throw error;
      await reloadConnections();
      toast.success("LinkedIn Company Page disconnected.");
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Could not disconnect LinkedIn Company Page");
    } finally {
      setDisconnecting(null);
    }
  };

  const linkedInConn = connections.find((c) => c.platform === "linkedin" && c.connection_type !== "company");
  const linkedInPageConn = connections.find((c) => c.platform === "linkedin" && c.connection_type === "company");
  const instagramConn = connections.find((c) => c.platform === "instagram");
  const facebookConn = connections.find((c) => c.platform === "facebook");
  const xConn = connections.find((c) => c.platform === "x" || c.platform === "twitter");

  return (
    <div className="min-h-dvh bg-brand-paper px-4 sm:px-6 lg:px-10 py-8">
      <div className="max-w-[680px] mx-auto">
        <h1 className="font-display text-[28px] font-bold text-foreground mb-1">Settings</h1>
        <p className="text-sm text-muted-foreground mb-8">Manage your account and connected channels.</p>

        {/* Account */}
        <div className="bg-card border border-border rounded-2xl p-6 mb-4">
          <SectionLabel className="mb-3.5">Account</SectionLabel>

          <div className="mb-5">
            <Label htmlFor="settings-name">Full name</Label>
            <Input
              id="settings-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => saveField("full_name", name)}
              placeholder="Your name"
              className="mt-1.5 h-11"
            />
          </div>

          <div className="mb-5">
            <Label htmlFor="settings-business">Business name</Label>
            <Input
              id="settings-business"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              onBlur={() => saveField("business_name", businessName)}
              placeholder="Your business"
              className="mt-1.5 h-11"
            />
          </div>

          <div className="mb-5">
            <Label htmlFor="settings-email">Email</Label>
            <Input
              id="settings-email"
              value={user?.email ?? ""}
              readOnly
              className="mt-1.5 h-11 bg-muted text-muted-foreground cursor-default"
            />
          </div>

          <div>
            <Label>Plan</Label>
            <div className="mt-2 p-4 rounded-xl border border-border bg-muted/40">
              <div className="flex items-center justify-between mb-1">
                <span className="text-sm font-bold text-foreground">{PLAN_LABEL[plan]}</span>
                {(() => {
                  const statusMap: Record<string, { label: string; cls: string }> = {
                    active:   { label: "Active",   cls: "text-brand-sage bg-brand-sage/10" },
                    trialing: { label: "Trialing", cls: "text-blue-700 bg-blue-500/10" },
                    past_due: { label: "Past due", cls: "text-amber-700 bg-amber-500/10" },
                    canceled: { label: "Canceled", cls: "text-red-700 bg-red-500/10" },
                    cancelled:{ label: "Canceled", cls: "text-red-700 bg-red-500/10" },
                    inactive: { label: "Inactive", cls: "text-muted-foreground bg-muted" },
                  };
                  const key = String(subscriptionStatus ?? "inactive").toLowerCase();
                  const badge = statusMap[key] ?? { label: key.replace(/_/g, " "), cls: "text-muted-foreground bg-muted" };
                  return (
                    <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full capitalize ${badge.cls}`}>
                      {badge.label}
                    </span>
                  );
                })()}
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-3">Upgrade, manage payment, or cancel anytime.</p>
                <div className="flex items-center gap-2 flex-wrap">
                  <Button
                    size="sm"
                    onClick={() => openUpgrade("momentum")}
                    className="bg-accent text-white hover:bg-accent/90 h-8 text-xs"
                  >
                    Upgrade plan →
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={openPortal}
                    disabled={portalLoading}
                    className="h-8 text-xs"
                  >
                    {portalLoading ? <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />Opening…</> : "Manage billing"}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={openPortal}
                    disabled={portalLoading}
                    className="h-8 text-xs text-muted-foreground"
                  >
                    Cancel plan
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Connected channels */}
        <div className="bg-card border border-border rounded-2xl p-6 mb-4">
          <SectionLabel className="mb-1">Connected channels</SectionLabel>
          <p className="text-[13px] text-muted-foreground mb-4">
            Connect your channels to publish posts directly from MOXIEMO.
          </p>

          <ChannelRow
            emoji="💼"
            name="LinkedIn (Personal)"
            connected={!!linkedInConn}
            profileName={linkedInConn?.profile_name}
            onConnect={connectLinkedIn}
            onDisconnect={disconnectLinkedIn}
            connecting={connecting === "linkedin" || disconnecting === "linkedin"}
          />
          <ChannelRow
            emoji="🏢"
            name="LinkedIn (Company Page)"
            connected={!!linkedInPageConn}
            profileName={linkedInPageConn?.organization_name ?? linkedInPageConn?.profile_name}
            onConnect={connectLinkedInPages}
            onDisconnect={disconnectLinkedInPages}
            connecting={connecting === "linkedin-pages" || disconnecting === "linkedin-pages"}
            note="Connect your LinkedIn Company Page to publish as your business"
          />
          <ChannelRow
            emoji="📸"
            name="Instagram"
            connected={!!instagramConn}
            profileName={instagramConn?.profile_name}
            onConnect={() => connectViaZernio("instagram")}
            onDisconnect={() => disconnectViaZernio("instagram")}
            connecting={connecting === "instagram" || disconnecting === "instagram"}
            note="Requires a Business or Creator account linked to a Facebook Page"
          />
          <ChannelRow
            emoji="📘"
            name="Facebook"
            connected={!!facebookConn}
            profileName={facebookConn?.profile_name}
            onConnect={() => connectViaZernio("facebook")}
            onDisconnect={() => disconnectViaZernio("facebook")}
            connecting={connecting === "facebook" || disconnecting === "facebook"}
          />
          {/* X (Twitter) — coming soon */}
        </div>

        {/* MOXIE texts */}
        <div className="bg-card border border-border rounded-2xl p-6 mb-4">
          <SectionLabel className="mb-3.5">MOXIE texts</SectionLabel>
          {smsEnrolled ? (
            <div className="flex items-center gap-3">
              <span className="text-[13px] font-bold text-brand-sage">Enrolled ✓</span>
              <span className="text-[13px] text-muted-foreground">You'll receive post approvals and weekly summaries by text.</span>
              <Button
                variant="outline"
                size="sm"
                className="ml-auto"
                onClick={async () => {
                  if (!user) return;
                  const { error } = await supabase.from("sms_consent").update({ consented: false, opted_out_at: new Date().toISOString() } as { consented: boolean; opted_out_at: string }).eq("user_id", user.id);
                  if (error) { toast.error("Could not opt out. Please try again."); return; }
                  setSmsEnrolled(false);
                  toast.success("You've opted out of MOXIE texts.");
                }}
              >
                Opt out
              </Button>
            </div>
          ) : (
            <form onSubmit={submitSms} noValidate>
              <p className="text-[13px] text-muted-foreground mb-4">
                Get post approval requests and weekly summaries by text. 1–5 messages/week. Reply STOP any time.
              </p>
              <div className="mb-5">
                <Label htmlFor="sms-phone">Mobile number (US)</Label>
                <Input
                  id="sms-phone"
                  type="tel"
                  value={smsPhone}
                  onChange={(e) => setSmsPhone(formatPhone(e.target.value))}
                  placeholder="(555) 000-0000"
                  className="mt-1.5 h-11"
                />
              </div>
              <div className="flex items-start gap-2.5 mb-4">
                <input
                  type="checkbox"
                  id="sms-settings-consent"
                  checked={smsAgreed}
                  onChange={(e) => setSmsAgreed(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-accent"
                />
                <label htmlFor="sms-settings-consent" className="text-xs text-muted-foreground leading-relaxed">
                  I agree to receive recurring automated texts from MOXIEMO. Not required. Msg &amp; data rates may apply. Reply STOP to opt out.
                </label>
              </div>
              <Button
                type="submit"
                disabled={smsSubmitting || !smsAgreed}
                className="h-9 bg-accent text-white hover:bg-accent/90 disabled:opacity-50"
              >
                {smsSubmitting ? <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />Saving…</> : "Sign up for MOXIE texts"}
              </Button>
            </form>
          )}
        </div>

        {/* Danger zone */}
        <div className="bg-card border border-destructive/30 rounded-2xl p-6">
          <SectionLabel className="mb-3.5">Danger zone</SectionLabel>

          <div className="flex items-center justify-between py-3 border-b border-border">
            <div>
              <div className="text-sm font-semibold text-foreground">Sign out</div>
              <div className="text-xs text-muted-foreground">Sign out of your MOXIEMO account</div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                await supabase.auth.signOut();
                navigate("/");
              }}
            >
              Sign out
            </Button>
          </div>

          <div className="pt-3">
            <button
              type="button"
              onClick={() => {
                window.location.href = "mailto:hello@buildwithmoxiemo.com?subject=Account%20Deletion%20Request&body=Please%20delete%20my%20MOXIEMO%20account%20and%20all%20associated%20data.";
              }}
              className="text-sm text-destructive underline underline-offset-2 hover:text-destructive/80"
            >
              Delete account
            </button>
            <div className="text-xs text-muted-foreground mt-1">
              Sends an email to our team to permanently delete your account and all data.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

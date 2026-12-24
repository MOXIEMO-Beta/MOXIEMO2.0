import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { usePlan } from "@/hooks/usePlan";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Sparkles, Loader2 } from "lucide-react";

export function UpgradeDialog() {
  const { plan, upgradeOpen, closeUpgrade } = usePlan();
  const [loading, setLoading] = useState(false);
  const open = upgradeOpen !== null;

  const isClarity = plan === "clarity";

  const title = isClarity
    ? "You've used your generations this month"
    : "Upgrade your plan";

  const body = isClarity
    ? "Upgrade to Momentum for 50 generations/month, 2 brands, and 6 social accounts."
    : "You've reached your generation limit. Contact us to discuss your options.";

  const cta = isClarity ? "Upgrade to Momentum" : "Contact us";

  const handleUpgrade = async () => {
    if (!isClarity) {
      window.location.href = "mailto:hello@buildwithmoxiemo.com?subject=Plan%20limit%20inquiry";
      closeUpgrade();
      return;
    }
    setLoading(true);
    try {
      const currentUrl = window.location.href.split("?")[0] + (window.location.search ? window.location.search + "&upgraded=1" : "?upgraded=1");
      const { data, error } = await supabase.functions.invoke("stripe-checkout", {
        body: { plan: "momentum", cancel_url: window.location.href, success_url: currentUrl },
      });
      if (error || data?.error) {
        toast.error(data?.error ?? "Could not start checkout. Please try again.");
        return;
      }
      if (data?.url) {
        window.location.href = data.url;
      }
    } catch (err: any) {
      toast.error(err?.message ?? "Could not start checkout. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) closeUpgrade(); }}>
      <DialogContent className="sm:max-w-md border-border">
        <DialogHeader>
          <div className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-full bg-brand-coral-soft text-brand-coral">
            <Sparkles className="h-5 w-5" />
          </div>
          <DialogTitle className="font-display text-2xl leading-tight">{title}</DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground leading-relaxed pt-1">
            {body}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
          <Button variant="outline" onClick={closeUpgrade} disabled={loading}>Maybe later</Button>
          <Button
            onClick={handleUpgrade}
            disabled={loading}
            className="bg-brand-coral text-white hover:bg-brand-coral/90"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
            {cta}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

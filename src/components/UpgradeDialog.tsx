import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { usePlan } from "@/hooks/usePlan";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Sparkles, Loader2 } from "lucide-react";

export function UpgradeDialog() {
  const { plan, usage, upgradeOpen, closeUpgrade } = usePlan();
  const [loading, setLoading] = useState(false);
  const open = upgradeOpen !== null;

  const isClarity = plan === "clarity";

  const title = isClarity
    ? "Unlock more with Momentum"
    : "You've used all your generations";

  const body = isClarity
    ? "Upgrade to Momentum for 50 generations/month, 2 brands, and 6 social accounts (LinkedIn, Facebook, Instagram)."
    : `You've used all ${usage?.generations_used ?? 50} generations this month. Your limit resets at the start of your next billing period.`;

  const handleUpgrade = async () => {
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
          <Button variant="outline" onClick={closeUpgrade} disabled={loading}>
            {isClarity ? "Maybe later" : "Got it"}
          </Button>
          {isClarity && (
            <Button
              onClick={handleUpgrade}
              disabled={loading}
              className="bg-brand-coral text-white hover:bg-brand-coral/90"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Upgrade to Momentum
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

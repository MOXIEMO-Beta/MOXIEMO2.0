import { cn } from "@/lib/utils";

interface PageLoaderProps {
  variant?: "fullscreen" | "section" | "inline";
  label?: string;
  className?: string;
}

export function PageLoader({ variant = "fullscreen", label, className }: PageLoaderProps) {
  if (variant === "inline") {
    return (
      <span className={cn("inline-flex items-center gap-2", className)}>
        <span className="h-4 w-4 rounded-full border-2 border-[#E85A46] border-t-transparent animate-spin shrink-0" />
        {label && <span>{label}</span>}
      </span>
    );
  }

  if (variant === "section") {
    return (
      <div className={cn("flex items-center justify-center py-16", className)}>
        <span className="h-6 w-6 rounded-full border-2 border-[#E85A46] border-t-transparent animate-spin" />
      </div>
    );
  }

  return (
    <div
      className={cn("min-h-dvh flex flex-col items-center justify-center gap-6", className)}
      style={{ background: "#F7F5F1" }}
    >
      <img
        src="/MOXIEMO_Logo_No_background.png"
        alt="MOXIEMO"
        style={{ width: 160, height: "auto", opacity: 1 }}
        className="animate-pulse"
      />
      <div className="flex flex-col items-center gap-3">
        <span className="h-5 w-5 rounded-full border-2 border-[#E85A46] border-t-transparent animate-spin" />
        {label && (
          <p style={{ fontSize: 13, color: "#6B6860", fontFamily: "'DM Sans Variable', sans-serif" }}>
            {label}
          </p>
        )}
      </div>
    </div>
  );
}

import { Link } from "wouter";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function DashboardShortcut({ href, icon: Icon, title, summary, iconColor = "text-primary", tone, pulse }: {
  href: string;
  icon: LucideIcon;
  title: string;
  summary: string;
  iconColor?: string;
  tone?: "danger" | "warning";
  pulse?: boolean;
}) {
  return (
    <Link href={href} className={cn(
      "flex min-w-0 cursor-pointer flex-col gap-2 rounded-xl border bg-card p-3 transition-colors hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:p-4",
      tone === "danger" && "border-red-500/30 bg-red-500/5",
      pulse && "relative after:pointer-events-none after:absolute after:inset-0 after:rounded-xl after:ring-2 after:ring-inset after:ring-red-600/70 motion-safe:after:animate-[pulse_2s_ease-in-out_3]",
      tone === "warning" && "border-amber-500/30 bg-amber-500/5",
    )}>
      <div className="flex items-center justify-between gap-2">
        <Icon className={cn("h-5 w-5 shrink-0", iconColor)} aria-hidden="true" />
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </div>
      <span className="text-sm font-semibold leading-tight [overflow-wrap:anywhere]">{title}</span>
      <span className="text-xs leading-snug text-muted-foreground [overflow-wrap:anywhere]">{summary}</span>
    </Link>
  );
}

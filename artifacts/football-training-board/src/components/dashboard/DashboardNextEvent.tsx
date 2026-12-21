import { CalendarDays, Trophy } from "lucide-react";
import { Link } from "wouter";
import { cn } from "@/lib/utils";

export function DashboardNextEvent({ kind, title, team, date, href, children }: {
  kind: "training" | "match";
  title: string;
  team?: string;
  date: string;
  href?: string;
  children?: React.ReactNode;
}) {
  const match = kind === "match";
  const Icon = match ? Trophy : CalendarDays;
  const color = match ? "text-amber-700 dark:text-amber-400" : "text-primary";
  const card = <article className={cn("rounded-xl border bg-card p-4", href && "transition-colors hover:border-primary/50")}>
    <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
      <Icon aria-hidden="true" className={cn("h-4 w-4", color)} />
      {match ? "Prossima partita" : "Prossimo allenamento"}
    </h2>
    <p className="break-words font-medium">{title}</p>
    {team && <p className="text-sm text-muted-foreground">{team}</p>}
    <p className={cn("mt-1 text-sm", color)}>
      {new Date(date).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}
    </p>
    {children && <div className="mt-2">{children}</div>}
  </article>;
  return href ? <Link href={href} className="block rounded-xl focus-visible:ring-2 focus-visible:ring-primary">{card}</Link> : card;
}

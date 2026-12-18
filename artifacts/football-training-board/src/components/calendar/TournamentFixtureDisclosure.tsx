import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { DisclosureSummary } from "@/components/ui/disclosure-summary";

type TournamentFixtureDisclosureProps = {
  homeTeam: string;
  awayTeam: string;
  date: string;
  time: string;
  field?: string | null;
  children: ReactNode;
  contentClassName?: string;
};

/** Keep the complete fixture visible while its editable fields are collapsed. */
export function TournamentFixtureDisclosure({ homeTeam, awayTeam, date, time, field, children, contentClassName }: TournamentFixtureDisclosureProps) {
  const home = homeTeam.trim() || "Squadra 1";
  const away = awayTeam.trim() || "Squadra 2";
  const dateLabel = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date.split("-").reverse().join("/") : date || "Data —";
  return (
    <details className="rounded-lg border border-border/70" onInvalidCapture={event => {
      event.currentTarget.open = true;
    }}>
      <DisclosureSummary className="px-3 py-2.5 text-sm hover:bg-muted/40">
        <span className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 leading-tight sm:grid-cols-[auto_minmax(0,1fr)_auto]">
          <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 tabular-nums">
            <span className="text-xs text-muted-foreground">{dateLabel}</span>
            <span className="font-semibold text-primary">{time || "—"}</span>
          </span>
          <span className="col-span-2 row-start-2 grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:col-span-1 sm:col-start-2 sm:row-start-1">
            <span className="min-w-0 break-words font-medium">{home}</span>
            <span className="text-xs text-muted-foreground" aria-hidden="true">–</span>
            <span className="min-w-0 break-words font-medium">{away}</span>
          </span>
          <span className="col-start-2 row-start-1 max-w-[9rem] break-words text-right text-xs text-muted-foreground sm:col-start-3">{field?.trim() || "Campo —"}</span>
        </span>
      </DisclosureSummary>
      <div className={cn("border-t border-border/70 p-3", contentClassName)}>{children}</div>
    </details>
  );
}

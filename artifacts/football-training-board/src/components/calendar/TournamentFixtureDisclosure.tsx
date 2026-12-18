import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { DisclosureSummary } from "@/components/ui/disclosure-summary";

type TournamentFixtureDisclosureProps = {
  homeTeam: string;
  awayTeam: string;
  time: string;
  children: ReactNode;
  contentClassName?: string;
};

/** Keep the complete fixture visible while its editable fields are collapsed. */
export function TournamentFixtureDisclosure({ homeTeam, awayTeam, time, children, contentClassName }: TournamentFixtureDisclosureProps) {
  const home = homeTeam.trim() || "Squadra 1";
  const away = awayTeam.trim() || "Squadra 2";
  return (
    <details className="rounded-lg border border-border/70" onInvalidCapture={event => {
      event.currentTarget.open = true;
    }}>
      <DisclosureSummary className="px-3 py-2.5 text-sm hover:bg-muted/40">
        <span className="grid min-w-0 flex-1 grid-cols-[3rem_minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 leading-tight">
          <span className="font-semibold tabular-nums text-primary">{time || "—"}</span>
          <span className="min-w-0 break-words font-medium">{home}</span>
          <span className="text-xs text-muted-foreground" aria-hidden="true">–</span>
          <span className="min-w-0 break-words font-medium">{away}</span>
        </span>
      </DisclosureSummary>
      <div className={cn("border-t border-border/70 p-3", contentClassName)}>{children}</div>
    </details>
  );
}

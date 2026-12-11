import { DisclosureSummary } from "@/components/ui/disclosure-summary";
import { championshipRecentResults } from "@/lib/championship-recent-results";
import { Link, useLocation, useSearch } from "wouter";
import { useGetMyClub } from "@workspace/api-client-react";
import TeamCalendar from "@/pages/calendari/TeamCalendar";
import { championshipMatchPath, championshipNameKey, championshipClubNameKeys, resolveChampionshipMatch, type ChampionshipTeam } from "@/lib/championship-match-links";
import { type ReactNode, createContext, useContext, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trophy, CalendarDays, BarChart3, Clock, CheckCircle2, RefreshCw, ChevronDown } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { withApi } from "@/lib/api-base";
import { useAuth } from "@/hooks/use-auth";
import { useTechnicalScope } from "@/components/technical-scope";

type SectionKey = "scuola_calcio" | "settore_giovanile" | "prima_squadra";

type ChampionshipFixture = {
  id: number;
  matchId?: number | null;
  matchHref?: string;
  linkedMatchId?: number;
  linkedTeamId?: number;
  round?: number | null;
  leg?: string | null;
  homeTeam: string;
  awayTeam: string;
  date?: string | null;
  homeScore?: number | null;
  awayScore?: number | null;
  linkedResult?: string | null;
};

type ChampionshipStanding = {
  team: string;
  pg: number;
  v: number;
  n: number;
  p: number;
  gf: number;
  gs: number;
  dr: number;
  pts: number;
};

type FtbStandings = {
  status: "aligned" | "provisional" | "no-official" | "review";
  rows: ChampionshipStanding[];
  resultMatches: number;
  internalResultMatches?: number;
  conflictingResults?: number;
  officialGamesMin: number | null;
  officialGamesMax: number | null;
};

type ChampionshipGroup = {
  id: number;
  name: string;
  fixtures: ChampionshipFixture[];
  standings: ChampionshipStanding[];
  ftbStandings?: FtbStandings;
  scorers?: {playerId:number;name:string;goals:number}[];
};

type Championship = {
  id: number;
  teamId?: number | null;
  title: string;
  category?: string | null;
  section: string;
  sourceProvider?: string | null;
  sourceUrl?: string | null;
  groups: ChampionshipGroup[];
};

type LndPreview = {
  title: string;
  category?: string | null;
  groupName: string;
  fixtures: ChampionshipFixture[];
  standings: ChampionshipStanding[];
  rawLineCount: number;
};

type SectionMatch = {
  id: number;
  notes?: string | null;
  opponent: string;
  date: string;
  homeAway?: string | null;
  result?: string | null;
  teamId?: number | null;
  teamName?: string | null;
  competition?: string | null;
  location?: string | null;
};

const SECTION_LABELS: Record<SectionKey, string> = {
  scuola_calcio: "Scuola Calcio",
  settore_giovanile: "Settore Giovanile",
  prima_squadra: "Prima Squadra",
};
const CHAMPIONSHIP_DELETE_ROLES = ["admin", "presidente", "director", "secretary", "sporting_director", "technical_director"];

async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(withApi(path), {
    ...options,
    credentials: "include",
    headers: {
      Accept: "application/json",
      ...(options?.body ? { "Content-Type": "application/json" } : {}),
      ...(options?.headers ?? {}),
    },
  });
  if (!response.ok) {
    const text = await response.text();
    let message = text || `Errore ${response.status}`;
    try {
      const parsed = JSON.parse(text) as { error?: string; message?: string };
      message = parsed.error || parsed.message || message;
    } catch {
      // Mantiene il testo originale quando la risposta non e JSON.
    }
    throw new Error(message);
  }
  return response.json();
}

function scoreLabel(fixture: ChampionshipFixture) {
  if (fixture.homeScore == null || fixture.awayScore == null) return "-";
  return `${fixture.homeScore} - ${fixture.awayScore}`;
}

function fixtureTimeLabel(value?: string | null) {
  if (!value) return "Data da definire";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("it-IT", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const ChampionshipClubNames = createContext<string[]>([]);
function useClubTeamMatcher() {
  const names = useContext(ChampionshipClubNames);
  return (team: string) => championshipClubNameKeys(names).has(championshipNameKey(team));
}

function fixtureDateValue(fixture: ChampionshipFixture) {
  const time = fixture.date ? new Date(fixture.date).getTime() : Number.NaN;
  return Number.isFinite(time) ? time : 0;
}

function fixtureHasResult(fixture: ChampionshipFixture) {
  return fixture.homeScore != null && fixture.awayScore != null;
}

function parseResult(value?: string | null): { homeScore: number; awayScore: number } | null {
  const match = String(value ?? "").match(/(\d+)\s*[-–]\s*(\d+)/);
  if (!match) return null;
  const homeScore = Number(match[1]);
  const awayScore = Number(match[2]);
  return Number.isFinite(homeScore) && Number.isFinite(awayScore) ? { homeScore, awayScore } : null;
}

function fixtureRoundLabel(fixture: ChampionshipFixture) {
  const round = fixture.round ? `${fixture.round}ª giornata` : "Giornata";
  const leg = fixture.leg ? ` ${fixture.leg}` : "";
  return `${round}${leg}`;
}

function groupFixturesByRound(fixtures: ChampionshipFixture[]) {
  const groups = new Map<string, ChampionshipFixture[]>();
  for (const fixture of fixtures) {
    const key = `${fixture.leg ?? "fase"}-${fixture.round ?? "nd"}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(fixture);
  }
  return Array.from(groups.entries()).map(([key, rows]) => ({
    key,
    label: fixtureRoundLabel(rows[0]),
    fixtures: rows.sort((a, b) => fixtureDateValue(a) - fixtureDateValue(b)),
  }));
}

function roundTimeValue(round: { fixtures: ChampionshipFixture[] }) {
  const datedFixtures = round.fixtures
    .map(fixtureDateValue)
    .filter((value) => value > 0)
    .sort((a, b) => a - b);
  return datedFixtures[0] ?? 0;
}

function defaultOpenRoundKeys(rounds: Array<{ key: string; fixtures: ChampionshipFixture[] }>) {
  if (rounds.length === 0) return [];

  const now = Date.now();
  const timedRounds = rounds
    .map((round) => ({ ...round, time: roundTimeValue(round) }))
    .filter((round) => round.time > 0);

  const previousRound = timedRounds
    .filter((round) => round.time <= now)
    .sort((a, b) => b.time - a.time)[0];
  const nextRound = timedRounds
    .filter((round) => round.time > now)
    .sort((a, b) => a.time - b.time)[0];

  const openKeys = new Set<string>();
  if (previousRound) openKeys.add(previousRound.key);
  if (nextRound) openKeys.add(nextRound.key);
  if (openKeys.size === 0) openKeys.add(rounds[0].key);
  return Array.from(openKeys);
}

function buildFallbackChampionships(matches: SectionMatch[], section: SectionKey): Championship[] {
  const championshipMatches = matches
    .filter((match) => Number(match.teamId) > 0)
    .filter((match) => normalize(match.competition ?? "").includes("campionato"))
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  const groups = new Map<string, SectionMatch[]>();
  for (const match of championshipMatches) {
    const key = `${match.teamId ?? "team"}|${normalize(match.competition || "Campionato")}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(match);
  }

  return Array.from(groups.values()).map((rows, index) => {
    const first = rows[0];
    const title = first.teamName ? `Campionato ${first.teamName}` : "Campionato";
    const fixtures = rows.map((match, fixtureIndex) => {
      const score = parseResult(match.result);
      const teamName = match.teamName || "Squadra del club";
      const homeAway = String(match.homeAway ?? "").toLowerCase();
      const isHome = homeAway === "home" || homeAway === "casa";
      return {
        id: -Math.abs(match.id || fixtureIndex + 1),
        matchId: match.id,
        round: fixtureIndex + 1,
        leg: fixtureIndex < Math.ceil(rows.length / 2) ? "andata" : "ritorno",
        homeTeam: isHome ? teamName : match.opponent,
        awayTeam: isHome ? match.opponent : teamName,
        date: match.date,
        homeScore: score?.homeScore ?? null,
        awayScore: score?.awayScore ?? null,
        linkedResult: match.result ?? null,
      } satisfies ChampionshipFixture;
    });

    return {
      id: -(index + 1),
      teamId: first.teamId,
      title,
      category: "Vista provvisoria da calendario squadra",
      section,
      groups: [
        {
          id: -(index + 1),
          name: first.competition || "Girone",
          fixtures,
          standings: [],
        },
      ],
    };
  });
}

function FixtureRow({ fixture }: { fixture: ChampionshipFixture }) {
  const isClubTeam = useClubTeamMatcher();
  const clubInvolved = Boolean(fixture.matchHref) || isClubTeam(fixture.homeTeam) || isClubTeam(fixture.awayTeam);
  const content = (
    <div
      className={cn(
        "grid gap-2 border-b py-3 text-sm last:border-b-0 sm:grid-cols-[140px_minmax(0,1fr)_70px]",
        clubInvolved && "bg-emerald-500/5 px-2 -mx-2 rounded-md border-b-transparent",
      )}
    >
      <div className="text-xs text-muted-foreground">{fixtureTimeLabel(fixture.date)}</div>
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          <span className={cn("truncate", isClubTeam(fixture.homeTeam) && "font-semibold text-emerald-700 dark:text-emerald-300")}>
            {fixture.homeTeam}
          </span>
          <span className="text-muted-foreground">-</span>
          <span className={cn("truncate", isClubTeam(fixture.awayTeam) && "font-semibold text-emerald-700 dark:text-emerald-300")}>
            {fixture.awayTeam}
          </span>
        </div>
        {clubInvolved && <p className="mt-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">{fixture.matchHref ? "Apri scheda partita · convocazioni e preparazione" : fixture.linkedMatchId ? "Partita collegata al calendario FTB" : "Squadra del club · scheda non collegata"}</p>}
      </div>
      <div className="text-left font-semibold tabular-nums sm:text-right">{scoreLabel(fixture)}</div>
    </div>
  );
  return fixture.matchHref ? <Link href={fixture.matchHref} className="block rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary hover:bg-muted/30" aria-label={`Apri scheda partita ${fixture.homeTeam} - ${fixture.awayTeam}`}>{content}</Link> : content;
}

function RoundAccordion({
  round,
  defaultOpen,
}: {
  round: { key: string; label: string; fixtures: ChampionshipFixture[] };
  defaultOpen: boolean;
}) {
  const isClubTeam = useClubTeamMatcher();
  const [open, setOpen] = useState(defaultOpen);
  const clubFixtureCount = round.fixtures.filter((fixture) => isClubTeam(fixture.homeTeam) || isClubTeam(fixture.awayTeam)).length;
  const playedCount = round.fixtures.filter(fixtureHasResult).length;

  useEffect(() => {
    setOpen(defaultOpen);
  }, [defaultOpen, round.key]);

  return (
    <section className="rounded-md border bg-background">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center justify-between gap-3 px-3 py-3 text-left"
        aria-expanded={open}
      >
        <div className="min-w-0">
          <h3 className="truncate text-xs font-semibold uppercase text-muted-foreground">{round.label}</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {round.fixtures.length} partite
            {playedCount > 0 ? ` · ${playedCount} risultati` : ""}
            {clubFixtureCount > 0 ? " · squadra del club" : ""}
          </p>
        </div>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="border-t px-3">
          {round.fixtures.map((fixture) => <FixtureRow key={fixture.id} fixture={fixture} />)}
        </div>
      )}
    </section>
  );
}

function StandingsTable({ standings }: { standings: ChampionshipStanding[] }) {
  const isClubTeam = useClubTeamMatcher();
  if (standings.length === 0) {
    return <p className="rounded-md border bg-muted/20 p-4 text-sm text-muted-foreground">Classifica non ancora disponibile.</p>;
  }
  const sortedStandings = [...standings].sort((a, b) => b.pts - a.pts || b.dr - a.dr || b.gf - a.gf || a.pg - b.pg || a.team.localeCompare(b.team, "it"));

  return (
    <>
      <div className="lg:hidden">
        <div className="grid grid-cols-[minmax(0,1fr)_repeat(8,1.75rem)] items-center border-b pb-2 text-[11px] font-semibold uppercase text-muted-foreground">
          <span className="pl-1">Squadra</span>
          <span className="text-center">PG</span>
          <span className="text-center">V</span>
          <span className="text-center">N</span>
          <span className="text-center">S</span>
          <span className="text-center">GF</span>
          <span className="text-center">GS</span>
          <span className="text-center">DR</span>
          <span className="text-center">PT</span>
        </div>
        <div className="divide-y">
        {sortedStandings.map((row, index) => {
          const clubRow = isClubTeam(row.team);
          return (
            <div
              key={row.team}
              className={cn(
                "grid grid-cols-[minmax(0,1fr)_repeat(8,1.75rem)] items-center py-3 text-sm",
                clubRow && "bg-emerald-500/5 text-emerald-900 dark:text-emerald-100",
              )}
            >
              <div className="min-w-0 pr-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="w-5 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{index + 1}</span>
                  <span className={cn("truncate font-semibold", clubRow && "text-emerald-700 dark:text-emerald-300")}>{row.team}</span>
                </div>
              </div>
              <span className="text-center tabular-nums">{row.pg}</span>
              <span className="text-center tabular-nums">{row.v}</span>
              <span className="text-center tabular-nums">{row.n}</span>
              <span className="text-center tabular-nums">{row.p}</span>
              <span className="text-center tabular-nums">{row.gf}</span>
              <span className="text-center tabular-nums">{row.gs}</span>
              <span className="text-center tabular-nums">{row.dr > 0 ? `+${row.dr}` : row.dr}</span>
              <span className="text-center font-bold tabular-nums">{row.pts}</span>
            </div>
          );
        })}
        </div>
      </div>

      <div className="hidden overflow-x-hidden lg:block">
        <table className="w-full table-fixed text-sm">
        <colgroup>
          <col className="w-8" />
          <col />
          <col className="w-8" />
          <col className="w-7" />
          <col className="w-7" />
          <col className="w-7" />
          <col className="w-8" />
          <col className="w-8" />
          <col className="w-10" />
          <col className="w-7" />
        </colgroup>
        <thead>
          <tr className="border-b text-xs uppercase text-muted-foreground">
            <th className="py-2 pr-1 text-left">#</th>
            <th className="py-2 pr-2 text-left">Squadra</th>
            <th className="py-2 text-right">PG</th>
            <th className="py-2 text-right">V</th>
            <th className="py-2 text-right">N</th>
            <th className="py-2 text-right">S</th>
            <th className="py-2 text-right">GF</th>
            <th className="py-2 text-right">GS</th>
            <th className="py-2 text-right">DR</th>
            <th className="py-2 text-right">P</th>
          </tr>
        </thead>
        <tbody>
          {sortedStandings.map((row, index) => {
            const clubRow = isClubTeam(row.team);
            return (
              <tr key={row.team} className={cn("border-b last:border-b-0", clubRow && "bg-emerald-500/5")}>
                <td className="py-2 pr-1 text-muted-foreground">{index + 1}</td>
                <td className={cn("truncate py-2 pr-2 font-medium", clubRow && "text-emerald-700 dark:text-emerald-300")} title={row.team}>{row.team}</td>
                <td className="py-2 text-right tabular-nums">{row.pg}</td>
                <td className="py-2 text-right tabular-nums">{row.v}</td>
                <td className="py-2 text-right tabular-nums">{row.n}</td>
                <td className="py-2 text-right tabular-nums">{row.p}</td>
                <td className="py-2 text-right tabular-nums">{row.gf}</td>
                <td className="py-2 text-right tabular-nums">{row.gs}</td>
                <td className="py-2 text-right tabular-nums">{row.dr > 0 ? `+${row.dr}` : row.dr}</td>
                <td className="py-2 text-right font-semibold tabular-nums">{row.pts}</td>
              </tr>
            );
          })}
        </tbody>
        </table>
      </div>
    </>
  );
}

function CollapsibleChampionshipCard({ title, icon, children, defaultOpen = true }: { title: string; icon: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  return <Card className="shadow-sm">
    <details open={defaultOpen} className="group/panel">
      <DisclosureSummary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-lg p-6 outline-offset-2 group-open/panel:pb-3 [&::-webkit-details-marker]:hidden" indicator={false}>
        <h3 className="flex items-center gap-2 text-base font-semibold">{icon}{title}</h3>
        <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open/panel:rotate-180" />
      </DisclosureSummary>
      {children}
    </details>
  </Card>;
}

function ChampionshipView({ championship, group }: { championship: Championship; group: ChampionshipGroup }) {
  const isClubTeam=useClubTeamMatcher();
  const rounds = useMemo(() => groupFixturesByRound(group.fixtures), [group.fixtures]);
  const defaultOpenRounds = useMemo(() => new Set(defaultOpenRoundKeys(rounds)), [rounds]);
  const now = Date.now();
  const futureFixtures = group.fixtures
    .filter((fixture) => !fixtureHasResult(fixture) && fixtureDateValue(fixture) >= now)
    .sort((a, b) => fixtureDateValue(a) - fixtureDateValue(b));
  const ownNext = futureFixtures.find(fixture => !!fixture.matchHref || isClubTeam(fixture.homeTeam) || isClubTeam(fixture.awayTeam));
  const upcomingFixtures = futureFixtures.filter(fixture => fixture.id !== ownNext?.id).slice(0, 6);
  const {clubResult,roundResults,otherResults}=championshipRecentResults(group.fixtures,fixture=>Boolean(fixture.matchHref)||isClubTeam(fixture.homeTeam)||isClubTeam(fixture.awayTeam));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold">{championship.title}</h2>
          <p className="text-sm text-muted-foreground">{group.name}{championship.category ? ` · ${championship.category}` : ""}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {championship.id < 0 && <Badge variant="secondary">Da calendario squadra</Badge>}
          {championship.sourceProvider === "lnd" && <Badge variant="secondary">Fonte LND salvata</Badge>}
          {championship.id > 0 && championship.sourceProvider !== "lnd" && <Badge variant="secondary">Calendario interno</Badge>}
          <Badge variant="outline">{group.fixtures.length} partite</Badge>
        </div>
      </div>

      {championship.sourceProvider === "lnd" && championship.sourceUrl && (
        <div className="rounded-md border bg-emerald-500/10 px-3 py-2 text-sm text-emerald-900 dark:text-emerald-200">
          Link Gare LND salvato per questo campionato. Quando riapri la sincronizzazione lo trovi gia compilato.
        </div>
      )}

      {championship.id < 0 && (
        <div className="rounded-md border bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-200">
          Vista provvisoria costruita dalle partite gia presenti nel calendario squadra. Il girone completo e la classifica reale arriveranno quando importeremo o sincronizzeremo tutte le gare del campionato.
        </div>
      )}

      <div className="space-y-4">
        <CollapsibleChampionshipCard title="Ultimi Risultati" icon={<CheckCircle2 className="h-4 w-4 text-primary" />}>
            <CardContent>
              <section aria-label="Ultimo risultato della società" className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3"><h4 className="mb-2 font-semibold text-emerald-800 dark:text-emerald-200">Ultimo risultato della società</h4>{clubResult?<FixtureRow fixture={clubResult}/>:<p className="text-sm text-muted-foreground">Risultato della società non ancora disponibile in questo girone.</p>}</section>
              {roundResults.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nessun risultato inserito.</p>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">Ultima giornata con risultati{roundResults[0]?.round!=null?` · ${roundResults[0].round}ª giornata`:""}</p>
                  {otherResults.map((fixture) => <FixtureRow key={fixture.id} fixture={fixture} />)}
                </div>
              )}
            </CardContent>
          </CollapsibleChampionshipCard>

        <Card className="shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <BarChart3 className="h-4 w-4 text-primary" />
                Classifica
              </CardTitle>
            </CardHeader>
            <CardContent>
              <StandingsTable standings={group.standings} />
            </CardContent>
          </Card>

        {!!group.scorers?.length && <CollapsibleChampionshipCard title="Marcatori della società · resoconti FTB" icon={<BarChart3 className="h-4 w-4 text-primary" />} defaultOpen={false}><CardContent>{group.scorers.map((scorer,i)=><div key={scorer.playerId} className="flex justify-between gap-3 border-b py-2 text-sm"><span>{i+1}. {scorer.name}</span><strong>{scorer.goals} gol</strong></div>)}</CardContent></CollapsibleChampionshipCard>}
        {group.ftbStandings && (
          <CollapsibleChampionshipCard key={`ftb-${group.id}`} title={championship.section === "scuola_calcio" ? "Classifica interna FTB · punti 3/1/0 sul risultato finale" : "Classifica provvisoria aggiornata FTB"} icon={<BarChart3 className="h-4 w-4 text-primary" />} defaultOpen={false}>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={group.ftbStandings.status === "aligned" ? "secondary" : "outline"}>
                  {group.ftbStandings.status === "aligned" ? "Allineata a LND" : group.ftbStandings.status === "review" ? "Da verificare" : "Provvisoria FTB"}
                </Badge>
                <span className="text-xs text-muted-foreground">{group.ftbStandings.resultMatches} gare con risultato salvate in FTB</span>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {group.ftbStandings.status === "aligned"
                  ? "Gare giocate, vittorie, pareggi e sconfitte coincidono: qui è riportata la classifica LND salvata, compresi i punti ufficiali."
                  : group.ftbStandings.status === "review"
                    ? "Risultati e classifica ufficiale non sono confrontabili in modo univoco. Il calcolo seguente usa i risultati salvati in FTB e può essere incompleto."
                    : group.ftbStandings.status === "no-official"
                      ? "Classifica ufficiale non disponibile: calcolo sui soli risultati salvati in FTB."
                      : "I risultati salvati in FTB comprendono più gare della classifica LND. Calcolo provvisorio aggiornato su questi risultati."}
              </p>
              {group.ftbStandings.officialGamesMin !== null && <p className="text-xs text-muted-foreground">Classifica LND salvata: {group.ftbStandings.officialGamesMin === group.ftbStandings.officialGamesMax ? group.ftbStandings.officialGamesMin : `${group.ftbStandings.officialGamesMin}–${group.ftbStandings.officialGamesMax}`} gare giocate per squadra.</p>}
              {!!group.ftbStandings.internalResultMatches && <p className="text-xs text-muted-foreground">{group.ftbStandings.internalResultMatches} risultati integrati dalle schede partita FTB collegate.</p>}
              {!!group.ftbStandings.conflictingResults && <p className="text-xs text-amber-700 dark:text-amber-400">{group.ftbStandings.conflictingResults} risultati discordanti tra calendario salvato e schede FTB: verifica necessaria. I risultati del calendario non sono stati sostituiti.</p>}
              <StandingsTable standings={group.ftbStandings.rows} />
              {group.ftbStandings.status !== "aligned" && <p className="text-xs leading-relaxed text-muted-foreground">Calcolo indicativo: penalizzazioni, decisioni federali e criteri di parità possono modificare la graduatoria ufficiale. Nessuna modifica alla classifica LND.</p>}
            </CardContent>
          </CollapsibleChampionshipCard>
        )}

        <CollapsibleChampionshipCard title="Prossima Giornata" icon={<Clock className="h-4 w-4 text-primary" />}>
            <CardContent>
              {ownNext && <section aria-label="Prossima partita della società" className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3"><h4 className="mb-2 font-semibold text-emerald-800 dark:text-emerald-200">Prossima partita della società</h4><FixtureRow fixture={ownNext}/></section>}
              {futureFixtures.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nessuna gara futura da mostrare.</p>
              ) : (
                <div className="space-y-2">
                  {upcomingFixtures.map((fixture) => <FixtureRow key={fixture.id} fixture={fixture} />)}
                </div>
              )}
            </CardContent>
          </CollapsibleChampionshipCard>

        <CollapsibleChampionshipCard title="Calendario Girone" icon={<CalendarDays className="h-4 w-4 text-primary" />}>
          <CardContent className="space-y-4">
            {rounds.length === 0 ? (
              <p className="rounded-md border bg-muted/20 p-4 text-sm text-muted-foreground">Nessuna gara inserita nel girone.</p>
            ) : (
              rounds.map((round) => <RoundAccordion key={round.key} round={round} defaultOpen={defaultOpenRounds.has(round.key)} />)
            )}
          </CardContent>
        </CollapsibleChampionshipCard>
      </div>
    </div>
  );
}

export function LndSyncDialog({
  section,
  open,
  onOpenChange,
  initialUrl,
  teamId,
}: {
  section: SectionKey;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialUrl?: string | null;
  teamId?: number|null;
}) {
  const [url, setUrl] = useState("");
  const [preview, setPreview] = useState<LndPreview | null>(null);
  const qc = useQueryClient();
  const { toast } = useToast();

  useEffect(() => {
    if (open && !url.trim() && initialUrl) {
      setUrl(initialUrl);
    }
  }, [initialUrl, open, url]);

  const previewMutation = useMutation({
    mutationFn: () => apiFetch<LndPreview>("/api/championships/lnd/preview", {
      method: "POST",
      body: JSON.stringify({ url }),
    }),
    onSuccess: (data) => {
      setPreview(data);
      toast({
        title: "Anteprima LND pronta",
        description: `${data.fixtures.length} partite e ${data.standings.length} righe classifica riconosciute.`,
      });
    },
    onError: (e: Error) => {
      setPreview(null);
      toast({ title: e.message || "Errore lettura LND", variant: "destructive" });
    },
  });

  const syncMutation = useMutation({
    mutationFn: () => apiFetch<{ created: number; updated: number; kickoffsUpdated?: number; linkedKickoffs?: number; kickoffReview?: number; resultsUpdated?: number; resultReview?: number }>("/api/championships/lnd/sync", {
      method: "POST",
      body: JSON.stringify({ section, url, teamId }),
    }),
    onSuccess: (data) => {
      void qc.invalidateQueries({ queryKey: ["/api/matches"] });
      void qc.invalidateQueries({ queryKey: ["/api/championships", section] });
      setPreview(null);
      onOpenChange(false);
      toast({
        title: "Sync LND completata",
        description: `${data.created} gare LND create, ${data.updated} aggiornate. Orari aggiornati in Partite: ${data.kickoffsUpdated ?? 0}. Risultati acquisiti in FTB: ${data.resultsUpdated ?? 0}.${data.linkedKickoffs != null ? ` Gare collegate a FTB: ${data.linkedKickoffs}.` : ""}${data.kickoffReview ? ` Orari da verificare: ${data.kickoffReview}.` : ""}${data.resultReview ? ` Risultati da verificare: ${data.resultReview}.` : ""}`,
      });
    },
    onError: (e: Error) => toast({ title: e.message || "Errore sync LND", variant: "destructive" }),
  });

  const canPreview = url.trim().startsWith("https://gare.lnd.it/");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Sincronizza da Gare LND</DialogTitle>
          <DialogDescription>
            Incolla il link del girone o della giornata. Prima leggiamo l'anteprima, poi aggiorniamo campionato, calendario completo e risultati.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="lnd-url">URL Gare LND</Label>
            <Input
              id="lnd-url"
              value={url}
              onChange={(event) => {
                setUrl(event.target.value);
                setPreview(null);
              }}
              placeholder="https://gare.lnd.it/competizione/toscana?campionato=A2&giornata=1&girone=B&leg=first&stagione=2026"
            />
          </div>

          {preview && (
            <div className="space-y-3 rounded-md border bg-muted/20 p-3">
              <div>
                <p className="font-semibold">{preview.title}</p>
                <p className="text-sm text-muted-foreground">{preview.groupName}{preview.category ? ` · ${preview.category}` : ""}</p>
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <div className="rounded-md border bg-background p-2">
                  <p className="text-2xl font-bold">{preview.fixtures.length}</p>
                  <p className="text-xs text-muted-foreground">Partite riconosciute</p>
                </div>
                <div className="rounded-md border bg-background p-2">
                  <p className="text-2xl font-bold">{preview.standings.length}</p>
                  <p className="text-xs text-muted-foreground">Righe classifica</p>
                </div>
                <div className="rounded-md border bg-background p-2">
                  <p className="text-2xl font-bold">{preview.rawLineCount}</p>
                  <p className="text-xs text-muted-foreground">Righe lette</p>
                </div>
              </div>
              {preview.fixtures.length > 0 && (
                <div className="max-h-52 overflow-auto rounded-md border bg-background">
                  {preview.fixtures.slice(0, 8).map((fixture) => (
                    <div key={fixture.id ?? `${fixture.homeTeam}-${fixture.awayTeam}`} className="border-b px-3 py-2 text-sm last:border-b-0">
                      <span className="font-medium">{fixture.homeTeam} - {fixture.awayTeam}</span>
                      <span className="ml-2 text-muted-foreground">{fixtureTimeLabel(fixture.date)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={() => previewMutation.mutate()} disabled={!canPreview || previewMutation.isPending || syncMutation.isPending}>
            {previewMutation.isPending ? "Lettura..." : "Leggi anteprima"}
          </Button>
          <Button type="button" onClick={() => syncMutation.mutate()} disabled={!preview || syncMutation.isPending || previewMutation.isPending}>
            {syncMutation.isPending ? "Sincronizzo..." : "Sincronizza girone"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function SectionChampionshipsPage({ section, scopeTeamId, scopeBasePath, onClearTeam, embedded = false }: { section: SectionKey; scopeTeamId?: number|null; scopeBasePath?:string; onClearTeam?:()=>void; embedded?: boolean }) {
  const {role} = useAuth();
  const qc = useQueryClient();
  const { toast } = useToast();
  const workScope = useTechnicalScope();
  const search = useSearch();
  const [, setLocation] = useLocation();
  const params = new URLSearchParams(search);
  const requestedTeamId = scopeTeamId !== undefined ? scopeTeamId : Number(params.get("teamId")) || null;
  const requestedMatchId = Number(params.get("openMatchId")) || null;
  const { data: club, isLoading: isClubLoading } = useGetMyClub();
  const { data: allTeams = [], isLoading: isTeamsLoading, error: teamsError } = useQuery<ChampionshipTeam[]>({ queryKey: ["/api/teams"], queryFn: () => apiFetch("/api/teams") });
  const teams = allTeams.filter(team => team.clubSection === section && (!workScope.enabled || workScope.teams.some(allowed=>allowed.id===team.id)));
  const requestedTeam = teams.find(team => team.id === requestedTeamId);
  const clubNames = [club?.name, (club as { legalName?: string } | undefined)?.legalName, ...teams.map(team => team.name)].filter((name): name is string => Boolean(name));

  const [selectedKey, setSelectedKey] = useState("");
  const [syncOpen, setSyncOpen] = useState(false);
  const [championshipToDelete, setChampionshipToDelete] = useState<Championship | null>(null);
  const deleteChampionship = useMutation({
    mutationFn: (id: number) => apiFetch<{ id: number }>(`/api/championships/${id}`, { method: "DELETE" }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["/api/championships", section] });
      setChampionshipToDelete(null);
      toast({ title: "Campionato eliminato" });
    },
    onError: (error: Error) => toast({ title: error.message, variant: "destructive" }),
  });
  const { data: championships = [], isLoading, error } = useQuery<Championship[], Error>({
    queryKey: ["/api/championships", section, "page"],
    queryFn: () => apiFetch(`/api/championships?section=${section}`),
    retry: 1,
  });
  const { data: sectionMatches = [], isLoading: isMatchesLoading, error: matchesError } = useQuery<SectionMatch[], Error>({
    queryKey: ["/api/matches", section, "championship-fallback"],
    queryFn: () => apiFetch(`/api/matches?section=${section}`),
    enabled: !isLoading && !error,
    retry: 1,
  });

  const displayedChampionships = useMemo(() => {
    const teamScopeCache = new Map<number, number[]>();
    const enrich = (championship: Championship): Championship => ({ ...championship, groups: championship.groups.map(group => ({ ...group, fixtures: group.fixtures.map(fixture => {
      const match = resolveChampionshipMatch(fixture, championship, championships, sectionMatches, teams, clubNames, teamScopeCache);
      return { ...fixture, linkedMatchId: match?.id, linkedTeamId: match?.teamId ?? undefined, matchHref: role !== "secretary" && match?.teamId ? championshipMatchPath(section, match.teamId, match.id, championship.id, group.id) : undefined };
    }) })) });
    const official = championships.map(enrich);
    const coveredIds = new Set(official.flatMap(item => item.groups.flatMap(group => group.fixtures.filter(fixture => fixture.linkedMatchId).map(fixture => fixture.linkedMatchId!))));
    const fallback = section !== "prima_squadra" || championships.length === 0
      ? buildFallbackChampionships(sectionMatches.filter(match => !coveredIds.has(match.id)), section).map(enrich) : [];
    // Prefer the LND view where it covers the same imported match sheets completely.
    const lndLinks = new Set(official.filter(item => item.sourceProvider === "lnd").flatMap(item => item.groups.flatMap(group => group.fixtures.map(fixture => fixture.linkedMatchId).filter(Boolean))));
    return [...official.filter(item => item.sourceProvider === "lnd" || !item.groups.length || !item.groups.every(group => group.fixtures.length > 0 && group.fixtures.filter(fixture => fixture.linkedMatchId).length > 0 && group.fixtures.filter(fixture => fixture.linkedMatchId).every(fixture => lndLinks.has(fixture.linkedMatchId)))), ...fallback];
  }, [championships, sectionMatches, allTeams, club, section, role]);

  const groupOptions = displayedChampionships.flatMap(championship => championship.groups.map(group => ({ championship, group, key: `${championship.id}:${group.id}` })))
    .filter(option => !["coach","fitness_coach","athletic_director"].includes(role??"") || teams.some(team=>team.id===option.championship.teamId || !!option.championship.category && [team.name,team.category??""].some(name=>championshipNameKey(name)===championshipNameKey(option.championship.category!)) || option.group.fixtures.some(fixture=>fixture.linkedTeamId===team.id)))
    .filter(option => !requestedTeamId || option.championship.teamId === requestedTeamId
      || requestedTeam && Boolean(option.championship.category) && [requestedTeam.name, requestedTeam.category ?? ""].some(name => championshipNameKey(name) === championshipNameKey(option.championship.category!))
      || option.group.fixtures.some(fixture => fixture.linkedTeamId === requestedTeamId));
  const queryKey = params.has("championshipId") && params.has("groupId") ? `${params.get("championshipId")}:${params.get("groupId")}` : "";
  const activeOption = groupOptions.find(option => option.key === (queryKey || selectedKey)) ?? groupOptions[0] ?? null;
  const canDeleteActive = CHAMPIONSHIP_DELETE_ROLES.includes(role ?? "") && championships.some(item => item.id === activeOption?.championship.id);
  const selectedMatch = role === "secretary" ? undefined : sectionMatches.find(match => match.id === requestedMatchId && (!requestedTeamId || match.teamId === requestedTeamId) && teams.some(team => team.id === match.teamId));
  const basePath = scopeBasePath ?? `/${section.replace(/_/g, "-")}/campionati`;
  const sourceUrl = activeOption?.championship.sourceProvider === "lnd" && /^https:\/\/(?:[a-z0-9-]+\.)*lnd\.it(?:[/:?#]|$)/i.test(activeOption.championship.sourceUrl??"") ? activeOption.championship.sourceUrl : null;
  useEffect(() => {
    if (requestedMatchId && selectedMatch) document.getElementById("championship-match-sheet")?.scrollIntoView({ block: "start" });
  }, [requestedMatchId, selectedMatch?.id]);


  return (
    <ChampionshipClubNames.Provider value={clubNames}>
    <div className="min-w-0 space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <Trophy className="h-5 w-5 text-primary" />
            <Badge variant="secondary">{SECTION_LABELS[section]}</Badge>
          </div>
          {!embedded && <h1 className="text-2xl font-bold tracking-tight">Campionati e Classifiche</h1>}
          <p className="text-sm text-muted-foreground">Calendario completo del girone, prossima giornata, risultati e classifica.</p>
        </div>
        <div className="flex flex-wrap gap-2">
        {!embedded && ["admin","director","secretary","sporting_director","technical_director"].includes(role??"")&&<Button variant="outline" asChild><Link href={requestedTeam ? `/${section.replace(/_/g,"-")}/calendari/${requestedTeam.id}?phase=campionato&importPdf=federal` : `/${section.replace(/_/g,"-")}/programmazione-gare`}>Calendario FTB / Importa PDF</Link></Button>}
        {sourceUrl && <Button variant="outline" asChild><a href={sourceUrl} target="_blank" rel="noopener noreferrer">Apri fonte LND</a></Button>}
        <Button type="button" className="gap-2" onClick={() => setSyncOpen(true)}>
          <RefreshCw className="h-4 w-4" />
          Sincronizza LND
        </Button>
        {canDeleteActive && activeOption && <Button type="button" variant="outline" className="text-destructive" onClick={() => setChampionshipToDelete(activeOption.championship)}>
          Elimina campionato
        </Button>}
        </div>
      </div>

      {section === "settore_giovanile" && <div className="flex flex-wrap items-center gap-2">
        {requestedTeamId && (onClearTeam ? <Button variant="outline" onClick={onClearTeam}>Tutti i campionati</Button> : <Link href={basePath} className="rounded border px-3 py-2 text-sm">Tutti i campionati</Link>)}
        {requestedTeam && <>
          <Link href={`/settore-giovanile/calendari/${requestedTeam.id}?phase=tornei`} className="rounded border px-3 py-2 text-sm">Tornei</Link>
          <Link href={`/settore-giovanile/calendari/${requestedTeam.id}?phase=amichevoli`} className="rounded border px-3 py-2 text-sm">Amichevoli</Link>
        </>}
        {requestedTeam && <Badge variant="outline">{requestedTeam.name}</Badge>}
      </div>}
      {(matchesError || teamsError) && <p role="alert" className="rounded border p-3 text-sm text-destructive">Impossibile caricare le schede interne. Il calendario del girone resta consultabile; riprova prima di aprire una scheda.</p>}
      {requestedMatchId && !isMatchesLoading && !isTeamsLoading && !matchesError && !teamsError && <section id="championship-match-sheet" aria-label="Scheda partita del campionato" className="min-w-0 space-y-2">
        <Button type="button" variant="outline" onClick={() => { const next = new URLSearchParams(search); next.delete("openMatchId"); setLocation(`${basePath}?${next}`); }}>Chiudi scheda partita</Button>
        {selectedMatch?.teamId ? <TeamCalendar key={selectedMatch.id} overrideTeamId={selectedMatch.teamId} detailMatchId={selectedMatch.id} />
          : <p role="alert" className="rounded border p-3 text-sm text-destructive">Scheda non disponibile per la squadra e il settore selezionati.</p>}
      </section>}
      <LndSyncDialog
        key={activeOption?.key??section}
        section={section}
        open={syncOpen}
        onOpenChange={setSyncOpen}
        initialUrl={activeOption?.championship.sourceUrl}
        teamId={requestedTeam?.id ?? activeOption?.championship.teamId ?? null}
      />
      <Dialog open={championshipToDelete !== null} onOpenChange={open => { if (!open && !deleteChampionship.isPending) setChampionshipToDelete(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Elimina campionato</DialogTitle>
            <DialogDescription>
              Vuoi eliminare {championshipToDelete?.title} da {SECTION_LABELS[section]}? Verranno rimossi tutti i suoi gironi, le classifiche e il collegamento LND. Le partite già registrate nel calendario FTB saranno conservate.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={deleteChampionship.isPending} onClick={() => setChampionshipToDelete(null)}>Annulla</Button>
            <Button type="button" variant="destructive" disabled={deleteChampionship.isPending || !championshipToDelete} onClick={() => { if (championshipToDelete) deleteChampionship.mutate(championshipToDelete.id); }}>Elimina campionato</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {isLoading || isMatchesLoading || isTeamsLoading || isClubLoading ? (
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground">Caricamento campionati...</CardContent>
        </Card>
      ) : error ? (
        <Card>
          <CardContent className="space-y-3 py-10 text-center">
            <p className="font-medium text-destructive">Errore nel caricamento dei campionati.</p>
            <p className="mx-auto max-w-2xl text-sm text-muted-foreground">
              Impossibile recuperare i campionati. Riprova a caricare la pagina.
            </p>
            <p className="mx-auto max-w-2xl rounded-md border bg-muted/30 p-2 text-xs text-muted-foreground">
              {error.message.slice(0, 240)}
            </p>
            {section !== "settore_giovanile" && <Button type="button" variant="outline" onClick={() => { window.location.href = `/${section.replace(/_/g,"-")}/matches`; }}>
              Apri gestione partite
            </Button>}
          </CardContent>
        </Card>
      ) : !activeOption ? (
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground">
            Nessun campionato disponibile. Usa Sincronizza LND per collegare il campionato.
          </CardContent>
        </Card>
      ) : (
        <>
          {groupOptions.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {groupOptions.map((option) => (
                <Button
                  key={option.key}
                  type="button"
                  size="sm"
                  variant={option.key === activeOption.key ? "default" : "outline"}
                  onClick={() => { setSelectedKey(option.key); const next = new URLSearchParams(search); next.set("championshipId", String(option.championship.id)); next.set("groupId", String(option.group.id)); setLocation(`${basePath}?${next}`); }}
                  className="shrink-0"
                >
                  {option.championship.title} · {option.group.name}
                </Button>
              ))}
            </div>
          )}
          <ChampionshipView championship={activeOption.championship} group={activeOption.group} />
        </>
      )}
    </div>
    </ChampionshipClubNames.Provider>
  );
}

import { TeamPhoto } from "@/components/team-photo";
import { SchoolMatchReferto } from "@/components/calendar/PiccoliAmiciReferto";
import { matchRefertoModel, type MatchRefertoModel } from "@workspace/api-zod";
import { DashboardNextEvent } from "@/components/dashboard/DashboardNextEvent";
import { DashboardShortcut } from "@/components/dashboard/DashboardShortcut";
import { MemberAvailabilityShortcut } from "@/components/dashboard/MemberAvailabilityShortcut";
import { CallupRulesCard } from "@/components/dashboard/CallupRulesCard";
import {upcomingFirst, isUpcomingMatch} from "@/lib/match-presentation";
import { CompactMatchHeading, CompactMatchDetails } from "@/components/calendar/CompactMatch";
import LineupSheetDownload from "@/components/calendar/LineupSheetDownload";
import { AttendanceRegister } from "@/components/training/AttendanceRegister";
import { useState } from "react";
import { analyseMatchReport, type MatchReport, type MatchRotationSummary } from "@workspace/api-zod";
import { MatchRotationComparison } from "@/components/calendar/MatchRotationComparison";
import { MatchReportEditor, MatchReportLineups, MatchReportReviewSummary, MatchReportSummary } from "./calendari/MatchReportEditor";
import { ScrollableSelect } from "@/components/ui/scrollable-select";
import { DisclosureSummary } from "@/components/ui/disclosure-summary";
import { TeamManagerPlayers } from "@/components/calendar/TeamManagerPlayers";
import type { ManagerPlayer } from "@/lib/team-manager-player-status";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useLocation, useSearch } from "wouter";
import { CalendarDays, Users, ClipboardList, FilePenLine, ListChecks } from "lucide-react";
import { managerTrainingEvents, type ManagerTrainingCalendar } from "@/lib/team-manager-training-calendar";
import { TeamManagerComparison } from "@/components/calendar/TeamManagerComparison";
import { TeamManagerCalendar } from "@/components/calendar/TeamManagerCalendar";
import { ActivityFieldInfo } from "@/components/calendar/ActivityFieldInfo";
import { useAuth } from "@/hooks/use-auth";
import { withApi } from "@/lib/api-base";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { reportLineupAt } from "@/lib/match-period-rotation";

type Player = ManagerPlayer & { teamName?: string };
type Team = {id:number;name:string;category:string|null;clubSection:string};
type Match = {preparationStatus?:"empty"|"partial"|"complete";rotation?:MatchRotationSummary;reportRotation?:MatchRotationSummary;reportPlayers?:Pick<Player,"id"|"firstName"|"lastName">[];report?:MatchReport;review?:{confirmedAt:string;report?:MatchReport;notes?:string};id:number;opponent:string;date:string;location:string|null;competition:string|null;homeAway:string;result:string|null;convocationAt:string|null;convocationPlace:string|null;isPostponed:boolean;rescheduleDate:string|null;rescheduleTbd:boolean;callups:Pick<Player,"id"|"firstName"|"lastName">[]};
type Training = {id:number;title:string;scheduledAt:string;location:string|null;durationMinutes:number|null;status:string};
type Overview = {teams:Team[];selectedTeamId:number|null;players:Player[];rosterTeams?:{ id:number; name:string }[];matches:Match[];training:Training[];trainingCalendar?:ManagerTrainingCalendar|null};
const when = (value:string|null) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString("it-IT",{weekday:"short",day:"numeric",month:"long",hour:"2-digit",minute:"2-digit"}) : "Da definire";
const matchDate = (match:Match) => match.isPostponed ? match.rescheduleTbd ? null : match.rescheduleDate : match.date;
const paths = [
  { path: "squadra", label: "Squadra", Icon: Users, summary: "" },
  { path: "convocazioni", label: "Convocazioni", Icon: ClipboardList, summary: "Convocati e ritrovi" },
  { path: "presenze", label: "Presenze", Icon: ClipboardList, summary: "Riepilogo e totali della stagione" },
  { path: "calendario", label: "Calendario generale", Icon: CalendarDays, summary: "Allenamenti, partite e presenze" },
  { path: "referti", label: "Referti gara", Icon: FilePenLine, summary: "Compila, firma e scarica" },
  { path: "distinte", label: "Distinte gara", Icon: ListChecks, summary: "Ritrova le distinte per partita" },
];

function MatchDocuments({ matches, team, model, view }: {
  matches: Match[];
  team?: Team;
  model: MatchRefertoModel | null;
  view: "referti" | "distinte";
}) {
  const isReport = view === "referti";
  const list = isReport ? model ? matches : [] : matches.filter(match => match.callups.length > 0);
  const recent = [...list].sort((a, b) => Date.parse(matchDate(b) ?? b.date) - Date.parse(matchDate(a) ?? a.date));
  return <section className="min-w-0 space-y-3">
    <h2 className="text-xl font-semibold">{isReport ? "Referti gara" : "Distinte gara"}</h2>
    {!recent.length && <p className="text-sm text-muted-foreground">
      {isReport
        ? model ? "Non ci sono ancora partite con un referto disponibile." : "Per questa annata non è disponibile un modello di referto."
        : "Le distinte compariranno qui quando avrai partite con convocati salvati."}
    </p>}
    <ul className="divide-y border-y">
      {recent.map(match => {
        const matchTitle = match.homeAway === "home" ? `${team?.name ?? ""} – ${match.opponent}` : `${match.opponent} – ${team?.name ?? ""}`;
        return <li key={match.id} className="py-3 sm:px-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="break-words font-semibold">
                  {matchTitle}
                </h3>
                <p className="text-sm text-muted-foreground">{when(matchDate(match))}{match.competition && ` · ${match.competition}`}</p>
              </div>
              {isReport && model && <SchoolMatchReferto matchId={match.id} model={model} matchTitle={matchTitle} compact />}
              {!isReport && <LineupSheetDownload matchId={match.id} />}
            </div>
          </li>;
      })}
    </ul>
  </section>;
}
function ReportConfirmation(props: { match: Match; onConfirmed: () => void; refertoModel: MatchRefertoModel | null }) {
  return <>
    {props.match.callups.length > 0 && <LineupSheetDownload matchId={props.match.id} />}
    <ReportReview match={props.match} onConfirmed={props.onConfirmed} />
    {props.refertoModel && <div aria-label="Note post-partita">
      <h3 className="text-sm font-semibold">Note post-partita</h3>
      <SchoolMatchReferto key={`${props.match.id}:${props.refertoModel}`} matchId={props.match.id} model={props.refertoModel} />
    </div>}
  </>;
}

function ReportReview({ match, onConfirmed }: { match: Match; onConfirmed: () => void }) {
  const [draft, setDraft] = useState<MatchReport | null>(null);
  const [notes, setNotes] = useState("");
  const [pendingLineup, setPendingLineup] = useState(false);
  const confirmation = useMutation({
    mutationFn: async ({ managerReport, notes }: { managerReport?: MatchReport; notes?: string }) => {
      const response = await fetch(withApi(`/api/matches/${match.id}/report-confirmation`), {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ report: match.report, managerReport, notes }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => null);
        throw new Error(error?.error ?? "Impossibile confermare il resoconto.");
      }
    },
    onSuccess: () => {
      setDraft(null);
      setNotes("");
      onConfirmed();
    },
  });
  const date = matchDate(match);
  const report = match.report;
  const rotation = match.reportRotation ?? match.rotation;
  const players = (match.reportPlayers ?? match.callups).map(player => ({ id: player.id, name: `${player.lastName} ${player.firstName}`.trim() }));
  const limits = report?.periods.map((_, index) => rotation?.units.find(unit => unit.periodIndex === index)?.formation?.capacity ?? 11) ?? [];
  const errors = report ? analyseMatchReport(report, players.map(player => player.id), limits).errors : [];
  const ready = report && !errors.length && report.periods.every(period => period.starters.length > 0) && rotation?.hasReport;
  const canReview = ready && date && Date.parse(date) +
    report.periods.reduce((sum, period) => sum + period.minutes, 0) * 60_000 <= Date.now();
  const review = match.review;
  const boundaries = report && rotation ? rotation.units.filter(unit => unit.start > 0 && unit.start < (report.periods[unit.periodIndex]?.minutes ?? 0))
    .map(unit => ({
      key: unit.key, period: unit.periodIndex, minute: unit.start,
      starters: reportLineupAt(report, unit.periodIndex, unit.start),
    })) : [];
  const reviewed = review?.report ?? report;
  const draftErrors = draft ? analyseMatchReport({ ...draft, goals: [] }, players.map(player => player.id), limits).errors : [];
  const hasChanges = draft && JSON.stringify(draft) !== JSON.stringify(report);
  return <section className="min-w-0 space-y-3 rounded-lg border p-2 sm:p-4" aria-label="Resoconto da verificare">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <h3 className="text-base font-semibold">Resoconto</h3>
      {review && <span className="rounded-full bg-primary/10 px-2 py-1 text-xs font-medium text-primary">
        {review.report ? "Avallato con differenze" : "Avallato dal dirigente"}
      </span>}
    </div>
    {match.result && <p className="text-sm">Risultato finale <strong>{match.result}</strong></p>}
    {!report && <p className="text-muted-foreground">In attesa che il mister salvi e confermi il resoconto.</p>}
    {report && !ready && <p role="status" className="text-sm text-amber-700 dark:text-amber-300">
      Il resoconto del mister richiede una verifica prima dell’avallo. {errors[0] ?? "Controlla gli schieramenti di tutti i tempi e le convocazioni."}
    </p>}
    {report && ready && !canReview && !review && <p className="text-muted-foreground">L’avallo è disponibile a partita conclusa.</p>}
    {report && rotation && !draft && <>
      <MatchReportLineups rotation={rotation} report={reviewed} coachReport={report} players={players} />
      {review && reviewed
        ? <MatchReportReviewSummary report={report} reviewed={reviewed} players={players} limit={limits} rotation={rotation} notes={review.notes} />
        : <MatchReportSummary report={report} rotation={rotation} players={players} limit={limits} manualChangesOnly />}
    </>}
    {report && rotation && draft && <fieldset className="min-w-0 space-y-3" disabled={confirmation.isPending}>
      <MatchReportEditor value={draft} onChange={setDraft} players={players} limit={limits} rotation={rotation}
        planned={null} coachReport={report} boundaries={boundaries} onPendingLineupChange={setPendingLineup} />
      <label className="block text-sm">Nota del dirigente
        <Textarea className="mt-1" value={notes} onChange={event => setNotes(event.target.value)} maxLength={2000} rows={2} />
      </label>
    </fieldset>}
    {confirmation.isSuccess && !review && <p role="status" className="text-primary">Avallo registrato.</p>}
    {report && canReview && !review && !confirmation.isSuccess && <div className="flex flex-wrap gap-2">
      {draft ? <>
        <Button type="button" disabled={confirmation.isPending || pendingLineup || !!draftErrors.length || (!hasChanges && !notes.trim())}
          onClick={() => confirmation.mutate({ managerReport: hasChanges ? draft : undefined, notes })}>
          {hasChanges ? "Salva e avalla con differenze" : "Salva nota e avalla"}
        </Button>
        <Button type="button" variant="outline" disabled={confirmation.isPending} onClick={() => {
          setDraft(null); setNotes(""); setPendingLineup(false); confirmation.reset();
        }}>Annulla correzioni</Button>
      </> : <>
        <Button type="button" disabled={confirmation.isPending} onClick={() => confirmation.mutate({})}>Conferma resoconto del mister</Button>
        <Button type="button" variant="outline" disabled={confirmation.isPending} onClick={() => {
          confirmation.reset();
          setDraft(report);
        }}>Apporta modifiche</Button>
      </>}
    </div>}
    {confirmation.error && <p role="alert" className="text-destructive">{confirmation.error.message}</p>}
  </section>;
}
export default function TeamManagerArea() {
  const {club,user,section} = useAuth();
  const [location,setLocation] = useLocation(); const search=useSearch(); const params=new URLSearchParams(search);
  const teamId=params.get("teamId") ?? ""; const view=location.split("/")[2] ?? "";
  const rosterQuery = new URLSearchParams();
  if (teamId) rosterQuery.set("teamId", teamId);
  if (view === "squadra") rosterQuery.set("photos", "1");
  const {data,error,isLoading,refetch}=useQuery<Overview>({queryKey:["/api/dirigenti/overview",club?.id,user?.id,section,rosterQuery.toString()],queryFn:async()=>{const response=await fetch(withApi(`/api/dirigenti/overview${rosterQuery.size ? "?" + rosterQuery : ""}`),{credentials:"include"});if(!response.ok)throw new Error("Impossibile caricare le squadre assegnate. Riprova o verifica l'assegnazione con la società.");return response.json();}});
  const team=data?.teams.find(item=>item.id===data.selectedTeamId);
  const href = (path = "") => `/dirigenti${path ? `/${path}` : ""}${data?.selectedTeamId ? `?teamId=${data.selectedTeamId}` : ""}`;
  const documentsView = view === "referti" || view === "distinte";
  if(isLoading)return <p role="status" className="py-12 text-center text-muted-foreground">Caricamento area dirigenti...</p>;
  if(error)return <div role="alert" className="mx-auto max-w-2xl space-y-3 rounded-xl border bg-card p-5"><p>{error.message}</p><button type="button" className="rounded-lg border px-4 py-2" onClick={()=>void refetch()}>Riprova</button></div>;
  if (!data) return null;
  const events=(data.matches??[]).map(item=>({id:`match-${item.id}`,title:`Partita vs ${item.opponent}`,kind:"Partita",date:matchDate(item),location:item.location})).filter(item=>item.date && Number.isFinite(Date.parse(item.date))).sort((a,b)=>Date.parse(a.date!)-Date.parse(b.date!));
  const refertoModel = team?.clubSection === "scuola_calcio" ? matchRefertoModel(team.name, team.category) : null;
  const matchReports = data.matches.filter(match => match.callups.length > 0 || !!match.report ||
    (refertoModel && Date.parse(matchDate(match) ?? "") <= Date.now()));
  const now = new Date();
  const end = new Date(now.getTime() + 45 * 86400000);
  const nextTraining = !view ? managerTrainingEvents(data.trainingCalendar, data.training, now, end)
    .find(event => event.date && new Date(event.date) >= now && !["cancelled", "relocated"].includes(event.status ?? "")) : undefined;
  const nextMatch = !view ? events.find(event => event.date && new Date(event.date) >= now) : undefined;
  return <div className={"mx-auto space-y-5 "+(["convocazioni","presenze","referti","distinte"].includes(view)?"max-w-6xl":view==="calendario"?"max-w-3xl":"max-w-2xl")}>
    {view !== "calendario" && <div><h1 className="text-2xl font-bold">Area Dirigenti</h1><p className="mt-1 text-sm text-muted-foreground">{club?.name} · Dirigente accompagnatore</p></div>}
    {Boolean(data?.teams.length)&&<label className="block space-y-2 text-sm font-medium">Squadra<ScrollableSelect aria-label="Squadra assegnata" value={data?.selectedTeamId??""} onValueChange={event=>{const next=new URLSearchParams(search);next.set("teamId",event);setLocation(`${location}?${next}`);}} className="block min-h-11 w-full rounded-xl border bg-background px-3">{data?.teams.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</ScrollableSelect></label>}
    {(!view||view==="squadra")&&data.selectedTeamId&&<TeamPhoto key={data.selectedTeamId} teamId={data.selectedTeamId} name={team?.name??"Annata"} cover titleHref={!view?href("squadra"):undefined}/>}
    {!documentsView && view !== "calendario" && <nav aria-label="Scorciatoie area dirigenti" className="grid auto-rows-fr grid-cols-2 gap-3">
      <MemberAvailabilityShortcut />
      {paths.map(({path,label,Icon,summary}) => <DashboardShortcut key={path} href={href(path)} icon={Icon} title={label}
        summary={path === "squadra" ? `${data.players.length} atleti` : summary} />)}
    </nav>}
    {documentsView && <Link href={href()} className="inline-flex text-sm font-medium text-primary underline-offset-4 hover:underline">Torna al cruscotto</Link>}
    {(!view || view === "convocazioni") && data?.selectedTeamId && <CallupRulesCard teamId={data.selectedTeamId} />}
    {!data?.teams.length && view!=="calendario"?<div className="rounded-2xl border bg-card p-5 text-sm text-muted-foreground">Nessuna squadra assegnata in questa sezione. Chiedi alla società di associarti alla squadra dalla sezione Membri.</div>:!view?<>{nextTraining?.date && <DashboardNextEvent kind="training" title={nextTraining.title} team={team?.name} date={nextTraining.date} href={href("calendario")}><ActivityFieldInfo date={nextTraining.date} teamId={data.selectedTeamId} location={nextTraining.location} showMap={false}/></DashboardNextEvent>}
      {nextMatch?.date && <DashboardNextEvent kind="match" title={nextMatch.title.replace(/^Partita /, "")} team={team?.name} date={nextMatch.date} href={href("calendario")}><ActivityFieldInfo date={nextMatch.date} matchId={Number(nextMatch.id.replace("match-",""))} location={nextMatch.location} showMap={false}/></DashboardNextEvent>}</>:documentsView ? <MatchDocuments matches={matchReports} team={team} model={refertoModel} view={view} /> :view==="presenze"?<AttendanceRegister lockTeam compactOverview key={data.selectedTeamId} initialTeamId={String(data.selectedTeamId)} />:view==="calendario"?<TeamManagerCalendar key={data.selectedTeamId} events={events} training={data.training} trainingCalendar={data.trainingCalendar} teamId={data.selectedTeamId}/>:view==="convocazioni"?<section className="space-y-3"><h2 className="text-lg font-semibold">Convocazioni</h2>{upcomingFirst(matchReports).map((match,index)=><article key={match.id} className="compact-match-card border bg-card"><CompactMatchHeading preparationStatus={match.preparationStatus} nextMatch={index===0&&isUpcomingMatch(match)} date={matchDate(match)} home={match.homeAway==="home"?team?.name:match.opponent} away={match.homeAway==="home"?match.opponent:team?.name} result={match.result} metadata={<><span className="match-location-tag rounded border">{match.homeAway==="home"?"Casa":"Trasferta"}</span>{match.competition&&<span>{match.competition}</span>}{match.isPostponed&&<span className="text-amber-700">Rinviata</span>}{match.location&&<span>{match.location}</span>}</>} indicators={<span>{match.callups.length} convocati</span>}/><CompactMatchDetails label="Convocazione, ritrovo e minutaggi"><div className="space-y-3 border-t p-4 text-sm"><p>Campo: {match.location||"Da definire"}</p>{match.homeAway==="home"&&<ActivityFieldInfo date={matchDate(match)} matchId={match.id}/>}<p>Ritrovo: {when(match.convocationAt)}</p><p className="break-words">Luogo convocazione: {match.convocationPlace||"Da definire"}</p><ul className="divide-y rounded-xl border px-3">{match.callups.map(player=><li key={player.id} className="py-2">{player.lastName} {player.firstName}</li>)}</ul><ReportConfirmation key={match.id} refertoModel={refertoModel} match={match} onConfirmed={() => void refetch()}/>{match.rotation&&<details className="rounded-lg border p-2"><DisclosureSummary className="font-medium">Minutaggio e lavagne del piano</DisclosureSummary><div className="mt-3"><MatchRotationComparison summary={match.rotation} showActual={false}/></div></details>}<TeamManagerComparison teamId={data.selectedTeamId!} matchId={match.id} date={matchDate(match)}/></div></CompactMatchDetails></article>)}{!matchReports.length&&<p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">Nessuna convocazione disponibile.</p>}</section>:<section className="space-y-3"><h2 className="text-lg font-semibold">{team?.name}</h2><p className="text-sm text-muted-foreground">{data.rosterTeams && data.rosterTeams.length > 1 ? "Rosa congiunta · " + data.rosterTeams.map(item => item.name).join(" e ") : "Rosa principale"} · {data.players.length} giocatori</p><TeamManagerPlayers key={data.selectedTeamId} players={data.players}/></section>}
  </div>;
}

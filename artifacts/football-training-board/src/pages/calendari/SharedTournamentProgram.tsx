import { useGetMyClub } from "@workspace/api-client-react";
import { parseMatchCalendarPdfFile, parseMatchCalendarPdfFileClone, parseTournamentImageFile, parseTournamentImageFileClone, buildPdfImportSearchTerms } from "@/lib/match-calendar-pdf";
import { mergeSharedTournamentImport } from "@/lib/shared-tournament-import";
import { isSharedRoundRobinFixture, recalculateSharedTournament } from "@/lib/shared-tournament-recalculation";
import { TournamentFixtureDisclosure } from "@/components/calendar/TournamentFixtureDisclosure";
import { useTournamentSocietyChoice } from "@/components/calendar/use-tournament-society-choice";
import { canManageFieldLayouts, misplacedTournamentPitches, tournamentPitchGrid, type SharedTournamentPhase, type TournamentInformation, type TournamentPlanning } from "@workspace/api-zod";
import { tournamentInformationSections } from "./TournamentInformationFields";
import TournamentFieldBoard, { TournamentFieldMap } from "./TournamentFieldBoard";
import { buildTextPdfBlob, tournamentPdfLogo } from "@/lib/callup-pdf";
import { downloadExport } from "@/lib/export-download";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { ActionableAlert, type AlertAction } from "@/components/ActionableAlert";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { withApi } from "@/lib/api-base";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollableSelect } from "@/components/ui/scrollable-select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
type Entry = {
  tournamentPhaseId?: string;
  finalsPolicy?: "program-only";
  id: string;
  date: string;
  homeTeam: string;
  awayTeam: string;
  phase: string;
  group: string;
  field?: string;
  ownSide: "none" | "home" | "away";
  matchId?: number;
};
async function request<T>(
  url: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const r = await fetch(withApi(url), {
    method,
    credentials: "include",
    ...(body
      ? {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const data = await r.json();
  if (!r.ok) throw Object.assign(Error(data.error ?? "Operazione non riuscita"), { data });
  return data;
}
const localInput = (date: string) => {
  const d = new Date(date);
  if (!Number.isFinite(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const emptyPlanning: TournamentPlanning = { invitedTeams: [], namedFields: [], layout: null };
const cleanNames = (names: string[]) => [...new Set(names.map(name => name.trim()).filter(Boolean))];
const teamKey = (name: string) => name.trim().replace(/\s+/g, " ").toLocaleLowerCase("it");
function invitedFromProgram(program: Entry[], invited: string[]) {
  const ownNames = new Set(program.flatMap(entry => entry.ownSide === "home" ? [teamKey(entry.homeTeam)] : entry.ownSide === "away" ? [teamKey(entry.awayTeam)] : []));
  const actual = program.filter(entry => entry.finalsPolicy !== "program-only" || isSharedRoundRobinFixture(entry)).flatMap(entry => [entry.homeTeam, entry.awayTeam]);
  return [...new Map(cleanNames([...invited, ...actual]).filter(name => !ownNames.has(teamKey(name))).map(name => [teamKey(name), name])).values()];
}
const programmeDate = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", dateStyle: "full" });
const programmeTime = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" });

function TournamentTeamSelect({ id, label, value, options, onChange }: {
  id: string; label: string; value: string; options: string[]; onChange: (value: string) => void;
}) {
  const [custom, setCustom] = useState(false);
  return <div className="min-w-0 space-y-1">
    <Label htmlFor={id}>{label}</Label>
    {custom ? <div className="flex flex-wrap gap-2">
      <Input id={id} required maxLength={250} value={value} onChange={event => onChange(event.target.value)} />
      <Button type="button" size="sm" variant="outline" onClick={() => setCustom(false)}>Scegli dall’elenco</Button>
    </div> : <select id={id} required value={value} className="block h-10 w-full rounded-md border bg-background px-2 text-sm" onChange={event => {
      if (event.target.value === "__custom_team__") {
        onChange("");
        setCustom(true);
      } else onChange(event.target.value);
    }}>
      <option value="">Seleziona squadra</option>
      {cleanNames([...options, value]).map(name => <option key={name} value={name}>{name}</option>)}
      <option value="__custom_team__">Scrivi un altro nome…</option>
    </select>}
  </div>;
}
export default function SharedTournamentProgram({
  id,
  teamId,
  teamName,
  tournamentName,
  location,
  information,
  startDate,
  endDate,
  phases,
  canManage,
  basePath,
  informationPanel,
  resultsPanel,
  callupsPanel,
}: {
  id: number;
  teamId: number;
  teamName: string;
  tournamentName: string;
  location?: string;
  information?: TournamentInformation;
  startDate: string;
  endDate?: string | null;
  phases: SharedTournamentPhase[];
  canManage: boolean;
  basePath: string;
  informationPanel: React.ReactNode;
  resultsPanel?: React.ReactNode;
  callupsPanel?: React.ReactNode;
}) {
  const { club, user, role } = useAuth();
  const search = useSearch();
  const [,navigate] = useLocation();
  const tournamentSocietyChoice = useTournamentSocietyChoice();
  const { data: myClub, isLoading: clubLoading } = useGetMyClub();
  const fileInput = useRef<HTMLInputElement>(null);
  const [importNotice, setImportNotice] = useState("");
  const qc = useQueryClient(),
    key = ["shared-program", id, teamId, club?.id, user?.id, role];
  const query = useQuery({
    queryKey: key,
    queryFn: () =>
      request<{ program: Entry[]; revision: number; planning?: TournamentPlanning | null }>(
        `/api/shared-tournaments/${id}/program?teamId=${teamId}`,
      ),
  });
  const [revision, setRevision] = useState(0);
  const [open, setOpen] = useState(false),
    [draft, setDraft] = useState<Entry[]>([]);
  const [planning, setPlanning] = useState<TournamentPlanning>(emptyPlanning);
  const [paused,setPaused] = useState(false);
  const resumeToken = `${id}-${teamId}`;
  const resumeKey = `ftb:resume-tournament:${club?.id}:${user?.id}:${role}:${resumeToken}`;
  const [replacementSource, setReplacementSource] = useState("");
  const [replacementName, setReplacementName] = useState("");
  const [replacementError, setReplacementError] = useState("");
  const [removeTeams, setRemoveTeams] = useState<string[]>([]);
  const [recalculation, setRecalculation] = useState<{ result: ReturnType<typeof recalculateSharedTournament>; sourceDraft: Entry[]; sourceInvited: string[] } | null>(null);
  const [view, setView] = useState<"program" | "fields" | "information" | "results" | "callups">("program");
  const [dayFilter,setDayFilter]=useState("");
  const [onlyOwn,setOnlyOwn]=useState(false);
  const programmeDay=(value:string)=>new Date(value).toLocaleDateString("sv-SE",{timeZone:"Europe/Rome"});
  const programmeDays=[...new Set((query.data?.program??[]).map(entry=>programmeDay(entry.date)))].sort();
  const visibleProgram=(query.data?.program??[]).filter(entry=>(!dayFilter||programmeDay(entry.date)===dayFilter)&&(!onlyOwn||entry.ownSide!=="none"));
  const [editFields, setEditFields] = useState(false);
  const [exporting, setExporting] = useState(false);
  const savedPlanning = query.data?.planning ?? emptyPlanning;
  const draftFields = cleanNames([...planning.namedFields, ...(planning.layout ? tournamentPitchGrid(planning.layout).pitches.map(pitch => pitch.name) : [])]);
  const teamSuggestions = cleanNames([club?.name || teamName, ...planning.invitedTeams, ...draft.flatMap(entry => [entry.homeTeam, entry.awayTeam])]);
  const participants = invitedFromProgram(draft, planning.invitedTeams);
  const activeRemoval = removeTeams.filter(name => participants.includes(name));
  const staleRecalculation = !!recalculation && (recalculation.sourceDraft !== draft || recalculation.sourceInvited !== planning.invitedTeams);
  function previewRecalculation() {
    setReplacementError("");
    try { setRecalculation({ result: recalculateSharedTournament(draft, activeRemoval, planning.invitedTeams), sourceDraft: draft, sourceInvited: planning.invitedTeams }); }
    catch (error) { setReplacementError(error instanceof Error ? error.message : "Impossibile ricalcolare il programma."); }
  }
  function applyRecalculation() {
    if (!recalculation || staleRecalculation || recalculation.result.program.length > 250) return;
    setDraft(recalculation.result.program);
    setPlanning(old => ({ ...old, invitedTeams: recalculation.result.invited }));
    setRemoveTeams([]); setRecalculation(null); setReplacementSource(""); setReplacementName(""); setReplacementError("");
  }
  const replacementCount = draft.filter(entry => [entry.homeTeam, entry.awayTeam].some(name => teamKey(name) === teamKey(replacementSource))).length;
  function replaceTeam() {
    const source = teamKey(replacementSource), name = replacementName.trim();
    if (!source || !name || name.length > 120 || teamKey(name) === source) { setReplacementError("Indica una nuova società valida."); return; }
    if (teamSuggestions.some(team => teamKey(team) === teamKey(name))) { setReplacementError("La società è già presente nel programma. Scegli una società diversa."); return; }
    setDraft(old => old.map(entry => ({ ...entry, homeTeam: teamKey(entry.homeTeam) === source ? name : entry.homeTeam, awayTeam: teamKey(entry.awayTeam) === source ? name : entry.awayTeam })));
    setPlanning(old => ({ ...old, invitedTeams: cleanNames([...old.invitedTeams.filter(team => teamKey(team) !== source), name]) }));
    setReplacementSource(""); setReplacementName(""); setReplacementError("");
    setRemoveTeams([]); setRecalculation(null);
  }
  const invalidPlanning = cleanNames(planning.invitedTeams).some(name => name.length > 120) || cleanNames(planning.invitedTeams).length > 100 ||
    cleanNames(planning.namedFields).some(name => name.length > 100) || cleanNames(planning.namedFields).length > 50;
  const invalidFieldPositions = planning.layout ? misplacedTournamentPitches(planning.layout).size > 0 : false;
  async function exportProgramme() {
    if (!query.data) return;
    setExporting(true);
    const entries = [...query.data.program].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    const layout = savedPlanning.layout;
    const pitches = layout ? tournamentPitchGrid(layout).pitches : [];
    const teams = cleanNames([...savedPlanning.invitedTeams, ...entries.flatMap(entry => [entry.homeTeam, entry.awayTeam])]);
    const fields = cleanNames([...savedPlanning.namedFields, ...pitches.map(pitch => pitch.name), ...entries.map(entry => entry.field ?? "")]);
    const dateRange = (first: string, last?: string | null) => last && last !== first ? `${first} - ${last}` : first;
    const dates = phases.length ? phases.map(phase => `${phase.name}: ${dateRange(phase.startDate, phase.endDate)}`) : [dateRange(startDate, endDate)];
    try { const logo = await tournamentPdfLogo(myClub?.logoUrl);
    const blob = buildTextPdfBlob([
      { heading: tournamentName, lines: [teamName, ...dates, location, information?.address].filter((line): line is string => !!line) },
    ], layout ? { width: layout.length, height: layout.width, pitches } : undefined, {
      schedule: entries.map(entry => ({
        date: programmeDate.format(new Date(entry.date)), time: programmeTime.format(new Date(entry.date)),
        field: entry.field || "Da assegnare", home: entry.homeTeam, away: entry.awayTeam,
        stage: [entry.phase, entry.group].filter(Boolean).join(" / "),
      })),
      roster: [
        { heading: "Squadre", lines: teams.length ? teams : ["Squadre da definire"] },
        { heading: "Campi", lines: fields.length ? fields.map(name => { const index = pitches.findIndex(pitch => pitch.name === name); const field = layout?.mixedFields?.[index]; return field ? `${name} · ${field.format === "custom" ? "Spazio libero" : `${field.format} contro ${field.format}`} · ${field.fieldLength} × ${field.fieldWidth} m` : name; }) : ["Campi da definire"] },
      ],
      information: tournamentInformationSections(information),
      logo,
      clubName: myClub?.name ?? club?.name,
    });
    await downloadExport(blob, `programma-torneo-${id}-${teamId}.pdf`);
    } finally { setExporting(false); }
  }
  const save = useMutation({
    meta: { inlineActionableError: true },
    mutationFn: () =>
      request(`/api/shared-tournaments/${id}/program`, "PUT", {
        teamId,
        expectedRevision: revision,
        planning: { ...planning, invitedTeams: cleanNames(planning.invitedTeams), namedFields: cleanNames(planning.namedFields) },
        program: draft.map(({ matchId, ...entry }) => entry),
      }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["shared-program", id] }),
        qc.invalidateQueries({ queryKey: ["shared-tournaments"] }),
        qc.invalidateQueries({ queryKey: ["/api/matches", teamId] }),
        qc.invalidateQueries({
          queryKey: ["/api/tournament-documents", teamId],
        }),
      ]);
      setOpen(false);
    },
  });
  const importProgram = useMutation({
    mutationFn: async (file: File) => {
      if (!query.data) throw Error("Attendi il caricamento del programma dell’annata.");
      if (file.size > 32 * 1024 * 1024) throw Error("Il documento supera 32 MB.");
      const original = structuredClone(open ? draft : query.data.program);
      const originalRevision = open ? revision : query.data.revision;
      const profile = myClub as { name?: string | null; legalName?: string | null } | undefined;
      const clubName = profile?.name?.trim() || club?.name || teamName;
      const aliases = [profile?.name, profile?.legalName].map(value => String(value ?? "").trim())
        .filter((value, index, list) => value.length >= 3 && list.findIndex(item => item.toLowerCase() === value.toLowerCase()) === index);
      const options = { teamName, clubName, clubAliases: aliases, societyHint: clubName, documentMode: "tournament" as const, unifiedTournamentProgram: true,
        searchTerms: buildPdfImportSearchTerms({ categoryLine: teamName, clubLine: clubName, teamName, clubName }) };
      const image = file.type.startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(file.name);
      if (!image && file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) throw Error("Scegli un PDF o un’immagine PNG, JPG o WebP.");
      let parsed = image ? await parseTournamentImageFile(file, options) : await parseMatchCalendarPdfFile(file, options);
      if (!parsed.recognized.length) {
        const fallback = image ? await parseTournamentImageFileClone(file, options) : await parseMatchCalendarPdfFileClone(file, options);
        if (fallback.recognized.length > parsed.recognized.length || (fallback.tournamentProgram?.length ?? 0) > (parsed.tournamentProgram?.length ?? 0)) parsed = fallback;
      }
      const selected = await tournamentSocietyChoice.choose(parsed, `Torneo: ${file.name.replace(/\.[^.]+$/, "")}`);
      if (!selected) return null;
      return { ...mergeSharedTournamentImport(selected, original, phases, clubName), revision: originalRevision, fileName: file.name };
    },
    onSuccess: result => {
      if (!result) return;
      setPlanning(old => { const base = open ? old : savedPlanning; return { ...base, invitedTeams: invitedFromProgram(result.program, base.invitedTeams) }; });
      setRevision(result.revision); setDraft(result.program); save.reset();
      setRemoveTeams([]); setRecalculation(null);
      setImportNotice(`${result.fileName} · ${teamName}: ${result.added} nuove gare, ${result.matched} già presenti.${result.correctedDates ? ` Anno riallineato alle fasi configurate per ${result.correctedDates} gare.` : ""} Verifica l’anteprima e salva per confermare.`);
      setOpen(true);
    },
  });
  const outsideDateEntries = draft.filter(entry => { const date = new Date(entry.date); if (!Number.isFinite(date.getTime())) return true;
    const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(date); return day < startDate || day > (endDate ?? startDate); });
  const missingPhaseEntries = phases.length ? draft.filter(entry => !phases.some(phase => phase.id === entry.tournamentPhaseId)) : [];
  const outsideDates = outsideDateEntries.length, missingPhase = missingPhaseEntries.length;
  function focusProgramField(id: string) {
    const control = document.getElementById(id);
    if (!control) return;
    const details = control.closest("details"); if (details) details.open = true;
    control.scrollIntoView({block:"center",behavior:"smooth"}); control.focus({preventScroll:true});
  }
  const change = (index: number, patch: Partial<Entry>) =>
    setDraft((old) =>
      old.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)),
    );
  function openEditor(fields = false) {
    if (!query.data) return;
    setRevision(query.data.revision);
    setDraft(structuredClone(query.data.program));
    setPlanning({ ...savedPlanning, invitedTeams: invitedFromProgram(query.data.program, savedPlanning.invitedTeams) });
    setReplacementSource(""); setReplacementName(""); setReplacementError("");
    setRemoveTeams([]); setRecalculation(null);
    save.reset(); importProgram.reset(); setImportNotice("");
    setEditFields(fields);
    setOpen(true);
  }
  function resumeProgram() { setPaused(false); save.reset(); setOpen(true); }
  function openErrorAction(action: AlertAction) {
    if (!action.href) return;
    if (action.kind === "tournament-results" && resultsPanel) {
      setOpen(false); setPaused(true); setView("results"); return;
    }
    const params = new URLSearchParams(action.href.split("?")[1] ?? "");
    params.set("resumeTournament",resumeToken);
    try { sessionStorage.setItem(resumeKey,JSON.stringify({draft,planning,revision,importNotice})); } catch { /* same-page state remains available */ }
    setOpen(false); setPaused(true);
    navigate(`${basePath}?${params}`);
  }
  useEffect(() => {
    const params = new URLSearchParams(search);
    if (params.get("tournamentView") === "results" && resultsPanel) setView("results");
    if (params.get("resumeTournament") !== resumeToken || params.has("openMatchId") || !query.data) return;
    try {
      const saved = sessionStorage.getItem(resumeKey);
      if (saved) {
        const snapshot = JSON.parse(saved) as {draft:Entry[];planning:TournamentPlanning;revision:number;importNotice:string};
        setDraft(snapshot.draft);setPlanning(snapshot.planning);setRevision(snapshot.revision);setImportNotice(snapshot.importNotice);
        sessionStorage.removeItem(resumeKey);
      }
      if (saved || paused) resumeProgram();
    } catch { if (paused) resumeProgram(); }
    params.delete("resumeTournament");
    navigate(`${basePath}?${params}`,{replace:true});
  },[search,query.data,resumeKey]);
  return (
    <div className="space-y-3">
      {tournamentSocietyChoice.dialog}
      {paused && !open && <Button type="button" variant="outline" onClick={resumeProgram}>Torna alla modifica del programma</Button>}
      <nav className="flex flex-wrap gap-2" aria-label="Sezioni del torneo">
        {([ ["program", "Programma"], ["fields", "Lavagna campi"], ["callups","Convocazioni"], ["results","Risultati"], ["information", "Info e documenti"] ] as const).filter(([key])=>key!=="callups"||callupsPanel).filter(([key])=>key!=="results"||resultsPanel).map(([key, label]) => (
          <Button key={key} type="button" size="sm" aria-pressed={view === key} variant={view === key ? "default" : "outline"} onClick={() => setView(key)}>{label}</Button>
        ))}
      </nav>
      {view === "information" && informationPanel}
      {view === "results" && resultsPanel}
      {view === "callups" && callupsPanel}
      {view === "fields" && <section className="space-y-3" aria-label="Lavagna campi">
        {canManage && canManageFieldLayouts(role) && <Button type="button" size="sm" variant="outline" disabled={!query.data} onClick={() => openEditor(true)}>{savedPlanning.layout ? "Modifica lavagna e numero campi" : "Configura lavagna campi"}</Button>}
        {savedPlanning.layout ? <TournamentFieldMap layout={savedPlanning.layout} /> : <p className="text-sm text-muted-foreground">Lavagna da configurare.</p>}
      </section>}
      {view === "program" && <div className="space-y-3">
      <input ref={fileInput} type="file" disabled={!canManage || importProgram.isPending || save.isPending} className="hidden" accept=".pdf,image/png,image/jpeg,image/webp" aria-label={"Carica programma di " + teamName}
        onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) importProgram.mutate(file); }} />
      {importProgram.isError && <p role="alert" className="text-sm text-destructive">{importProgram.error.message}</p>}
      <div className="flex flex-wrap justify-between gap-2">
        <h4 className="font-medium">Programma di {teamName}</h4>
        <div className="flex flex-wrap gap-2">
        {canManage && (
          <Button
            size="sm"
            disabled={!query.data || importProgram.isPending}
            onClick={() => openEditor()}
          >
            {query.data?.program.length ? "Prepara / modifica programma" : "Compila programma manualmente"}
          </Button>
        )}
        {canManage && <Button type="button" variant="outline" size="sm" disabled={!query.data || clubLoading || importProgram.isPending || save.isPending} onClick={() => fileInput.current?.click()}>
          {importProgram.isPending ? "Lettura programma…" : "Importa PDF o immagine"}
        </Button>}
        {query.data && <Button type="button" variant="outline" size="sm" disabled={exporting} onClick={() => void exportProgramme()}>{exporting ? "Preparo il PDF…" : "Scarica programma PDF"}</Button>}
        </div>
      </div>
      {savedPlanning.invitedTeams.length > 0 && <p className="text-sm"><strong>Squadre invitate</strong> · {savedPlanning.invitedTeams.join(", ")}</p>}
      {query.isLoading && <p>Caricamento programma…</p>}
      {query.isError && (
        <p role="alert">
          Programma non disponibile.{" "}
          <button onClick={() => query.refetch()}>Riprova</button>
        </p>
      )}
      {query.data?.program.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Programma da compilare. Solo le gare assegnate a questa annata
          compariranno nei suoi calendari.
        </p>
      )}
      {!!query.data?.program.length && <div className="flex flex-wrap gap-2 items-center">
        <ScrollableSelect aria-label="Giornata" value={dayFilter||"all"} onValueChange={value=>setDayFilter(value==="all"?"":value)}>
          <option value="all">Tutte le giornate</option>{programmeDays.map(day=><option key={day} value={day}>{day.split("-").reverse().join("/")}</option>)}
        </ScrollableSelect>
        <Button size="sm" variant={!onlyOwn?"default":"outline"} onClick={()=>setOnlyOwn(false)}>Tutte le gare</Button>
        <Button size="sm" variant={onlyOwn?"default":"outline"} onClick={()=>setOnlyOwn(true)}>Mie gare</Button>
        <span className="text-xs text-muted-foreground">{visibleProgram.length} gare</span>
      </div>}
      {!!visibleProgram.length && <div className="divide-y rounded-lg border bg-background">{[...visibleProgram].sort((a, b) => Date.parse(a.date) - Date.parse(b.date)).map((entry) => (
        <div
          key={entry.id}
          className="min-w-0 px-3 py-2 text-sm"
        >
          <p className="text-xs text-muted-foreground">
            {[new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", dateStyle: "short", timeStyle: "short" }).format(new Date(entry.date)), entry.field,
              phases.find(p => p.id === entry.tournamentPhaseId)?.name, entry.phase, entry.group].filter(Boolean).join(" · ")}
          </p>
          <p className="font-medium">
            {entry.homeTeam} — {entry.awayTeam}
          </p>
          {entry.matchId && role!=="secretary" && (
            <a
              className="text-primary underline"
              href={`${basePath}?phase=tornei&sharedTournament=${id}&openMatchId=${entry.matchId}`}
            >
              Apri partita
            </a>
          )}
        </div>
      ))}</div>}
      </div>}
      <Dialog open={open} onOpenChange={value => { if (!save.isPending && !importProgram.isPending) setOpen(value); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl" onOpenAutoFocus={event => {
          if (!editFields) return;
          const count = document.getElementById("tournament-layout-count");
          if (count) { event.preventDefault(); count.focus(); }
        }}>
          <DialogHeader>
            <DialogTitle>Programma · {teamName}</DialogTitle>
            <DialogDescription>
              Gironi e finali restano separati dalle altre annate. Per le gare
              fra altre società scegli Solo programma; per le finali ancora da
              assegnare usa la stessa opzione.
            </DialogDescription>
          </DialogHeader>
          {importNotice && <p role="status" className="rounded-lg border bg-muted/20 p-3 text-sm">{importNotice}</p>}
          <p className="text-sm font-medium">{draft.length} gare nel programma · {draft.filter(entry => entry.ownSide !== "none").length} gare dell’annata</p>
          {outsideDates > 0 && <div role="alert" className="space-y-1 text-sm text-destructive"><p>{outsideDates} gare fuori dalle date del torneo. Verifica le date delle gare o aggiorna i dati comuni del torneo.</p><Button type="button" size="sm" variant="outline" onClick={()=>focusProgramField(`program-date-${outsideDateEntries[0].id}`)}>Correggi data della gara</Button></div>}
          {missingPhase > 0 && <div role="alert" className="space-y-1 text-sm text-amber-700"><p>Scegli la fase del torneo per {missingPhase} gare prima di salvare.</p><Button type="button" size="sm" variant="outline" onClick={()=>focusProgramField(`program-tournament-phase-${missingPhaseEntries[0].id}`)}>Scegli fase della gara</Button></div>}
          {importProgram.isError && <p role="alert" className="text-sm text-destructive">{importProgram.error.message}</p>}
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!recalculation) save.mutate();
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor={`tournament-guests-${teamId}`}>Squadre invitate</Label>
                <Textarea id={`tournament-guests-${teamId}`} placeholder="Una squadra per riga" value={planning.invitedTeams.join("\n")}
                  onChange={event => setPlanning({ ...planning, invitedTeams: event.target.value.split("\n") })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`tournament-fields-${teamId}`}>Campi aggiunti a mano</Label>
                <Textarea id={`tournament-fields-${teamId}`} placeholder="Un campo per riga" value={planning.namedFields.join("\n")}
                  onChange={event => setPlanning({ ...planning, namedFields: event.target.value.split("\n") })} />
              </div>
            </div>
            <section className="space-y-2 rounded-lg border p-3">
              <h3 className="text-sm font-semibold">Sostituisci squadra</h3>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="space-y-1 text-sm">Squadra da sostituire<select aria-label="Squadra da sostituire" className="block h-10 w-full rounded-md border bg-background px-2" value={replacementSource} onChange={event => { setReplacementSource(event.target.value); setReplacementError(""); }}><option value="">Scegli una partecipante</option>{participants.map(name => <option key={name} value={name}>{name}</option>)}</select></label>
                <label className="space-y-1 text-sm">Nuova società<Input value={replacementName} maxLength={120} onChange={event => { setReplacementName(event.target.value); setReplacementError(""); }} placeholder="Nome della nuova partecipante" /></label>
              </div>
              <div className="flex flex-wrap items-center gap-2"><Button type="button" variant="outline" disabled={!replacementSource || !replacementName.trim() || save.isPending} onClick={replaceTeam}>Sostituisci squadra</Button>{replacementSource && <span className="text-sm text-muted-foreground">{replacementCount} gare da aggiornare</span>}</div>
              {replacementError && <p role="alert" className="text-sm text-destructive">{replacementError}</p>}
            </section>
            <section className="space-y-3 rounded-lg border p-3">
              <h3 className="text-sm font-semibold">Rimuovi squadre e ricalcola gare</h3>
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                {participants.map(name => <label key={name} className="flex items-center gap-2 rounded-md border px-2 py-2 text-sm"><input type="checkbox" checked={activeRemoval.includes(name)} onChange={event => { setRemoveTeams(old => event.target.checked ? [...old, name] : old.filter(team => team !== name)); setRecalculation(null); }} />{name}</label>)}
              </div>
              <Button type="button" variant="outline" disabled={save.isPending || importProgram.isPending || (!draft.length && !activeRemoval.length)} onClick={previewRecalculation}>Anteprima rimozione e ricalcolo{activeRemoval.length ? ` (${activeRemoval.length})` : ""}</Button>
              {recalculation && <div className="space-y-3 rounded-md border bg-muted/20 p-3">
                <h4 className="font-medium">Anteprima del nuovo programma</h4>
                <div className="grid grid-cols-3 gap-2 text-center text-sm"><div><strong>{recalculation.result.kept.length}</strong><p>Gare conservate</p></div><div className="text-destructive"><strong>{recalculation.result.removed.length}</strong><p>Gare da rimuovere</p></div><div className="text-primary"><strong>{recalculation.result.added.length}</strong><p>Nuove gare</p></div></div>
                {([ ["Gare da rimuovere", recalculation.result.removed], ["Nuovi accoppiamenti", recalculation.result.added], ["Gare conservate", recalculation.result.kept] ] as const).map(([label, entries]) => entries.length > 0 && <details key={label} open={label !== "Gare conservate"} className="space-y-1"><summary className="cursor-pointer text-sm font-medium">{label} · {entries.length}</summary><div className="max-h-48 overflow-auto rounded-md border bg-background">{entries.map(entry => <div key={entry.id} className="border-b px-2 py-1.5 text-sm last:border-b-0"><div className="font-medium">{entry.homeTeam} – {entry.awayTeam}</div><div className="text-xs text-muted-foreground">{entry.date ? `${programmeDate.format(new Date(entry.date))} · ${programmeTime.format(new Date(entry.date))}` : "Data e ora da assegnare"}{entry.field ? ` · ${entry.field}` : ""}{entry.group ? ` · ${entry.group}` : ""}</div></div>)}</div></details>)}
                {recalculation.result.unassigned > 0 && <p className="text-sm text-amber-700 dark:text-amber-300">{recalculation.result.unassigned} nuove gare richiedono data, ora e campo. Completale nell’elenco prima di salvare.</p>}
                {recalculation.result.hasOtherStages && <p className="text-sm text-muted-foreground">Finali e altri turni non a girone restano da verificare in base alle partecipanti rimaste.</p>}
                {staleRecalculation && <p role="alert" className="text-sm text-destructive">Il programma è cambiato. Ricalcola l’anteprima.</p>}
                {recalculation.result.program.length > 250 && <p role="alert" className="text-sm text-destructive">Il programma supera il limite di 250 gare.</p>}
                <div className="flex flex-wrap gap-2"><Button type="button" disabled={staleRecalculation || recalculation.result.program.length > 250} onClick={applyRecalculation}>Applica anteprima</Button><Button type="button" variant="outline" onClick={() => setRecalculation(null)}>Annulla anteprima</Button></div>
              </div>}
            </section>
            {invalidPlanning && <p role="alert" className="text-sm text-destructive">Verifica i nomi e il numero di squadre e campi. Puoi inserire fino a 100 invitate e 50 campi manuali.</p>}
            {canManageFieldLayouts(role) ? <TournamentFieldBoard layout={planning.layout} onChange={layout => setPlanning({ ...planning, layout })} /> : planning.layout && <TournamentFieldMap layout={planning.layout} />}
            <datalist id={`tournament-pitches-${teamId}`}>{draftFields.map(name => <option key={name} value={name} />)}</datalist>
            <div className="space-y-2">
            {draft.map((entry, i) => (
              <TournamentFixtureDisclosure key={entry.id} homeTeam={entry.homeTeam} awayTeam={entry.awayTeam} date={localInput(entry.date).slice(0, 10)} time={localInput(entry.date).slice(11, 16)} field={entry.field || entry.group}>
                <fieldset disabled={save.isPending || importProgram.isPending} className="grid gap-3 sm:grid-cols-2">
                  <legend className="sr-only">Gara {i + 1}</legend>
                <div>
                  <Label htmlFor={`program-date-${entry.id}`}>Data e ora</Label>
                  <Input
                    id={`program-date-${entry.id}`}
                    type="datetime-local"
                    required
                    value={localInput(entry.date)}
                    onChange={(e) => {
                      const d = new Date(e.target.value);
                      if (Number.isFinite(d.getTime()))
                        change(i, { date: d.toISOString() });
                    }}
                  />
                </div>
                <div>
                  <Label>Impegno dell’annata</Label>
                  <ScrollableSelect
                    className="w-full"
                    aria-label={`Assegnazione gara ${i + 1}`}
                    value={entry.ownSide}
                    onValueChange={(value) =>
                      change(i, { ownSide: value as Entry["ownSide"] })
                    }
                  >
                    <option value="none">Solo programma / da assegnare</option>
                    <option value="home">
                      Questa annata: squadra 1 (casa)
                    </option>
                    <option value="away">
                      Questa annata: squadra 2 (trasferta)
                    </option>
                  </ScrollableSelect>
                </div>
                <TournamentTeamSelect id={`program-home-${entry.id}`} label="Squadra 1" value={entry.homeTeam}
                  options={teamSuggestions} onChange={homeTeam => change(i, { homeTeam })} />
                <TournamentTeamSelect id={`program-away-${entry.id}`} label="Squadra 2" value={entry.awayTeam}
                  options={teamSuggestions} onChange={awayTeam => change(i, { awayTeam })} />
                {phases.length > 0 && (
                  <div>
                    <Label>Fase del torneo</Label>
                    <ScrollableSelect
                      className="w-full"
                      id={`program-tournament-phase-${entry.id}`}
                      aria-label={"Fase del torneo gara " + (i + 1)}
                      value={entry.tournamentPhaseId ?? "__choose__"}
                      onValueChange={(value) =>
                        change(i, {
                          tournamentPhaseId:
                            value === "__choose__" ? undefined : value,
                        })
                      }
                    >
                      <option value="__choose__">Scegli fase</option>
                      {phases.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} · {p.startDate} — {p.endDate}
                        </option>
                      ))}
                    </ScrollableSelect>
                  </div>
                )}
                <div>
                  <Label htmlFor={`program-phase-${entry.id}`}>
                    Gironi / turno
                  </Label>
                  <Input
                    id={`program-phase-${entry.id}`}
                    maxLength={100}
                    placeholder="Gironi, Finale…"
                    value={entry.phase}
                    onChange={(e) => change(i, { phase: e.target.value })}
                  />
                </div>
                <div>
                  <Label htmlFor={`program-group-${entry.id}`}>
                    Girone
                  </Label>
                  <Input
                    id={`program-group-${entry.id}`}
                    maxLength={100}
                    value={entry.group}
                    onChange={(e) => change(i, { group: e.target.value })}
                  />
                </div>
                <div>
                  <Label htmlFor={`program-field-${entry.id}`}>Campo</Label>
                  <Input id={`program-field-${entry.id}`} list={`tournament-pitches-${teamId}`} maxLength={100}
                    value={entry.field ?? ""} onChange={event => change(i, { field: event.target.value })} />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    if (
                      window.confirm(
                        "Rimuovere questa gara dal programma? Le partite già preparate sono protette al salvataggio.",
                      )
                    )
                      setDraft((old) => old.filter((_, index) => index !== i));
                  }}
                >
                  Rimuovi gara
                </Button>
              </fieldset>
              </TournamentFixtureDisclosure>
            ))}
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={draft.length >= 250 || save.isPending || importProgram.isPending}
              onClick={() =>
                setDraft((old) => [
                  ...old,
                  {
                    id: crypto.randomUUID(),
                    date: new Date(
                      `${phases[0]?.startDate ?? startDate}T10:00:00`,
                    ).toISOString(),
                    tournamentPhaseId: phases[0]?.id,
                    homeTeam: "",
                    awayTeam: "",
                    phase: "Gironi",
                    group: "",
                    ownSide: "none",
                  },
                ])
              }
            >
              + Aggiungi gara o finale
            </Button>
            {save.isError && <ActionableAlert error={save.error} onAction={openErrorAction}/>}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
              >
                Annulla
              </Button>
              <Button disabled={!!recalculation || save.isPending || importProgram.isPending || outsideDates > 0 || missingPhase > 0 || invalidPlanning || invalidFieldPositions}>
                {save.isPending
                  ? "Salvataggio…"
                  : "Salva programma dell’annata"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

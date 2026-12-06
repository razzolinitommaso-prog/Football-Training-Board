import { compareTeamCategories } from "@workspace/api-zod";
import {downloadExport} from "@/lib/export-download";
import {buildTextPdfBlob} from "@/lib/callup-pdf";
import "./mobile-player-table.css";
import { useAuth } from "@/hooks/use-auth";
import { useTechnicalScope } from "@/components/technical-scope";
import { withApi } from "@/lib/api-base";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { addDays, format, startOfWeek } from "date-fns";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DisclosureSummary } from "@/components/ui/disclosure-summary";
import { ScrollableSelect } from "@/components/ui/scrollable-select";

type Event = { id: number; date: string; title: string; shared?: boolean; team?: string; teamId?: number | null; teamIds?: number[] };
type Game = { called: boolean | null; minutes: number | null; plannedMinutes: number | null; playedPeriods?: number[] };
type Player = {
  id: number;
  name: string;
  team: string;
  teamId: number | null;
  birthYear?: number | null;
  attendance: Record<number, string | null>;
  games: Record<number, Game>;
};
type Register = {
  teams: { id: number; name: string }[];
  activeRosterTeams?: number[];
  teamId: number | null;
  start: string;
  through: string;
  today: string;
  canEdit: boolean;
  sessions: Event[];
  matches: Event[];
  players: Player[];
};

const labels: Record<string, string> = {
  present: "Presente",
  absent: "Assente",
  requested: "Richiesto da altra squadra",
  injured: "Infortunato",
};
const statusBadges: Record<string, { letter: string; tone: string }> = {
  present: { letter: "P", tone: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" },
  absent: { letter: "A", tone: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200" },
  requested: { letter: "R", tone: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" },
  injured: { letter: "I", tone: "bg-muted text-foreground" },
};
const romeDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit",
});
const dateKey = (date: string) => romeDate.format(new Date(date));
const shortDate = (date: string) =>
  new Date(date).toLocaleDateString("it-IT", { timeZone: "Europe/Rome", day: "numeric", month: "short" });
const calendarLabel = (date: string) => date.split("-").reverse().join("/");
const searchKey = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("it").trim();
const minuteLabel = (minutes: number | null | undefined) => {
  if (minutes == null) return "—";
  const seconds = Math.round(minutes * 60);
  return Math.floor(seconds / 60) + "′" + (seconds % 60 ? String(seconds % 60).padStart(2, "0") + "″" : "");
};

function exportCsv(title: string, rows: string[][]) {
  const csv = rows.map(row => row.map(value => {
    const safe = /^[\s]*[=+@-]/.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"', '""') + '"';
  }).join(";")).join("\r\n");
  void downloadExport(new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"}),title+".csv");
}

function attendanceLabel(player: Player, session: Event, today: string) {
  if (!(session.id in player.attendance)) return "Non applicabile";
  const status = player.attendance[session.id];
  return status ? (labels[status] ?? status) : dateKey(session.date) > today ? "In programma" : "Non registrato";
}

function callupLabel(game?: Game) {
  if (!game) return "Non applicabile";
  if (game.called == null) return "Da pubblicare";
  return game.called ? "Convocato" : "Non convocato";
}

function sumMinutes(values: (number | null | undefined)[]) {
  const available = values.filter((value): value is number => value != null);
  return available.length ? available.reduce((total, value) => total + value, 0) : null;
}

function summarize(player: Player, sessions: Event[], matches: Event[], today: string) {
  const attendance = sessions.filter(session => session.id in player.attendance);
  const recorded = attendance.map(session => player.attendance[session.id]).filter(status => status != null);
  const games = matches.flatMap(match => {
    const game = player.games[match.id];
    return game ? [game] : [];
  });
  return {
    present: recorded.filter(status => status === "present").length,
    absent: recorded.filter(status => status === "absent").length,
    justified: recorded.filter(status => status === "requested").length,
    injured: recorded.filter(status => status === "injured").length,
    missing: attendance.filter(session => player.attendance[session.id] == null && dateKey(session.date) <= today).length,
    recorded: recorded.length,
    called: games.filter(game => game.called === true).length,
    reportedCallups: games.filter(game => game.called === true && game.minutes != null).length,
    planned: sumMinutes(games.map(game => game.plannedMinutes)),
    actual: sumMinutes(games.map(game => game.minutes)),
  };
}

const statusFilters = [
  ["", "Tutti gli stati"], ...Object.entries(labels),
  ["missing", "Appello non registrato"], ["called", "Convocato"], ["reported", "Minuti effettivi registrati"],
];
const sorts = [
  ["name", "Giocatore"], ["team", "Annata"], ["present", "Presenze"],
  ["absent", "Assenze"], ["called", "Convocazioni"], ["planned", "Minuti previsti"], ["actual", "Minuti effettivi"],
] as const;
type Sort = (typeof sorts)[number][0];
const summaryHeaders = [
  "Giocatore", "Annata", "Presenze", "Appelli registrati", "% presenze", "Assenze",
  "Richiesti da altra squadra", "Infortuni", "Non registrate", "Convocazioni", "Minuti previsti", "Minuti effettivi",
];

function StatCell({ label, children }: { label: string; children: ReactNode }) {
  return <td className="px-2 py-1.5 tabular-nums">
    <span aria-hidden="true" className="mobile-cell-label hidden text-muted-foreground">{label}</span>
    {children}
  </td>;
}

export function AttendanceRegister({
  section,
  initialTeamId,
  family = false,
  lockTeam = false,
  compactOverview = false,
  attendancePath = "/attendance",
}: {
  section?: string;
  initialTeamId?: string;
  family?: boolean;
  lockTeam?: boolean;
  compactOverview?: boolean;
  attendancePath?: string;
}) {
  const { user, club, role } = useAuth();
  const scope = useTechnicalScope();
  const allowedTeams = scope.teams.filter(team => !section || team.clubSection === section);
  const [requestedTeamId, setTeamId] = useState(initialTeamId ?? "");
  const teamId = scope.enabled && !allowedTeams.some(team => String(team.id) === requestedTeamId)
    ? String(allowedTeams[0]?.id ?? "") : requestedTeamId;
  const [week, setWeek] = useState(() => startOfWeek(new Date(dateKey(new Date().toISOString()) + "T12:00:00"), { weekStartsOn: 1 }));
  const [birthYear, setBirthYear] = useState("");
  const [period, setPeriod] = useState("week");
  const [ageGroup, setAgeGroup] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState<Sort>("name");
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    let openedForPrint: HTMLDetailsElement | null = null;
    const before = () => {
      if (details.current && !details.current.open) {
        openedForPrint = details.current;
        openedForPrint.open = true;
      }
    };
    const after = () => {
      if (openedForPrint) openedForPrint.open = false;
      openedForPrint = null;
    };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);
  const params = new URLSearchParams();
  if (teamId) params.set("teamId", teamId);
  if (section) params.set("section", section);
  const { data, isPending, isError, refetch } = useQuery<Register>({
    enabled: !scope.enabled || allowedTeams.length > 0,
    queryKey: ["attendance-register", club?.id, user?.id, role, family, section, teamId],
    queryFn: async () => {
      const response = await fetch(withApi("/api/attendance-register?" + params), { credentials: "include" });
      if (!response.ok) throw new Error("Registro non disponibile");
      return response.json();
    },
    gcTime: 0,
    staleTime: 0,
    refetchOnMount: "always",
  });
  if (scope.enabled && !allowedTeams.length) return <p>Nessuna annata autorizzata in questo ambito.</p>;
  if (isPending) return <p role="status">Caricamento presenze…</p>;
  if (isError) return <div role="alert" className="flex flex-wrap items-center gap-2">
    Impossibile caricare le presenze.
    <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>Riprova</Button>
  </div>;
  if (!data.teamId) return <p>Nessuna squadra disponibile.</p>;

  const from = format(week, "yyyy-MM-dd");
  const to = format(addDays(week, 6), "yyyy-MM-dd");
  const season = period === "season";
  const periodLabel = season
    ? calendarLabel(data.start) + " – " + calendarLabel(data.through)
    : calendarLabel(from) + " – " + calendarLabel(to);
  const inPeriod = (event: Event) => {
    const date = dateKey(event.date);
    return season ? date >= data.start && date <= data.through : date >= from && date <= to;
  };
  const byDate = (a: Event, b: Event) => a.date.localeCompare(b.date);
  const sessions = data.sessions.filter(inPeriod).sort(byDate);
  const matches = data.matches.filter(inPeriod).sort(byDate);
  const candidates = data.players.filter(player => family || player.teamId === data.teamId);
  const years = [...new Set(candidates.flatMap(player => player.birthYear ? [player.birthYear] : []))].sort((a, b) => a - b);
  const activeYear = years.some(year => String(year) === birthYear) ? birthYear : "";
  const ageGroups = [...new Set(candidates.map(player => player.team))].sort((a, b) => compareTeamCategories({name:a},{name:b}));
  const activeAgeGroup = ageGroups.includes(ageGroup) ? ageGroup : "";
  const rows = candidates.filter(player => (!activeAgeGroup || player.team === activeAgeGroup) &&
    searchKey(player.name).includes(searchKey(search)) && (!activeYear || String(player.birthYear) === activeYear))
        .map(player => {
      const sessionIsOwn = (event: Event) => event.teamIds?.length ? event.teamIds.includes(player.teamId ?? -1) : !event.teamId || event.teamId === player.teamId;
      const matchIsOwn = (event: Event) => !event.teamId || event.teamId === player.teamId;
      const supplemental = new Map<number, string>();
      for (const event of sessions.filter(event => !sessionIsOwn(event) && player.attendance[event.id] != null)) {
        if (event.teamId) supplemental.set(event.teamId, event.team ?? "Altra squadra");
      }
      for (const event of matches.filter(event => !matchIsOwn(event) && player.games[event.id]?.called)) {
        if (event.teamId) supplemental.set(event.teamId, event.team ?? "Altra squadra");
      }
      return {
        player, ...summarize(player, sessions, matches, data.today),
        extra: [...supplemental].map(([id, name]) => ({ name, ...summarize(player,
          sessions.filter(event => !sessionIsOwn(event) && event.teamId === id),
          matches.filter(event => !matchIsOwn(event) && event.teamId === id), data.today) })),
        own: summarize(player, sessions.filter(sessionIsOwn), matches.filter(matchIsOwn), data.today),
      };
    })
    .filter(row => {
      if (!status) return true;
      if (status === "called") return row.called > 0;
      if (status === "reported") return row.actual !== null;
      if (status === "missing") return row.missing > 0;
      return sessions.some(session => row.player.attendance[session.id] === status);
    })
    .sort((a, b) => {
      const order = sort === "name" ? 0 : sort === "team"
        ? a.player.team.localeCompare(b.player.team, "it")
        : (b[sort] ?? -1) - (a[sort] ?? -1);
      return order || a.player.name.localeCompare(b.player.name, "it");
    });
  const registered = rows.reduce((sum, row) => sum + row.recorded, 0);
  const present = rows.reduce((sum, row) => sum + row.present, 0);
  const absent = rows.reduce((sum, row) => sum + row.absent, 0);
  const called = rows.reduce((sum, row) => sum + row.called, 0);
  const actual = sumMinutes(rows.map(row => row.actual));
  const showDates = !season && sessions.length > 0 && sessions.length <= 4;
  const fullEventName = (event: Event) => shortDate(event.date) + " · " + event.title +
    (event.shared ? " · Congiunto" : event.team ? " · " + event.team : "");
  const csvTitle = season ? "presenze-stagione-" + data.through : "presenze-" + from;
  const stats = [
    { label: "Presenze registrate", value: present + "/" + registered, className: "text-primary" },
    { label: "Assenze registrate", value: absent, className: "" },
    { label: "Convocazioni", value: called, className: "" },
    { label: "Minuti effettivi registrati", value: minuteLabel(actual), className: "" },
  ];
  const today = data.today;
  function reportRows() {
    const details = season ? [] : [
      ...sessions.map(fullEventName),
      ...matches.flatMap(match => ["Convocazione", "Minuti previsti", "Minuti effettivi"].map(label => fullEventName(match) + " · " + label)),
    ];
    const includeSupplemental = rows.some(row => row.extra.length > 0);
    return [[...summaryHeaders, ...(includeSupplemental ? ["Squadre supplementari"] : []), ...details], ...rows.map(row => [
      row.player.name, row.player.team, String(row.present), String(row.recorded),
      row.recorded ? String(Math.round(row.present / row.recorded * 100)) + "%" : "—",
      String(row.absent), String(row.justified), String(row.injured), String(row.missing), String(row.called),
      minuteLabel(row.planned), minuteLabel(row.actual),
      ...(includeSupplemental ? [row.extra.map(item => `${item.name}: ${item.present} presenze, ${item.absent} assenze, ${item.called} convocazioni, ${minuteLabel(item.planned)} previsti, ${minuteLabel(item.actual)} effettivi`).join(" · ")] : []),
      ...(season ? [] : [
        ...sessions.map(session => attendanceLabel(row.player, session, today)),
        ...matches.flatMap(match => {
          const game = row.player.games[match.id];
          return [callupLabel(game), minuteLabel(game?.plannedMinutes), minuteLabel(game?.minutes)];
        }),
      ]),
    ])];
  }

  function contributions(row: typeof rows[number], key: "present" | "absent" | "called" | "planned" | "actual") {
    const extras = row.extra.filter(item => item[key] != null && item[key] !== 0);
    if (!extras.length) return [];
    return [{ ...row.own, name: row.player.team }, ...extras].filter(item => item[key] != null && item[key] !== 0);
  }

  function breakdown(row: typeof rows[number], key: "present" | "absent" | "called" | "planned" | "actual", label?: string) {
    const display = (value: number | null) => key === "planned" || key === "actual" ? minuteLabel(value) : String(value ?? 0);
    const items = contributions(row, key);
    if (!items.length) return null;
    const detail = items.map(item => `${display(item[key])} ${item.name}`).join(" + ");
    return label ? <dd className="text-xs text-muted-foreground">{label} · {detail}</dd> : <span className="block text-xs text-muted-foreground">{detail}</span>;
  }

  function teamStat(row: typeof rows[number], key: "called" | "planned" | "actual", fallback: ReactNode) {
    const items = contributions(row, key);
    if (!items.length || items.length === 1 && row[key] !== items[0][key]) return fallback;
    return <span className="flex flex-wrap items-start gap-x-2 gap-y-1">
      {items.map((item, index) => <span key={item.name} className="flex min-w-0 items-start gap-2">
        {index > 0 && <span className="text-muted-foreground">+</span>}
        <span className="min-w-0">
          <span className="block font-medium">{key === "called" ? item[key] : minuteLabel(item[key])}</span>
          <span className="block break-words text-xs text-muted-foreground">{item.name}</span>
        </span>
      </span>)}
    </span>;
  }

  function exportReport(){exportCsv(csvTitle,reportRows());}
  function exportPdf(){
    const table=reportRows();
    const sections=[{heading:"Presenze e minutaggi",lines:[periodLabel]},...table.slice(1).map(row=>({heading:row[0]+" · "+row[1],lines:table[0].slice(2).map((label,i)=>label+": "+row[i+2])}))];
    void downloadExport(buildTextPdfBlob(sections),csvTitle+".pdf");
  }

  return (
    <div id="attendance-register-print" className="min-w-0 space-y-4">
      <style>{'@media print { body:has(#attendance-register-print) *:not(:has(#attendance-register-print)):not(#attendance-register-print):not(#attendance-register-print *) { display:none !important; } body:has(#attendance-register-print) *:has(#attendance-register-print) { display:block !important; overflow:visible !important; height:auto !important; } #attendance-register-print tr { break-inside:avoid; } }'}</style>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold">{family ? "Presenze di tuo figlio" : "Presenze e minutaggi"}</h1>
          {!family && ageGroups.length > 0 && <p className="text-sm text-muted-foreground">{ageGroups.join(" · ")}</p>}
        </div>
        {!family && !lockTeam && <ScrollableSelect aria-label="Squadra di riferimento" className="print:hidden" value={data.teamId}
          onValueChange={value => { setTeamId(value); setAgeGroup(""); }}>
          {data.teams.filter(team => !scope.enabled || allowedTeams.some(allowed => allowed.id === team.id))
            .map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
        </ScrollableSelect>}
      </div>
      <div className={family ? "min-w-0 print:hidden" : "grid min-w-0 grid-cols-2 gap-2 rounded-xl border bg-card p-3 md:grid-cols-4 print:hidden"}>
        <label className="min-w-0 space-y-1 text-xs font-medium">Periodo
          <ScrollableSelect aria-label="Periodo" className="w-full" value={period} onValueChange={setPeriod}>
            <option value="week">Settimana</option><option value="season">Stagione fino a oggi</option>
          </ScrollableSelect>
        </label>
        {!family && <>
          <label className="min-w-0 space-y-1 text-xs font-medium">Annata
            <ScrollableSelect aria-label="Annata" className="w-full" value={activeAgeGroup} onValueChange={setAgeGroup}>
              <option value="">Tutte nel registro</option>{ageGroups.map(name => <option key={name} value={name}>{name}</option>)}
            </ScrollableSelect>
          </label>
          {years.length > 0 && <label className="min-w-0 space-y-1 text-xs font-medium">Anno di nascita
            <ScrollableSelect aria-label="Anno di nascita" className="w-full" value={activeYear} onValueChange={setBirthYear}>
              <option value="">Tutti gli anni</option>
              {years.map(year => <option key={year} value={year}>{year}</option>)}
            </ScrollableSelect>
          </label>}
          <label className="min-w-0 space-y-1 text-xs font-medium">Giocatore
            <Input aria-label="Cerca giocatore" placeholder="Cerca per nome" value={search} onChange={event => setSearch(event.target.value)} />
          </label>
        </>}
        {!family && <label className="min-w-0 space-y-1 text-xs font-medium">Stato
          <ScrollableSelect aria-label="Stato" className="w-full" value={status} onValueChange={setStatus}>
            {statusFilters.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </ScrollableSelect>
        </label>}
      </div>
      {!family && <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stats.map(stat => <div key={stat.label} className="min-w-0 rounded-xl border bg-card px-3 py-2">
          <p className={"text-xl font-semibold tabular-nums " + stat.className}>{stat.value}</p>
          <p className="text-xs text-muted-foreground">{stat.label}</p>
        </div>)}
      </div>}
      <section className="min-w-0 space-y-3 rounded-xl border bg-card p-3 sm:p-4">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold">{season ? "Totali della stagione" : family ? "Riepilogo della settimana" : "Confronto per giocatore"}</h2>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              {!season && <Button type="button" variant="outline" size="icon" className="h-7 w-7 print:hidden" aria-label="Settimana precedente" onClick={() => setWeek(addDays(week, -7))}>‹</Button>}
              <span>{periodLabel}</span>
              {!season && <Button type="button" variant="outline" size="icon" className="h-7 w-7 print:hidden" aria-label="Settimana successiva" onClick={() => setWeek(addDays(week, 7))}>›</Button>}
              <span>· {sessions.length} {sessions.length === 1 ? "seduta" : "sedute"} · {matches.length} {matches.length === 1 ? "gara" : "gare"}</span>
            </div>
          </div>
          {!family && <div className="flex flex-wrap items-center gap-2 print:hidden">
            {!family && <ScrollableSelect aria-label="Ordina per" value={sort} onValueChange={value => setSort(value as Sort)}>
              {sorts.map(([value, label]) => <option key={value} value={value}>Ordina · {label}</option>)}
            </ScrollableSelect>}
            <Button type="button" variant="outline" size="sm" onClick={exportReport}>Esporta CSV</Button>
            <Button type="button" variant="outline" size="sm" onClick={exportPdf}>Scarica PDF</Button>
            <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>Stampa</Button>
          </div>}
        </header>
        {family ? (
          <ul className="divide-y">
            {rows.map(row => (
              <li key={row.player.id} className="space-y-3 py-3">
                <div>
                  <h3 className="break-words font-semibold">{row.player.name}</h3>
                  <p className="text-sm text-muted-foreground">{row.player.team}</p>
                </div>
                <dl className="grid gap-3 text-sm sm:grid-cols-2">
                  <div className="rounded-lg bg-muted/50 p-3">
                    <dt className="font-medium">Allenamenti</dt>
                    <dd>{row.recorded ? `${row.present} presenze su ${row.recorded} appelli registrati` : "Nessun appello registrato"}</dd>
                    <dd className="text-muted-foreground">{row.absent} {row.absent === 1 ? "assenza" : "assenze"}{row.missing > 0 && ` · ${row.missing} da registrare`}</dd>
                    {breakdown(row,"present","Presenze")}{breakdown(row,"absent","Assenze")}
                    {(row.justified > 0 || row.injured > 0) && <dd className="text-muted-foreground">
                      {[row.justified > 0 && `${row.justified} giustificate`, row.injured > 0 && `${row.injured} per infortunio`].filter(Boolean).join(" · ")}
                    </dd>}
                  </div>
                  <div className="rounded-lg bg-muted/50 p-3">
                    <dt className="font-medium">Partite</dt>
                    <dd>{row.called} {row.called === 1 ? "convocazione" : "convocazioni"}</dd>
                    {row.actual !== null && <dd className="text-muted-foreground">Minuti giocati: {minuteLabel(row.actual)}</dd>}
                    {row.actual === null && row.called > 0 && <dd className="text-muted-foreground">Minuti giocati non registrati</dd>}
                    {row.planned !== null && <dd className="text-muted-foreground">Minuti previsti: {minuteLabel(row.planned)}</dd>}
                    {breakdown(row,"called","Convocazioni")}{breakdown(row,"planned","Minuti previsti")}{breakdown(row,"actual","Minuti giocati")}
                  </div>
                </dl>
              </li>
            ))}
          </ul>
        ) : (
        <div role={compactOverview ? "region" : undefined} aria-label={compactOverview ? "Riepilogo presenze e minutaggi" : undefined}
          tabIndex={compactOverview ? 0 : undefined} className={compactOverview ? "max-w-full overflow-x-auto rounded-lg border print:overflow-visible" : undefined}>
        <table className={compactOverview ? "w-full min-w-[27rem] border-separate border-spacing-0 text-xs sm:text-sm" : "attendance-summary-table mobile-player-table w-full border-collapse text-sm"}>
          <thead className="bg-muted text-xs text-muted-foreground">
            <tr>
              <th scope="col" className={compactOverview ? "sticky left-0 z-10 w-28 bg-muted p-2 text-left" : "p-2 text-left"}>Giocatore / annata</th>
              {showDates && sessions.map(session => <th scope="col" key={session.id} title={fullEventName(session)} className={(compactOverview ? "" : "hidden lg:table-cell ") + "px-2 py-1.5 text-left print:table-cell"}>{shortDate(session.date)}</th>)}
              {["Presenze", "Assenze", "Convocazioni", "Min. previsti", "Min. effettivi"].map(label => <th scope="col" key={label} className="p-2 text-left">{label}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map(row => <tr key={row.player.id} className="border-b">
              <th scope="row" className={"px-2 py-1.5 text-left font-semibold " + (compactOverview ? "sticky left-0 z-10 border-b bg-card" : "")}>
                {row.player.name}<span className="block text-xs font-normal text-muted-foreground">{row.player.team}</span>
              </th>
              {showDates && sessions.map(session => {
                const badge = statusBadges[row.player.attendance[session.id] ?? ""];
                const label = attendanceLabel(row.player, session, data.today);
                const short = label === "Non applicabile" ? "N/A" : label === "Non registrato" ? "NR" : "—";
                return <td key={session.id} className={(compactOverview ? "" : "hidden lg:table-cell ") + "px-2 py-1.5 print:table-cell"}>
                  <span title={label} aria-label={label} className={"rounded px-1.5 py-0.5 text-xs font-medium " + (badge?.tone ?? "bg-muted text-muted-foreground")}>{badge?.letter ?? short}</span>
                </td>;
              })}
              <StatCell label="Presenze">{row.recorded ? row.present + "/" + row.recorded + " · " + Math.round(row.present / row.recorded * 100) + "%" : "—"}{breakdown(row,"present")}</StatCell>
              <StatCell label="Assenze">
                {row.absent}{breakdown(row,"absent")}
                {(row.justified > 0 || row.injured > 0 || row.missing > 0) && <span className="block text-[10px] text-muted-foreground">
                  {[row.justified > 0 && row.justified + " giust.", row.injured > 0 && row.injured + " inf.",
                    row.missing > 0 && row.missing + " non reg."].filter(Boolean).join(" · ")}
                </span>}
              </StatCell>
              <StatCell label="Convocazioni">{teamStat(row, "called", row.called)}</StatCell>
              <StatCell label="Min. previsti">{teamStat(row, "planned", minuteLabel(row.planned))}</StatCell>
              <StatCell label="Min. effettivi">
                {teamStat(row, "actual", <strong>{minuteLabel(row.actual)}</strong>)}
                {compactOverview && row.called > row.reportedCallups &&
                  <span className="block text-[10px] text-muted-foreground">{row.reportedCallups}/{row.called} gare</span>}
              </StatCell>
            </tr>)}
          </tbody>
        </table>
        </div>
        )}
        {!rows.length && <p className="p-2 text-sm text-muted-foreground">Nessun giocatore corrisponde ai filtri.</p>}
        {!family && <p className="text-xs text-muted-foreground">
          Percentuale sugli appelli registrati. I minuti effettivi sommano le gare con resoconto. Il trattino indica un dato mancante.
          {compactOverview && " Il conteggio sotto gli effettivi indica quante convocazioni hanno un minutaggio registrato."}
          {showDates && <span className={compactOverview ? undefined : "hidden lg:inline print:inline"}> P presente · A assente · G giustificato · I infortunato · NR non registrato · N/A fuori elenco.</span>}
        </p>}
        {!season && (sessions.length > 0 || matches.length > 0) && <details ref={details} className="rounded-lg border">
          <DisclosureSummary className="px-3 py-2 text-sm font-medium">{family ? "Dettaglio allenamenti e partite" : "Dettaglio sedute e gare"}</DisclosureSummary>
          <div className="divide-y border-t px-3">
            {sessions.map(session => <div key={session.id} className="py-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <h3 className="text-sm font-medium">{fullEventName(session)}</h3>
                {data.canEdit && <Button asChild variant="outline" size="sm" className="print:hidden"><Link href={attendancePath + "?sessionId=" + session.id}>Apri appello</Link></Button>}
              </div>
              <ul className="mt-1 grid gap-x-4 text-xs sm:grid-cols-2 lg:grid-cols-3">
                {rows.filter(row => session.id in row.player.attendance).map(({ player }) => <li key={player.id} className="py-0.5">
                  {player.name} <span className="text-muted-foreground">· {attendanceLabel(player, session, data.today)}</span>
                </li>)}
              </ul>
            </div>)}
            {matches.map(match => <div key={match.id} className="py-2">
              <h3 className="text-sm font-medium">{fullEventName(match)}</h3>
              <ul className="mt-1 grid gap-x-4 text-xs sm:grid-cols-2 lg:grid-cols-3">
                {rows.filter(row => match.id in row.player.games).map(({ player }) => {
                  const game = player.games[match.id];
                  return <li key={player.id} className="py-0.5">
                    {player.name} <span className="text-muted-foreground">· {callupLabel(game)}
                      {game.called && (" · " + minuteLabel(game.plannedMinutes) + " previsti · " + minuteLabel(game.minutes) + " effettivi")}
                      {!!game.playedPeriods?.length && ` · tempi giocati: ${game.playedPeriods.join(", ")}`}
                    </span>
                  </li>;
                })}
              </ul>
            </div>)}
          </div>
        </details>}
      </section>
      {family && <details className="rounded-xl border bg-card print:hidden">
        <DisclosureSummary className="px-3 py-2 text-sm font-medium">Filtri, download e stampa</DisclosureSummary>
        <div className="space-y-3 border-t p-3">
          <label className="block space-y-1 text-xs font-medium">Stato
            <ScrollableSelect aria-label="Stato" className="w-full" value={status} onValueChange={setStatus}>
              {statusFilters.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </ScrollableSelect>
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={exportReport}>Esporta CSV</Button>
            <Button type="button" variant="outline" size="sm" onClick={exportPdf}>Scarica PDF</Button>
            <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>Stampa</Button>
          </div>
        </div>
      </details>}
      {!family && !season && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-3 py-2 print:hidden">
        <div><h2 className="text-sm font-semibold">Totali della stagione</h2><p className="text-xs text-muted-foreground">{calendarLabel(data.start)} – {calendarLabel(data.through)}</p></div>
        <Button type="button" variant="outline" size="sm" onClick={() => setPeriod("season")}>Apri riepilogo</Button>
      </div>}
    </div>
  );
}

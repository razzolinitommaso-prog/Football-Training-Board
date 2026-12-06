import { DisclosureSummary } from "@/components/ui/disclosure-summary";
import { ParentTournamentCard, parentTournamentDays, type ParentTournament } from "@/components/parent-tournament-card";
import {ScrollableSelect} from "@/components/ui/scrollable-select";
import {MatchRotationComparison} from "@/components/calendar/MatchRotationComparison";
import { useEffect, useState } from "react";
import type { ParentActivity, ParentTrainingActivity } from "@workspace/api-zod";
import { CheckCircle2, ChevronLeft, ChevronRight, Lock, MapPin, Shirt, Trophy, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { withApi } from "@/lib/api-base";
import { appointmentOccursOn, type CalendarAppointment } from "@/lib/calendar-appointments";

async function apiFetch(path: string, options?: RequestInit) {
  const res = await fetch(withApi(`/api${path}`), {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(options?.headers ?? {}) },
    ...options,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `API error: ${res.status}`);
  return data;
}

const REASON_OPTIONS = [
  { value: "illness", label: "Malattia" },
  { value: "catechism", label: "Catechismo" },
  { value: "family", label: "Motivi familiari" },
  { value: "other", label: "Altro" },
];

function availabilityLabel(session: any) {
  const status = session.parentAvailability?.status;
  if (status === "available") return "Disponibile";
  if (status === "unavailable") return "Non disponibile";
  return "Da indicare";
}

function availabilityTone(session: any) {
  const status = session.parentAvailability?.status;
  if (status === "available") return "text-emerald-700 bg-emerald-50 border-emerald-200";
  if (status === "unavailable") return "text-red-700 bg-red-50 border-red-200";
  return "text-amber-700 bg-amber-50 border-amber-200";
}

function fmtDeadline(d?: string | null) {
  if (!d) return "";
  return new Date(d).toLocaleString("it-IT", { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

function dateKey(value?: string | Date | null) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function addMonths(date: Date, amount: number) {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

function buildCalendarDays(monthDate: Date) {
  const first = startOfMonth(monthDate);
  const mondayOffset = (first.getDay() + 6) % 7;
  const gridStart = new Date(first);
  gridStart.setDate(first.getDate() - mondayOffset);

  return Array.from({ length: 42 }, (_, index) => {
    const day = new Date(gridStart);
    day.setDate(gridStart.getDate() + index);
    return day;
  });
}

function monthTitle(date: Date) {
  return date.toLocaleDateString("it-IT", { month: "long", year: "numeric" });
}

function matchCallupLabel(match: any) {
  const ownCallup = Array.isArray(match.callUps)
    ? match.callUps.find((callup: any) => Number(callup.playerId) === Number(match.parentPlayerId))
    : null;
  const status = String(ownCallup?.status ?? match.ownCallupStatus ?? "").toLowerCase();
  if (["called", "pending"].includes(status)) return "Convocato";
  return "Non convocato";
}

function matchFilterValue(match: any) {
  const availability = match.parentAvailability?.status;
  if (availability === "unavailable") return "unavailable";
  if (!availability) return "missing";
  if (matchCallupLabel(match) === "Convocato") return "called";
  return "not_called";
}

function TrainingAvailability({ session, onUpdated }: { session: any; onUpdated: (next: any) => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [reason, setReason] = useState(session.parentAvailability?.reason ?? "illness");
  const [notes, setNotes] = useState(session.parentAvailability?.notes ?? "");
  const locked = session.parentAvailabilityLocked === true;
  const selectedStatus = session.parentAvailability?.status;

  useEffect(() => {
    setReason(session.parentAvailability?.reason ?? "illness");
    setNotes(session.parentAvailability?.notes ?? "");
  }, [session.id, session.parentAvailability?.reason, session.parentAvailability?.notes]);

  async function save(status: "available" | "unavailable") {
    setError("");
    if (locked) return;
    setSaving(true);
    try {
      const updated = await apiFetch(`/parent/training-availability/${encodeURIComponent(session.id)}/${session.parentPlayerId}`, {
        method: "PATCH",
        body: JSON.stringify({
          status,
          reason: status === "unavailable" ? reason : undefined,
          notes: status === "unavailable" ? notes : undefined,
        }),
      });
      onUpdated({
        status: updated.status,
        reason: updated.reason ?? null,
        reasonLabel: updated.reasonLabel ?? REASON_OPTIONS.find((item) => item.value === updated.reason)?.label.toLowerCase() ?? null,
        notes: updated.notes ?? null,
        updatedAt: updated.updatedAt ?? null,
      });
    } catch (err: any) {
      setError(err?.message ?? "Impossibile salvare la disponibilita.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mt-3 rounded-xl border bg-muted/20 p-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge variant="outline" className={`border ${availabilityTone(session)}`}>
          {availabilityLabel(session)}
        </Badge>
        <span className="text-[11px] text-muted-foreground">
          {locked ? (
            <span className="inline-flex items-center gap-1"><Lock className="h-3 w-3" /> Scaduta</span>
          ) : (
            <>Modificabile fino a {fmtDeadline(session.parentAvailabilityDeadline)}</>
          )}
        </span>
      </div>

      {session.parentAvailability?.status === "unavailable" && (
        <p className="text-xs text-red-600">
          Motivo: {session.parentAvailability.reasonLabel ?? "non indicato"}
          {session.parentAvailability.notes ? ` - ${session.parentAvailability.notes}` : ""}
        </p>
      )}

      {!locked && (
        <div className="space-y-2">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_auto]">
            <Select value={reason} onValueChange={setReason}>
              <SelectTrigger className="h-9">
                <SelectValue placeholder="Motivo indisponibilita" />
              </SelectTrigger>
              <SelectContent>
                {REASON_OPTIONS.map((item) => (
                  <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant="outline"
              className={`gap-2 ${selectedStatus === "available" ? "border-emerald-500 bg-emerald-600 text-white hover:bg-emerald-700 hover:text-white" : ""}`}
              disabled={saving}
              onClick={() => void save("available")}
            >
              <CheckCircle2 className="h-4 w-4" />
              Disponibile
            </Button>
            <Button
              type="button"
              variant="outline"
              className={`gap-2 ${selectedStatus === "unavailable" ? "border-red-500 bg-red-600 text-white hover:bg-red-700 hover:text-white" : ""}`}
              disabled={saving}
              onClick={() => void save("unavailable")}
            >
              <XCircle className="h-4 w-4" />
              Non disponibile
            </Button>
          </div>
          {reason === "other" && (
            <Textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Scrivi il motivo"
              className="min-h-20 text-sm"
            />
          )}
          {error && <p className="text-xs text-red-600">{error}</p>}
        </div>
      )}
    </div>
  );
}

function MatchAvailability({ match, onUpdated }: { match: any; onUpdated: (next: any) => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [reason, setReason] = useState(match.parentAvailability?.reason ?? "illness");
  const [notes, setNotes] = useState(match.parentAvailability?.notes ?? "");
  const locked = match.parentAvailabilityLocked === true;
  const selectedStatus = match.parentAvailability?.status;

  useEffect(() => {
    setReason(match.parentAvailability?.reason ?? "illness");
    setNotes(match.parentAvailability?.notes ?? "");
  }, [match.id, match.parentAvailability?.reason, match.parentAvailability?.notes]);

  async function save(status: "available" | "unavailable") {
    setError("");
    if (locked) return;
    setSaving(true);
    try {
      const updated = await apiFetch(`/parent/availability/${match.id}/${match.parentPlayerId}`, {
        method: "PATCH",
        body: JSON.stringify({
          status,
          reason: status === "unavailable" ? reason : undefined,
          notes: status === "unavailable" ? notes : undefined,
        }),
      });
      onUpdated({
        status: updated.parentAvailabilityStatus ?? updated.status,
        reason: updated.parentAvailabilityReason ?? null,
        reasonLabel: REASON_OPTIONS.find((item) => item.value === updated.parentAvailabilityReason)?.label.toLowerCase() ?? null,
        notes: updated.parentAvailabilityNotes ?? null,
        updatedAt: updated.parentAvailabilityUpdatedAt ?? null,
      });
    } catch (err: any) {
      setError(err?.message ?? "Impossibile salvare la disponibilita.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mt-3 rounded-xl border bg-muted/20 p-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge variant="outline" className={`border ${availabilityTone(match)}`}>
          {availabilityLabel(match)}
        </Badge>
        <span className="text-[11px] text-muted-foreground">
          {locked ? (
            <span className="inline-flex items-center gap-1"><Lock className="h-3 w-3" /> Scaduta</span>
          ) : (
            <>Modificabile fino a {fmtDeadline(match.parentAvailabilityDeadline)}</>
          )}
        </span>
      </div>

      {match.parentAvailability?.status === "unavailable" && (
        <p className="text-xs text-red-600">
          Motivo: {match.parentAvailability.reasonLabel ?? "non indicato"}
          {match.parentAvailability.notes ? ` - ${match.parentAvailability.notes}` : ""}
        </p>
      )}

      {!locked && (
        <div className="space-y-2">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_auto]">
            <Select value={reason} onValueChange={setReason}>
              <SelectTrigger className="h-9">
                <SelectValue placeholder="Motivo indisponibilita" />
              </SelectTrigger>
              <SelectContent>
                {REASON_OPTIONS.map((item) => (
                  <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant="outline"
              className={`gap-2 ${selectedStatus === "available" ? "border-emerald-500 bg-emerald-600 text-white hover:bg-emerald-700 hover:text-white" : ""}`}
              disabled={saving}
              onClick={() => void save("available")}
            >
              <CheckCircle2 className="h-4 w-4" />
              Disponibile
            </Button>
            <Button
              type="button"
              variant="outline"
              className={`gap-2 ${selectedStatus === "unavailable" ? "border-red-500 bg-red-600 text-white hover:bg-red-700 hover:text-white" : ""}`}
              disabled={saving}
              onClick={() => void save("unavailable")}
            >
              <XCircle className="h-4 w-4" />
              Non disponibile
            </Button>
          </div>
          {reason === "other" && (
            <Textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Scrivi il motivo"
              className="min-h-20 text-sm"
            />
          )}
          {error && <p className="text-xs text-red-600">{error}</p>}
        </div>
      )}
    </div>
  );
}

function TrainingScheduleCard({ session, onUpdated }: { session: any; onUpdated: (next: any) => void }) {
  return (
    <div className="rounded-2xl border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">{session.title ?? "Allenamento"}</p>
          <p className="text-xs text-muted-foreground">{session.teamName ?? "Squadra"}</p>
          {session.scheduledAt && (
            <p className="text-xs text-primary">
              {new Date(session.scheduledAt).toLocaleDateString("it-IT", { weekday: "long", day: "2-digit", month: "long" })}
              {session.startTime ? `, ${session.startTime}` : ""}
              {session.endTime ? `-${session.endTime}` : ""}
            </p>
          )}
          {session.status !== "cancelled" && session.trainingType && (
            <p className="mt-2 text-sm text-muted-foreground">Principio · {session.trainingType}</p>
          )}
          {session.campo && (
            <p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
              <MapPin className="h-3.5 w-3.5" />
              {session.campo}
            </p>
          )}
          {session.lockerRoom && (
            <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
              <Shirt className="h-3.5 w-3.5" />
              Spogliatoio {session.lockerRoom}
            </p>
          )}
        </div>
        {session.status === "cancelled" ? <Badge variant="destructive">Annullato</Badge> : <Badge variant="outline">Calendario</Badge>}
      </div>
      {session.parentPlayerId && session.status !== "cancelled" && (
        <TrainingAvailability
          session={session}
          onUpdated={onUpdated}
        />
      )}
    </div>
  );
}

function MatchScheduleCard({ match, onUpdated, minutes, callup, hideAvailability=false }: { match: any; onUpdated: (next: any) => void; minutes?: number | null; callup?: any; hideAvailability?:boolean }) {
  return (
    <div className="rounded-2xl border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">vs {match.opponent ?? "Avversario"}</p>
          <p className="text-xs text-muted-foreground">{match.teamName ?? "Squadra"}</p>
          {match.date && (
            <p className="text-xs text-amber-600">
              {new Date(match.date).toLocaleString("it-IT", { weekday: "long", day: "2-digit", month: "long", hour: "2-digit", minute: "2-digit" })}
            </p>
          )}
          {(match.location || match.venue) && (
            <p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
              <MapPin className="h-3.5 w-3.5" />
              {match.location || match.venue}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-700">Partita</Badge>
          <Badge variant={matchCallupLabel(match) === "Convocato" ? "default" : "secondary"}>
            {matchCallupLabel(match)}
          </Badge>
        </div>
      </div>
      {callup && <div className="mt-3 space-y-2 border-t pt-3 text-sm break-words">
        <p>Ritrovo: {callup.match?.convocationAt ? new Date(callup.match.convocationAt).toLocaleString("it-IT") : "Non indicato"}</p>
        <p>Luogo di ritrovo: {callup.match?.convocationPlace || "Non indicato"}</p>
        {callup.match?.preMatchNotes && <p className="whitespace-pre-wrap">Indicazioni: {callup.match.preMatchNotes}</p>}
      </div>}
      {new Date(match.date).getTime() <= Date.now() && <p className="mt-3 text-sm font-semibold">Minuti effettivamente giocati: {minutes == null ? "Non registrato" : `${minutes}′`}</p>}
      {match.parentPlayerId && !hideAvailability && (
        <MatchAvailability match={match} onUpdated={onUpdated} />
      )}
    </div>
  );
}

export default function ParentAttendance() {
  const [training, setTraining] = useState<any[]>([]);
  const [history, setHistory] = useState<ParentTrainingActivity[]>([]);
  const [historyError, setHistoryError] = useState(false);
  const [activity, setActivity] = useState<ParentActivity | null>(null);
  const [callups, setCallups] = useState<any[]>([]);
  const [callupError, setCallupError] = useState(false);
  const [matches, setMatches] = useState<any[]>([]);
  const [tournaments,setTournaments]=useState<ParentTournament[]>([]);
  const [tournamentsError,setTournamentsError]=useState(false);
  const [tournamentsLoading,setTournamentsLoading]=useState(true);
  const [appointments, setAppointments] = useState<CalendarAppointment[]>([]);
  const [appointmentsError, setAppointmentsError] = useState(false);
  const [matchFilter, setMatchFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [selectedDateKey, setSelectedDateKey] = useState(dateKey(new Date()));
  const [visibleMonth, setVisibleMonth] = useState(startOfMonth(new Date()));
  const calendarDays = buildCalendarDays(visibleMonth);
  const trainingByDay = training.reduce<Record<string, any[]>>((acc, session) => {
    const key = dateKey(session.scheduledAt);
    if (!key) return acc;
    if (!acc[key]) acc[key] = [];
    acc[key].push(session);
    return acc;
  }, {});
  const selectedTraining = trainingByDay[selectedDateKey] ?? [];
  const selectedAppointments = appointments.filter(event => appointmentOccursOn(event, new Date(selectedDateKey + "T12:00:00")));
  const selectedHistory = history.filter(item => dateKey(item.scheduledAt) === selectedDateKey);
  const isPastDay = selectedDateKey < dateKey(new Date());
  const matchesByDay = matches.reduce<Record<string, any[]>>((acc, match) => {
    const key = dateKey(match.date);
    if (!key) return acc;
    if (!acc[key]) acc[key] = [];
    acc[key].push(match);
    return acc;
  }, {});
  const tournamentMatchIds=new Set(tournaments.flatMap(t=>t.matchIds));
  const isTournamentMatch=(m:any)=>tournamentMatchIds.has(m.id)||/^torneo\b/i.test(m.competition??"");
  const selectedTournaments=tournaments.filter(t=>dateKey(t.lastDate)>=dateKey(new Date())||parentTournamentDays(t).includes(selectedDateKey));
  const selectedMatches = (matchesByDay[selectedDateKey] ?? []).filter((match) => {
    if(isTournamentMatch(match))return false;
    if (matchFilter === "all") return true;
    return matchFilterValue(match) === matchFilter;
  });

  function updateTrainingAvailability(sessionId: string, parentAvailability: any) {
    setTraining((prev) => prev.map((session) =>
      session.id === sessionId ? { ...session, parentAvailability } : session,
    ));
  }

  function updateTournament(next:ParentTournament){
    setTournaments(prev=>prev.map(t=>t.key===next.key?next:t));
    setMatches(prev=>prev.map(m=>next.matchIds.includes(m.id)?{...m,parentAvailability:next.parentAvailability?.mode==="dates"?{...next.parentAvailability,status:next.parentAvailability.availableDates?.includes(new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(m.date)))?"available":"unavailable"}:next.parentAvailability}:m));
  }

  function updateMatchAvailability(matchId: number, parentAvailability: any) {
    setMatches((prev) => prev.map((match) =>
      match.id === matchId ? { ...match, parentAvailability } : match,
    ));
  }

  useEffect(() => {
    apiFetch("/parent/calendar-extra-events")
      .then(rows => setAppointments(Array.isArray(rows) ? rows : []))
      .catch(() => setAppointmentsError(true));
    apiFetch("/parent/tournaments").then(rows=>setTournaments(rows)).catch(()=>setTournamentsError(true)).finally(()=>setTournamentsLoading(false));
    Promise.all([
      apiFetch("/parent/training"),
      apiFetch("/parent/matches"),
      apiFetch("/parent/activity").catch(() => { setHistoryError(true); return null; }),
      apiFetch("/parent/callups").catch(() => { setCallupError(true); return []; }),
    ])
      .then(([trainingRows, matchRows, activity, callupRows]) => {
        setTraining(trainingRows);
        setMatches(matchRows);
        setHistory(activity?.trainings ?? []);
        setActivity(activity);
        setCallups(callupRows);
        if (activity) setMatches([...matchRows, ...activity.matches
          .filter((item: { id: number }) => !matchRows.some((match: { id: number }) => match.id === item.id))
          .map((item: { id: number }) => {
            const callup = callupRows.find((row: any) => row.match?.id === item.id);
            return { ...item, ...callup?.match, teamName: callup?.teamName, ownCallupStatus: callup?.status ?? "called" };
          })]);
      })
      .catch((error) => { if (import.meta.env.DEV) console.error(error); })
      .finally(() => setLoading(false));
  }, []);

  const [rotationMatchId,setRotationMatchId]=useState("");
  if (loading) return <div className="flex h-64 items-center justify-center"><div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary" /></div>;
  const rotationMatch=activity?.matches.find(match=>String(match.id)===rotationMatchId)??activity?.matches[0];
  const recordedMatches = activity?.matches.filter(match => match.minutes !== null) ?? [];

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Calendario generale</h1>
        <p className="mt-1 text-sm text-muted-foreground">Allenamenti, partite, disponibilità e riepiloghi di tuo figlio in un solo calendario.</p>
      </div>

      <div className="rounded-2xl border bg-card p-4">
        <div className="mb-4 flex items-center justify-between gap-3">
          <Button type="button" variant="outline" size="icon" onClick={() => setVisibleMonth((current) => addMonths(current, -1))}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <div className="text-center">
            <h2 className="text-base font-semibold capitalize">{monthTitle(visibleMonth)}</h2>
            <p className="text-xs text-muted-foreground">Tocca una data per vedere allenamenti, partite e appuntamenti.</p>
          </div>
          <Button type="button" variant="outline" size="icon" onClick={() => setVisibleMonth((current) => addMonths(current, 1))}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold uppercase text-muted-foreground">
          {["L", "M", "M", "G", "V", "S", "D"].map((day, index) => <div key={index}>{day}</div>)}
        </div>

        <div className="mt-2 grid grid-cols-7 gap-1">
          {calendarDays.map((day) => {
            const key = dateKey(day);
            const sessions = trainingByDay[key] ?? [];
            const dayMatches = matchesByDay[key] ?? [];
            const isSelected = key === selectedDateKey;
            const isCurrentMonth = day.getMonth() === visibleMonth.getMonth();
            const hasCancellation = sessions.some(session => session.status === "cancelled");
            const hasTraining = sessions.some(session => session.status !== "cancelled") || history.some(item => dateKey(item.scheduledAt) === key);
            const hasTournament = tournaments.some(t=>parentTournamentDays(t).includes(key));
            const hasMatch = dayMatches.length > 0 || hasTournament;
            const hasAppointment = appointments.some(event => appointmentOccursOn(event, day));

            return (
              <button
                type="button"
                key={key}
                aria-label={day.toLocaleDateString("it-IT") + (hasCancellation ? ", allenamento annullato" : "") + (hasTournament ? ", torneo" : "") + (hasAppointment ? ", appuntamento" : "")}
                aria-pressed={isSelected}
                onClick={() => setSelectedDateKey(key)}
                className={[
                  "min-h-14 rounded-xl border p-1 text-left transition-colors",
                  isSelected ? "border-primary bg-primary/10" : "border-transparent bg-muted/30 hover:border-primary/40",
                  isCurrentMonth ? "opacity-100" : "opacity-40",
                ].join(" ")}
              >
                <span className="block text-xs font-semibold">{day.getDate()}</span>
                <span className="mt-2 flex gap-1">
                  {hasCancellation && <span className="block h-1.5 w-1.5 rounded-full bg-destructive" />}
                  {hasTraining && <span className="block h-1.5 w-1.5 rounded-full bg-emerald-500" />}
                  {hasMatch && <span className="block h-1.5 w-1.5 rounded-full bg-amber-500" />}
                  {hasAppointment && <span className="block h-1.5 w-1.5 rounded-full bg-sky-500" />}
                </span>
              </button>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-500" /> Allenamento</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-destructive" /> Annullato</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-amber-500" /> Partita</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-sky-500" /> Appuntamento</span>
        </div>
      </div>

      <div className="space-y-3">
        <div>
          <h2 className="text-base font-semibold">
            {new Date(`${selectedDateKey}T12:00:00`).toLocaleDateString("it-IT", { weekday: "long", day: "2-digit", month: "long" })}
          </h2>
          <p className="text-xs text-muted-foreground">Sono mostrati calendario generale e partite della squadra.</p>
        </div>
        {appointmentsError && <p role="status" className="text-sm text-muted-foreground">Appuntamenti societari non disponibili.</p>}
        {selectedAppointments.map(event => <article key={event.id} className="space-y-1 rounded-2xl border border-sky-200 bg-card p-4 text-sm">
          <p className="text-xs font-medium text-sky-700 dark:text-sky-300">Appuntamento · {[event.startTime, event.endTime].filter(Boolean).join("–")}</p>
          <h3 className="break-words font-semibold">{event.title}</h3>
          {event.locationName && <p className="break-words text-muted-foreground">{event.locationName}</p>}
          {event.notes && <p className="whitespace-pre-line break-words text-muted-foreground">{event.notes}</p>}
        </article>)}
        {selectedHistory.map(item => <div key={item.id} className="rounded-2xl border bg-card p-4 text-sm space-y-2">
          <p className="font-semibold">Allenamento · {item.teamName}</p>
          <p>{new Date(item.scheduledAt).toLocaleString("it-IT")}</p>
          {item.trainingType && <p>Principio · {item.trainingType}</p>}
          <p>Disponibilità comunicata: {item.availability === "available" ? "Disponibile" : item.availability === "unavailable" ? "Non disponibile" : "Non comunicata"}{item.availabilityReason && ` · ${item.availabilityReason}`}</p>
          <p>Presenza effettiva: {item.attendance === "present" ? "Presente" : item.attendance === "absent" ? "Assente" : item.attendance === "injured" ? "Assente per infortunio" : item.attendance === "requested" ? "Richiesto da altra squadra" : "Non ancora registrata dallo staff"}</p>
          <p>Condotta: {item.conduct === "ottima" ? "Ottima" : item.conduct === "buona" ? "Buona" : item.conduct === "insufficiente" ? "Insufficiente" : "Non registrata"}</p>
        </div>)}
        {historyError && <p role="alert" className="text-sm text-destructive">Lo storico degli allenamenti non è disponibile. Riprova aggiornando la pagina.</p>}
        {selectedTraining.length === 0 && selectedHistory.length === 0 ? (
          <div className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground">{isPastDay ? "Nessun riepilogo allenamento registrato per questa data." : "Nessun allenamento programmato disponibile per questa data."}</div>
        ) : (
          selectedTraining.map((session) => (
            <TrainingScheduleCard
              key={session.id}
              session={session}
              onUpdated={(parentAvailability) => updateTrainingAvailability(session.id, parentAvailability)}
            />
          ))
        )}
      </div>

      <section className="space-y-3" aria-label="Tornei della squadra">
        <div><h2 className="flex items-center gap-2 font-semibold"><Trophy className="h-4 w-4 text-primary"/>Tornei della squadra</h2><p className="text-xs text-muted-foreground">Rispondi per tutto il torneo oppure scegli le date di disponibilità.</p></div>
        {tournamentsError&&<p role="alert" className="rounded-xl border border-destructive p-3 text-sm text-destructive">Programmi dei tornei non disponibili. Aggiorna la pagina per riprovare.</p>}
        {selectedTournaments.map(t=><ParentTournamentCard key={t.key} tournament={t} onUpdated={updateTournament} renderMatch={id=>{
          const entry=t.program.find(e=>e.matchId===id),callup=callups.find(c=>c.match?.id===id);
          const match=matches.find(m=>m.id===id)??callup?.match??{id,date:entry?.date,opponent:entry?.ownSide==="away"?entry?.homeTeam:entry?.awayTeam,location:t.location};
          return <MatchScheduleCard match={{...match,ownCallupStatus:callup?.status??match.ownCallupStatus}} hideAvailability minutes={activity?.matches.find(m=>m.id===id)?.minutes} callup={callup} onUpdated={()=>{}}/>;
        }}/>)}
        {tournamentsLoading&&<p role="status" className="text-sm text-muted-foreground">Caricamento tornei…</p>}
        {!tournamentsLoading&&!tournamentsError&&!selectedTournaments.length&&<p className="text-sm text-muted-foreground">Nessun torneo futuro o nella data selezionata.</p>}
      </section>

      <details id="minutaggio" className="rounded-2xl border bg-card">
        <DisclosureSummary className="p-4 font-semibold">Dettaglio partite</DisclosureSummary>
        <div className="space-y-4 border-t p-4">
          <div className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="flex items-center gap-2 text-base font-semibold"><Trophy className="h-4 w-4 text-amber-500" /> Partite singole</h2>
                <p className="text-xs text-muted-foreground">Filtra le partite del giorno selezionato.</p>
              </div>
              <Select value={matchFilter} onValueChange={setMatchFilter}>
                <SelectTrigger className="h-9 sm:w-56">
                  <SelectValue placeholder="Filtro partite" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tutte</SelectItem>
                  <SelectItem value="called">Convocato</SelectItem>
                  <SelectItem value="not_called">Non convocato</SelectItem>
                  <SelectItem value="missing">Disponibilita da indicare</SelectItem>
                  <SelectItem value="unavailable">Non disponibile</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {selectedMatches.length === 0 ? (
              <div className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground">Nessuna partita con questo filtro in questa data.</div>
            ) : (
              selectedMatches.map((match) => (
                <MatchScheduleCard
                  key={match.id}
                  match={match}
                  minutes={activity?.matches.find(item => item.id === match.id)?.minutes}
                  callup={callups.find(item => item.match?.id === match.id)}
                  onUpdated={(parentAvailability) => updateMatchAvailability(match.id, parentAvailability)}
                />
              ))
            )}
          </div>
          <section aria-label="Tempi e minutaggio" className="space-y-2 border-t pt-4 text-sm">
            <h2 className="font-semibold">Tempi e minutaggio · partite</h2>
            {!!activity?.matches.length&&<><ScrollableSelect aria-label="Partita per minutaggio del figlio" value={rotationMatch?String(rotationMatch.id):''} onValueChange={setRotationMatchId}>{activity.matches.map(match=><option key={match.id} value={String(match.id)}>{new Date(match.date).toLocaleDateString('it-IT')} · {match.opponent}</option>)}</ScrollableSelect>{rotationMatch?.rotation&&<MatchRotationComparison summary={rotationMatch.rotation} title="Tempi e minuti di tuo figlio"/>}</>}
            <p>{historyError ? "Riepilogo non disponibile." : recordedMatches.length ? `${recordedMatches.reduce((sum, match) => sum + (match.minutes ?? 0), 0)} minuti su ${recordedMatches.length} ${recordedMatches.length === 1 ? "partita" : "partite"} con resoconto.` : "Nessun minutaggio ancora registrato."}</p>
            <p className="text-xs text-muted-foreground">I minuti effettivi vengono dal resoconto della partita.</p>
          </section>
        </div>
      </details>
      {callupError && <p role="alert" className="text-sm text-destructive">Dettagli del ritrovo non disponibili. Riprova aggiornando la pagina.</p>}

    </div>
  );
}

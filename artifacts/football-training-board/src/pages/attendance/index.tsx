import { PlayerEventRequests } from "@/components/calendar/PlayerEventRequests";
import { compareTeamCategories } from "@workspace/api-zod";
import { useTechnicalScope } from "@/components/technical-scope";
import { MemberAttendance } from "@/components/members/member-attendance";
import { memberViewRoles } from "@/lib/member-services";
import { AttendanceRegister } from "@/components/training/AttendanceRegister";
import { sessionTeamIds } from "@workspace/api-zod";
import { trainingPrincipleLabel } from "@workspace/api-zod";
import { Link, useSearch } from "wouter";
import { safeTrainingReturnPath } from "@/lib/training-session-slot";
import { ParentAvailabilityBadge, useTrainingAvailability, TrainingAvailabilityPanel } from "@/components/calendar/TrainingAvailability";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLanguage } from "@/lib/i18n";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CalendarCheck, Users, CheckCircle2, XCircle, AlertCircle, CircleDotDashed } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { withApi } from "@/lib/api-base";

interface TrainingSession {
  durationMinutes?: number | null;
  id: number;
  scheduledAt: string;
  title?: string;
  teamId?: number | null;
  teamName?: string;
  sessionKind?: string | null;
  location?: string | null;
  objectives?: string | null;
  notes?: string | null;
  description?: string | null;
}
interface Player {
  id: number;
  firstName: string;
  lastName: string;
  teamId?: number | null;
  teamName?: string | null;
  supplementalTeamId?: number | null;
  status?: string | null;
  available?: boolean | null;
  unavailabilityReason?: string | null;
  availabilityOverrideActive?: boolean | null;
  availabilityOverrideFrom?: string | null;
  availabilityOverrideUntil?: string | null;
}
interface AttendanceRecord { id: number; playerId: number; playerName?: string; status: string; notes?: string | null; }
const isStaffAttendance = (record: AttendanceRecord) => !((record.notes ?? "").startsWith("Genitore:") && ["requested", "absent"].includes(record.status));
interface AttendanceSummary {
  present: number;
  absent: number;
  requested: number;
  injured: number;
  total: number;
  recorded: number;
  percentage: number;
}
type TrainingConduct = "ottima" | "buona" | "discreta" | "insufficiente";
type ClubSection = "scuola_calcio" | "settore_giovanile" | "prima_squadra";
type Team = {
  id: number;
  name: string;
  clubSection?: string | null;
  category?: string | null;
  ageGroup?: string | null;
  seasonId?: number | null;
  seasonName?: string | null;
};

async function apiFetch(url: string, options?: RequestInit) {
  const res = await fetch(withApi(url), { ...options, credentials: "include", headers: { "Content-Type": "application/json", ...(options?.headers ?? {}) } });
  if (!res.ok) {
    const problem = await res.json().catch(() => null);
    throw new Error(problem?.error ?? "Operazione non riuscita. Riprova.");
  }
  if (res.status === 204) return null;
  return res.json();
}

const statusIcons = { present: CheckCircle2, absent: XCircle, requested: CircleDotDashed, injured: AlertCircle };
const statusColors = {
  present: "text-green-600",
  absent: "text-red-500",
  requested: "text-sky-600",
  injured: "text-amber-500",
};
const conductLabels: Record<TrainingConduct, string> = {
  insufficiente: "Insufficiente",
  discreta: "Discreta",
  buona: "Buona",
  ottima: "Ottima",
};
const ATTENDANCE_META_PREFIX = "[FTB_ATTENDANCE_META]";

function parseAttendanceMeta(notes?: string | null): { conduct?: TrainingConduct } {
  const raw = String(notes ?? "").trim();
  const line = raw.split(/\r?\n/).find((item) => item.startsWith(ATTENDANCE_META_PREFIX));
  if (!line) return {};
  try {
    const parsed = JSON.parse(line.slice(ATTENDANCE_META_PREFIX.length).trim());
    const conduct = parsed?.conduct;
    return conduct === "ottima" || conduct === "buona" || conduct === "discreta" || conduct === "insufficiente" ? { conduct } : {};
  } catch {
    return {};
  }
}

function reasonLabel(reason?: string | null) {
  if (reason === "payment") return "pagamenti non in regola";
  if (reason === "injury") return "infortunio";
  if (reason === "suspended") return "sospeso";
  if (reason === "pending_transfer") return "in attesa di trasferimento";
  if (reason === "requested_by_other_team") return "richiesto da altra squadra";
  if (reason === "other") return "certificato/tesseramento da verificare";
  return "non disponibile";
}

function hasActiveAvailabilityOverride(player: Player) {
  if (player.availabilityOverrideActive !== true) return false;
  const today = new Date().toISOString().slice(0, 10);
  if (player.availabilityOverrideFrom && player.availabilityOverrideFrom > today) return false;
  if (!player.availabilityOverrideUntil || player.availabilityOverrideUntil < today) return false;
  return true;
}

function formatSessionDateTime(value: string) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("it-IT", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function sessionDateKey(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

type TeamOption = { id: string; label: string; teamId: number | null };
type AnnataOption = { id: string; label: string };

function teamAnnataKey(team: Team | undefined): string {
  const value = team?.ageGroup || team?.category || team?.name || "";
  return value.trim().toLowerCase();
}

function teamAnnataLabel(team: Team | undefined): string {
  return team?.ageGroup || team?.category || team?.name || "Annata non indicata";
}

function AttendanceSheet({ section }: { section?: ClubSection } = {}) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const { role } = useAuth();
  const qc = useQueryClient();
  const initialParams = new URLSearchParams(window.location.search);
  const initialSessionId = initialParams.get("sessionId");
  const returnTo = safeTrainingReturnPath(initialParams.get("returnTo"));
  const initialTeamId = initialParams.get("teamId");
  const initialDate = initialParams.get("date");
  const initialStart = initialParams.get("start");
  const [sessionId, setSessionId] = useState<number | null>(initialSessionId ? Number(initialSessionId) : null);
  const directSessionMode = !!initialSessionId;
  const readOnly = role === "technical_director" || role === "secretary";
  const [annataScope, setAnnataScope] = useState<string>("");
  const [teamScope, setTeamScope] = useState<string>(initialTeamId || "");
  const [sessionDateFilter, setSessionDateFilter] = useState<"all" | string>(initialDate || "all");
  const [sessionKindFilter, setSessionKindFilter] = useState<"all" | string>("all");
  const [sessionObjectiveFilter, setSessionObjectiveFilter] = useState<"all" | string>("all");
  const [showConduct, setShowConduct] = useState(false);
  const [conductDraft, setConductDraft] = useState<{ playerId: number; conduct: TrainingConduct | ""; note: string } | null>(null);
  const attendanceListRef = useRef<HTMLDivElement | null>(null);

  const { data: rawSessions = [] } = useQuery<TrainingSession[]>({ queryKey: ["/api/training-sessions"], queryFn: () => apiFetch("/api/training-sessions") });
  const { data: sectionTeams = [] } = useQuery<Team[]>({
    queryKey: ["/api/teams", section || "all", "attendance"],
    queryFn: () => apiFetch(section ? `/api/teams?section=${encodeURIComponent(section)}` : "/api/teams"),
  });
  const teamsById = useMemo(() => new Map(sectionTeams.map((team) => [Number(team.id), team])), [sectionTeams]);
  const sectionTeamIds = useMemo(() => new Set(sectionTeams.map((team) => Number(team.id))), [sectionTeams]);
  const sessions = useMemo(() => {
    if (!section) return rawSessions;
    return rawSessions.filter((session) => session.teamId != null && sessionTeamIds(session.teamId,session.notes).some(id=>sectionTeamIds.has(id)));
  }, [rawSessions, section, sectionTeamIds]);
  const sessionsByAnnata = useMemo(() => {
    if (directSessionMode || !annataScope) return sessions;
    return sessions.filter((session) => teamAnnataKey(teamsById.get(Number(session.teamId))) === annataScope);
  }, [annataScope, directSessionMode, sessions, teamsById]);
  const sharedSession = rawSessions.find(session => session.id === sessionId && session.notes?.includes("[FTB_PROGRAM_TEAMS]"));
  const { data: players = [] } = useQuery<Player[]>({
    queryKey: ["/api/players", section || "all", "attendance", sharedSession?.id],
    queryFn: () => apiFetch(sharedSession
      ? "/api/training-sessions/" + sharedSession.id + "/roster?includeRecorded=1"
      : section ? "/api/players?section=" + encodeURIComponent(section) : "/api/players"),
  });
  const { data: trialPlayers = [] } = useQuery<Player[]>({
    queryKey: ["training-trial-attendance", sessionId],
    queryFn: () => apiFetch("/api/attendance-roster/" + sessionId + "/guests"),
    enabled: Boolean(sessionId && !sharedSession),
  });
  const { data: attendance = [], isLoading: attLoading } = useQuery<AttendanceRecord[]>({
    queryKey: ["/api/attendance", sessionId],
    queryFn: () => apiFetch(`/api/attendance?sessionId=${sessionId}`),
    enabled: !!sessionId,
  });
  const annataOptions = useMemo<AnnataOption[]>(() => {
    const map = new Map<string, AnnataOption>();
    for (const team of sectionTeams) {
      const id = teamAnnataKey(team);
      if (!id) continue;
      if (!map.has(id)) map.set(id, { id, label: teamAnnataLabel(team) });
    }
    return Array.from(map.values()).sort((a, b) => compareTeamCategories({name:a.label},{name:b.label}));
  }, [sectionTeams]);

  useEffect(() => {
    if (directSessionMode || annataScope || annataOptions.length !== 1) return;
    setAnnataScope(annataOptions[0].id);
  }, [annataOptions, annataScope, directSessionMode]);

  useEffect(() => {
    if (!initialTeamId || annataScope || sectionTeams.length === 0) return;
    const initialTeam = teamsById.get(Number(initialTeamId));
    const initialAnnata = teamAnnataKey(initialTeam);
    if (initialAnnata) setAnnataScope(initialAnnata);
  }, [annataScope, initialTeamId, sectionTeams.length, teamsById]);

  useEffect(() => {
    if (sessionId || !sessions.length) return;
    const match = sessions.find((session) => {
      if (initialTeamId && String(session.teamId ?? "") !== initialTeamId) return false;
      if (initialDate && sessionDateKey(session.scheduledAt) !== initialDate) return false;
      if (initialStart) {
        const d = new Date(session.scheduledAt);
        const time = Number.isNaN(d.getTime())
          ? ""
          : d.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit", hour12: false });
        if (time !== initialStart) return false;
      }
      return true;
    });
    if (match) {
      setSessionId(match.id);
      if (match.teamId != null) setTeamScope(String(match.teamId));
      setSessionDateFilter(sessionDateKey(match.scheduledAt) || "all");
    }
  }, [sessionId, sessions, initialTeamId, initialDate, initialStart]);

  useEffect(() => {
    if (!directSessionMode || !sessionId || !sessions.length) return;
    const selected = sessions.find((session) => session.id === sessionId);
    if (!selected) return;
    if (selected.teamId != null) setTeamScope(String(selected.teamId));
    setSessionDateFilter(sessionDateKey(selected.scheduledAt) || "all");
  }, [directSessionMode, sessionId, sessions]);

  const markAttendance = useMutation({
    mutationFn: (data: { trainingSessionId: number; playerId: number; status: string; notes?: string | null; clearId?: number }) =>
      data.clearId
        ? apiFetch(`/api/attendance/${data.clearId}?status=${encodeURIComponent(data.status)}`, { method: "DELETE" })
        : apiFetch("/api/attendance", { method: "POST", body: JSON.stringify(data) }),
    onSuccess: (saved: AttendanceRecord | null, data) => {
      const key = ["/api/attendance", data.trainingSessionId];
      qc.setQueryData<AttendanceRecord[]>(key, current => {
        const remaining = (current ?? []).filter(record => record.playerId !== data.playerId);
        return saved ? [...remaining, saved] : remaining;
      });
      qc.invalidateQueries({ queryKey: key });
      qc.invalidateQueries({ queryKey: ["/api/attendance-summary"] });
      void qc.invalidateQueries({ queryKey: ["/api/matches"] });
      void qc.invalidateQueries({ queryKey: ["/api/motor-tests/context"] });
      qc.invalidateQueries({ queryKey: ["attendance-register"] });
      qc.invalidateQueries({queryKey:["training-session-participants"]});
      qc.invalidateQueries({queryKey:["/api/training-sessions",sessionId,"planning"]});
      qc.invalidateQueries({queryKey:["/api/training-sessions",sessionId,"exercises"]});
    },
    onError: (_error, data) => {
      void qc.invalidateQueries({ queryKey: ["/api/attendance", data.trainingSessionId] });
      toast({ title: "Impossibile aggiornare l’appello", variant: "destructive" });
    },
  });

  function getPlayerStatus(playerId: number) {
    return getPlayerAttendance(playerId)?.status ?? null;
  }

  function getPlayerAttendance(playerId: number) {
    return attendance.find(a => a.playerId === playerId && isStaffAttendance(a)) ?? null;
  }

  function handleStatusChange(playerId: number, status: string) {
    if (!sessionId || readOnly) return;
    const existing = getPlayerAttendance(playerId);
    markAttendance.mutate({ trainingSessionId: sessionId, playerId, status, notes: existing?.notes ?? null,
      clearId: existing?.status === status ? existing.id : undefined });
  }

  function openSessionAttendance(session: TrainingSession) {
    setSessionId(session.id);
    if (session.teamId != null) setTeamScope(String(session.teamId));
    setSessionDateFilter(sessionDateKey(session.scheduledAt) || "all");
    setSessionKindFilter(session.sessionKind?.trim() || "all");
    setSessionObjectiveFilter(session.objectives?.trim() || "all");
    window.setTimeout(() => {
      attendanceListRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  }

  const conductQuery = useQuery<{ playerId: number; conduct: TrainingConduct; note: string }[]>({
    queryKey: ["/api/attendance/conduct", sessionId],
    queryFn: () => apiFetch("/api/attendance/conduct/" + sessionId),
    enabled: !!sessionId,
  });
  useEffect(() => setConductDraft(null), [sessionId]);
  const conductByPlayer = new Map(conductQuery.data?.map(review => [review.playerId, review]));
  const conductMutation = useMutation({
    mutationFn: (draft: NonNullable<typeof conductDraft>) => apiFetch("/api/attendance/conduct/" + sessionId, { method: "PUT", body: JSON.stringify(draft) }),
    onSuccess: async () => {
      await Promise.all([conductQuery.refetch(), qc.invalidateQueries({ queryKey: ["/api/matches"] })]);
      setConductDraft(null);
    },
  });
  const teamOptions = useMemo<TeamOption[]>(() => {
    const map = new Map<string, TeamOption>();
    for (const s of sessionsByAnnata) {
      const key = s.teamId != null ? String(s.teamId) : "__none__";
      if (!map.has(key)) {
        map.set(key, {
          id: key,
          teamId: s.teamId ?? null,
          label: s.teamName?.trim() || "Senza squadra",
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => compareTeamCategories({name:a.label},{name:b.label}));
  }, [sessionsByAnnata]);

  useEffect(() => {
    if (teamOptions.length === 1 && !teamScope) setTeamScope(teamOptions[0].id);
  }, [teamOptions, teamScope]);

  useEffect(() => {
    if (directSessionMode || !annataScope || !teamScope) return;
    if (!teamOptions.some((option) => option.id === teamScope)) {
      setTeamScope("");
      setSessionId(null);
      setSessionDateFilter("all");
      setSessionKindFilter("all");
      setSessionObjectiveFilter("all");
    }
  }, [annataScope, directSessionMode, teamOptions, teamScope]);

  const sessionsByScope = useMemo(() => {
    if (!teamScope) return [];
    if (teamScope === "__none__") return sessionsByAnnata.filter((s) => s.teamId == null);
    const id = Number(teamScope);
    return sessionsByAnnata.filter((s) => sessionTeamIds(s.teamId,s.notes).includes(id));
  }, [sessionsByAnnata, teamScope]);

  const visibleSessionKinds = useMemo(() => {
    const kinds = new Set<string>();
    for (const s of sessionsByScope) {
      const kind = (s.sessionKind ?? "").trim();
      if (kind) kinds.add(kind);
    }
    return Array.from(kinds.values());
  }, [sessionsByScope]);
  const visibleSessionDates = useMemo(() => {
    const dates = new Set<string>();
    for (const s of sessionsByScope) {
      const d = new Date(s.scheduledAt);
      if (!Number.isNaN(d.getTime())) dates.add(d.toISOString().slice(0, 10));
    }
    return Array.from(dates.values()).sort((a, b) => b.localeCompare(a));
  }, [sessionsByScope]);
  const visibleSessionObjectives = useMemo(() => {
    const objectives = new Set<string>();
    for (const s of sessionsByScope) {
      const value = (s.objectives ?? "").trim();
      if (value) objectives.add(value);
    }
    return Array.from(objectives.values()).sort((a, b) => a.localeCompare(b, "it"));
  }, [sessionsByScope]);

  const filteredSessions = useMemo(() => {
    return sessionsByScope
      .filter((s) => (sessionDateFilter === "all" ? true : sessionDateKey(s.scheduledAt) === sessionDateFilter))
      .filter((s) => (sessionKindFilter === "all" ? true : (s.sessionKind ?? "") === sessionKindFilter))
      .filter((s) => (sessionObjectiveFilter === "all" ? true : (s.objectives ?? "").trim() === sessionObjectiveFilter))
      .sort((a, b) => +new Date(b.scheduledAt) - +new Date(a.scheduledAt));
  }, [sessionsByScope, sessionDateFilter, sessionKindFilter, sessionObjectiveFilter]);
  const filteredSessionIds = useMemo(() => filteredSessions.map((session) => session.id), [filteredSessions]);
  const { data: attendanceSummaries = {} } = useQuery<Record<string, AttendanceSummary>>({
    queryKey: ["/api/attendance-summary", filteredSessionIds.join(",")],
    queryFn: () => apiFetch(`/api/attendance-summary?sessionIds=${filteredSessionIds.join(",")}`),
    enabled: filteredSessionIds.length > 0,
  });

  const selectedSession = useMemo(
    () => sessions.find((s) => s.id === sessionId) ?? null,
    [sessions, sessionId],
  );

  const availabilityDate=selectedSession?new Date(selectedSession.scheduledAt):null;
  const availabilityDay=availabilityDate&&!Number.isNaN(availabilityDate.getTime())?`${availabilityDate.getFullYear()}-${String(availabilityDate.getMonth()+1).padStart(2,"0")}-${String(availabilityDate.getDate()).padStart(2,"0")}`:null;
  const availabilityStart=availabilityDate&&!Number.isNaN(availabilityDate.getTime())?`${String(availabilityDate.getHours()).padStart(2,"0")}:${String(availabilityDate.getMinutes()).padStart(2,"0")}`:null;
  const {data:parentAvailability,error:parentAvailabilityError,isLoading:parentAvailabilityLoading}=useTrainingAvailability(selectedSession?.teamId,availabilityDay,availabilityStart,sessionTeamIds(selectedSession?.teamId,selectedSession?.notes),selectedSession?.durationMinutes);

  const sessionAnnata = useMemo(() => {
    const source = `${selectedSession?.title ?? ""} ${selectedSession?.teamName ?? ""}`;
    const m = source.match(/\(([^)]+)\)/);
    if (m?.[1]) return m[1].trim().toLowerCase();
    return "";
  }, [selectedSession]);

  const filteredPlayers = useMemo(() => {
    const recorded = new Set(attendance.filter(isStaffAttendance).map(row => row.playerId));
    const roster = players.filter(player => player.status !== "withdrawn" || recorded.has(player.id));
    if (!selectedSession) return roster;
    if (selectedSession.teamId != null) {
      const teamIds = sessionTeamIds(selectedSession.teamId, selectedSession.notes);
      return [...roster.filter(player => teamIds.includes(player.teamId ?? 0) || teamIds.includes(player.supplementalTeamId ?? 0)), ...(sharedSession ? [] : trialPlayers)];
    }
    if (sessionAnnata) {
      return roster.filter((p) => (p.teamName ?? "").toLowerCase().includes(sessionAnnata));
    }
    return roster;
  }, [players, attendance, selectedSession, sessionAnnata, sharedSession, trialPlayers]);
  const sortedFilteredPlayers = useMemo(() => {
    const collator = new Intl.Collator("it", { sensitivity: "base", numeric: true });
    return [...filteredPlayers].sort((a, b) => {
      const last = collator.compare((a.lastName ?? "").trim(), (b.lastName ?? "").trim());
      if (last !== 0) return last;
      const first = collator.compare((a.firstName ?? "").trim(), (b.firstName ?? "").trim());
      if (first !== 0) return first;
      return a.id - b.id;
    });
  }, [filteredPlayers]);

  const filteredPlayerIds = useMemo(() => new Set(filteredPlayers.map((p) => p.id)), [filteredPlayers]);
  const visibleAttendance = useMemo(
    () => attendance.filter((a) => filteredPlayerIds.has(a.playerId) && isStaffAttendance(a)),
    [attendance, filteredPlayerIds],
  );

  const presentCount = visibleAttendance.filter(a => a.status === "present").length;
  const absentCount = visibleAttendance.filter(a => a.status === "absent").length;
  const requestedCount = visibleAttendance.filter(a => a.status === "requested").length;
  const injuredCount = visibleAttendance.filter(a => a.status === "injured").length;
  const totalPlayers = sortedFilteredPlayers.length;
  const totalStatuses = presentCount + absentCount + requestedCount + injuredCount;
  const totalsAligned = totalStatuses === totalPlayers;

  return (
    <div className="px-3 py-4 sm:p-6 max-w-4xl mx-auto space-y-6">
      <div>
        {returnTo && <Button asChild variant="outline" size="sm"><Link href={returnTo}>Torna alla seduta</Link></Button>}
        <h1 className="text-2xl font-bold flex items-center gap-2"><CalendarCheck className="w-6 h-6 text-primary" />{t.trainingAttendance}</h1>
        <p className="text-sm text-muted-foreground mt-1">{t.attendanceDesc}</p>
        {!readOnly && <p className="mt-2 text-xs text-muted-foreground">«Richiesto» annota che il giocatore è richiesto da un’altra squadra. Tocca di nuovo il tasto selezionato per annullare la registrazione.</p>}
      </div>

      {directSessionMode && selectedSession ? (
        <Card>
          <CardContent className="py-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Seduta selezionata</div>
                <div className="mt-1 font-semibold leading-snug">{selectedSession.title ?? "Allenamento"}</div>
                <div className="mt-1 text-sm text-muted-foreground">
                  {formatSessionDateTime(selectedSession.scheduledAt)}
                  {selectedSession.teamName ? ` · ${selectedSession.teamName}` : ""}
                  {selectedSession.location ? ` · ${selectedSession.location}` : ""}
                </div>
              </div>
              <Badge variant="secondary" className="w-fit">Presenze</Badge>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="pt-6">
            <div className="space-y-3">
            {annataOptions.length > 1 ? (
              <div className="space-y-2">
                <Label>Annata da consultare</Label>
                <Select
                  value={annataScope}
                  onValueChange={(value) => {
                    setAnnataScope(value);
                    setTeamScope("");
                    setSessionId(null);
                    setSessionDateFilter("all");
                    setSessionKindFilter("all");
                    setSessionObjectiveFilter("all");
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Seleziona l'annata" />
                  </SelectTrigger>
                  <SelectContent>
                    {annataOptions.map((opt) => (
                      <SelectItem key={opt.id} value={opt.id}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : annataOptions.length === 1 ? (
              <div className="flex items-center gap-2">
                <Label className="mb-0">Annata:</Label>
                <Badge variant="secondary">{annataOptions[0].label}</Badge>
              </div>
            ) : null}

            {!annataScope && annataOptions.length > 1 && (
              <div className="rounded-md border border-dashed bg-muted/20 px-3 py-6 text-center text-sm text-muted-foreground">
                Seleziona un'annata per vedere squadre, sedute e presenze.
              </div>
            )}

            {(annataScope || annataOptions.length <= 1) && teamOptions.length > 1 ? (
              <div className="space-y-2">
                <Label>Squadra di riferimento</Label>
                <Select value={teamScope} onValueChange={setTeamScope}>
                  <SelectTrigger>
                    <SelectValue placeholder="Seleziona squadra" />
                  </SelectTrigger>
                  <SelectContent>
                    {teamOptions.map((opt) => (
                      <SelectItem key={opt.id} value={opt.id}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (annataScope || annataOptions.length <= 1) && teamOptions.length === 1 ? (
              <div className="flex items-center gap-2">
                <Label className="mb-0">Squadra:</Label>
                <Badge variant="secondary">{teamOptions[0].label}</Badge>
              </div>
            ) : null}

            {(annataScope || annataOptions.length <= 1) && teamOptions.length === 0 && (
              <div className="rounded-md border border-dashed bg-muted/20 px-3 py-6 text-center text-sm text-muted-foreground">
                Nessuna seduta di allenamento trovata per questa annata.
              </div>
            )}

            {teamScope && (
              <>
                <div className="grid gap-2 sm:grid-cols-[1fr_220px]">
                  <Select value={sessionDateFilter} onValueChange={(v) => setSessionDateFilter(v)}>
                    <SelectTrigger>
                      <SelectValue placeholder="Data seduta" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Tutte le date</SelectItem>
                      {visibleSessionDates.map((dateIso) => (
                        <SelectItem key={dateIso} value={dateIso}>
                          {dateIso.split("-").reverse().join("/")}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select value={sessionKindFilter} onValueChange={(v) => setSessionKindFilter(v)}>
                    <SelectTrigger>
                      <SelectValue placeholder="Tipologia" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Tutte le tipologie</SelectItem>
                      {visibleSessionKinds.map((kind) => (
                        <SelectItem key={kind} value={kind}>
                          {kind}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Select value={sessionObjectiveFilter} onValueChange={(v) => setSessionObjectiveFilter(v)}>
                    <SelectTrigger>
                      <SelectValue placeholder="Principio" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Tutti i principi</SelectItem>
                      {visibleSessionObjectives.map((objective) => (
                        <SelectItem key={objective} value={objective}>
                          {trainingPrincipleLabel(objective)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid gap-2">
                  {filteredSessions.map((s) => {
                    const summary = attendanceSummaries[String(s.id)];
                    const total = summary?.total ?? 0;
                    const present = summary?.present ?? 0;
                    const absent = summary?.absent ?? 0;
                    const percentage = summary?.percentage ?? 0;
                    const hasSummary = Boolean(summary);
                    return (
                      <Card
                        key={s.id}
                        className={`cursor-pointer transition-colors ${sessionId === s.id ? "border-primary bg-primary/5" : "hover:border-primary/50"}`}
                        onClick={() => openSessionAttendance(s)}
                      >
                        <CardContent className="py-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="font-medium text-sm truncate">
                                {formatSessionDateTime(s.scheduledAt)} {s.title ? `— ${s.title}` : ""}
                              </div>
                              <div className="text-xs text-muted-foreground mt-1">
                                {s.teamName ? `${s.teamName} · ` : ""}
                                {s.sessionKind ? `${s.sessionKind} · ` : ""}
                                {s.location ?? "Luogo non indicato"}
                              </div>
                              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                                <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700 border border-emerald-100">
                                  {hasSummary ? `${present} su ${total || present}` : "0 su 0"}
                                </span>
                                <span className="rounded-full bg-red-50 px-2 py-0.5 font-semibold text-red-700 border border-red-100">
                                  {absent} assenze
                                </span>
                                <span className="rounded-full bg-primary/10 px-2 py-0.5 font-semibold text-primary border border-primary/10">
                                  {percentage}% presenze
                                </span>
                              </div>
                            </div>
                            {sessionId === s.id && <Badge>Selezionata</Badge>}
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                  {filteredSessions.length === 0 && (
                    <div className="text-sm text-muted-foreground py-2">Nessuna seduta trovata con questi filtri.</div>
                  )}
                </div>
              </>
            )}
            </div>
          </CardContent>
        </Card>
      )}

      {sessionId && (
        <div ref={attendanceListRef} className="scroll-mt-24 space-y-4">
          {visibleAttendance.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <Badge variant="outline">Totale giocatori: {totalPlayers}</Badge>
                <Badge variant="outline">Somma stati: {totalStatuses}</Badge>
              </div>
              {!totalsAligned && (
                <div className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
                  Attenzione: la somma degli stati non coincide con il totale giocatori.
                </div>
              )}
              <div className="flex flex-wrap gap-3">
              <Badge variant="default" className="flex items-center gap-1"><CheckCircle2 className="w-3 h-3" />{presentCount} {t.present}</Badge>
              <Badge variant="destructive" className="flex items-center gap-1"><XCircle className="w-3 h-3" />{absentCount} {t.absent}</Badge>
              <Badge className="flex items-center gap-1 bg-sky-500 hover:bg-sky-600 border-sky-500 text-white">
                <CircleDotDashed className="w-3 h-3" />{requestedCount} Richiesto
              </Badge>
              <Badge className="flex items-center gap-1 bg-amber-500 hover:bg-amber-600 border-amber-500 text-white">
                <AlertCircle className="w-3 h-3" />{injuredCount} {t.injured}
              </Badge>
              </div>
            </div>
          )}

          {selectedSession?.teamId && <PlayerEventRequests
            key={selectedSession.id}
            kind="training" eventId={selectedSession.id} teamId={selectedSession.teamId}
            candidates={filteredPlayers
              .filter(player => player.supplementalTeamId === selectedSession.teamId &&
                !sessionTeamIds(selectedSession.teamId, selectedSession.notes).includes(player.teamId ?? 0))
              .map(player => ({ id:player.id, name:`${player.lastName} ${player.firstName}` }))}
          />}
          {selectedSession?.teamId&&<TrainingAvailabilityPanel teamId={selectedSession.teamId} teamIds={sessionTeamIds(selectedSession.teamId,selectedSession.notes)} date={availabilityDay} start={availabilityStart} durationMinutes={selectedSession.durationMinutes}/>}
          <div role="group" aria-label="Registro allenamento" className="flex flex-wrap gap-2">
            <Button size="sm" variant={showConduct ? "outline" : "default"} aria-pressed={!showConduct} onClick={() => setShowConduct(false)}>Appello</Button>
            <Button size="sm" variant={showConduct ? "default" : "outline"} aria-pressed={showConduct} onClick={() => { setConductDraft(null); setShowConduct(true); }}>Condotta</Button>
          </div>
          {showConduct ? <section className="rounded-xl border bg-card p-3">
            <h3 className="font-semibold">Condotta in allenamento</h3>
            <p className="mb-2 text-xs text-muted-foreground">Valutazioni durante o dopo la seduta. La valutazione e le note salvate sono comunicate alla famiglia.</p>
            {conductQuery.isError && <p className="text-sm text-destructive" role="alert">Valutazioni non disponibili.</p>}
            {conductQuery.isPending && <p role="status" className="text-sm">Caricamento valutazioni…</p>}
            <ul className="divide-y">{sortedFilteredPlayers.map(player => {
              const review = conductByPlayer.get(player.id);
              const current = review?.conduct ?? parseAttendanceMeta(getPlayerAttendance(player.id)?.notes).conduct;
              const edit = conductDraft?.playerId === player.id ? conductDraft : null;
              return <li key={player.id} className="space-y-2 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div><p className="text-sm font-medium">{player.lastName} {player.firstName}</p><p className="text-xs text-muted-foreground">{current ? conductLabels[current] : "Da valutare"}</p></div>
                  {role === "coach" && selectedSession && new Date(selectedSession.scheduledAt).getTime() <= Date.now() && !conductQuery.isError && <Button size="sm" variant="outline" disabled={conductMutation.isPending} onClick={() => { conductMutation.reset(); setConductDraft({ playerId: player.id, conduct: current ?? "", note: review?.note ?? "" }); }}>{current ? "Modifica" : "Valuta"}</Button>}
                </div>
                {review?.note && !edit && <p className="break-words text-sm">{review.note}</p>}
                {edit && <div className="grid gap-2 rounded-lg bg-muted/40 p-2">
                  <label className="grid gap-1 text-sm">Valutazione<select className="min-h-9 rounded border bg-background px-2" value={edit.conduct} onChange={event => setConductDraft({ ...edit, conduct: event.target.value as TrainingConduct })}><option value="">Scegli…</option>{Object.entries(conductLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
                  <label className="grid gap-1 text-sm">{edit.conduct === "insufficiente" ? "Motivazione obbligatoria" : "Note per la famiglia"}<textarea className="min-h-16 rounded border bg-background p-2" maxLength={2000} value={edit.note} onChange={event => setConductDraft({ ...edit, note: event.target.value })} /></label>
                  {conductMutation.isError && <p role="alert" className="text-sm text-destructive">{conductMutation.error.message}</p>}
                  <div className="flex flex-wrap justify-end gap-2"><Button size="sm" variant="outline" disabled={conductMutation.isPending} onClick={() => setConductDraft(null)}>Annulla</Button><Button size="sm" disabled={conductMutation.isPending || !edit.conduct || (edit.conduct === "insufficiente" && !edit.note.trim())} onClick={() => conductMutation.mutate(edit)}>Salva condotta</Button></div>
                </div>}
              </li>;
            })}</ul>
          </section> : attLoading ? (
            <div className="text-center py-8 text-muted-foreground">{t.loading}</div>
          ) : (
            <div className="grid gap-2">
              {sortedFilteredPlayers.map((player) => {
                const status = getPlayerStatus(player.id);
                const existingAttendance = getPlayerAttendance(player.id);
                const conduct = conductByPlayer.get(player.id)?.conduct ?? parseAttendanceMeta(existingAttendance?.notes).conduct;
                const Icon = status ? statusIcons[status as keyof typeof statusIcons] : Users;
                const blocked = player.available === false && !hasActiveAvailabilityOverride(player);
                return (
                  <Card key={player.id} className={`transition-shadow ${blocked ? "border-red-200 bg-red-50/50" : "hover:shadow-sm"}`}>
                    <CardContent className="grid grid-cols-[minmax(0,1fr)_112px] gap-x-2 gap-y-2 px-3 py-3 md:grid-cols-[minmax(0,1fr)_auto]">
                      <div className="col-span-2 flex min-w-0 items-center gap-2 md:col-span-1">
                        <Icon className={`h-4 w-4 shrink-0 ${status ? statusColors[status as keyof typeof statusColors] : "text-muted-foreground"}`} />
                        <div className="min-w-0">
                          <span className="text-sm font-medium">{player.lastName} {player.firstName}</span>
                          {status === "requested" && <Badge variant="outline" className="mt-1 border-red-500/30 text-red-700 dark:text-red-300">Richiesto</Badge>}
                          {readOnly && conduct && <p className="text-xs text-muted-foreground">Condotta: {conductLabels[conduct]}</p>}
                          {blocked && (
                            <p className="text-xs font-medium text-red-700">
                              Non disponibile: {reasonLabel(player.unavailabilityReason || player.status)}
                            </p>
                          )}
                        </div>
                      </div>
                      {readOnly ? (
                        <Badge variant={status ? "default" : "secondary"}>
                          {status === "requested" ? "Richiesto" : status ? (t[status as keyof typeof t] as string) : "Non segnato"}
                        </Badge>
                      ) : (
                        <div className="col-span-2 grid min-w-0 grid-cols-[minmax(0,1fr)_112px] items-center gap-2 md:col-span-2 md:grid-cols-[minmax(0,1fr)_auto_132px]">
                        <div className="contents">
                          {player.status === "training_trial" ? <span className="text-xs font-medium">Ospite in prova</span> : parentAvailabilityError?<span role="alert" className="text-xs text-destructive">Disponibilità non disponibili</span>:parentAvailabilityLoading?<span className="text-xs">Caricamento disponibilità...</span>:<ParentAvailabilityBadge status={parentAvailability?.records.find(record=>record.playerId===player.id)?.status}/>}
                          <div role="group" aria-label={`Presenza di ${player.lastName} ${player.firstName}`} className="col-span-2 row-start-2 grid grid-cols-3 gap-1 md:col-span-1 md:row-start-auto">
                          {(["present", "absent", "injured"] as const).map(s => (
                            <Button key={s} size="sm" variant={status === s ? "default" : "outline"}
                              aria-pressed={status === s}
                              className={`h-10 min-w-0 px-0 text-[11px] max-[359px]:text-[10px] sm:px-3 sm:text-xs ${
                                status === s && s === "absent"
                                  ? "bg-red-500 hover:bg-red-600 border-red-500"
                                    : status === s && s === "injured"
                                      ? "bg-amber-500 hover:bg-amber-600 border-amber-500"
                                      : ""
                              }`}
                              disabled={existingAttendance?.notes === "Richiesta squadra supplementare approvata" || (blocked && s !== "absent" && status !== s) || (markAttendance.isPending && markAttendance.variables?.playerId === player.id)}
                              onClick={() => handleStatusChange(player.id, s)}>
                              {t[s as keyof typeof t] as string}
                            </Button>
                          ))}
                          </div>
                        </div>
                        <span className="text-xs text-muted-foreground">Condotta: {conduct ? conductLabels[conduct] : "Da valutare"}</span>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function AttendancePage({ section: pageSection }: { section?: "scuola_calcio" | "settore_giovanile" | "prima_squadra" }) {
  const scope = useTechnicalScope(); const section = scope.enabled ? scope.section : pageSection;
  const {role}=useAuth();const [view,setView]=useState<"players"|"members">("players"),[membersDirty,setMembersDirty]=useState(false);
  const search = useSearch();
  const query = new URLSearchParams(search);
  const path = section ? "/" + section.replace(/_/g, "-") + "/attendance" : "/attendance";
  return <div className="space-y-4">{memberViewRoles.includes(role??"")&&<div className="flex flex-wrap gap-2"><Button type="button" aria-pressed={view==="players"} variant={view==="players"?"default":"outline"} onClick={()=>{if(!membersDirty||window.confirm("Scartare le modifiche non salvate alle presenze membri?"))setView("players");}}>Giocatori</Button><Button type="button" aria-pressed={view==="members"} variant={view==="members"?"default":"outline"} onClick={()=>setView("members")}>Membri · allenamenti e partite</Button></div>}
    {view==="members"&&memberViewRoles.includes(role??"")?<MemberAttendance onDirty={setMembersDirty} section={section} initialDate={query.get("date")??undefined} initialEventId={Number(query.get("sessionId"))||undefined}/>:query.has("sessionId")||query.has("date")?<AttendanceSheet key={search} section={section}/>:<AttendanceRegister key={`${section}:${scope.teamId}`} section={section} lockTeam={scope.enabled && !!scope.teamId} initialTeamId={scope.enabled && scope.teamId ? String(scope.teamId) : query.get("teamId") ?? undefined} attendancePath={path}/>}</div>;
}

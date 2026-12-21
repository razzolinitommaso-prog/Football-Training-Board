import { DisclosureSummary } from "@/components/ui/disclosure-summary";
import { EventFamilyFields, OrganizerEventAdhesions, emptyEventFamilyDraft, serializeEventFamilyDraft, type OrganizerEvent } from "@/components/calendar/EventFamilyManagement";
import { trainingSlotOnDate } from "@workspace/api-zod";
import { useState, useMemo, useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  format, addMonths, subMonths, startOfMonth, endOfMonth,
  startOfWeek, endOfWeek, eachDayOfInterval, isSameMonth, isSameDay, getDay,
  isBefore, isAfter,
} from "date-fns";
import { it } from "date-fns/locale";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CalendarRange, Trophy, Dumbbell, Filter, RotateCcw, Plus, ClipboardList, Paperclip, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { normalizeSessionRole } from "@/lib/session-role";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import {
  EMPTY_SCHEDULE_FILTER,
  scheduleTimeFilterActive,
  datePassesScheduleFilter,
  combineLocalDayWithHHmm,
  type ScheduleFilterOpts,
} from "@/lib/calendar-schedule-filter";
import { ScheduleFilterFields } from "@/components/calendar/ScheduleFilterFields";
import { useToast } from "@/hooks/use-toast";
import { withApi } from "@/lib/api-base";

type Section = "scuola_calcio" | "settore_giovanile" | "prima_squadra";

interface TrainingSlot { day: string; startTime: string; endTime: string; jointTeamId?:number|null; validFrom?:string|null; validUntil?:string|null; }
interface Team {
  id: number;
  name: string;
  category?: string;
  seasonTrainingStartDate?: string | null;
  officialTrainingEndDate?: string | null;
  trainingSchedule?: TrainingSlot[];
}
interface Match { id: number; opponent: string; date: string; homeAway: string; result?: string; teamId?: number; teamName?: string; competition?: string; }
interface PlayerLite { id: number; firstName?: string; lastName?: string; teamId?: number | null; }
interface ClubMemberLite {
  id: number;
  firstName?: string;
  lastName?: string;
  email?: string;
  role?: string;
  clubSection?: string[] | string | null;
}
type ExtraCategory = "evento_generico" | "torneo" | "cena" | "corso" | "riunione" | "evento_societario" | "staff" | "allenamento_preparazione" | "camp_estivo" | "partita_interna" | "provino";
type ExtraFrequency = "everyday" | "selected_days";
type ExtraTargetAudience = "all" | "staff" | "parents" | "teams";
interface ExtraEvent {
  id: number;
  clubWide?: boolean;
  section: Section;
  category: ExtraCategory;
  title: string;
  dateFrom: string;
  dateTo: string;
  startTime: string;
  endTime: string;
  frequency: ExtraFrequency;
  weekdays: number[];
  targetMode: "all" | "selected";
  targetAudience?: ExtraTargetAudience | string | null;
  notifyStaff?: number | boolean | null;
  notifyParents?: number | boolean | null;
  locationName?: string | null;
  locationUrl?: string | null;
  notes?: string | null;
  attachmentName?: string | null;
  attachmentMimeType?: string | null;
  attachmentData?: string | null;
  memberIds?: number[] | null;
  teamIds: number[];
  playerIds: number[];
}

async function apiFetch(url: string) {
  const res = await fetch(withApi(url), { credentials: "include" });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

const ITALIAN_DAY_MAP: Record<string, number> = {
  "Domenica": 0, "Lunedì": 1, "Martedì": 2, "Mercoledì": 3,
  "Giovedì": 4, "Venerdì": 5, "Sabato": 6,
};

const WEEK_HEADERS = ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"];

const TEAM_PALETTE = [
  { bg: "bg-blue-500",    soft: "bg-blue-100 text-blue-800 border-blue-200" },
  { bg: "bg-emerald-500", soft: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  { bg: "bg-amber-500",   soft: "bg-amber-100 text-amber-800 border-amber-200" },
  { bg: "bg-violet-500",  soft: "bg-violet-100 text-violet-800 border-violet-200" },
  { bg: "bg-rose-500",    soft: "bg-rose-100 text-rose-800 border-rose-200" },
  { bg: "bg-sky-500",     soft: "bg-sky-100 text-sky-800 border-sky-200" },
  { bg: "bg-teal-500",    soft: "bg-teal-100 text-teal-800 border-teal-200" },
  { bg: "bg-orange-500",  soft: "bg-orange-100 text-orange-800 border-orange-200" },
  { bg: "bg-pink-500",    soft: "bg-pink-100 text-pink-800 border-pink-200" },
  { bg: "bg-indigo-500",  soft: "bg-indigo-100 text-indigo-800 border-indigo-200" },
];

const SECTION_LABELS: Record<Section, string> = {
  scuola_calcio: "Scuola Calcio",
  settore_giovanile: "Settore Giovanile",
  prima_squadra: "Prima Squadra",
};

const EXTRA_CATEGORY_LABELS: Record<ExtraCategory, string> = {
  evento_generico: "Evento generico",
  torneo: "Torneo",
  cena: "Cena",
  corso: "Corso",
  riunione: "Riunione",
  evento_societario: "Evento societario",
  staff: "Impegno staff",
  allenamento_preparazione: "Allenamento preparazione",
  camp_estivo: "Camp estivo",
  partita_interna: "Partita interna",
  provino: "Provino",
};

const EXTRA_CATEGORY_OPTIONS = Object.keys(EXTRA_CATEGORY_LABELS) as ExtraCategory[];

interface CalendarEvent {
  type: "training" | "match" | "extra";
  teamId?: number;
  teamName: string;
  label: string;
  time?: string;
  opponent?: string;
  homeAway?: string;
  result?: string;
  /** Istante locale (inizio allenamento o partita) per filtri orario. */
  at: Date;
}

function getSchoolYear(date: Date): { start: Date; end: Date; label: string } {
  const month = date.getMonth();
  const year = date.getFullYear();
  const startYear = month >= 8 ? year : year - 1;
  return {
    start: new Date(startYear, 8, 1),
    end: new Date(startYear + 1, 5, 30),
    label: `${startYear}/${startYear + 1}`,
  };
}

function getInitialMonth(today: Date): Date {
  const month = today.getMonth();
  const year = today.getFullYear();
  if (month === 6 || month === 7) return new Date(year, 8, 1);
  return new Date(year, month, 1);
}

type ExtraAttachment = {
  name: string;
  mimeType: string;
  data: string;
};

function parseDateOnly(value?: string | null, endOfDay = false): Date | null {
  const raw = String(value ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const parsed = new Date(`${raw}T${endOfDay ? "23:59:59" : "00:00:00"}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function normalizeTeamOrderLabel(value?: string | null): string {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function teamCategoryOrderRank(value?: string | null): number {
  const text = normalizeTeamOrderLabel(value);
  if (text.includes("piccoli amici")) return 0;
  if (text.includes("primi calci")) return 1;
  if (text.includes("pulcini")) return 2;
  if (text.includes("esordienti")) return 3;
  if (text.includes("giovanissimi")) return 4;
  if (text.includes("allievi") || text.includes("alievi")) return 5;
  if (text.includes("juniores") || text.includes("juniors")) return 6;
  if (text.includes("prima squadra")) return 7;
  return 99;
}

function teamYearOrderRank(value?: string | null): number {
  const text = normalizeTeamOrderLabel(value);
  if (/(^|\s)1\s*[^\s\w]*\s*(?:o\s*)?anno\b/.test(text) || /(^|\s)1\s*(?:Â°|Âº|o)(\s|$)/.test(text)) return 1;
  if (/(^|\s)2\s*[^\s\w]*\s*(?:o\s*)?anno\b/.test(text) || /(^|\s)2\s*(?:Â°|Âº|o)(\s|$)/.test(text)) return 2;
  return 99;
}

function compareTeamsBySportPath(a: Team, b: Team): number {
  const categoryDiff = teamCategoryOrderRank(a.name) - teamCategoryOrderRank(b.name);
  if (categoryDiff !== 0) return categoryDiff;
  const yearDiff = teamYearOrderRank(a.name) - teamYearOrderRank(b.name);
  if (yearDiff !== 0) return yearDiff;
  return String(a.name ?? "").localeCompare(String(b.name ?? ""), "it", { numeric: true, sensitivity: "base" });
}

function memberSectionLabel(value: ClubMemberLite["clubSection"]) {
  const sections = Array.isArray(value) ? value : value ? [value] : [];
  return sections
    .map((item) => SECTION_LABELS[item as Section] ?? String(item))
    .filter(Boolean)
    .join(", ");
}

export default function SectionCalendar({ section }: { section: Section }) {
  const { role, sections, user, club } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const nr = normalizeSessionRole(role);
  const canManageExtraEvents = ["admin", "presidente", "secretary", "director", "technical_director"].includes(nr);
  const hasMultipleSectionAccess = Array.isArray(sections) && new Set(sections.filter(Boolean)).size > 1;
  const canSelectCrossSectionMembers =
    ["admin", "presidente", "director", "technical_director"].includes(nr) ||
    (nr === "secretary" && hasMultipleSectionAccess);
  const today = useMemo(() => new Date(), []);
  const schoolYear = useMemo(() => getSchoolYear(today), [today]);
  const [currentMonth, setCurrentMonth] = useState(() => getInitialMonth(today));
  /** Squadre (annate) da mostrare nel calendario; all’avvio tutte incluse. */
  const [selectedTeamIds, setSelectedTeamIds] = useState<Set<number>>(() => new Set());
  const [selectedExtraCategories, setSelectedExtraCategories] = useState<Set<ExtraCategory>>(
    () => new Set(EXTRA_CATEGORY_OPTIONS),
  );
  const previousValidTeamIdsRef = useRef<Set<number>>(new Set());
  const [scheduleFilter, setScheduleFilter] = useState<ScheduleFilterOpts>(() => ({
    ...EMPTY_SCHEDULE_FILTER,
  }));
  const [showScheduleFilters, setShowScheduleFilters] = useState(true);
  const [extraDialogOpen, setExtraDialogOpen] = useState(false);
  const [extraCategory, setExtraCategory] = useState<ExtraCategory>("evento_generico");
  const [extraTargetAudience, setExtraTargetAudience] = useState<ExtraTargetAudience>("all");
  const [extraNotifyStaff, setExtraNotifyStaff] = useState(true);
  const [extraNotifyParents, setExtraNotifyParents] = useState(true);
  const [extraTitle, setExtraTitle] = useState("");
  const [extraLocationName, setExtraLocationName] = useState("");
  const [extraLocationUrl, setExtraLocationUrl] = useState("");
  const [extraNotes, setExtraNotes] = useState("");
  const [familyDraft, setFamilyDraft] = useState(emptyEventFamilyDraft);
  const [extraAttachment, setExtraAttachment] = useState<ExtraAttachment | null>(null);
  const [extraDateFrom, setExtraDateFrom] = useState("");
  const [extraDateTo, setExtraDateTo] = useState("");
  const [extraStartTime, setExtraStartTime] = useState("17:00");
  const [extraEndTime, setExtraEndTime] = useState("18:30");
  const [extraFrequency, setExtraFrequency] = useState<ExtraFrequency>("everyday");
  const [extraWeekdays, setExtraWeekdays] = useState<number[]>([1, 3, 5]);
  const [extraTargetMode, setExtraTargetMode] = useState<"all" | "selected">("all");
  const [extraTeamIds, setExtraTeamIds] = useState<number[]>([]);
  const [extraPlayerIds, setExtraPlayerIds] = useState<number[]>([]);
  const [extraMemberIds, setExtraMemberIds] = useState<number[]>([]);

  const goToPrev = () => setCurrentMonth(m => subMonths(m, 1));
  const goToNext = () => setCurrentMonth(m => addMonths(m, 1));
  const { data: allTeams = [] } = useQuery<Team[]>({
    queryKey: ["/api/teams", section],
    queryFn: () => apiFetch(`/api/teams?section=${section}`),
  });
  const orderedTeams = useMemo(() => [...allTeams].sort(compareTeamsBySportPath), [allTeams]);

  const { data: allMatches = [] } = useQuery<Match[]>({
    queryKey: ["/api/matches"],
    queryFn: () => apiFetch("/api/matches"),
  });
  const { data: allPlayers = [] } = useQuery<PlayerLite[]>({
    queryKey: ["/api/players", section, "calendar-extra"],
    queryFn: () => apiFetch(`/api/players?section=${section}`),
  });
  const { data: allMembers = [] } = useQuery<ClubMemberLite[]>({
    queryKey: ["/api/clubs/me/members", "calendar-extra", canSelectCrossSectionMembers ? "all-sections" : section],
    queryFn: () => apiFetch(canSelectCrossSectionMembers ? "/api/clubs/me/members" : `/api/clubs/me/members?section=${section}`),
    enabled: canManageExtraEvents,
  });
  const { data: extraEvents = [] } = useQuery<ExtraEvent[]>({
    queryKey: ["/api/calendar-extra-events", club?.id, user?.id, section],
    queryFn: () => apiFetch(`/api/calendar-extra-events?section=${section}`),
  });

  const sectionTeamIds = useMemo(() => new Set(allTeams.map(t => t.id)), [allTeams]);

  useEffect(() => {
    const validIds = new Set(allTeams.map((t) => t.id));
    const oldIds = previousValidTeamIdsRef.current;
    previousValidTeamIdsRef.current = validIds;

    if (validIds.size === 0) {
      setSelectedTeamIds(new Set());
      return;
    }

    setSelectedTeamIds((prev) => {
      if (prev.size === 0 && oldIds.size === 0) {
        return validIds;
      }
      const next = new Set<number>();
      for (const id of prev) {
        if (validIds.has(id)) next.add(id);
      }
      for (const id of validIds) {
        if (!oldIds.has(id)) next.add(id);
      }
      return next;
    });
  }, [allTeams]);

  const teamColorMap = useMemo(() => {
    const map = new Map<number, typeof TEAM_PALETTE[0]>();
    allTeams.forEach((t, i) => map.set(t.id, TEAM_PALETTE[i % TEAM_PALETTE.length]));
    return map;
  }, [allTeams]);

  const calendarDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(currentMonth), { weekStartsOn: 1 });
    const end = endOfWeek(endOfMonth(currentMonth), { weekStartsOn: 1 });
    return eachDayOfInterval({ start, end });
  }, [currentMonth]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    const seasonStart = schoolYear.start;
    const seasonEnd = schoolYear.end;
    // Scuola calcio: attività allenamento fino a fine seconda settimana di giugno.
    const addEvent = (date: Date, evt: CalendarEvent) => {
      if (evt.teamId != null && (isBefore(date, seasonStart) || isAfter(date, seasonEnd))) return;
      const key = format(date, "yyyy-MM-dd");
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(evt);
    };

    const visibleTeams = allTeams.filter((t) => selectedTeamIds.has(t.id));

    calendarDays.forEach(day => {
      const jsDay = getDay(day);
      visibleTeams.forEach(team => {
        const trainingStart = parseDateOnly(team.seasonTrainingStartDate);
        const trainingEnd = parseDateOnly(team.officialTrainingEndDate, true);
        if (trainingStart && isBefore(day, trainingStart)) return;
        if (trainingEnd && isAfter(day, trainingEnd)) return;
        (team.trainingSchedule ?? []).forEach(slot => {
          if (!trainingSlotOnDate(slot,format(day,"yyyy-MM-dd"))) return;
          const slotDay = ITALIAN_DAY_MAP[slot.day];
          if (slotDay === jsDay) {
            const at = combineLocalDayWithHHmm(day, slot.startTime ?? "00:00");
            const root=slot.jointTeamId??team.id;
            if(map.get(format(day,"yyyy-MM-dd"))?.some(event=>event.type==="training"&&event.teamId===root&&event.time===`${slot.startTime}–${slot.endTime}`))return;
            const leader=allTeams.find(item=>item.id===root);
            const followers=allTeams.filter(item=>item.trainingSchedule?.some(candidate=>candidate.jointTeamId===root&&trainingSlotOnDate(candidate,format(day,"yyyy-MM-dd"))));
            const label=followers.length?"Congiunto · "+[leader?.name??team.name,...followers.map(item=>item.name)].join(" + "):team.name;
            addEvent(day, {
              type: "training",
              teamId: root,
              teamName: label,
              label,
              time: `${slot.startTime}–${slot.endTime}`,
              at,
            });
          }
        });
      });
    });

    allMatches.forEach(match => {
      if (!match.teamId || !sectionTeamIds.has(match.teamId)) return;
      if (!selectedTeamIds.has(match.teamId)) return;
      if (!match.date) return;
      const matchDate = new Date(match.date);
      const team = allTeams.find(t => t.id === match.teamId);
      if (!team) return;
      addEvent(matchDate, {
        type: "match",
        teamId: match.teamId,
        teamName: team.name,
        label: team.name,
        opponent: match.opponent,
        homeAway: match.homeAway,
        result: match.result ?? undefined,
        at: matchDate,
      });
    });

    extraEvents.forEach((evt) => {
      if (!evt.clubWide && evt.section !== section) return;
      if (!selectedExtraCategories.has(evt.category)) return;
      const from = new Date(`${evt.dateFrom}T00:00:00`);
      const to = new Date(`${evt.dateTo}T00:00:00`);
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || isAfter(from, to)) return;
      const days = calendarDays.filter(day => !isBefore(day, from) && !isAfter(day, to));
      const teamsForEvent =
        evt.targetMode === "all"
          ? allTeams.filter((t) => selectedTeamIds.has(t.id))
          : allTeams.filter((t) => evt.teamIds.includes(t.id) && selectedTeamIds.has(t.id));
      days.forEach((day) => {
        if (evt.frequency === "selected_days" && !evt.weekdays.includes(getDay(day))) return;
        const at = combineLocalDayWithHHmm(day, evt.startTime || "00:00");
        if (evt.clubWide) {
          addEvent(day, { type: "extra", teamName: "Appuntamento societario", label: evt.title, time: evt.startTime + "–" + evt.endTime, at });
          return;
        }
        teamsForEvent.forEach((team) => {
          addEvent(day, {
            type: "extra",
            teamId: team.id,
            teamName: team.name,
            label: evt.title,
            time: `${evt.startTime}–${evt.endTime}`,
            at,
          });
        });
      });
    });

    return map;
  }, [calendarDays, allTeams, allMatches, sectionTeamIds, schoolYear, selectedTeamIds, selectedExtraCategories, extraEvents, section]);

  const eventsByDayFiltered = useMemo(() => {
    if (!scheduleTimeFilterActive(scheduleFilter)) return eventsByDay;
    const out = new Map<string, CalendarEvent[]>();
    eventsByDay.forEach((list, key) => {
      out.set(
        key,
        list.filter((e) => datePassesScheduleFilter(e.at, scheduleFilter)),
      );
    });
    return out;
  }, [eventsByDay, scheduleFilter]);

  const monthLabel = format(currentMonth, "MMMM yyyy", { locale: it });
  const playersForExtraSelection = useMemo(() => {
    if (extraTargetMode === "all" || extraTeamIds.length === 0) return allPlayers;
    const set = new Set(extraTeamIds);
    return allPlayers.filter((p) => set.has(Number(p.teamId ?? 0)));
  }, [allPlayers, extraTargetMode, extraTeamIds]);

  const toggleWeekday = (weekday: number) => {
    setExtraWeekdays((prev) => (prev.includes(weekday) ? prev.filter((d) => d !== weekday) : [...prev, weekday].sort((a, b) => a - b)));
  };

  const toggleExtraPlayer = (playerId: number) => {
    setExtraPlayerIds((prev) => (prev.includes(playerId) ? prev.filter((id) => id !== playerId) : [...prev, playerId]));
  };

  const toggleExtraMember = (memberId: number) => {
    setExtraMemberIds((prev) => (prev.includes(memberId) ? prev.filter((id) => id !== memberId) : [...prev, memberId]));
  };

  const toggleExtraTeam = (teamId: number) => {
    setExtraTeamIds((prev) => (prev.includes(teamId) ? prev.filter((id) => id !== teamId) : [...prev, teamId]));
  };

  const toggleExtraCategoryFilter = (category: ExtraCategory) => {
    setSelectedExtraCategories((prev) => {
      const next = new Set(prev);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });
  };

  const openExtraEventDialogForDate = (day: Date) => {
    if (!canManageExtraEvents) return;
    const isoDate = format(day, "yyyy-MM-dd");
    setExtraDateFrom(isoDate);
    setExtraDateTo(isoDate);
    const visibleTeamIds = Array.from(selectedTeamIds);
    if (visibleTeamIds.length > 0 && visibleTeamIds.length < allTeams.length) {
      setExtraTargetMode("selected");
      setExtraTeamIds(visibleTeamIds);
      setExtraTargetAudience("teams");
    } else {
      setExtraTargetMode("all");
      setExtraTeamIds([]);
    }
    setExtraDialogOpen(true);
  };

  const handleExtraAttachmentChange = (file?: File | null) => {
    if (!file) {
      setExtraAttachment(null);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast({ title: "Allegato troppo grande", description: "Usa un file entro 5 MB.", variant: "destructive" });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const data = typeof reader.result === "string" ? reader.result : "";
      if (!data) {
        toast({ title: "Allegato non letto", description: "Riprova con un altro file.", variant: "destructive" });
        return;
      }
      setExtraAttachment({ name: file.name, mimeType: file.type || "application/octet-stream", data });
    };
    reader.onerror = () => {
      toast({ title: "Allegato non letto", description: "Riprova con un altro file.", variant: "destructive" });
    };
    reader.readAsDataURL(file);
  };

  const createExtraEventMutation = useMutation({
    mutationFn: async () => {
      const categoryLabel = EXTRA_CATEGORY_LABELS[extraCategory] ?? "Evento";
      const title = extraTitle.trim() || categoryLabel;
      const body = {
        section,
        category: extraCategory,
        title,
        locationName: extraLocationName.trim(),
        locationUrl: extraLocationUrl.trim(),
        notes: extraNotes.trim(),
        ...serializeEventFamilyDraft(familyDraft),
        dateFrom: extraDateFrom,
        dateTo: extraDateTo,
        startTime: extraStartTime,
        endTime: extraEndTime,
        frequency: extraFrequency,
        weekdays: extraFrequency === "selected_days" ? extraWeekdays : [],
        targetAudience: extraTargetAudience,
        notifyStaff: extraNotifyStaff,
        notifyParents: extraNotifyParents,
        attachment: extraAttachment,
        targetMode: extraTargetMode,
        teamIds: extraTargetMode === "selected" ? extraTeamIds : [],
        playerIds: extraPlayerIds,
        memberIds: extraMemberIds,
      };
      const res = await fetch(withApi("/api/calendar-extra-events"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await res.text());
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["/api/calendar-extra-events"] });
      setExtraDialogOpen(false);
      setExtraCategory("evento_generico");
      setExtraTargetAudience("all");
      setExtraNotifyStaff(true);
      setExtraNotifyParents(true);
      setExtraTitle("");
      setExtraLocationName("");
      setExtraLocationUrl("");
      setExtraNotes("");
      setFamilyDraft(emptyEventFamilyDraft);
      setExtraAttachment(null);
      setExtraDateFrom("");
      setExtraDateTo("");
      setExtraStartTime("17:00");
      setExtraEndTime("18:30");
      setExtraFrequency("everyday");
      setExtraWeekdays([1, 3, 5]);
      setExtraTargetMode("all");
      setExtraTeamIds([]);
      setExtraPlayerIds([]);
      setExtraMemberIds([]);
      toast({ title: "Evento calendario creato" });
    },
    onError: (err) => {
      toast({ title: "Evento non creato", description: err instanceof Error ? err.message : "Errore", variant: "destructive" });
    },
  });

  const handleCreateExtraEvent = () => {
    if (!extraDateFrom || !extraDateTo || !extraStartTime || !extraEndTime) return;
    if (extraFrequency === "selected_days" && extraWeekdays.length === 0) return;
    if (extraTargetMode === "selected" && extraTeamIds.length === 0) return;
    createExtraEventMutation.mutate();
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <CalendarRange className="w-6 h-6 text-primary" />
            Calendario — {SECTION_LABELS[section]}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Stagione sportiva {schoolYear.label} · 1 settembre – 30 giugno
          </p>
        </div>
        {role && ["director", "technical_director", "sporting_director", "coach", "fitness_coach", "athletic_director"].includes(role) && <Button asChild variant="outline"><a href="/disposizione-campi">Disposizione campi</a></Button>}
        {canManageExtraEvents && (
          <Button type="button" className="gap-2" onClick={() => setExtraDialogOpen(true)}>
            <Plus className="w-4 h-4" />
            Aggiungi evento
          </Button>
        )}
      </div>

      {allTeams.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm font-medium text-foreground">
              Annate visibili
              <span className="font-normal text-muted-foreground">
                {" "}
                ({selectedTeamIds.size}/{allTeams.length})
              </span>
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() => setSelectedTeamIds(new Set(orderedTeams.map((t) => t.id)))}
              >
                Tutte
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 text-xs"
                onClick={() => setSelectedTeamIds(new Set())}
              >
                Nessuna
              </Button>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Clicca un&apos;annata per includerla o escluderla dal calendario (anche più di una).
          </p>
          <div className="flex flex-wrap gap-2">
            {orderedTeams.map((team) => {
              const color = teamColorMap.get(team.id);
              const on = selectedTeamIds.has(team.id);
              return (
                <button
                  key={team.id}
                  type="button"
                  onClick={() => {
                    setSelectedTeamIds((prev) => {
                      const next = new Set(prev);
                      if (next.has(team.id)) next.delete(team.id);
                      else next.add(team.id);
                      return next;
                    });
                  }}
                  className={cn(
                    "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border transition-all",
                    color?.soft,
                    on
                      ? "ring-2 ring-primary/60 ring-offset-2 ring-offset-background shadow-sm"
                      : "opacity-45 hover:opacity-80",
                  )}
                  aria-pressed={on}
                >
                  <span className={cn("w-2 h-2 rounded-full shrink-0", color?.bg)} />
                  {team.name}
                </button>
              );
            })}
          </div>
          {selectedTeamIds.size === 0 && (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              Nessuna annata selezionata: il calendario è vuoto. Usa «Tutte» o clicca le annate da vedere.
            </p>
          )}
        </div>
      )}

      <div className="space-y-2 rounded-xl border border-border/80 bg-muted/10 p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-foreground">
              Appuntamenti
              <span className="font-normal text-muted-foreground">
                {" "}
                ({selectedExtraCategories.size}/{EXTRA_CATEGORY_OPTIONS.length})
              </span>
            </p>
            <p className="text-xs text-muted-foreground">
              Filtra riunioni, corsi, cene e altri eventi senza cambiare il filtro annate.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() => setSelectedExtraCategories(new Set(EXTRA_CATEGORY_OPTIONS))}
            >
              Tutti
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 text-xs"
              onClick={() => setSelectedExtraCategories(new Set())}
            >
              Nessuno
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {EXTRA_CATEGORY_OPTIONS.map((category) => {
            const on = selectedExtraCategories.has(category);
            return (
              <button
                key={category}
                type="button"
                onClick={() => toggleExtraCategoryFilter(category)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-all",
                  on
                    ? "border-sky-300 bg-sky-100 text-sky-900 ring-2 ring-sky-200"
                    : "border-border bg-background text-muted-foreground opacity-60 hover:opacity-90",
                )}
                aria-pressed={on}
              >
                <ClipboardList className="h-3 w-3" />
                {EXTRA_CATEGORY_LABELS[category]}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <Button variant="outline" size="sm" className="h-9 text-xs" onClick={goToPrev}>
          Mese precedente
        </Button>
        <Button variant="outline" size="icon" onClick={goToPrev}>
          <ChevronLeft className="w-4 h-4" />
        </Button>
        <span className="text-base font-semibold min-w-[155px] text-center capitalize">
          {monthLabel}
        </span>
        <Button variant="outline" size="icon" onClick={goToNext}>
          <ChevronRight className="w-4 h-4" />
        </Button>
        <Button variant="outline" size="sm" className="h-9 text-xs" onClick={goToNext}>
          Mese successivo
        </Button>
      </div>

      <div className="rounded-xl border border-border/80 bg-muted/15 p-4 space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-medium text-foreground">
              <Filter className="w-4 h-4 text-primary shrink-0" />
              Filtro giorno e fascia oraria
            </div>
            {showScheduleFilters && (
              <p className="text-xs text-muted-foreground mt-1 max-w-2xl">
                Utile in segreteria per vedere solo impegni in certi slot (es. sabato mattina) e valutare
                disponibilità di campo o sovrapposizioni tra annate.
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0"
              onClick={() => setShowScheduleFilters((v) => !v)}
              title={showScheduleFilters ? "Nascondi filtri orari" : "Mostra filtri orari"}
            >
              {showScheduleFilters ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </Button>
            {showScheduleFilters && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 gap-1.5 shrink-0"
                disabled={!scheduleTimeFilterActive(scheduleFilter)}
                onClick={() => setScheduleFilter({ ...EMPTY_SCHEDULE_FILTER })}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Azzera orario
              </Button>
            )}
          </div>
        </div>
        {showScheduleFilters && (
          <ScheduleFilterFields value={scheduleFilter} onChange={setScheduleFilter} idPrefix={`sec-cal-${section}`} />
        )}
      </div>

      <div className="border rounded-xl overflow-hidden shadow-sm bg-card">
        <div className="grid grid-cols-7 border-b bg-muted/30">
          {WEEK_HEADERS.map(h => (
            <div key={h} className="py-2 text-center text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              {h}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {calendarDays.map((day, idx) => {
            const key = format(day, "yyyy-MM-dd");
            const events = eventsByDayFiltered.get(key) ?? [];
            const isToday = isSameDay(day, today);
            const isCurrentMonth = isSameMonth(day, currentMonth);
            const isLastRow = idx >= calendarDays.length - 7;
            const isRightEdge = idx % 7 === 6;

            return (
              <div
                key={key}
                role={canManageExtraEvents ? "button" : undefined}
                tabIndex={canManageExtraEvents ? 0 : undefined}
                onClick={() => openExtraEventDialogForDate(day)}
                onKeyDown={(event) => {
                  if (!canManageExtraEvents) return;
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    openExtraEventDialogForDate(day);
                  }
                }}
                className={[
                  "min-h-[100px] p-1.5 border-b border-r flex flex-col gap-0.5",
                  canManageExtraEvents && "cursor-pointer hover:bg-primary/5 focus:outline-none focus:ring-2 focus:ring-primary/40 focus:ring-inset",
                  !isCurrentMonth && "bg-muted/20",
                  isLastRow && "border-b-0",
                  isRightEdge && "border-r-0",
                ].filter(Boolean).join(" ")}
              >
                <span className={[
                  "text-xs font-semibold w-6 h-6 flex items-center justify-center rounded-full mb-0.5 self-end",
                  isToday
                    ? "bg-primary text-primary-foreground"
                    : isCurrentMonth
                    ? "text-foreground"
                    : "text-muted-foreground/50",
                ].join(" ")}>
                  {format(day, "d")}
                </span>
                {events.map((evt, i) => {
                  if (evt.type === "training") {
                    return (
                      <div
                        key={`t-${i}`}
                        onClick={(event) => event.stopPropagation()}
                        title={`${evt.teamName} — Allenamento ${evt.time}`}
                        className="flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium leading-tight text-emerald-800 cursor-default"
                      >
                        <Dumbbell className="w-2.5 h-2.5 flex-shrink-0 opacity-80" />
                        <span className="truncate">{evt.teamName}</span>
                        {evt.time && <span className="flex-shrink-0 opacity-70 hidden sm:inline">{evt.time}</span>}
                      </div>
                    );
                  }
                  if (evt.type === "extra") {
                    return (
                      <div
                        key={`x-${i}`}
                        onClick={(event) => event.stopPropagation()}
                        title={`${evt.teamName} — ${evt.label} ${evt.time ?? ""}`.trim()}
                        className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border leading-tight cursor-default bg-sky-100 text-sky-800 border-sky-200"
                      >
                        <ClipboardList className="w-2.5 h-2.5 flex-shrink-0 opacity-80" />
                        <span className="truncate">{evt.label}</span>
                      </div>
                    );
                  }
                  return (
                    <div
                      key={`m-${i}`}
                      onClick={(event) => event.stopPropagation()}
                      title={`${evt.teamName} vs ${evt.opponent} (${evt.homeAway === "home" ? "Casa" : "Trasferta"})`}
                      className="flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold leading-tight text-blue-800 cursor-default"
                    >
                      <Trophy className="w-2.5 h-2.5 flex-shrink-0 opacity-80" />
                      <span className="truncate">vs {evt.opponent}</span>
                      {evt.result && <span className="flex-shrink-0 font-bold">{evt.result}</span>}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex items-center gap-6 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <Dumbbell className="w-3.5 h-3.5" /> Allenamento
        </span>
        <span className="flex items-center gap-1.5">
          <Trophy className="w-3.5 h-3.5" /> Partita
        </span>
        <span className="flex items-center gap-1.5">
          <ClipboardList className="w-3.5 h-3.5" /> Evento calendario
        </span>
      </div>

      {extraEvents.some(event => Array.isArray((event as OrganizerEvent).familyReplies)) && <details className="rounded-xl border bg-card">
        <DisclosureSummary className="p-4 font-semibold">Adesioni agli eventi</DisclosureSummary>
        <div className="space-y-2 border-t p-3">{(extraEvents as OrganizerEvent[])
          .filter(event => Array.isArray(event.familyReplies))
          .map(event => <OrganizerEventAdhesions key={event.id} event={event} onSaved={() => void qc.invalidateQueries({ queryKey: ["/api/calendar-extra-events"] })} />)}</div>
      </details>}
      <Dialog open={extraDialogOpen} onOpenChange={setExtraDialogOpen}>
        <DialogContent className="flex max-h-[92vh] max-w-2xl flex-col overflow-hidden p-0">
          <DialogHeader className="shrink-0 border-b px-6 py-4">
            <DialogTitle>Nuovo evento calendario</DialogTitle>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Tipologia</Label>
              <Select value={extraCategory} onValueChange={(v) => setExtraCategory(v as ExtraCategory)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="evento_generico">Evento generico</SelectItem>
                  <SelectItem value="evento_societario">Evento societario</SelectItem>
                  <SelectItem value="torneo">Torneo</SelectItem>
                  <SelectItem value="cena">Cena</SelectItem>
                  <SelectItem value="corso">Corso</SelectItem>
                  <SelectItem value="riunione">Riunione</SelectItem>
                  <SelectItem value="staff">Impegno staff</SelectItem>
                  <SelectItem value="allenamento_preparazione">Allenamenti preparazione</SelectItem>
                  <SelectItem value="camp_estivo">Camp estivo</SelectItem>
                  <SelectItem value="partita_interna">Partite interne</SelectItem>
                  <SelectItem value="provino">Provini</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Descrizione evento</Label>
              <Input value={extraTitle} onChange={(e) => setExtraTitle(e.target.value)} placeholder="Es. Riunione staff, cena sociale, torneo..." />
            </div>
            <div className="space-y-1">
              <Label>Data da</Label>
              <Input type="date" value={extraDateFrom} onChange={(e) => setExtraDateFrom(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Data a</Label>
              <Input type="date" value={extraDateTo} onChange={(e) => setExtraDateTo(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Orario inizio</Label>
              <Input type="time" value={extraStartTime} onChange={(e) => setExtraStartTime(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Orario fine</Label>
              <Input type="time" value={extraEndTime} onChange={(e) => setExtraEndTime(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Luogo</Label>
              <Input value={extraLocationName} onChange={(e) => setExtraLocationName(e.target.value)} placeholder="Es. Campo sportivo, sede, palestra..." />
            </div>
            <div className="space-y-1">
              <Label>Link mappe</Label>
              <Input value={extraLocationUrl} onChange={(e) => setExtraLocationUrl(e.target.value)} placeholder="https://maps.google.com/..." />
            </div>
            <div className="space-y-1">
              <Label>Frequenza</Label>
              <Select value={extraFrequency} onValueChange={(v) => setExtraFrequency(v as ExtraFrequency)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="everyday">Tutti i giorni</SelectItem>
                  <SelectItem value="selected_days">Seleziona giorni</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Destinatari</Label>
              <Select
                value={extraTargetAudience}
                onValueChange={(v) => {
                  const value = v as ExtraTargetAudience;
                  setExtraTargetAudience(value);
                  setExtraNotifyStaff(value !== "parents");
                  setExtraNotifyParents(value === "all" || value === "parents");
                }}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tutti: staff e genitori</SelectItem>
                  <SelectItem value="staff">Solo staff</SelectItem>
                  <SelectItem value="parents">Solo genitori</SelectItem>
                  <SelectItem value="teams">Squadre/annate selezionate</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Visibilità nel calendario</Label>
              <Select value={extraTargetMode} onValueChange={(v) => setExtraTargetMode(v as "all" | "selected")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tutti i calendari annata</SelectItem>
                  <SelectItem value="selected">Solo calendari selezionati</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">Gli eventi generici, le riunioni e gli eventi societari per tutti i calendari, senza destinatari individuali o annate selezionate, sono visibili in tutti i settori ai destinatari indicati.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex items-center gap-2 rounded-lg border p-3 text-sm">
              <Checkbox checked={extraNotifyStaff} onCheckedChange={(value) => setExtraNotifyStaff(value === true)} disabled={extraTargetAudience === "parents"} />
              <span>Notifica interna staff/società</span>
            </label>
            <label className="flex items-center gap-2 rounded-lg border p-3 text-sm">
              <Checkbox checked={extraNotifyParents} onCheckedChange={(value) => setExtraNotifyParents(value === true)} disabled={extraTargetAudience === "staff"} />
              <span>Notifica app genitori</span>
            </label>
          </div>

          <EventFamilyFields value={familyDraft} onChange={setFamilyDraft} dinner={extraCategory === "cena"&&extraTargetAudience!=="staff"} latest={extraDateFrom} />

          <div className="space-y-1">
            <Label>Spazio note</Label>
            <Textarea
              value={extraNotes}
              onChange={(e) => setExtraNotes(e.target.value)}
              rows={3}
              placeholder="Dettagli luogo, convocazione, cosa portare, indicazioni per famiglie o staff..."
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="extra-event-attachment">Allegato documento o immagine</Label>
            <div className="rounded-lg border p-3">
              {extraAttachment ? (
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2 text-sm">
                    <Paperclip className="h-4 w-4 shrink-0 text-primary" />
                    <span className="truncate font-medium">{extraAttachment.name}</span>
                  </div>
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => setExtraAttachment(null)}>
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ) : (
                <Input
                  id="extra-event-attachment"
                  type="file"
                  accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt"
                  onChange={(event) => handleExtraAttachmentChange(event.currentTarget.files?.[0] ?? null)}
                />
              )}
              <p className="mt-2 text-xs text-muted-foreground">Massimo 5 MB. L'allegato resta salvato con l'evento.</p>
            </div>
          </div>

          {extraTargetMode === "selected" && (
            <div className="space-y-2">
              <Label>Annate selezionate</Label>
              <div className="max-h-28 overflow-auto rounded border p-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                {allTeams.map((team) => (
                  <label key={team.id} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={extraTeamIds.includes(team.id)} onCheckedChange={() => toggleExtraTeam(team.id)} />
                    <span>{team.name}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <Label>Singoli membri destinatari</Label>
              {extraMemberIds.length > 0 && (
                <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setExtraMemberIds([])}>
                  Pulisci
                </Button>
              )}
            </div>
            <div className="max-h-36 overflow-auto rounded border p-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
              {allMembers.map((member) => {
                const fullName = `${String(member.firstName ?? "").trim()} ${String(member.lastName ?? "").trim()}`.trim() || member.email || `Membro ${member.id}`;
                const sectionLabel = memberSectionLabel(member.clubSection);
                return (
                  <label key={member.id} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={extraMemberIds.includes(member.id)} onCheckedChange={() => toggleExtraMember(member.id)} />
                    <span className="min-w-0">
                      <span className="block truncate">{fullName}</span>
                      {(member.role || sectionLabel) && (
                        <span className="block truncate text-xs text-muted-foreground">
                          {[member.role, sectionLabel].filter(Boolean).join(" · ")}
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
              {allMembers.length === 0 && (
                <p className="text-xs text-muted-foreground">Nessun membro disponibile nel club.</p>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Se selezioni membri specifici, l'evento e la campanella interna saranno visibili solo a loro e a chi crea l'evento.
            </p>
          </div>

          {extraFrequency === "selected_days" && (
            <div className="space-y-2">
              <Label>Giorni</Label>
              <div className="flex flex-wrap gap-3">
                {[
                  { id: 1, label: "Lun" },
                  { id: 2, label: "Mar" },
                  { id: 3, label: "Mer" },
                  { id: 4, label: "Gio" },
                  { id: 5, label: "Ven" },
                  { id: 6, label: "Sab" },
                  { id: 0, label: "Dom" },
                ].map((d) => (
                  <label key={d.id} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={extraWeekdays.includes(d.id)} onCheckedChange={() => toggleWeekday(d.id)} />
                    <span>{d.label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <Label>Lista giocatori presenti</Label>
            <div className="max-h-40 overflow-auto rounded border p-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
              {playersForExtraSelection.map((p) => {
                const fullName = `${String(p.firstName ?? "").trim()} ${String(p.lastName ?? "").trim()}`.trim() || `Giocatore ${p.id}`;
                return (
                  <label key={p.id} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={extraPlayerIds.includes(p.id)} onCheckedChange={() => toggleExtraPlayer(p.id)} />
                    <span>{fullName}</span>
                  </label>
                );
              })}
              {playersForExtraSelection.length === 0 && (
                <p className="text-xs text-muted-foreground">Nessun giocatore disponibile per la selezione annate corrente.</p>
              )}
            </div>
          </div>
          </div>

          <DialogFooter className="shrink-0 border-t bg-background px-6 py-4">
            <Button type="button" variant="outline" onClick={() => setExtraDialogOpen(false)}>Annulla</Button>
            <Button type="button" onClick={handleCreateExtraEvent} disabled={createExtraEventMutation.isPending}>
              {createExtraEventMutation.isPending ? "Inserimento..." : "Inserisci evento"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

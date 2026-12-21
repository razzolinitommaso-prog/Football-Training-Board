import { CameraCapture } from "@/components/camera-capture";
import { ActivityFieldInfo } from "@/components/calendar/ActivityFieldInfo";
import { SchoolMatchReferto } from "@/components/calendar/PiccoliAmiciReferto";
import { matchRefertoModel } from "@workspace/api-zod";
import { PlayerEventRequests, useMatchPlayerEventContext } from "@/components/calendar/PlayerEventRequests";
import { downloadDocument, readDocumentFile, type DocumentFileData } from "@/lib/document-files";
import { CompactMatchHeading, CompactMatchDetails } from "@/components/calendar/CompactMatch";
import { MatchAttendanceComparison, type AttendancePeriod, type MatchAttendanceState } from "@/components/calendar/MatchAttendanceComparison";
import {MatchCallupRoster, MatchRotationComparison, matchMinutesLabel} from "@/components/calendar/MatchRotationComparison";
import {buildMatchRotationSummary, matchPeriodParts, matchPeriodPartLimit, matchPeriodLabel} from "@workspace/api-zod";
import {matchPreparation, upcomingFirst, isUpcomingMatch} from "@/lib/match-presentation";
import {activeMatchSolution,editMatchSolution,hydrateMatchSolutions,matchSolutionOptions,solutionSnapshot,solutionPlanKey,type MatchSolutions,type MatchSolutionId} from "@/lib/match-solutions";
import {MatchSolutionComparison} from '@/components/calendar/MatchSolutionComparison';
import {clearMatchLineups, designateMatchKeeper, editManualLineupCell, rotationUnits, rotateMatchPeriods, periodMinutes, firstPartDuration, matchRotationPart, updateMatchRotationPart, seedMatchReport, reportFractionBoundaries, toggleFourthPeriod} from "@/lib/match-period-rotation";
import SharedTournamentHub from "./SharedTournamentHub";
import { ExportFileLink } from "@/components/export-file-link";
import { TournamentFixtureDisclosure } from "@/components/calendar/TournamentFixtureDisclosure";
import { TournamentDayCallups } from "@/components/calendar/TournamentDayCallups";
import { useTournamentSocietyChoice } from "@/components/calendar/use-tournament-society-choice";
import {auditTournamentReading,reviewTournamentVision,type TournamentVisionResult} from '@/lib/tournament-ai-review';
import { trainingSlotOnDate } from "@workspace/api-zod";
import { ScrollableSelect } from "@/components/ui/scrollable-select";
import { DisclosureSummary } from "@/components/ui/disclosure-summary";
import { splitMatchLineup, changeMatchLineupStatus, lineupKeeper } from "@/lib/match-lineup";
import { useState, useRef, useEffect, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useRoute, useSearch } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  ArrowLeft, Calendar, MapPin, Trophy, FileText,
  CheckCircle, Clock, Pencil, AlertTriangle, RotateCcw,
  ClipboardList, Upload, Download, FileSpreadsheet, Trash2, ChevronDown, Sparkles,
  Leaf, Flower2, ListChecks, Search, Files, Filter, Handshake, Plus, Loader2, Eye, MoreHorizontal,
} from "lucide-react";
import {
  downloadMatchCalendarTemplate,
  exportMatchesToExcel,
  parseMatchCalendarExcelFile,
  mapExcelRowToMatch,
  type MatchImportRow,
} from "@/lib/match-calendar-excel";
import {
  parseMatchCalendarPdfFile,
  parseMatchCalendarPdfFileClone,
  parseTournamentImageFile,
  parseTournamentImageFileClone,
  buildPdfImportSearchTerms,
  cleanImageTournamentImportNotes,
  discoverPdfSectionTitles,
  getImageTournamentMissingTime,
  isGenericPdfCategoryHint,
  type MatchPdfImportResult,
} from "@/lib/match-calendar-pdf";
import { downloadGeneratedPdf, prepareServerCallupPdf } from "@/lib/callup-pdf";
import LineupSheetDownload from "@/components/calendar/LineupSheetDownload";
import { releaseExport, type DownloadArtifact } from "@/lib/export-download";
import { useGetMyClub } from "@workspace/api-client-react";
import { analyseMatchReport, matchReportPlayerIds, matchReportSchema, matchReportScore, matchReportScoreError, type MatchReport } from "@workspace/api-zod";
import { MatchReportEditor, MatchReportLineups, MatchReportReviewSummary, MatchReportSummary, type ReportPlayer } from "./MatchReportEditor";
import { findImportDuplicateConflicts, getDuplicateMatchIdsToRemove, matchImportFingerprint } from "@/lib/match-import-conflicts";
import {
  EMPTY_SCHEDULE_FILTER,
  scheduleTimeFilterActive,
  datePassesScheduleFilter,
  type ScheduleFilterOpts,
} from "@/lib/calendar-schedule-filter";
import { ScheduleFilterFields, ScheduleFilterExactBlock } from "@/components/calendar/ScheduleFilterFields";
import {
  TournamentGroupedCards,
  groupTorneoMatchesByCompetition,
  type TournamentCardGroup,
} from "@/pages/calendari/tournament-grouped-cards";
import { formationSlotsForLineup } from "@/pages/tactical-board/formations";
import { isGoalkeeperPlayer } from "@/pages/tactical-board/player-mapping";
import { useTeamPlayers } from "@/pages/tactical-board/use-team-players";
import {
  fileToDataUrl,
  getTournamentProgram,
  getTournamentScores,
  getTournamentPointsRule,
  getTournamentPdfReferenceDate,
  normalizeTournamentKeyPart,
  setTournamentProgram,
  setTournamentScores,
  setTournamentPointsRule,
  setTournamentPdfReferenceDate,
  type StoredTournamentAttachment,
  type TournamentFinalsRule,
  type TournamentPointsRule,
  type TournamentProgramEntry,
  type TournamentProgramScore,
  ymdLocalNoonToIso,
} from "@/pages/calendari/tournament-documents-storage";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { cn } from "@/lib/utils";
import { withApi } from "@/lib/api-base";
import { format } from "date-fns";
import { it as itLocale } from "date-fns/locale";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

interface Match {
  id: number;
  callupCount?:number;
  opponent: string;
  date: string;
  competition?: string | null;
  location?: string | null;
  homeAway: string;
  result?: string | null;
  notes?: string | null;
  preMatchNotes?: string | null;
  postMatchNotes?: string | null;
  teamName?: string | null;
  teamId?: number | null;
  isPostponed?: boolean;
  rescheduleDate?: string | null;
  rescheduleTbd?: boolean;
  matchPlan?: MatchPlanData | null;
}

type ManualTournamentForm = {
  name: string;
  location: string;
  startDate: string;
  endDate: string;
  overnight: boolean;
  overnightFrom: string;
  overnightTo: string;
  overnightNotes: string;
  groups: { id: string; name: string; teams: string[] }[];
  matches: { id: string; date: string; time: string; group: string; homeTeam: string; awayTeam: string }[];
  finals: { id: string; date: string; time: string; label: string; homeTeam: string; awayTeam: string }[];
};

type TournamentAiMatch = {
  tournamentName: string | null;
  category: string | null;
  date: string | null;
  venue: string | null;
  field: string | null;
  time: string | null;
  homeTeam: string | null;
  awayTeam: string | null;
  notes: string | null;
  confidence: number;
};

type TournamentAiParseResponse = {
  tournamentName: string | null;
  category: string | null;
  matches: TournamentAiMatch[];
  warnings: string[];
};

type TournamentLogistics = {
  startDate: string;
  endDate: string;
  overnight: boolean;
  departureDate: string;
  returnDate: string;
  notes: string;
};

type MatchTimelineView = "standard" | "postponed-original" | "recovery";
type MatchTimelineItem = Match & {
  __timelineView?: MatchTimelineView;
  __originalDate?: string;
};

function buildMatchTimelineItems(matches: Match[]): MatchTimelineItem[] {
  const items: MatchTimelineItem[] = [];
  for (const match of matches) {
    const hasRecovery = !!match.isPostponed && !!match.rescheduleDate && !match.rescheduleTbd;
    if (!hasRecovery) {
      items.push({ ...match, __timelineView: "standard" });
      continue;
    }
    items.push({ ...match, __timelineView: "postponed-original" });
    items.push({
      ...match,
      date: match.rescheduleDate as string,
      isPostponed: false,
      rescheduleDate: match.date,
      __timelineView: "recovery",
      __originalDate: match.date,
    });
  }
  return items.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
}

interface Team {
  id: number;
  clubId?: number;
  name: string;
  category?: string;
  clubSection?: string | null;
  assignedStaff?: { userId: number }[];
  trainingSchedule?: TrainingSlot[] | null;
}
interface TrainingSlot { day: string; startTime?: string | null; endTime?: string | null; }
type TeamCalendarPhaseTab = "andata" | "ritorno" | "campionato" | "autunnale" | "primaverile" | "tornei" | "amichevoli";

function sectionMatchesPath(section?: string | null) {
  if (section === "settore_giovanile") return "/settore-giovanile/matches";
  if (section === "prima_squadra") return "/prima-squadra/matches";
  return "/scuola-calcio/matches";
}

function sectionChampionshipsPath(section?: string | null) {
  if (section === "settore_giovanile") return "/settore-giovanile/campionati";
  if (section === "prima_squadra") return "/prima-squadra/campionati";
  return sectionMatchesPath(section);
}

function usesChampionshipSeason(section?: string | null) {
  return section === "settore_giovanile" || section === "prima_squadra";
}

function normalizeMatchSection(value?: string | null): MatchSection | null {
  return value === "prima_squadra" || value === "settore_giovanile" || value === "scuola_calcio"
    ? value
    : null;
}

interface Player {
  teamId?: number | null;
  supplementalTeamId?: number | null;
  id: number;
  firstName: string;
  lastName: string;
  jerseyNumber?: number | null;
  position?: string | null;
  available?: boolean | null;
  unavailabilityReason?: string | null;
}

function playerUnavailableLabel(player: Pick<Player, "available" | "unavailabilityReason">) {
  if (player.available !== false) return "";
  if (player.unavailabilityReason === "suspended") return " - squalificato";
  if (player.unavailabilityReason === "requested_by_other_team") return " - richiesto";
  return " - non disponibile";
}

function parentAvailabilityReasonLabel(reason?: string | null) {
  if (reason === "illness") return "malattia";
  if (reason === "catechism") return "catechismo";
  if (reason === "family") return "motivi familiari";
  if (reason === "other") return "altro";
  return "genitore";
}
interface MatchCallUp {
  id: number;
  playerId: number;
  status: string;
  playerName?: string | null;
  parentAvailabilityStatus?: string | null;
  parentAvailabilityReason?: string | null;
  parentAvailabilityNotes?: string | null;
}
interface TrainingSessionLite { id: number; teamId?: number | null; scheduledAt: string; status?: string; }
interface AttendanceLite { id: number; playerId: number; status: string; }
interface MatchTrainingEvent { id: string; date: string; showTime?: boolean; sessionId?: number; }
type LineupPositionMap = Record<string, { x: number; y: number }>;
type LineupPoint = { x: number; y: number };
type LineupDrawing = { id: string; tool: "pen" | "arrow"; color: string; width: number; lineStyle: "solid" | "dashed"; arrowHeads: "end" | "start" | "both" | "none"; geometry: "freehand" | "straight" | "conduzione-freehand" | "conduzione-straight"; points: LineupPoint[] };
type LineupDialogState = {
  periodIndex: number;
  mode: "view" | "edit";
  module: string;
  lineupPlayerIds: number[];
  lineupStarterCount?: number;
  lineupGoalkeeperId?: number | null;
  positions: LineupPositionMap;
  drawings: LineupDrawing[];
  tool: "select" | "pen" | "arrow";
  color: string;
  lineWidth: number;
  lineStyle: "solid" | "dashed";
  arrowHeads: "end" | "start" | "both" | "none";
  geometry: "freehand" | "straight" | "conduzione-freehand" | "conduzione-straight";
  optionsOpen?: boolean;
  selectedPlayerId?: number | null;
  selectedDrawingId?: string | null;
  activeDrawing?: LineupDrawing | null;
  drawingDrag?: { id: string; last: LineupPoint } | null;
};
type MatchSection = "scuola_calcio" | "settore_giovanile" | "prima_squadra";
type MatchPlanPeriod = { key: string; label: string; minutes: string; formation?: string; module?: string; format?: MatchFormat; };
type MatchFormat = "3v3" | "5v5" | "7v7" | "9v9" | "11v11";
type MatchPlanPeriodRuntime = MatchPlanPeriod & {
  secondPart?: MatchPlanPeriodRuntime;
  additionalParts?: MatchPlanPeriodRuntime[];
  fractionCount?: number;
  thirdPartMinutes?: number;
  firstPartMinutes?: number | null;
  splitAtHalf?: boolean;
  rotationAuto?: boolean;
  lineupManual?: boolean;
  lineupGoalkeeperId?: number | null;
  rotationLocks?: Record<string, "T" | "P">;
  lineupPlayerIds?: number[];
  lineupStarterCount?: number;
  lineupPositions?: LineupPositionMap;
  lineupDrawings?: LineupDrawing[];
  lineupAlternatives?: MatchLineupAlternative[];
  lineupDetectedModule?: string | null;
  boardId?: number | null;
  boardTitle?: string | null;
  boardUrl?: string | null;
  boardSnapshotAt?: string | null;
  boardConfirmed?: boolean | null;
};
type MatchLineupAlternative = {
  id: string;
  title: string;
  module: string;
  lineupPlayerIds: number[];
  lineupStarterCount?: number;
  lineupPositions: LineupPositionMap;
  lineupDrawings: LineupDrawing[];
  lineupGoalkeeperId?: number | null;
};

function copyLineupAlternative(period: Pick<MatchPlanPeriodRuntime, "module" | "lineupPlayerIds" | "lineupStarterCount" | "lineupPositions" | "lineupDrawings" | "lineupGoalkeeperId">, id: string, title: string): MatchLineupAlternative {
  return {
    id, title, module: period.module ?? "",
    lineupPlayerIds: [...(period.lineupPlayerIds ?? [])],
    lineupStarterCount: period.lineupStarterCount,
    lineupGoalkeeperId: period.lineupGoalkeeperId,
    lineupPositions: Object.fromEntries(Object.entries(period.lineupPositions ?? {}).map(([key, point]) => [key, { ...point }])),
    lineupDrawings: (period.lineupDrawings ?? []).map(drawing => ({ ...drawing, points: drawing.points.map(point => ({ ...point })) })),
  };
}

function applyLineupAlternative(period: MatchPlanPeriodRuntime, alternative: MatchLineupAlternative): MatchPlanPeriodRuntime {
  const layout = copyLineupAlternative(alternative, alternative.id, alternative.title);
  return {
    ...period, module: layout.module, lineupPlayerIds: layout.lineupPlayerIds, lineupStarterCount: layout.lineupStarterCount,
    lineupGoalkeeperId: layout.lineupGoalkeeperId !== undefined ? layout.lineupGoalkeeperId : period.lineupGoalkeeperId, lineupPositions: layout.lineupPositions, lineupDrawings: layout.lineupDrawings,
    lineupDetectedModule: null, boardConfirmed: false,
    boardId: null, boardUrl: null, boardTitle: null, boardSnapshotAt: null,
  };
}

type MatchDisciplineCard = {
  id: string;
  playerId: number;
  cardType: "giallo" | "doppio_giallo" | "rosso";
  reason: "proteste" | "fallo_di_gioco" | "altro";
  notes?: string;
  suspensionGames?: number | null;
};
type MatchPlanData = MatchSolutions<MatchPlanPeriodRuntime> & {
  tournamentDay?: { key:string; date:string };
  tournamentDaySinglePeriod?:boolean;
  postMatchReport?: MatchReport;
  postMatchReportNeedsReview?: boolean;
  postMatchReportSolutionId?: MatchSolutionId;
  postMatchConfirmation?: { confirmedAt: string; report?: MatchReport; notes?: string };
  boardLink?: string;
  fourthTime?: boolean;
  matchGoalkeeperId?: number | null;
  fourthPeriodDraft?: MatchPlanPeriodRuntime;
  convocationAt?: string;
  convocationPlace?: string;
  disciplineCards?: MatchDisciplineCard[];
  periods: MatchPlanPeriodRuntime[];
};

function recentLineupModuleStorageKey(teamId: number | null | undefined, format: MatchFormat) {
  return `ftb:recent-lineup-module:${teamId ?? "global"}:${format}`;
}

function readRecentLineupModule(teamId: number | null | undefined, format: MatchFormat): string {
  if (typeof window === "undefined") return "";
  try {
    const stored = window.localStorage.getItem(recentLineupModuleStorageKey(teamId, format)) ?? "";
    return moduleOptionsForFormat(format).includes(stored) ? stored : "";
  } catch {
    return "";
  }
}

function writeRecentLineupModule(teamId: number | null | undefined, format: MatchFormat, moduleValue: string) {
  if (typeof window === "undefined" || !moduleValue) return;
  try {
    window.localStorage.setItem(recentLineupModuleStorageKey(teamId, format), moduleValue);
  } catch {
    // localStorage can be unavailable in private or embedded contexts.
  }
}

const CLUB_NAME = "Gavinana Firenze";

function matchFormatForTeam(section: MatchSection, teamName: string, teamCategory?: string): MatchFormat {
  const n = `${teamName} ${teamCategory ?? ""}`.toLowerCase();
  if (n.includes("giovanissim")) return "11v11";
  if (section === "scuola_calcio") {
    if (n.includes("piccoli amici")) return "3v3";
    if (n.includes("primi calci")) return "5v5";
    if (n.includes("pulcini")) return "7v7";
    if (n.includes("esordienti")) return "9v9";
    return "5v5";
  }
  return "11v11";
}

function inferMatchSectionFromTeam(teamName?: string | null, teamCategory?: string | null): MatchSection | null {
  const n = `${teamName ?? ""} ${teamCategory ?? ""}`.toLowerCase();
  if (/\b(prima\s+squadra|serie|dilettanti)\b/.test(n)) return "prima_squadra";
  if (/\b(juniores|allievi|giovanissimi)\b/.test(n)) return "settore_giovanile";
  if (/\b(piccoli\s+amici|primi\s+calci|pulcini|esordienti)\b/.test(n)) return "scuola_calcio";
  return null;
}

function moduleOptionsForFormat(format: MatchFormat): string[] {
  if (format === "3v3") return ["1-1-1", "2-1"];
  if (format === "5v5") return ["2-2", "1-2-1", "2-1-1"];
  if (format === "7v7") return ["2-3-1", "3-2-1", "3-1-2"];
  if (format === "9v9") return ["3-3-2", "3-2-3", "4-3-1"];
  return ["4-3-3", "4-2-3-1", "3-5-2", "4-4-2", "3-4-3"];
}

function nextFriendlyFormat(format: MatchFormat): MatchFormat | null {
  if (format === "3v3") return "5v5";
  if (format === "5v5") return "7v7";
  if (format === "7v7") return "9v9";
  if (format === "9v9") return "11v11";
  return null;
}

function playerLimitForFormat(format: MatchFormat): number {
  if (format === "3v3") return 3;
  if (format === "5v5") return 5;
  if (format === "7v7") return 7;
  if (format === "9v9") return 9;
  return 11;
}

function toDateInputValue(value?: string | null): string {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  const year = parsed.getFullYear();
  const month = `${parsed.getMonth() + 1}`.padStart(2, "0");
  const day = `${parsed.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function toTimeInputValue(value?: string | null): string {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  const hours = `${parsed.getHours()}`.padStart(2, "0");
  const minutes = `${parsed.getMinutes()}`.padStart(2, "0");
  return `${hours}:${minutes}`;
}

function startOfLocalDay(value: Date): Date {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate());
}

function addLocalDays(value: Date, days: number): Date {
  const next = new Date(value);
  next.setDate(next.getDate() + days);
  return next;
}

function trainingAttendanceTone(status?: string | null): "present" | "absent" | "requested" | "injured" | "unknown" {
  const normalized = (status ?? "").toLowerCase();
  if (normalized === "present" || normalized.includes("presente")) return "present";
  if (normalized === "absent" || normalized.includes("assente")) return "absent";
  if (normalized === "requested" || normalized.includes("richiest")) return "requested";
  if (normalized === "injured" || normalized.includes("infortun")) return "injured";
  return "unknown";
}

function localDateKey(value: Date): string {
  const year = value.getFullYear();
  const month = `${value.getMonth() + 1}`.padStart(2, "0");
  const day = `${value.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function italianTrainingDayNumber(day: string): number | null {
  const normalized = day.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  if (normalized.startsWith("lun")) return 1;
  if (normalized.startsWith("mar")) return 2;
  if (normalized.startsWith("mer")) return 3;
  if (normalized.startsWith("gio")) return 4;
  if (normalized.startsWith("ven")) return 5;
  if (normalized.startsWith("sab")) return 6;
  if (normalized.startsWith("dom")) return 0;
  return null;
}

/** Durante la digitazione: inserisce «:» senza tastiera (mobile). Es. 1000 → 10:00, 930 → 9:30. */
function formatTimeInputLive(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 4);
  if (digits.length === 0) return "";
  if (digits.length <= 2) return digits;
  if (digits.length === 3) {
    const hh = Number(digits.slice(0, 2));
    if (hh <= 23) return `${digits.slice(0, 2)}:${digits.slice(2)}`;
    return `${digits[0]}:${digits.slice(1)}`;
  }
  return `${digits.slice(0, 2)}:${digits.slice(2, 4)}`;
}

function normalizeTime24(value: string): string | null {
  const clean = value.trim();
  const colon = clean.match(/^(\d{1,2}):(\d{1,2})$/);
  if (colon) {
    const hh = Number(colon[1]);
    const mm = Number(colon[2]);
    if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
    return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  }
  const d = clean.replace(/\D/g, "");
  if (d.length === 4) {
    const hh = Number(d.slice(0, 2));
    const mm = Number(d.slice(2, 4));
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
    return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  }
  if (d.length === 3) {
    const hh2 = Number(d.slice(0, 2));
    if (hh2 <= 23) {
      const mm = Number(d.slice(2));
      if (mm < 0 || mm > 9) return null;
      return `${String(hh2).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
    }
    const hh = Number(d[0] ?? "0");
    const mm = Number(d.slice(1));
    if (hh < 0 || hh > 9 || mm < 0 || mm > 59) return null;
    return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  }
  if (d.length === 2) {
    const hh = Number(d);
    if (hh < 0 || hh > 23) return null;
    return `${String(hh).padStart(2, "0")}:00`;
  }
  return null;
}

function splitMatchResult(value?: string | null): { home: string; away: string } {
  const match = String(value ?? "").match(/(\d+)\s*[-:]\s*(\d+)/);
  return match ? { home: match[1], away: match[2] } : { home: "", away: "" };
}

function composeMatchResult(homeGoals: string, awayGoals: string): string | null {
  const home = homeGoals.trim();
  const away = awayGoals.trim();
  if (!home && !away) return null;
  if (!/^\d+$/.test(home) || !/^\d+$/.test(away)) return null;
  return `${Number(home)}-${Number(away)}`;
}

function combineDateAndTimeToIso(dateValue: string, timeValue: string): string | null {
  if (!dateValue) return null;
  const normalized = normalizeTime24(timeValue);
  if (!normalized) return null;
  let normalizedDate = dateValue.trim();
  const italianDate = normalizedDate.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (italianDate) {
    normalizedDate = `${italianDate[3]}-${String(italianDate[2]).padStart(2, "0")}-${String(italianDate[1]).padStart(2, "0")}`;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalizedDate)) return null;
  const parsed = new Date(`${normalizedDate}T${normalized}:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

function normalizeAiTournamentName(value?: string | null): string {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function aiTournamentSideMatchesOwnTeam(side: string | null | undefined, aliases: string[]): boolean {
  const sideNorm = normalizeAiTournamentName(side);
  if (!sideNorm) return false;
  return aliases.some((alias) => {
    const aliasNorm = normalizeAiTournamentName(alias);
    if (aliasNorm.length < 3) return false;
    if (sideNorm.includes(aliasNorm) || aliasNorm.includes(sideNorm)) return true;
    const tokens = aliasNorm.split(" ").filter((token) => token.length >= 4);
    return tokens.length > 0 && tokens.filter((token) => sideNorm.includes(token)).length >= Math.min(2, tokens.length);
  });
}

function aiTournamentDateToIso(dateValue: string | null, timeValue: string | null): string {
  const date = String(dateValue ?? "").trim();
  const normalizedTime = normalizeTime24(String(timeValue ?? "")) ?? "12:00";
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const iso = combineDateAndTimeToIso(date, normalizedTime);
    if (iso) return iso;
  }
  const parsed = new Date(`${date} ${normalizedTime}`);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  const fallback = new Date();
  fallback.setHours(12, 0, 0, 0);
  return fallback.toISOString();
}

function aiTournamentRowsFromResponse(
  parsed: TournamentAiParseResponse,
  aliases: string[],
): { rows: MatchImportRow[]; selected: boolean[]; program: TournamentProgramEntry[] } {
  const rows: MatchImportRow[] = [];
  const selected: boolean[] = [];
  const program: TournamentProgramEntry[] = [];
  parsed.matches.forEach((match, index) => {
    const homeTeam = String(match.homeTeam ?? "").trim();
    const awayTeam = String(match.awayTeam ?? "").trim();
    if (!homeTeam && !awayTeam) return;
    const date = aiTournamentDateToIso(match.date, match.time);
    const tournamentName = match.tournamentName?.trim() || parsed.tournamentName?.trim() || "Torneo";
    const location = [match.venue, match.field].map((value) => String(value ?? "").trim()).filter(Boolean).join(" - ") || null;
    const ownHome = aiTournamentSideMatchesOwnTeam(homeTeam, aliases);
    const ownAway = aiTournamentSideMatchesOwnTeam(awayTeam, aliases);
    const confidencePct = Math.round(Math.max(0, Math.min(1, Number(match.confidence) || 0)) * 100);
    const noteParts = [
      "Importazione intelligente AI",
      match.category ? `Categoria: ${match.category}` : null,
      match.notes,
      `Confidenza: ${confidencePct}%`,
    ].filter(Boolean);
    const row: MatchImportRow = ownHome !== ownAway
      ? {
          date,
          opponent: ownHome ? awayTeam || "da completare" : homeTeam || "da completare",
          homeAway: ownHome ? "home" : "away",
          competition: `Torneo: ${tournamentName}`,
          location,
          notes: noteParts.join(" - "),
        }
      : {
          date,
          opponent: `${homeTeam || "da completare"} - ${awayTeam || "da completare"}`,
          homeAway: "home",
          competition: `Torneo: ${tournamentName}`,
          location,
          notes: [TOURNAMENT_FALLBACK_FIXTURE_PREFIX + JSON.stringify({ homeTeam, awayTeam }), ...noteParts].join("\n"),
        };
    rows.push(row);
    selected.push(ownHome !== ownAway);
    program.push({
      id: `ai-${date}-${index}-${normalizeAiTournamentName(homeTeam)}-${normalizeAiTournamentName(awayTeam)}`,
      date,
      homeTeam: homeTeam || "da completare",
      awayTeam: awayTeam || "da completare",
      phase: null,
      group: match.field ?? null,
      kind: "match",
    });
  });
  return { rows, selected, program };
}

function defaultManualTournamentForm(): ManualTournamentForm {
  return {
    name: "",
    location: "",
    startDate: "",
    endDate: "",
    overnight: false,
    overnightFrom: "",
    overnightTo: "",
    overnightNotes: "",
    groups: [
      { id: "group-a", name: "Girone A", teams: [""] },
      { id: "group-b", name: "Girone B", teams: [""] },
    ],
    matches: [{ id: "match-1", date: "", time: "", group: "Girone A", homeTeam: "", awayTeam: "" }],
    finals: [
      { id: "final-5", date: "", time: "", label: "Finale 5° - 6° posto", homeTeam: "da completare", awayTeam: "da completare" },
      { id: "final-3", date: "", time: "", label: "Finale 3° - 4° posto", homeTeam: "da completare", awayTeam: "da completare" },
      { id: "final-1", date: "", time: "", label: "Finale 1° - 2° posto", homeTeam: "da completare", awayTeam: "da completare" },
    ],
  };
}

const TOURNAMENT_LOGISTICS_PREFIX = "__tournamentLogistics=";
const TOURNAMENT_FALLBACK_FIXTURE_PREFIX = "__tournamentFallbackFixture=";

function encodeTournamentLogistics(logistics: TournamentLogistics): string {
  return `${TOURNAMENT_LOGISTICS_PREFIX}${JSON.stringify(logistics)}`;
}

function decodeTournamentLogistics(notes?: string | null): TournamentLogistics | null {
  const raw = (notes ?? "").split(/\r?\n/).find((line) => line.startsWith(TOURNAMENT_LOGISTICS_PREFIX));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw.slice(TOURNAMENT_LOGISTICS_PREFIX.length));
    return {
      startDate: typeof parsed.startDate === "string" ? parsed.startDate : "",
      endDate: typeof parsed.endDate === "string" ? parsed.endDate : "",
      overnight: parsed.overnight === true,
      departureDate: typeof parsed.departureDate === "string" ? parsed.departureDate : "",
      returnDate: typeof parsed.returnDate === "string" ? parsed.returnDate : "",
      notes: typeof parsed.notes === "string" ? parsed.notes : "",
    };
  } catch {
    return null;
  }
}

function tournamentLogisticsFromForm(form: ManualTournamentForm): TournamentLogistics {
  return {
    startDate: form.startDate,
    endDate: form.endDate,
    overnight: form.overnight,
    departureDate: form.overnight ? form.overnightFrom : "",
    returnDate: form.overnight ? form.overnightTo : "",
    notes: form.overnight ? form.overnightNotes.trim() : "",
  };
}

function tournamentNotesFromLogistics(logistics: TournamentLogistics): string {
  const visibleNotes = logistics.overnight
    ? [
        `Torneo con pernottamento. Partenza: ${logistics.departureDate || "da completare"}. Ritorno: ${logistics.returnDate || "da completare"}`,
        logistics.notes,
      ].filter(Boolean).join("\n")
    : logistics.notes;
  return [visibleNotes, encodeTournamentLogistics(logistics)].filter(Boolean).join("\n");
}

function tournamentGroupForTeam(teamName: string, groups: { name: string; teams: string[] }[]): string | null {
  const norm = normalizeTournamentText(teamName);
  const group = groups.find((item) => item.teams.some((team) => normalizeTournamentText(team) === norm));
  return group?.name ?? null;
}

function parseManualTournamentDateTime(dateRaw: string, timeRaw: string, fallbackDate: string): string | null {
  const normalizedTime = normalizeTime24(timeRaw);
  if (!normalizedTime) return null;
  const date = dateRaw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return combineDateAndTimeToIso(date, normalizedTime);
  const shortDate = date.match(/^(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](\d{2,4}))?$/);
  if (shortDate) {
    const fallbackYear = fallbackDate ? Number(fallbackDate.slice(0, 4)) : new Date().getFullYear();
    const year = shortDate[3]
      ? Number(shortDate[3].length === 2 ? `20${shortDate[3]}` : shortDate[3])
      : fallbackYear;
    return combineDateAndTimeToIso(`${year}-${String(Number(shortDate[2])).padStart(2, "0")}-${String(Number(shortDate[1])).padStart(2, "0")}`, normalizedTime);
  }
  if (fallbackDate) return combineDateAndTimeToIso(fallbackDate, normalizedTime);
  return null;
}

function manualTournamentGroupsForSave(form: ManualTournamentForm): { name: string; teams: string[] }[] {
  return form.groups
    .map((group, index) => ({
      name: group.name.trim() || `Girone ${String.fromCharCode(65 + index)}`,
      teams: group.teams.map((team) => team.trim()).filter(Boolean),
    }))
    .filter((group) => group.teams.length > 0);
}

function tournamentGroupNamesForInput(groups: ManualTournamentForm["groups"]): string[] {
  return groups.map((group) => group.name.trim()).filter(Boolean);
}

function tournamentGroupSelectOptions(groups: ManualTournamentForm["groups"], currentGroup?: string): string[] {
  const names = tournamentGroupNamesForInput(groups);
  const current = String(currentGroup ?? "").trim();
  return current && !names.some((name) => normalizeTournamentText(name) === normalizeTournamentText(current))
    ? [current, ...names]
    : names;
}

function tournamentTeamsForInput(groups: ManualTournamentForm["groups"], groupName?: string): string[] {
  const normalizedGroup = normalizeTournamentText(groupName ?? "");
  const source = normalizedGroup
    ? groups.find((group) => normalizeTournamentText(group.name) === normalizedGroup)?.teams ?? []
    : groups.flatMap((group) => group.teams);
  return Array.from(new Set(source.map((team) => team.trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, "it"));
}

function tournamentAllTeamsForInput(groups: ManualTournamentForm["groups"]): string[] {
  return tournamentTeamsForInput(groups);
}

function makeTournamentPairKey(group: string, homeTeam: string, awayTeam: string): string {
  const sides = [normalizeTournamentText(homeTeam), normalizeTournamentText(awayTeam)].sort();
  return `${normalizeTournamentText(group)}|${sides[0] ?? ""}|${sides[1] ?? ""}`;
}

function nextTournamentTime(baseTime: string, offset: number): string {
  const normalized = normalizeTime24(baseTime) ?? "10:00";
  const [hourRaw = "10", minuteRaw = "00"] = normalized.split(":");
  const date = new Date(2000, 0, 1, Number(hourRaw), Number(minuteRaw), 0, 0);
  date.setMinutes(date.getMinutes() + offset * 15);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function completeTournamentRoundRobinMatches(
  form: Pick<ManualTournamentForm, "groups" | "matches" | "startDate">,
): ManualTournamentForm["matches"] {
  const existing = [...form.matches];
  const seen = new Set(
    existing
      .filter((row) => row.homeTeam.trim() && row.awayTeam.trim())
      .map((row) => makeTournamentPairKey(row.group, row.homeTeam, row.awayTeam)),
  );
  const generated: ManualTournamentForm["matches"] = [];
  let generatedIndex = 0;

  for (const group of form.groups) {
    const groupName = group.name.trim() || "Girone";
    const teams = Array.from(new Set(group.teams.map((team) => team.trim()).filter(Boolean)));
    for (let i = 0; i < teams.length; i += 1) {
      for (let j = i + 1; j < teams.length; j += 1) {
        const homeTeam = teams[i] ?? "";
        const awayTeam = teams[j] ?? "";
        const key = makeTournamentPairKey(groupName, homeTeam, awayTeam);
        if (seen.has(key)) continue;
        seen.add(key);
        generated.push({
          id: `auto-match-${Date.now()}-${generatedIndex}`,
          date: form.startDate,
          time: nextTournamentTime("10:00", existing.length + generatedIndex),
          group: groupName,
          homeTeam,
          awayTeam,
        });
        generatedIndex += 1;
      }
    }
  }

  return [...existing, ...generated];
}

function splitTournamentOpponent(opponent?: string | null): { homeTeam: string; awayTeam: string } {
  const [homeTeam = "", ...rest] = String(opponent ?? "").split(/\s+-\s+/);
  return { homeTeam: homeTeam.trim(), awayTeam: rest.join(" - ").trim() };
}

function tournamentProgramEntryLabel(entry: TournamentProgramEntry): string {
  return [entry.homeTeam, entry.awayTeam].map((part) => String(part ?? "").trim()).filter(Boolean).join(" - ");
}

function tournamentProgramDedupeKey(entry: TournamentProgramEntry): string {
  return [
    entry.kind ?? "match",
    entry.date,
    normalizeTournamentText(entry.phase ?? ""),
    normalizeTournamentText(entry.group ?? ""),
    normalizeTournamentText(entry.homeTeam),
    normalizeTournamentText(entry.awayTeam),
  ].join("|");
}

function isInvalidSelfTournamentMatch(entry: TournamentProgramEntry): boolean {
  if (entry.kind && entry.kind !== "match") return false;
  const home = normalizeTournamentText(entry.homeTeam);
  const away = normalizeTournamentText(entry.awayTeam);
  return Boolean(home && away && home === away);
}

function dedupeTournamentProgramEntries(entries: TournamentProgramEntry[]): TournamentProgramEntry[] {
  const seen = new Set<string>();
  return entries.filter((entry) => {
    if (isInvalidSelfTournamentMatch(entry)) return false;
    const key = tournamentProgramDedupeKey(entry);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function tournamentProgramFutureWeight(entries: TournamentProgramEntry[]): number {
  return entries.filter((entry) => entry.kind === "composition" || entry.kind === "fixture_placeholder").length;
}

function tournamentProgramRowMatchesEntry(row: MatchImportRow, entry: TournamentProgramEntry): boolean {
  const rowText = normalizeTournamentText(row.opponent);
  const entryText = normalizeTournamentText(tournamentProgramEntryLabel(entry));
  if (!rowText || !entryText) return false;
  if (rowText === entryText) return true;
  const rowFinal = /final/.test(rowText);
  const entryFinal = /final/.test(normalizeTournamentText(`${entry.phase ?? ""} ${entry.group ?? ""} ${entryText}`));
  return rowFinal && entryFinal && (rowText.includes(entryText) || entryText.includes(rowText));
}

function mergeTournamentProgramDatesFromPreview(
  program: TournamentProgramEntry[],
  rows: MatchImportRow[],
): TournamentProgramEntry[] {
  if (program.length === 0 || rows.length === 0) return program;
  return dedupeTournamentProgramEntries(program.map((entry) => {
    const matchingRow = rows.find(row=>importRowHasValidDate(row)&&new Date(row.date).getTime()===new Date(entry.date).getTime()&&
      normalizeTournamentText(row.opponent)===normalizeTournamentText(row.homeAway==="home"?entry.awayTeam:entry.homeTeam));
    if(matchingRow)return {...entry,ownSide:matchingRow.homeAway};
    const previousMatch=rows.find((row) => importRowHasValidDate(row) && tournamentProgramRowMatchesEntry(row, entry));
    return previousMatch ? { ...entry, date: previousMatch.date,ownSide:"none" } : {...entry,ownSide:"none"};
  }));
}

function tournamentEditRowsFromProgram(program: TournamentProgramEntry[], fallbackMatches: Array<Pick<Match, "id" | "date" | "opponent">>, fallbackDate: string): Pick<ManualTournamentForm, "groups" | "matches" | "finals"> {
  const qualifying = program.filter((entry) => !/final/i.test(`${entry.phase ?? ""} ${entry.group ?? ""} ${entry.homeTeam} ${entry.awayTeam}`));
  const finals = program.filter((entry) => !qualifying.includes(entry));
  const groupMap = new Map<string, Set<string>>();
  qualifying.forEach((entry) => {
    const groupName = (entry.group ?? "").trim() || "Girone";
    const teams = groupMap.get(groupName) ?? new Set<string>();
    [entry.homeTeam, entry.awayTeam].forEach((team) => {
      const clean = String(team ?? "").trim();
      if (clean && !/da completare/i.test(clean)) teams.add(clean);
    });
    groupMap.set(groupName, teams);
  });
  const fallbackQualifying = qualifying.length > 0
    ? []
    : fallbackMatches.map((match, index) => {
        const teams = splitTournamentOpponent(match.opponent);
        return {
          id: `match-${match.id ?? index}`,
          date: toDateInputValue(match.date),
          time: toTimeInputValue(match.date),
          group: "Girone",
          ...teams,
        };
      });
  const groups = Array.from(groupMap.entries()).map(([name, teams], index) => ({
    id: `edit-group-${index}`,
    name,
    teams: Array.from(teams).length > 0 ? Array.from(teams) : [""],
  }));
  return {
    groups: groups.length > 0 ? groups : [{ id: "edit-group-a", name: "Girone A", teams: [""] }],
    matches: qualifying.length > 0
      ? qualifying.map((entry, index) => ({
          id: entry.id || `edit-match-${index}`,
          date: toDateInputValue(entry.date) || fallbackDate,
          time: toTimeInputValue(entry.date),
          group: (entry.group ?? "").trim() || "Girone",
          homeTeam: entry.homeTeam,
          awayTeam: entry.awayTeam,
        }))
      : fallbackQualifying,
    finals: finals.length > 0
      ? finals.map((entry, index) => ({
          id: entry.id || `edit-final-${index}`,
          date: toDateInputValue(entry.date) || fallbackDate,
          time: toTimeInputValue(entry.date),
          label: entry.homeTeam && /final/i.test(entry.homeTeam) ? entry.homeTeam : ((entry.group ?? "").trim() || `Finale ${index + 1}`),
          homeTeam: entry.homeTeam,
          awayTeam: entry.awayTeam,
        }))
      : [],
  };
}

function normalizeTournamentText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function previewTournamentProgramCount(_source: string, _rows: MatchImportRow[], program: TournamentProgramEntry[]): number {
  return program.length;
}

function importRowHasValidDate(row: MatchImportRow): boolean {
  if (!row.date) return false;
  const parsed = new Date(row.date);
  return !Number.isNaN(parsed.getTime());
}

type TournamentFallbackFixtureMeta = {
  homeTeam: string;
  awayTeam: string;
  phase?: string | null;
  group?: string | null;
};

function tournamentFallbackFixtureNotes(meta: TournamentFallbackFixtureMeta, existing?: string | null): string {
  const payload = `${TOURNAMENT_FALLBACK_FIXTURE_PREFIX}${JSON.stringify(meta)}`;
  const cleanExisting = String(existing ?? "").trim();
  return cleanExisting ? `${cleanExisting}\n${payload}` : payload;
}

function parseTournamentFallbackFixtureMeta(row: MatchImportRow): TournamentFallbackFixtureMeta | null {
  const notes = String(row.notes ?? "");
  const line = notes.split(/\r?\n/).find((part) => part.startsWith(TOURNAMENT_FALLBACK_FIXTURE_PREFIX));
  if (!line) return null;
  try {
    const parsed = JSON.parse(line.slice(TOURNAMENT_FALLBACK_FIXTURE_PREFIX.length)) as TournamentFallbackFixtureMeta;
    if (!parsed.homeTeam?.trim() || !parsed.awayTeam?.trim()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function stripTournamentFallbackFixtureNotes(notes?: string | null): string | null {
  const clean = String(notes ?? "")
    .split(/\r?\n/)
    .filter((part) => !part.startsWith(TOURNAMENT_FALLBACK_FIXTURE_PREFIX))
    .join("\n")
    .trim();
  return clean || null;
}

function tournamentFallbackRowsFromProgram(program: TournamentProgramEntry[]): MatchImportRow[] {
  const seen = new Set<string>();
  const rows: MatchImportRow[] = [];
  for (const entry of program) {
    if (entry.kind === "composition" || entry.kind === "fixture_placeholder") continue;
    const homeTeam = String(entry.homeTeam ?? "").trim();
    const awayTeam = String(entry.awayTeam ?? "").trim();
    if (!homeTeam || !awayTeam || normalizeTournamentText(homeTeam) === normalizeTournamentText(awayTeam)) continue;
    const key = `${entry.date}|${normalizeTournamentText(homeTeam)}|${normalizeTournamentText(awayTeam)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const phaseGroup = [entry.phase, entry.group].map((value) => String(value ?? "").trim()).filter(Boolean).join(" - ");
    rows.push({
      date: entry.date,
      opponent: `${homeTeam} - ${awayTeam}`,
      homeAway: "away",
      competition: "Torneo: Programma torneo",
      location: null,
      notes: tournamentFallbackFixtureNotes(
        { homeTeam, awayTeam, phase: entry.phase ?? null, group: entry.group ?? null },
        phaseGroup ? `Gara torneo da assegnare: ${phaseGroup}` : "Gara torneo da assegnare",
      ),
    });
  }
  return rows;
}

function detectFormatByModule(moduleValue: string): MatchFormat | null {
  const clean = moduleValue.trim();
  if (!clean) return null;
  const formats: MatchFormat[] = ["3v3", "5v5", "7v7", "9v9", "11v11"];
  for (const f of formats) {
    if (moduleOptionsForFormat(f).includes(clean)) return f;
  }
  return null;
}

function startersLimitForPeriod(period: MatchPlanPeriodRuntime, format: MatchFormat): number {
  const effectiveFormat = format === "11v11" ? "11v11" : period.format ?? format;
  const defaultLimit = playerLimitForFormat(effectiveFormat);
  const raw = (period.module ?? "").trim();
  if (!raw) return defaultLimit;
  const byKnownModule = detectFormatByModule(raw);
  if (byKnownModule && format === "11v11" && byKnownModule !== "11v11") return defaultLimit;
  if (byKnownModule) return playerLimitForFormat(byKnownModule);
  const nums = raw
    .split("-")
    .map((x) => Number(x.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (nums.length === 0) return defaultLimit;
  const sum = nums.reduce((acc, n) => acc + n, 0);
  if ([3, 5, 7, 9, 11].includes(sum)) return sum as 3 | 5 | 7 | 9 | 11;
  if ([3, 5, 7, 9, 11].includes(sum + 1)) return (sum + 1) as 3 | 5 | 7 | 9 | 11;
  if (sum === defaultLimit || sum === defaultLimit - 1) return defaultLimit;
  return defaultLimit;
}

function reorderIds(ids: number[], draggedId: number, targetId: number): number[] {
  if (draggedId === targetId) return ids;
  const from = ids.indexOf(draggedId);
  const to = ids.indexOf(targetId);
  if (from < 0 || to < 0) return ids;
  const next = [...ids];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

function applyScuolaCalcioPeriodRotation(periods:MatchPlanPeriodRuntime[], selectedIds:Set<number>, defaultFormat:MatchFormat, players?:Map<number,Player>, force=false):MatchPlanPeriodRuntime[]{
 return rotateMatchPeriods(periods,selectedIds,p=>startersLimitForPeriod(p,defaultFormat),new Set([...(players?.values()??[])].filter(isGoalkeeperPlayer).map(p=>p.id)),force);
}

function movePlayerBetweenPeriods(
  periods: MatchPlanPeriodRuntime[],
  sourceIndex: number,
  targetIndex: number,
  draggedId: number,
  targetId?: number,
): MatchPlanPeriodRuntime[] {
  if (sourceIndex < 0 || targetIndex < 0) return periods;
  return periods.map((period, idx) => {
    const current = [...(period.lineupPlayerIds ?? [])];
    if (idx === sourceIndex) {
      return { ...period, rotationAuto:false, rotationLocks: undefined, lineupPlayerIds: current.filter((id) => id !== draggedId), lineupStarterCount: period.lineupStarterCount == null ? undefined : Math.max(0, period.lineupStarterCount - (current.indexOf(draggedId) >= 0 && current.indexOf(draggedId) < period.lineupStarterCount ? 1 : 0)) };
    }
    if (idx === targetIndex) {
      const withoutDragged = current.filter((id) => id !== draggedId);
      if (targetId == null) {
        return { ...period, rotationAuto:false, rotationLocks: undefined, lineupPlayerIds: [...withoutDragged, draggedId] };
      }
      const targetPos = withoutDragged.indexOf(targetId);
      if (targetPos < 0) return { ...period, lineupPlayerIds: [...withoutDragged, draggedId] };
      const next = [...withoutDragged];
      next.splice(targetPos, 0, draggedId);
      return { ...period, rotationAuto:false, rotationLocks: undefined, lineupPlayerIds: next, lineupStarterCount: period.lineupStarterCount == null ? undefined : period.lineupStarterCount + (targetPos < period.lineupStarterCount && !current.includes(draggedId) ? 1 : 0) };
    }
    return period;
  });
}

function detectLineupModuleLabel(
  lineupIds: number[],
  positions: LineupPositionMap | null | undefined,
  module: string | null | undefined,
  format: MatchFormat,
  limit: number,
  playersById: Map<number, Player>,
  keeperId?: number|null,
): string {
  const starters = lineupIds.slice(0, limit);
  if (starters.length === 0) return "";
  const slots = formationSlotsForLineup(module, format, limit);
  const keeper=lineupKeeper({lineupGoalkeeperId:keeperId},starters,id=>!!playersById.get(id)&&isGoalkeeperPlayer(playersById.get(id)!));
  let goalkeepers = 0;
  const outfield = starters
    .map((id, index) => {
      const player = playersById.get(id);
      const fallback = slots[index] ?? { x: 50, y: 50, role: "player" as const };
      const position = positions?.[String(id)] ?? fallback;
      const isGoalkeeper = id===keeper;
      if (isGoalkeeper) goalkeepers += 1;
      return isGoalkeeper ? null : { x: Number(position.x ?? fallback.x) };
    })
    .filter((item): item is { x: number } => Boolean(item))
    .sort((a, b) => a.x - b.x);

  const lines: number[] = [];
  let currentX: number | null = null;
  for (const player of outfield) {
    if (currentX === null || Math.abs(player.x - currentX) > 9) {
      lines.push(1);
      currentX = player.x;
    } else {
      lines[lines.length - 1] += 1;
      currentX = (currentX + player.x) / 2;
    }
  }

  return [`(${goalkeepers || 0})`, ...lines.map(String)].join("-");
}

function buildAutomaticLineup(players: Player[], limit: number): number[] {
  const goalkeepers = players.filter((player) => isGoalkeeperPlayer(player));
  const outfield = players
    .filter((player) => !isGoalkeeperPlayer(player))
    .sort(comparePlayersByRole);
  const starters = [
    ...(goalkeepers[0] ? [goalkeepers[0]] : []),
    ...outfield.slice(0, Math.max(0, limit - (goalkeepers[0] ? 1 : 0))),
  ];
  const starterIds = new Set(starters.map((player) => player.id));
  const reserves = players.filter((player) => !starterIds.has(player.id));
  return [...starters, ...reserves].map((player) => player.id);
}

function normalizePeriodLineup(period: Pick<MatchPlanPeriodRuntime, "lineupPlayerIds" | "lineupStarterCount">, players: Map<number, Player>, limit: number, selected?: Set<number>) {
  if (period.lineupStarterCount == null) return { lineupPlayerIds: normalizeLineupGoalkeepers((period.lineupPlayerIds ?? []).filter(id => !selected || selected.has(id)), players, limit) };
  const groups = splitMatchLineup(period, limit, selected);
  // Explicit bench choices must never be filled automatically, including goalkeepers.
  return { lineupPlayerIds: [...groups.starters, ...groups.reserves].filter(id => players.has(id)), lineupStarterCount: groups.starters.filter(id => players.has(id)).length };
}

function shortPlayerLabel(player: Player): string {
  const last = String(player.lastName || player.firstName || "").trim();
  if (!last) return player.jerseyNumber ? String(player.jerseyNumber) : "P";
  return last.length > 10 ? `${last.slice(0, 9)}.` : last;
}

function normalizeLineupGoalkeepers(ids: number[], playersById: Map<number, Player>, limit: number): number[] {
  const valid = ids.filter((id) => playersById.has(id));
  const starters = valid.slice(0, limit);
  const reserves = valid.slice(limit);
  const firstStarterGkIndex = starters.findIndex((id) => isGoalkeeperPlayer(playersById.get(id)!));
  const reserveGks: number[] = [];
  const normalizedStarters = starters.filter((id, index) => {
    const player = playersById.get(id);
    if (!player || !isGoalkeeperPlayer(player)) return true;
    if (index === firstStarterGkIndex) return true;
    reserveGks.push(id);
    return false;
  });

  if (firstStarterGkIndex < 0) {
    const reserveGkIndex = reserves.findIndex((id) => isGoalkeeperPlayer(playersById.get(id)!));
    if (reserveGkIndex >= 0) {
      const [gk] = reserves.splice(reserveGkIndex, 1);
      normalizedStarters.unshift(gk);
    }
  }

  const outfieldReserves = [...reserveGks, ...reserves];
  while (normalizedStarters.length < limit && outfieldReserves.length > 0) {
    const nextIndex = outfieldReserves.findIndex((id) => !isGoalkeeperPlayer(playersById.get(id)!));
    if (nextIndex < 0) break;
    const [next] = outfieldReserves.splice(nextIndex, 1);
    normalizedStarters.push(next);
  }

  return [...normalizedStarters, ...outfieldReserves];
}

function replaceLineupPlayerAtSlot(ids: number[], slotIndex: number, currentId: number | null, nextId: number | null): number[] {
  const next = [...ids];
  const existingIndex = nextId ? next.indexOf(nextId) : -1;
  if (!nextId) {
    if (currentId) next.splice(slotIndex, 1);
    return next;
  }
  if (existingIndex >= 0) {
    if (currentId) {
      next[existingIndex] = currentId;
      next[slotIndex] = nextId;
    } else {
      next.splice(existingIndex, 1);
      next.splice(Math.min(slotIndex, next.length), 0, nextId);
    }
  } else if (slotIndex < next.length) {
    next[slotIndex] = nextId;
  } else {
    next.push(nextId);
  }
  return next;
}

function lineupDrawingPath(points: LineupPoint[], straight: boolean): string {
  const simplified = simplifyLineupPoints(points);
  if (simplified.length === 0) return "";
  if (simplified.length === 1) return `M ${simplified[0].x} ${simplified[0].y}`;
  if (straight) {
    const first = simplified[0];
    const last = simplified[simplified.length - 1];
    return `M ${first.x} ${first.y} L ${last.x} ${last.y}`;
  }
  let d = `M ${simplified[0].x} ${simplified[0].y}`;
  for (let i = 1; i < simplified.length - 1; i += 1) {
    const mid = {
      x: (simplified[i].x + simplified[i + 1].x) / 2,
      y: (simplified[i].y + simplified[i + 1].y) / 2,
    };
    d += ` Q ${simplified[i].x} ${simplified[i].y} ${mid.x} ${mid.y}`;
  }
  const last = simplified[simplified.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

function lineupPointToPortrait(point: LineupPoint): LineupPoint {
  return { x: point.y, y: 100 - point.x };
}

function lineupPointFromPortrait(point: LineupPoint): LineupPoint {
  return { x: 100 - point.y, y: point.x };
}

function lineupPointsToPortrait(points: LineupPoint[]): LineupPoint[] {
  return points.map(lineupPointToPortrait);
}

function isLineupStraightGeometry(geometry: LineupDrawing["geometry"]): boolean {
  return geometry === "straight" || geometry === "conduzione-straight";
}

function isLineupConduzioneGeometry(geometry: LineupDrawing["geometry"]): boolean {
  return geometry === "conduzione-freehand" || geometry === "conduzione-straight";
}

function simplifyLineupPoints(points: LineupPoint[], minDistance = 1.8): LineupPoint[] {
  if (points.length <= 2) return points;
  const out: LineupPoint[] = [points[0]];
  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = out[out.length - 1];
    const current = points[i];
    const distance = Math.hypot(current.x - prev.x, current.y - prev.y);
    if (distance >= minDistance) out.push(current);
  }
  out.push(points[points.length - 1]);
  return out;
}

function lineupConduzionePath(points: LineupPoint[], straight: boolean, amplitude = 1.6): string {
  const base = straight ? [points[0], points[points.length - 1]] : smoothLineupPoints(simplifyLineupPoints(points, 3));
  if (base.length < 2) return lineupDrawingPath(base, straight);
  const wave: LineupPoint[] = [base[0]];
  for (let i = 1; i < base.length; i += 1) {
    const from = base[i - 1];
    const to = base[i];
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const distance = Math.max(1, Math.hypot(dx, dy));
    const nx = -dy / distance;
    const ny = dx / distance;
    const steps = Math.max(2, Math.round(distance / 6));
    for (let step = 1; step <= steps; step += 1) {
      const t = step / steps;
      const offset = Math.sin(t * Math.PI * 2) * amplitude;
      wave.push({
        x: from.x + dx * t + nx * offset,
        y: from.y + dy * t + ny * offset,
      });
    }
  }
  return lineupDrawingPath(wave, false);
}

function smoothLineupPoints(points: LineupPoint[]): LineupPoint[] {
  if (points.length <= 3) return points;
  return points.map((point, index) => {
    if (index === 0 || index === points.length - 1) return point;
    const prev = points[index - 1];
    const next = points[index + 1];
    return {
      x: point.x * 0.5 + (prev.x + next.x) * 0.25,
      y: point.y * 0.5 + (prev.y + next.y) * 0.25,
    };
  });
}

function finishLineupDrawing(drawing: LineupDrawing): LineupDrawing {
  const straight = drawing.tool === "arrow" && isLineupStraightGeometry(drawing.geometry);
  const points = straight
    ? [drawing.points[0], drawing.points[drawing.points.length - 1]]
    : smoothLineupPoints(simplifyLineupPoints(drawing.points, isLineupConduzioneGeometry(drawing.geometry) ? 2.6 : 1.8));
  return { ...drawing, points };
}

function lineupArrowHeadPath(tip: LineupPoint, from: LineupPoint, size = 2.8): string {
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
  const left = { x: tip.x - Math.cos(angle - Math.PI / 6) * size, y: tip.y - Math.sin(angle - Math.PI / 6) * size };
  const right = { x: tip.x - Math.cos(angle + Math.PI / 6) * size, y: tip.y - Math.sin(angle + Math.PI / 6) * size };
  return `M ${left.x} ${left.y} L ${tip.x} ${tip.y} L ${right.x} ${right.y}`;
}

function defaultPeriodsForTeam(section: MatchSection, teamName: string, teamCategory?: string): MatchPlanPeriodRuntime[] {
  const n = `${teamName} ${teamCategory ?? ""}`.toLowerCase();
  if (section === "scuola_calcio") {
    if (n.includes("piccoli amici")) {
      return [
        { key: "t1", label: "1° tempo", minutes: "12 (6+6 mini timeout)" },
        { key: "t2", label: "2° tempo", minutes: "12 (6+6 mini timeout)" },
        { key: "t3", label: "3° tempo", minutes: "12 (6+6 mini timeout)" },
      ];
    }
    if (n.includes("esordienti") || n.includes("a9") || n.includes("9")) {
      return [
        { key: "t1", label: "1° tempo", minutes: "20" },
        { key: "t2", label: "2° tempo", minutes: "20" },
        { key: "t3", label: "3° tempo", minutes: "20 (2x10)" },
      ];
    }
    if (n.includes("pulcini") || n.includes("a7") || n.includes("7")) {
      return [
        { key: "t1", label: "1° tempo", minutes: "15" },
        { key: "t2", label: "2° tempo", minutes: "15" },
        { key: "t3", label: "3° tempo", minutes: "15 (2x7.5)" },
      ];
    }
    return [
      { key: "t1", label: "1° tempo", minutes: "12" },
      { key: "t2", label: "2° tempo", minutes: "12" },
      { key: "t3", label: "3° tempo", minutes: "12 (2x6)" },
    ];
  }
  if (section === "prima_squadra") {
    return [
      { key: "t1", label: "1° tempo", minutes: "45" },
      { key: "t2", label: "2° tempo", minutes: "45" },
    ];
  }
  if (n.includes("giovan")) return [{ key: "t1", label: "1° tempo", minutes: "30" }, { key: "t2", label: "2° tempo", minutes: "30" }];
  if (n.includes("alliev")) return [{ key: "t1", label: "1° tempo", minutes: "40" }, { key: "t2", label: "2° tempo", minutes: "40" }];
  return [{ key: "t1", label: "1° tempo", minutes: "45" }, { key: "t2", label: "2° tempo", minutes: "45" }];
}

function ensurePlanPeriods(base: MatchPlanData | null | undefined, defaults: MatchPlanPeriodRuntime[]): MatchPlanData {
  if (base?.tournamentDaySinglePeriod && base.periods?.length) return base;
  const map = new Map((base?.periods ?? []).map((p) => [p.key, p]));
  const templates=base?.fourthTime?[...defaults,{key:"t4",label:"4° tempo",minutes:String(periodMinutes(defaults[2]?.minutes??defaults[0]?.minutes??"12"))}]:defaults;
  const ordered=[...(base?.periods??[]).filter(p=>templates.some(d=>d.key===p.key)).map(p=>templates.find(d=>d.key===p.key)!),...templates.filter(d=>!(base?.periods??[]).some(p=>p.key===d.key))];
  return {
    ...base,
    boardLink: base?.boardLink ?? "",
    postMatchReport: base?.postMatchReport,
    fourthTime: !!base?.fourthTime,
    fourthPeriodDraft:base?.fourthPeriodDraft??map.get("t4"),
    convocationAt: base?.convocationAt ?? "",
    convocationPlace: base?.convocationPlace ?? "",
    disciplineCards: Array.isArray(base?.disciplineCards) ? base.disciplineCards : [],
    periods: ordered.map((d) => ({
      ...d,
      ...map.get(d.key),
      minutes:map.get(d.key)?.minutes??d.minutes,
      formation: map.get(d.key)?.formation ?? "",
      module: map.get(d.key)?.module ?? "",
      format: map.get(d.key)?.format ?? undefined,
      lineupPlayerIds: Array.isArray(map.get(d.key)?.lineupPlayerIds) ? map.get(d.key)!.lineupPlayerIds : [],
      lineupStarterCount: map.get(d.key)?.lineupStarterCount,
      lineupGoalkeeperId: map.get(d.key)?.lineupGoalkeeperId !== undefined ? map.get(d.key)?.lineupGoalkeeperId : base?.matchGoalkeeperId,
      lineupPositions: map.get(d.key)?.lineupPositions && typeof map.get(d.key)?.lineupPositions === "object" ? map.get(d.key)!.lineupPositions : {},
      lineupDrawings: Array.isArray(map.get(d.key)?.lineupDrawings) ? map.get(d.key)!.lineupDrawings : [],
      lineupAlternatives: Array.isArray(map.get(d.key)?.lineupAlternatives) ? map.get(d.key)!.lineupAlternatives!.map(alternative => copyLineupAlternative(alternative, alternative.id, alternative.title)) : [],
      lineupDetectedModule: map.get(d.key)?.lineupDetectedModule ?? null,
      boardId: map.get(d.key)?.boardId ?? null,
      boardTitle: map.get(d.key)?.boardTitle ?? null,
      boardUrl: map.get(d.key)?.boardUrl ?? null,
      boardSnapshotAt: map.get(d.key)?.boardSnapshotAt ?? null,
      boardConfirmed:
        map.get(d.key)?.boardConfirmed ??
        Boolean(map.get(d.key)?.boardId || map.get(d.key)?.boardUrl || map.get(d.key)?.boardSnapshotAt),
    })),
  };
}

function normalizePlanPeriodsForSection(plan: MatchPlanData, section: MatchSection): MatchPlanData {
  if (plan.tournamentDaySinglePeriod) return plan;
  if (section === "scuola_calcio") return {...plan,periods:plan.periods.map(p=>p.key!=="t3"?p:{...p,secondPart:p.secondPart??{key:"t3-second",label:"3° tempo · seconda parte",minutes:String(periodMinutes(p.minutes)/2),lineupPlayerIds:[]}})};
  const defaultFormat: MatchFormat = "11v11";
  const validModules = moduleOptionsForFormat(defaultFormat);
  return {
    ...plan,
    fourthTime: false,
    periods: plan.periods
      .filter((period) => period.key === "t1" || period.key === "t2")
      .slice(0, 2)
      .map((period) => ({
        ...period,
        format: undefined,
        module: validModules.includes(period.module ?? "") ? period.module : "",
        lineupAlternatives: (period.lineupAlternatives ?? []).map(alternative => ({ ...alternative, module: validModules.includes(alternative.module) ? alternative.module : "" })),
        lineupDetectedModule:
          period.lineupDetectedModule && validModules.includes(period.lineupDetectedModule)
            ? period.lineupDetectedModule
            : null,
      })),
  };
}

async function apiFetch(url: string, options?: RequestInit) {
  const res = await fetch(withApi(url), { ...options, credentials: "include", headers: { "Content-Type": "application/json", ...(options?.headers ?? {}) } });
  if (!res.ok) {
    const raw = await res.text();
    let message = raw.trim();
    try {
      const parsed = JSON.parse(raw) as { error?: unknown; message?: unknown };
      message = String(parsed.error ?? parsed.message ?? message);
    } catch {
      message = message.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    }
    if (message.length > 240) message = `${message.slice(0, 237)}...`;
    throw new Error(message || "Errore richiesta API");
  }
  if (res.status === 204) return null;
  return res.json();
}

function matchPhase(m: Match): "autunnale" | "primaverile" | "tornei" | "amichevoli" {
  const comp = (m.competition ?? "").toLowerCase();
  if (["amichev", "friendly"].some(k => comp.includes(k))) return "amichevoli";
  if (["torneo", "coppa", "trofeo", "cup"].some(k => comp.includes(k))) return "tornei";
  const month = new Date(m.date).getMonth();
  return month >= 7 ? "autunnale" : "primaverile";
}

function playerRoleRank(position?: string | null): number {
  const p = String(position ?? "").toLowerCase();
  if (p.includes("port") || p === "gk") return 0;
  if (p.includes("dif") || p.includes("terzin") || p.includes("centrale") || p.includes("dc")) return 1;
  if (p.includes("cent") || p.includes("med") || p.includes("mezz") || p.includes("cc")) return 2;
  if (p.includes("estern") || p.includes("ala") || p.includes("trequart")) return 3;
  if (p.includes("att") || p.includes("punta") || p.includes("fw")) return 4;
  return 5;
}

function comparePlayersByRole(a: Player, b: Player): number {
  const byRole = playerRoleRank(a.position) - playerRoleRank(b.position);
  if (byRole !== 0) return byRole;
  const byNumber = (a.jerseyNumber ?? 999) - (b.jerseyNumber ?? 999);
  if (byNumber !== 0) return byNumber;
  return `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, "it");
}

type MatchVenueFilter = "all" | "home" | "away";
type SquadLetterFilter = "all" | "a" | "b" | "c";

function teamNameHasSquadMarker(teamName: string): boolean {
  return /\bsq\.?\s*[abc]\b/i.test(teamName) || /\bsquadra\s*[abc]\b/i.test(teamName);
}

function teamNameMatchesSquadLetter(teamName: string, letter: Exclude<SquadLetterFilter, "all">): boolean {
  const t = teamName.toLowerCase();
  if (letter === "a") {
    return /\bsq\.?\s*a\b/i.test(teamName) || /\bsquadra\s*a\b/i.test(t) || /\b1\s*ª\s*squadra\b/i.test(t);
  }
  if (letter === "b") {
    return /\bsq\.?\s*b\b/i.test(teamName) || /\bsquadra\s*b\b/i.test(t) || /\b2\s*ª\s*squadra\b/i.test(t);
  }
  return /\bsq\.?\s*c\b/i.test(teamName) || /\bsquadra\s*c\b/i.test(t) || /\b3\s*ª\s*squadra\b/i.test(t);
}

const POST_ATTACHMENTS_PREFIX = "Allegati:";
const POST_FILES_PREFIX = "[FTB_POST_FILES]";
const POST_FILE_LIMIT = 6 * 1024 * 1024;
type PostAttachment = { fileName: string; fileData?: string; fileSize?: number };

function splitPostNotesAndAttachments(raw?: string | null): { note: string; attachments: PostAttachment[] } {
  const full = (raw ?? "").trim();
  const fileMarker = full.lastIndexOf("\n" + POST_FILES_PREFIX);
  const offset = fileMarker >= 0 ? fileMarker + 1 : full.startsWith(POST_FILES_PREFIX) ? 0 : -1;
  if (offset >= 0) {
    try {
      const files: unknown = JSON.parse(full.slice(offset + POST_FILES_PREFIX.length));
      if (Array.isArray(files) && files.every(file => file && typeof file.fileName === "string")) {
        return { note: full.slice(0, offset).trim(), attachments: files };
      }
    } catch { /* Preserve existing notes when the attachment record cannot be decoded. */ }
  }
  const idx = full.lastIndexOf(POST_ATTACHMENTS_PREFIX);
  if (idx < 0) return { note: full, attachments: [] };
  return { note: full.slice(0, idx).trim(), attachments: full.slice(idx + POST_ATTACHMENTS_PREFIX.length)
    .split("|").map(fileName => fileName.trim()).filter(Boolean).map(fileName => ({ fileName })) };
}

function composePostNotes(note: string, attachments: PostAttachment[]): string {
  return [note.trim(), attachments.length ? POST_FILES_PREFIX + JSON.stringify(attachments) : ""].filter(Boolean).join("\n\n");
}

const EMPTY_CALLUPS: MatchCallUp[] = [];
const EMPTY_TRAINING_SESSIONS: TrainingSessionLite[] = [];
const EMPTY_ATTENDANCE_BY_SESSION: Record<number, AttendanceLite[]> = {};

function matchPassesListFilters(
  m: Match,
  calendarTeamName: string | undefined,
  f: {
    search: string;
    tournament: string;
    venue: MatchVenueFilter;
    squad: SquadLetterFilter;
    schedule: ScheduleFilterOpts;
  },
): boolean {
  if (f.venue !== "all") {
    if (f.venue === "home" && m.homeAway !== "home") return false;
    if (f.venue === "away" && m.homeAway !== "away") return false;
  }

  if (f.squad !== "all" && calendarTeamName) {
    if (teamNameHasSquadMarker(calendarTeamName)) {
      if (!teamNameMatchesSquadLetter(calendarTeamName, f.squad)) return false;
    }
  }

  const torNeedle = f.tournament.trim().toLowerCase();
  if (torNeedle) {
    const comp = (m.competition ?? "").toLowerCase();
    if (!comp.includes(torNeedle)) return false;
  }

  const needle = f.search.trim().toLowerCase();
  if (needle) {
    const hay = [
      m.opponent,
      m.competition ?? "",
      m.location ?? "",
      m.notes ?? "",
    ]
      .join(" ")
      .toLowerCase();
    if (!hay.includes(needle)) return false;
  }

  if (scheduleTimeFilterActive(f.schedule)) {
    const d = new Date(m.date);
    if (!datePassesScheduleFilter(d, f.schedule)) return false;
  }

  return true;
}

function isNoopMatchUpdateError(err: unknown): boolean {
  const message = String((err as any)?.message ?? err ?? "");
  return message.includes("Nessun campo da aggiornare");
}

function MatchDraftLineupPreview({ period, matchFormat, selectedIds, playersById, onChange, editorLabel = period.label }: {
  period: MatchPlanPeriodRuntime;
  matchFormat: MatchFormat;
  selectedIds: Set<number>;
  playersById: Map<number, Player>;
  onChange?: (changes: Partial<MatchPlanPeriodRuntime>) => void;
  editorLabel?: string;
}) {
  const fieldRef = useRef<HTMLDivElement | null>(null);
  const pointerRef = useRef<{ id: number; pointerId: number; x: number; y: number; start: LineupPoint; width: number; height: number; moved: boolean } | null>(null);
  const [movingPoint, setMovingPoint] = useState<{ id: number; point: LineupPoint } | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const limit = startersLimitForPeriod(period, matchFormat);
  const groups = splitMatchLineup(period, limit, selectedIds);
  const ids = groups.lineupPlayerIds;
  const starterCount = groups.starters.length;
  const slots = formationSlotsForLineup(period.module, period.format ?? matchFormat, limit);
  const keeper = lineupKeeper(period, groups.starters, id => !!playersById.get(id) && isGoalkeeperPlayer(playersById.get(id)!));
  const displayOrder=keeper===null?groups.starters:[keeper,...groups.starters.filter(id=>id!==keeper)];
  const positionAt = (id: number, index: number) => period.lineupPositions?.[String(id)] ?? slots[displayOrder.indexOf(id)>=0?displayOrder.indexOf(id):index] ?? { x: 50, y: 50 };
  const pointerPoint = (clientX: number, clientY: number) => {
    const pointer = pointerRef.current;
    if (!pointer) return null;
    const dx = clientX - pointer.x, dy = clientY - pointer.y;
    if (Math.hypot(dx, dy) >= 4) pointer.moved = true;
    return { x: Math.max(4, Math.min(96, pointer.start.x + dx / pointer.width * 100)), y: Math.max(4, Math.min(96, pointer.start.y + dy / pointer.height * 100)) };
  };
  return <div className="space-y-2" aria-label={`Schieramento ${editorLabel}`}>
    {onChange && <>
      <label className="block text-xs font-medium">Modulo
        <ScrollableSelect aria-label={`Modulo ${editorLabel}`} className="mt-1 min-h-9 w-full rounded-md border bg-background px-2 text-xs" value={period.module ?? ""} onValueChange={event => {
          const module = event;
          const ordered = normalizePeriodLineup({ ...period, lineupPlayerIds: ids }, playersById, limit).lineupPlayerIds;
          const nextSlots = formationSlotsForLineup(module, period.format ?? matchFormat, limit);
          onChange({ module, lineupPlayerIds: ordered, lineupStarterCount: starterCount, lineupPositions: Object.fromEntries(ordered.slice(0, starterCount).map((id, index) => [String(id), { x: nextSlots[index]?.x ?? 50, y: nextSlots[index]?.y ?? 50 }])) });
        }}>
          <option value="">Modulo base ({period.format ?? matchFormat})</option>
          {moduleOptionsForFormat(period.format ?? matchFormat).map(module => <option key={module} value={module}>{module}</option>)}
        </ScrollableSelect>
      </label>
      <p className="text-[11px] text-muted-foreground">Trascina i giocatori sul campo. Tocca un nome per scambiarlo; da tastiera usa le frecce.</p>
    </>}
    <p className="text-xs text-muted-foreground">Titolari {starterCount}/{limit} · Riserve {groups.reserves.length}</p>
    <div ref={fieldRef} className="relative mx-auto aspect-[3/4] w-full max-w-none sm:max-w-sm overflow-hidden rounded-lg border-4 border-emerald-300 bg-green-700" role={onChange ? "group" : "img"} aria-label={`Campo ${editorLabel}: ${ids.slice(0, starterCount).map(id => { const p = playersById.get(id); return p ? `${p.firstName} ${p.lastName}` : id; }).join(", ") || "nessun titolare"}`}>
      <div className="pointer-events-none absolute inset-[5%] border border-white/60" />
      <div className="pointer-events-none absolute inset-x-[5%] top-1/2 border-t border-white/60" />
      <div className="pointer-events-none absolute left-[35%] top-[39%] h-[22%] w-[30%] rounded-full border border-white/60" />
      <div className="pointer-events-none absolute left-[28%] top-[5%] h-[16%] w-[44%] border border-white/60" />
      <div className="pointer-events-none absolute bottom-[5%] left-[28%] h-[16%] w-[44%] border border-white/60" />
      <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {(period.lineupDrawings ?? []).map(drawing => {
          const points = lineupPointsToPortrait(drawing.points);
          if (points.length < 2) return null;
          const straight = drawing.tool === "arrow" && isLineupStraightGeometry(drawing.geometry);
          const path = isLineupConduzioneGeometry(drawing.geometry) ? lineupConduzionePath(points, straight, Math.max(1.2, (drawing.width ?? 3) * 0.45)) : lineupDrawingPath(points, straight);
          return <g key={drawing.id}>
            <path d={path} fill="none" stroke={drawing.color} strokeWidth={(drawing.width ?? 3) * 0.6} vectorEffect="non-scaling-stroke" strokeDasharray={drawing.lineStyle === "dashed" ? "8 6" : undefined} />
            {drawing.tool === "arrow" && (drawing.arrowHeads === "end" || drawing.arrowHeads === "both") && <path d={lineupArrowHeadPath(points[points.length - 1], points[points.length - 2])} fill="none" stroke={drawing.color} strokeWidth={(drawing.width ?? 3) * 0.42} vectorEffect="non-scaling-stroke" />}
            {drawing.tool === "arrow" && (drawing.arrowHeads === "start" || drawing.arrowHeads === "both") && <path d={lineupArrowHeadPath(points[0], points[1])} fill="none" stroke={drawing.color} strokeWidth={(drawing.width ?? 3) * 0.42} vectorEffect="non-scaling-stroke" />}
          </g>;
        })}
      </svg>
      {ids.slice(0, starterCount).map((id, index) => {
        const player = playersById.get(id);
        const position = positionAt(id, index);
        const display = movingPoint?.id === id ? movingPoint.point : lineupPointToPortrait(position);
        return <button key={id} type="button" disabled={!onChange} aria-label={`Sposta ${player ? `${player.firstName} ${player.lastName}` : id} — ${editorLabel}`} aria-pressed={onChange ? selectedId === id : undefined}
          className={cn("absolute flex min-h-11 min-w-11 -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded disabled:opacity-100", onChange && "touch-none cursor-grab focus-visible:outline focus-visible:outline-2 focus-visible:outline-white active:cursor-grabbing")}
          style={{ left: `${display.x}%`, top: `${display.y}%` }}
          onPointerDown={event => {
            if (!onChange || !event.isPrimary || event.button !== 0) return;
            const rect = fieldRef.current?.getBoundingClientRect();
            if (!rect?.width || !rect.height) return;
            event.stopPropagation(); setSelectedId(id);
            pointerRef.current = { id, pointerId: event.pointerId, x: event.clientX, y: event.clientY, start: lineupPointToPortrait(position), width: rect.width, height: rect.height, moved: false };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={event => { if (pointerRef.current?.pointerId !== event.pointerId) return; const point = pointerPoint(event.clientX, event.clientY); if (point && pointerRef.current?.moved) setMovingPoint({ id, point }); }}
          onPointerUp={event => {
            if (pointerRef.current?.pointerId !== event.pointerId) return;
            const point = pointerPoint(event.clientX, event.clientY);
            if (onChange && point && pointerRef.current?.moved) onChange({ lineupPositions: { ...period.lineupPositions, [String(id)]: lineupPointFromPortrait(point) } });
            pointerRef.current = null; setMovingPoint(null);
          }}
          onPointerCancel={() => { pointerRef.current = null; setMovingPoint(null); }}
          onClick={() => onChange && setSelectedId(id)}
          onKeyDown={event => {
            if (!onChange || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
            event.preventDefault(); const point = lineupPointToPortrait(position);
            const x = Math.max(4, Math.min(96, point.x + (event.key === "ArrowRight" ? 2 : event.key === "ArrowLeft" ? -2 : 0)));
            const y = Math.max(4, Math.min(96, point.y + (event.key === "ArrowDown" ? 2 : event.key === "ArrowUp" ? -2 : 0)));
            onChange({ lineupPositions: { ...period.lineupPositions, [String(id)]: lineupPointFromPortrait({ x, y }) } });
          }}
        >
          <span className={cn("flex h-7 w-7 items-center justify-center rounded-full border border-white text-[10px] font-bold text-white", id === keeper ? "bg-yellow-600" : "bg-blue-500")}>{player?.jerseyNumber ?? (id === keeper ? "GK" : index + 1)}</span>
          <span className="max-w-20 truncate rounded bg-black/60 px-1 text-[9px] text-white">{player ? shortPlayerLabel(player) : id}</span>
        </button>;
      })}
    </div>
    {groups.reserves.length > 0 && <p className="text-xs"><span className="font-semibold">Riserve: </span>{groups.reserves.map(id => { const p = playersById.get(id); return p ? `${p.firstName} ${p.lastName}` : String(id); }).join(", ")}</p>}
    {onChange && selectedId != null && ids.includes(selectedId) && <label className="block text-xs font-medium">Scambia giocatore
      <ScrollableSelect aria-label={`Scambia giocatore ${editorLabel}`} className="mt-1 min-h-9 w-full rounded-md border bg-background px-2 text-xs" value={selectedId} onValueChange={event => {
        const nextId = Number(event), index = ids.indexOf(selectedId), other = ids.indexOf(nextId);
        if (nextId === selectedId || index < 0 || !selectedIds.has(nextId)) return;
        const lineupPlayerIds = [...ids]; lineupPlayerIds[index] = nextId;
        if (other >= 0) lineupPlayerIds[other] = selectedId;
        const lineupPositions = { ...period.lineupPositions, [String(nextId)]: { ...positionAt(selectedId, index) } };
        if (other >= 0 && other < starterCount) lineupPositions[String(selectedId)] = { ...positionAt(nextId, other) };
        onChange({ lineupPlayerIds, lineupPositions, lineupStarterCount: starterCount }); setSelectedId(nextId);
      }}>
        {[...playersById.values()].filter(player => selectedIds.has(player.id)).map(player => <option key={player.id} value={player.id}>{player.firstName} {player.lastName}</option>)}
      </ScrollableSelect>
    </label>}
    {ids.length === 0 && <p className="text-xs text-muted-foreground">Seleziona i convocati o caricali nel tempo per visualizzare lo schieramento.</p>}
    {onChange && ids.length === 0 && selectedIds.size > 0 && <Button type="button" size="sm" variant="outline" onClick={() => onChange({ lineupPlayerIds: normalizeLineupGoalkeepers([...selectedIds], playersById, limit), lineupStarterCount: Math.min(selectedIds.size, limit), lineupPositions: {} })}>Carica convocati sul campo</Button>}
  </div>;
}

const MATCH_WORKSPACE_SECTIONS = [
  { id: "gara", label: "Gara e ritrovo" },
  { id: "convocati", label: "Convocati" },
  { id: "schieramenti", label: "Schieramenti" },
  { id: "resoconto", label: "Resoconto" },
] as const;
type MatchWorkspaceSection = typeof MATCH_WORKSPACE_SECTIONS[number]["id"];
type MatchWorkspace = {
  initialSection: MatchWorkspaceSection;
  onBack: () => void;
};

function MatchWorkspacePanel({ active, children }: {
  active: boolean | undefined;
  children: React.ReactNode;
}) {
  return active === undefined ? <>{children}</> : <section hidden={!active} className="min-w-0 space-y-3">{children}</section>;
}

function MatchReportEditFrame({ inline, open, onOpenChange, onStart, existing, children }: {
  inline: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStart: () => void;
  existing: boolean;
  children: React.ReactNode;
}) {
  if (inline) return open
    ? <div className="my-3 basis-full space-y-3 rounded-xl border bg-background p-3">{children}</div>
    : <Button type="button" size="sm" variant="outline" onClick={onStart}>
        {existing ? "Modifica resoconto" : "Compila resoconto"}
      </Button>;
  return <Popover open={open} onOpenChange={onOpenChange}>
    <PopoverTrigger asChild>
      <Button size="sm" variant="ghost" className="h-6 gap-1 text-xs text-muted-foreground hover:text-primary" onClick={onStart}>
        <Pencil className="h-3 w-3" /> {existing ? "Modifica" : "Aggiungi"}
      </Button>
    </PopoverTrigger>
    <PopoverContent align="end" className="w-[min(640px,calc(100vw-24px))] max-h-[85dvh] space-y-3 overflow-y-auto p-3">
      {children}
    </PopoverContent>
  </Popover>;
}

function MatchCard({
  match,
  canEditPreNotes,
  canEditPostNotes,
  canEditSchedule,
  canDeleteMatch,
  canManageMatchPlan,
  canViewMatchPlan,
  teamPlayers,
  teamTrainingSchedule,
  matchSection,
  teamName,
  teamCategory,
  bulkSelectEnabled,
  bulkSelected,
  onBulkToggle,
  startExpanded = false,
  workspace,
  onOpenMatch,
  nextMatch = false,
}: {
  match: MatchTimelineItem;
  canEditPreNotes: boolean;
  canEditPostNotes: boolean;
  canEditSchedule: boolean;
  canDeleteMatch: boolean;
  canManageMatchPlan: boolean;
  canViewMatchPlan: boolean;
  teamPlayers: Player[];
  teamTrainingSchedule?: TrainingSlot[] | null;
  matchSection: MatchSection;
  teamName: string;
  teamCategory?: string;
  bulkSelectEnabled?: boolean;
  bulkSelected?: boolean;
  onBulkToggle?: () => void;
  startExpanded?: boolean;
  workspace?: MatchWorkspace;
  onOpenMatch?: () => void;
  nextMatch?: boolean;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data: myClub } = useGetMyClub();
  const clubLabel = myClub?.name?.trim() || CLUB_NAME;

  const [postMenuOpen, setPostMenuOpen] = useState(false);
  const [pendingReportLineup, setPendingReportLineup] = useState(false);
  const [postReportDraft, setPostReportDraft] = useState<MatchReport | null>(null);
  const [postNoteValue, setPostNoteValue] = useState(() => splitPostNotesAndAttachments(match.postMatchNotes).note);
  const [postOwnGoalsValue, setPostOwnGoalsValue] = useState(() => {
    const parsed = splitMatchResult(match.result);
    return match.homeAway === "home" ? parsed.home : parsed.away;
  });
  const [postOpponentGoalsValue, setPostOpponentGoalsValue] = useState(() => {
    const parsed = splitMatchResult(match.result);
    return match.homeAway === "home" ? parsed.away : parsed.home;
  });
  const [postFilesLoading, setPostFilesLoading] = useState(false);
  const [postAttachments, setPostAttachments] = useState<PostAttachment[]>(() => splitPostNotesAndAttachments(match.postMatchNotes).attachments);
  const [workspaceSection, setWorkspaceSection] = useState<MatchWorkspaceSection>(workspace?.initialSection ?? "gara");
  const tournamentDayMode = /^torneo\b/i.test(match.competition??"") || Boolean(match.matchPlan?.tournamentDay) || (match.notes??"").includes("[FTB_SHARED_TOURNAMENT:");
  const workspaceHeader = useRef<HTMLElement>(null);
  const activePanel = (section: MatchWorkspaceSection) => workspace ? workspaceSection === section : undefined;
  const workspaceSections = MATCH_WORKSPACE_SECTIONS.filter(section =>
    canViewMatchPlan || section.id === "gara" || section.id === "resoconto");
  function switchWorkspaceSection(section: MatchWorkspaceSection) {
    if(section==='resoconto'&&!canOpenSavedReport())return;
    setWorkspaceSection(section);
    workspaceHeader.current?.closest("main")?.scrollTo({ top: 0 });
  }
  const shouldOpenPlanFromQuery = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return !!workspace || startExpanded || (!onOpenMatch && Number(params.get("openMatchId")) === match.id);
  }, [match.id, onOpenMatch, startExpanded, workspace]);
  const cardRef = useRef<HTMLDivElement>(null);
  const [planOpen, setPlanOpen] = useState(shouldOpenPlanFromQuery);
  const [savingMeeting, setSavingMeeting] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(shouldOpenPlanFromQuery);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [previewBoard, setPreviewBoard] = useState<MatchPlanPeriodRuntime | null>(null);
  const [lineupDialog, setLineupDialog] = useState<LineupDialogState | null>(null);
  const [openAlternativePeriods, setOpenAlternativePeriods] = useState<Set<string>>(new Set());
  const [activeAlternative, setActiveAlternative] = useState<Record<string, string>>({});
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<Set<number>>(new Set());
  const [exportingCallupPdf, setExportingCallupPdf] = useState(false);
  const [generatedCallupPdf, setGeneratedCallupPdf] = useState<{ filename: string; url: string; downloadUrl: string; artifact:DownloadArtifact } | null>(null);
  useEffect(()=>()=>releaseExport(generatedCallupPdf?.artifact),[generatedCallupPdf]);
  const [planDraft, setPlanDraft] = useState<MatchPlanData>(() =>
    normalizePlanPeriodsForSection(
      ensurePlanPeriods(match.matchPlan ?? null, defaultPeriodsForTeam(matchSection, teamName, teamCategory)),
      matchSection,
    ),
  );
  const editingSolutionRef=useRef<MatchSolutionId|null>(null);
  const savedSolutionsKey=useRef('');
  const [comparisonOpen,setComparisonOpen]=useState(false);
  const editingSolution=editingSolutionRef.current??planDraft.activeSolutionId??(planDraft.fourthTime?"four":"three");
  function editSolution(target:MatchSolutionId){
    const initialized=planDraft.lineupSolutions?planDraft:hydrateMatchSolutions<MatchPlanPeriodRuntime,MatchPlanData>(planDraft);
    const next=editMatchSolution<MatchPlanPeriodRuntime,MatchPlanData>(initialized,editingSolution,target);
    editingSolutionRef.current=target;
    setPlanDraft(next);
    setActiveAlternative({});setOpenAlternativePeriods(new Set());setLineupDialog(null);
  }
  function useSolutionForMatch(){
    try{
      // Preserve recorded goals, substitutions and the manager's review.
      const report=matchReportSchema.safeParse(match.matchPlan?.postMatchReport);
      if(report.success)toggleFourthPeriod({...planDraft,postMatchReport:report.data},!!planDraft.fourthTime);
      setPlanDraft(previous=>({...previous,activeSolutionId:editingSolution}));
      toast({title:"Soluzione scelta per la partita",description:"Salva il piano per confermare la scelta."});
    }catch(error){toast({title:(error as Error).message,variant:"destructive"});}
  }
  const matchFormat = matchFormatForTeam(matchSection, teamName, teamCategory);
  const refertoModel = matchSection === "scuola_calcio" ? matchRefertoModel(teamName, teamCategory) : null;
  const isFriendlyMatch = matchPhase(match) === "amichevoli";
  const autoReserveRuleEnabled = matchFormat !== "11v11";
  const timelineView = match.__timelineView ?? "standard";
  const isPostponedOriginalView = timelineView === "postponed-original";
  const isRecoveryView = timelineView === "recovery";
  const moduleOptions = useMemo(() => moduleOptionsForFormat(matchFormat), [matchFormat]);
  const friendlyNextFormat = useMemo(
    () => (isFriendlyMatch && autoReserveRuleEnabled ? nextFriendlyFormat(matchFormat) : null),
    [isFriendlyMatch, autoReserveRuleEnabled, matchFormat],
  );
  const loadMatchDetails = Boolean(workspace || detailsOpen || planOpen);
  const { players: matchAwareTeamPlayers = [], isLoading: matchRosterLoading } = useTeamPlayers(loadMatchDetails ? match.teamId ?? null : null, match.id);
  const rosterForMatch = matchAwareTeamPlayers.length > 0 ? matchAwareTeamPlayers : teamPlayers;
  const sortedTeamPlayers = useMemo(() => {
    return [...rosterForMatch].sort(comparePlayersByRole);
  }, [rosterForMatch]);
  const { data: callupRows = EMPTY_CALLUPS, isSuccess: callupsLoaded, error: callupError, refetch: refetchCallups } = useQuery<MatchCallUp[]>({
    queryKey: ["/api/matches", match.id, "callups", "with-parent-availability"],
    queryFn: () => apiFetch(`/api/matches/${match.id}/callups?includeParentAvailability=1`),
    enabled: canViewMatchPlan && loadMatchDetails,
  });
  const callups = useMemo(() => callupRows.filter(row =>
    !["available", "unavailable", "availability", "absent", "declined", "not_called"].includes(String(row.status ?? "").toLowerCase())), [callupRows]);
  const parentUnavailableCallupsByPlayer = useMemo(() => {
    const map = new Map<number, MatchCallUp>();
    for (const callup of callupRows) {
      if (String(callup.parentAvailabilityStatus ?? callup.status ?? "").toLowerCase() === "unavailable") {
        map.set(callup.playerId, callup);
      }
    }
    return map;
  }, [callupRows]);
  const selectableTeamPlayers = useMemo(
    () => sortedTeamPlayers.filter((p) => p.available !== false && !parentUnavailableCallupsByPlayer.has(p.id)),
    [sortedTeamPlayers, parentUnavailableCallupsByPlayer],
  );
  const [selectionSource, setSelectionSource] = useState<{
    callups: MatchCallUp[];
    players: typeof selectableTeamPlayers;
  } | null>(null);
  const selectionReady = canViewMatchPlan && callupsLoaded && !matchRosterLoading
    && selectionSource?.callups === callups && selectionSource?.players === selectableTeamPlayers;
  const selectedPlayersOrdered = useMemo(
    () => selectableTeamPlayers.filter((p) => selectedPlayerIds.has(p.id)).map((p) => p.id),
    [selectableTeamPlayers, selectedPlayerIds],
  );

  const [editingPreNotes, setEditingPreNotes] = useState(false);
  const [preNoteValue, setPreNoteValue] = useState(match.preMatchNotes ?? "");

  const [editingSchedule, setEditingSchedule] = useState(false);
  const [newDateDay, setNewDateDay] = useState(() => toDateInputValue(match.date));
  const [newDateTime, setNewDateTime] = useState(() => toTimeInputValue(match.date));
  const [scheduleLocation, setScheduleLocation] = useState(() => match.location ?? "");
  const [scheduleOpponent,setScheduleOpponent]=useState(match.opponent);
  const [scheduleCompetition,setScheduleCompetition]=useState(match.competition??'');
  const [scheduleHomeAway,setScheduleHomeAway]=useState(match.homeAway);
  const [isPostponed, setIsPostponed] = useState(match.isPostponed ?? false);
  const [rescheduleTbd, setRescheduleTbd] = useState(match.rescheduleTbd ?? false);
  const [rescheduleDateDay, setRescheduleDateDay] = useState(() => toDateInputValue(match.rescheduleDate));
  const [rescheduleDateTime, setRescheduleDateTime] = useState(() => toTimeInputValue(match.rescheduleDate));
  const [convocationDateInput, setConvocationDateInput] = useState(() => toDateInputValue(match.matchPlan?.convocationAt ?? ""));
  const [convocationTimeInput, setConvocationTimeInput] = useState(() => toTimeInputValue(match.matchPlan?.convocationAt ?? ""));
  const [disciplineDraft, setDisciplineDraft] = useState<Omit<MatchDisciplineCard, "id">>({
    playerId: 0,
    cardType: "giallo",
    reason: "fallo_di_gioco",
    notes: "",
    suspensionGames: null,
  });

  const preTextareaRef = useRef<HTMLTextAreaElement>(null);
  const postFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (workspace || !shouldOpenPlanFromQuery) return;
    setPlanOpen(true);
    setDetailsOpen(true);
    window.setTimeout(() => {
      cardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 80);
  }, [shouldOpenPlanFromQuery, workspace]);

  const patch = useMutation({
    mutationFn: (body: object) =>
      apiFetch(`/api/matches/${match.id}`, { method: "PATCH", body: JSON.stringify(body) }) as Promise<Match>,
    onSuccess: (saved) => {
      qc.setQueryData<Match[]>(["/api/matches", match.teamId], current =>
        current?.map(item => item.id === saved.id ? saved : item));
      qc.invalidateQueries({ queryKey: ["/api/matches"] });
      toast({ title: "Salvato" });
    },
    onError: (err: any) => toast({ title: err?.message ?? "Errore nel salvataggio", variant: "destructive" }),
  });
  const deleteMatch = useMutation({
    mutationFn: () => apiFetch(`/api/matches/${match.id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/matches"] });
      toast({ title: "Partita eliminata" });
      workspace?.onBack();
    },
    onError: (err: any) => toast({ title: err?.message ?? "Errore nell'eliminazione", variant: "destructive" }),
  });

  const matchDate = new Date(match.date);
  const isPast = matchDate < new Date();
  const isHome = match.homeAway === "home";
  const [attendancePeriod, setAttendancePeriod] = useState<AttendancePeriod>("week");
  const [attendanceOpen, setAttendanceOpen] = useState(false);
  const attendanceRange = useMemo(() => {
    if (Number.isNaN(matchDate.getTime())) return null;
    const matchDay = startOfLocalDay(matchDate);
    const dayOfWeek = matchDay.getDay();
    const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    return {
      start: addLocalDays(matchDay, attendancePeriod === "four" ? -28 : mondayOffset),
      end: matchDay,
    };
  }, [match.date, attendancePeriod]);
  const { data: trainingSessions = EMPTY_TRAINING_SESSIONS, isLoading: trainingLoading, error: trainingError, refetch: refetchTraining } = useQuery<TrainingSessionLite[]>({
    queryKey: ["/api/training-sessions", "match-week", match.teamId],
    queryFn: () => apiFetch(match.teamId ? `/api/training-sessions?teamId=${match.teamId}` : "/api/training-sessions"),
    enabled: canViewMatchPlan && !!match.teamId && planOpen && attendanceOpen,
  });
  const comparisonSessions = useMemo(() => {
    if (!attendanceRange || !match.teamId) return [];
    return trainingSessions
      .filter((session) => {
        if (session.teamId !== match.teamId || ["cancelled", "canceled"].includes(session.status ?? "")) return false;
        const scheduledAt = new Date(session.scheduledAt);
        if (Number.isNaN(scheduledAt.getTime())) return false;
        return scheduledAt >= attendanceRange.start && scheduledAt < attendanceRange.end;
      })
      .sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());
  }, [attendanceRange, match.teamId, trainingSessions]);
  const comparisonEvents = useMemo<MatchTrainingEvent[]>(() => {
    if (!attendanceRange) return [];
    const actual: MatchTrainingEvent[] = comparisonSessions.map(session => ({
      id: `session-${session.id}`, date: session.scheduledAt, sessionId: session.id,
    }));
    const actualByDay = new Map<string, MatchTrainingEvent[]>();
    for (const event of actual) {
      const day = localDateKey(new Date(event.date));
      actualByDay.set(day, [...(actualByDay.get(day) ?? []), event]);
    }
    const planned = new Map<string, MatchTrainingEvent>();
    for (let day = new Date(attendanceRange.start); day < attendanceRange.end; day = addLocalDays(day, 1)) {
      const dayKey = localDateKey(day);
      const slots = (teamTrainingSchedule ?? []).filter(slot =>
        italianTrainingDayNumber(slot.day) === day.getDay() && trainingSlotOnDate(slot, dayKey));
      const recorded = actualByDay.get(dayKey) ?? [];
      if (slots.length === 1 && recorded.length === 1) continue;
      for (const slot of slots) {
        const time = normalizeTime24(slot.startTime ?? "");
        if (recorded.length && (!time || recorded.some(event => format(new Date(event.date), "HH:mm") === time))) continue;
        const id = `planned-${dayKey}-${time ?? ""}`;
        planned.set(id, { id, date: `${dayKey}T${time ?? "00:00"}:00`, showTime: Boolean(time) });
      }
    }
    return [...actual, ...planned.values()].sort((first, second) => Date.parse(first.date) - Date.parse(second.date));
  }, [attendanceRange, comparisonSessions, teamTrainingSchedule]);
  const comparisonSessionIds = useMemo(
    () => comparisonSessions.map((session) => session.id).join(","),
    [comparisonSessions],
  );
  const { data: comparisonAttendance = EMPTY_ATTENDANCE_BY_SESSION, isLoading: attendanceLoading, error: attendanceError, refetch: refetchAttendance } = useQuery<Record<number, AttendanceLite[]>>({
    queryKey: ["/api/attendance", "match-week", comparisonSessionIds],
    queryFn: async () => {
      const entries = await Promise.all(
        comparisonSessions.map(async (session) => {
          const records = await apiFetch(`/api/attendance?sessionId=${session.id}`);
          return [session.id, records] as const;
        }),
      );
      return Object.fromEntries(entries);
    },
    enabled: canViewMatchPlan && planOpen && attendanceOpen && comparisonSessions.length > 0,
  });
  const comparisonAttendanceByPlayer = useMemo(() => {
    const map = new Map<string, string>();
    for (const [sessionId, records] of Object.entries(comparisonAttendance)) {
      for (const record of records) {
        map.set(`${record.playerId}:${sessionId}`, record.status);
      }
    }
    return map;
  }, [comparisonAttendance]);

  function attendanceComparisonPlayers() {
    const calledIds = new Set(callups.map(callup => callup.playerId));
    const now = Date.now();
    return sortedTeamPlayers.map(player => {
      const cells = comparisonEvents.map(event => {
        const status = event.sessionId ? comparisonAttendanceByPlayer.get(`${player.id}:${event.sessionId}`) : undefined;
        const state: MatchAttendanceState = status === "present" || status === "absent" || status === "requested" || status === "injured" || status === "unavailable" ? status
          : Date.parse(event.date) > now ? "upcoming" : "unknown";
        return { state, availability: null };
      });
      return {
        id: player.id, firstName: player.firstName, lastName: player.lastName,
        called: calledIds.has(player.id), cells,
        note: [player.position, playerUnavailableLabel(player).replace(/^\s*-\s*/, ""),
          parentUnavailableCallupsByPlayer.has(player.id) ? "Genitore · non disponibile per la gara" : ""].filter(Boolean).join(" · "),
        present: cells.filter(cell => cell.state === "present").length,
        absent: cells.filter(cell => cell.state === "absent").length,
      };
    });
  }

  const homeLabel = isHome ? clubLabel : match.opponent;
  const savedReport = matchReportSchema.safeParse(match.matchPlan?.postMatchReport);
  const approvedReport = matchReportSchema.safeParse(match.matchPlan?.postMatchConfirmation?.report);
  const reportCallups = new Map(callups.map(callup => [callup.playerId, callup]));
  const reportPlayers: ReportPlayer[] = [...new Set([
    ...reportCallups.keys(), ...matchReportPlayerIds(savedReport.data), ...matchReportPlayerIds(approvedReport.data),
  ])].map(id => {
    const player = sortedTeamPlayers.find(player => player.id === id);
    return { id, name: player ? [player.lastName, player.firstName].join(" ") : reportCallups.get(id)?.playerName || "Giocatore #" + id };
  });
  const savedReportPlan = match.matchPlan?.periods?.length ? match.matchPlan
    : ensurePlanPeriods(match.matchPlan, defaultPeriodsForTeam(matchSection, teamName, teamCategory));
  const reportPeriods = savedReportPlan.periods;
  const reportNeedsReview=savedReportPlan.postMatchReportNeedsReview||(!savedReportPlan.postMatchReportSolutionId&&savedReport.success&&(
    savedReport.data.periods.length!==reportPeriods.length||savedReport.data.periods.some((p,i)=>p.minutes!==periodMinutes(reportPeriods[i]?.minutes))));
  function solutionsKey(plan:MatchPlanData,editing:MatchSolutionId){
    const slots:Record<string,import('@/lib/match-solutions').MatchSolution<MatchPlanPeriodRuntime>>=matchSection==='scuola_calcio'?{...plan.lineupSolutions,[editing]:solutionSnapshot(plan)}:{current:solutionSnapshot(plan)};
    return JSON.stringify([plan.activeSolutionId??null,Object.entries(slots).sort(([a],[b])=>a.localeCompare(b)).map(([id,snapshot])=>[id,solutionPlanKey(snapshot,p=>startersLimitForPeriod(p,matchFormat))])]);
  }
  const planUnsaved=!!savedSolutionsKey.current&&solutionsKey(planDraft,editingSolution)!==savedSolutionsKey.current;
  function canOpenSavedReport(){
    if(tournamentDayMode)return true;
    if(matchSection!=='scuola_calcio'||!canManageMatchPlan||!planUnsaved)return true;
    toast({title:'Salva le modifiche prima di proseguire',description:'Il resoconto usa la soluzione attiva salvata. Torna a Schieramenti e premi Salva piano partita.',variant:'destructive'});
    return false;
  }
  const reportPlayerLimits = reportPeriods.map(period => startersLimitForPeriod(period, matchFormat));
  function prefillReport() {
    return seedMatchReport(reportPeriods, new Set(reportPlayers.map(player => player.id)), period => startersLimitForPeriod(period, matchFormat));
  }
  const awayLabel = isHome ? match.opponent : clubLabel;
  const postView = splitPostNotesAndAttachments(match.postMatchNotes);
  const hasPostNotes = postView.note.length > 0 || postView.attachments.length > 0 || savedReport.success;

  const preparation = matchPreparation(matchSection==="scuola_calcio"?activeMatchSolution<MatchPlanPeriodRuntime,MatchPlanData>(planDraft,editingSolution):planDraft, playerLimitForFormat(matchFormat), selectionReady ? selectedPlayerIds : undefined);
  const statusColor = isPostponedOriginalView ? "opacity-60" : "";

  const [resetLineupsMode, setResetLineupsMode] = useState<"clear" | "bench" | null>(null);
  function chooseMatchKeeper(key:string,id:number|null){
    setPlanDraft(previous=>designateMatchKeeper<MatchPlanPeriodRuntime,MatchPlanData>(previous,key,id,selectedPlayerIds,p=>startersLimitForPeriod(p,matchFormat),id=>!!convokedById.get(id)&&isGoalkeeperPlayer(convokedById.get(id)!)));
  }

  function selectComparisonCell(id: number, key: string, reserve: boolean) {
    const unit = rotationUnits(planDraft.periods).find(u => u.period.key === key);
    if (!unit) return;
    try {
      const periods=editManualLineupCell(planDraft.periods,selectedPlayerIds,p=>startersLimitForPeriod(p,matchFormat),key,id,reserve);
      setPlanDraft(previous=>({...previous,periods}));
    } catch (error) { toast({ title: (error as Error).message, variant: "destructive" }); }
  }

  function startPostNoteEditor() {
    if(!canOpenSavedReport())return;
    setPendingReportLineup(false);
    const parsed = splitPostNotesAndAttachments(match.postMatchNotes);
    const parsedResult = splitMatchResult(match.result);
    setPostNoteValue(parsed.note);
    setPostAttachments(parsed.attachments);
    setPostOwnGoalsValue(match.homeAway === "home" ? parsedResult.home : parsedResult.away);
    setPostOpponentGoalsValue(match.homeAway === "home" ? parsedResult.away : parsedResult.home);
    let draft = savedReport.success ? savedReport.data : null;
    const playedAt = match.isPostponed ? (!match.rescheduleTbd && match.rescheduleDate ? new Date(match.rescheduleDate) : null) : matchDate;
    if (!draft && canManageMatchPlan && playedAt && playedAt < new Date() && reportPlayers.length) {
      try {
        const seeded = prefillReport();
        if (seeded.periods.every(period => period.starters.length > 0)) draft = seeded;
      } catch {
        // Incomplete lineups can still be entered manually in the report.
      }
    }
    setPostReportDraft(draft);
    setPostMenuOpen(true);
  }

  async function addPostAttachmentsFromFileList(list: File[]) {
    if (!list.length || postFilesLoading) return;
    const total = postAttachments.reduce((sum, item) => sum + (item.fileSize ?? 0), 0);
    if (total + list.reduce((sum, file) => sum + file.size, 0) > POST_FILE_LIMIT) {
      toast({ title: "Allegati troppo grandi", description: "Massimo 6 MB complessivi per resoconto.", variant: "destructive" });
      return;
    }
    setPostFilesLoading(true);
    try {
      const files: DocumentFileData[] = await Promise.all(list.map(file => readDocumentFile(file, POST_FILE_LIMIT)));
      setPostAttachments(current => [...current, ...files]);
    } catch (error) {
      toast({ title: "Impossibile aggiungere gli allegati", description: (error as Error).message, variant: "destructive" });
    } finally {
      setPostFilesLoading(false);
    }
  }

  function savePostNotes() {
    if(!canOpenSavedReport())return;
    const periodScore = postReportDraft ? matchReportScore(postReportDraft) : null;
    if (canManageMatchPlan && postReportDraft) {
      const parsedReport = matchReportSchema.safeParse(postReportDraft);
      const error = !parsedReport.success ? "Completa giocatori, tempi e minuti degli eventi."
        : analyseMatchReport(parsedReport.data, reportPlayers.map(player => player.id), reportPlayerLimits).errors[0] ?? matchReportScoreError(parsedReport.data);
      if (error) {
        toast({ title: "Resoconto da correggere", description: error, variant: "destructive" });
        return;
      }
      if (!periodScore && postOwnGoalsValue.trim() && postReportDraft.goals.length > Number(postOwnGoalsValue)) {
        toast({ title: "Marcatori non coerenti", description: "I gol registrati superano il risultato della tua squadra.", variant: "destructive" });
        return;
      }
    }
    const own = periodScore ? String(periodScore.goalsFor) : postOwnGoalsValue;
    const opponent = periodScore ? String(periodScore.goalsAgainst) : postOpponentGoalsValue;
    const result = match.homeAway === "home"
      ? composeMatchResult(own, opponent)
      : composeMatchResult(opponent, own);
    if ((postOwnGoalsValue.trim() || postOpponentGoalsValue.trim()) && !result) {
      toast({
        title: "Risultato incompleto",
        description: "Inserisci entrambi i valori numerici.",
        variant: "destructive",
      });
      return;
    }
    patch.mutate({
      postMatchNotes: composePostNotes(postNoteValue, postAttachments),
      result,
      ...(canManageMatchPlan ? { matchPlan: { ...savedReportPlan, disciplineCards: planDraft.disciplineCards, ...(postReportDraft ? { postMatchReport: postReportDraft,postMatchReportNeedsReview:false,postMatchReportSolutionId:savedReportPlan.activeSolutionId } : {}) } } : {}),
    }, { onSuccess: () => setPostMenuOpen(false) });
  }

  function savePreNotes() {
    patch.mutate({ preMatchNotes: preNoteValue });
    setEditingPreNotes(false);
  }

  function saveSchedule() {
    if(!scheduleOpponent.trim()){toast({title:'Indica l’avversario',variant:'destructive'});return;}
    if (newDateDay && !normalizeTime24(newDateTime)) {
      toast({
        title: "Formato orario non valido",
        description: "Usa il formato 24h HH:mm (es. 10:00).",
        variant: "destructive",
      });
      return;
    }
    if (isPostponed && !rescheduleTbd && rescheduleDateDay && !normalizeTime24(rescheduleDateTime)) {
      toast({
        title: "Formato orario recupero non valido",
        description: "Usa il formato 24h HH:mm (es. 10:00).",
        variant: "destructive",
      });
      return;
    }
    const scheduleIso = newDateDay ? combineDateAndTimeToIso(newDateDay, newDateTime) : null;
    if (newDateDay && !scheduleIso) {
      toast({
        title: "Data/orario non validi",
        description: "Controlla data e orario della partita.",
        variant: "destructive",
      });
      return;
    }
    const rescheduleIso =
      isPostponed && !rescheduleTbd && rescheduleDateDay
        ? combineDateAndTimeToIso(rescheduleDateDay, rescheduleDateTime)
        : null;
    if (isPostponed && !rescheduleTbd && rescheduleDateDay && !rescheduleIso) {
      toast({
        title: "Data/orario recupero non validi",
        description: "Controlla data e orario recupero.",
        variant: "destructive",
      });
      return;
    }
    patch.mutate({
      date: scheduleIso ?? undefined,
      ...(scheduleOpponent.trim()!==match.opponent?{opponent:scheduleOpponent.trim()}:{}),
      ...(scheduleCompetition.trim()!==(match.competition??'')?{competition:scheduleCompetition.trim()||null}:{}),
      ...(scheduleHomeAway!==match.homeAway?{homeAway:scheduleHomeAway}:{}),
      location: scheduleLocation.trim() || null,
      isPostponed,
      rescheduleTbd: isPostponed ? rescheduleTbd : false,
      rescheduleDate: isPostponed && !rescheduleTbd ? (rescheduleIso ?? null) : null,
    });
    setEditingSchedule(false);
  }

  const convokedPlayers = selectableTeamPlayers.filter((p) => selectedPlayerIds.has(p.id));
  const convokedById = useMemo(() => new Map(convokedPlayers.map((p) => [p.id, p])), [convokedPlayers]);
  const tacticalPreset = planDraft.periods[0]?.module || moduleOptions[0];
  const matchKindLabel =
    matchPhase(match) === "amichevoli"
      ? "Amichevole"
      : (match.competition ?? "").trim() || "Partita";
  const boardTitleForMatch = `${matchKindLabel} ${homeLabel} vs ${awayLabel} schieramenti e tattiche`;
  const workspaceReturnParams = new URLSearchParams(window.location.search);
  workspaceReturnParams.set("matchView", "schieramenti");
  if(matchSection==="scuola_calcio")workspaceReturnParams.set("solutionId",editingSolution);
  const returnToMatchUrl = workspace
    ? `${window.location.pathname}?${workspaceReturnParams}`
    : window.location.pathname.endsWith("/campionati")
    ? `${window.location.pathname}${window.location.search}`
    : `/calendari/${match.teamId ?? ""}?openMatchId=${match.id}&phase=${matchPhase(match)}${matchSection==="scuola_calcio"?`&solutionId=${editingSolution}`:""}`;
  const tacticalBaseUrl = `/tactical-board?teamId=${match.teamId ?? ""}&matchId=${match.id}&source=match-plan&phase=${matchPhase(match)}&preset=${encodeURIComponent(tacticalPreset)}&convocati=${encodeURIComponent(Array.from(selectedPlayerIds).join(","))}&matchTitle=${encodeURIComponent(boardTitleForMatch)}&returnTo=${encodeURIComponent(returnToMatchUrl)}${matchSection==="scuola_calcio"?`&solutionId=${editingSolution}`:""}`;
  const savedFirstPeriodBoardId = planDraft.periods[0]?.boardConfirmed ? planDraft.periods[0]?.boardId : null;
  const tacticalUrl = `${tacticalBaseUrl}&periodKey=t1${savedFirstPeriodBoardId ? `&boardId=${savedFirstPeriodBoardId}` : ""}`;
  const canOpenBoard =
    selectedPlayerIds.size > 0 &&
    !!tacticalPreset &&
    !!planDraft.convocationAt &&
    !!planDraft.convocationPlace;

  function openLineupDialog(periodIndex: number, mode: "view" | "edit") {
    const period = planDraft.periods[periodIndex];
    if (!period) return;
    const selected = new Set(selectedPlayerIds);
    const existing = (period.lineupPlayerIds ?? []).filter((id) => selected.has(id));
    const periodFormat = period.format ?? matchFormat;
    const periodModule = period.module ?? "";
    const recentModule = readRecentLineupModule(match.teamId, periodFormat);
    const periodLimit = startersLimitForPeriod(period, matchFormat);
    const initialLineup = existing.length > 0 || period.lineupStarterCount != null
      ? normalizePeriodLineup(period, convokedById, periodLimit, selected).lineupPlayerIds
      : buildAutomaticLineup(convokedPlayers, periodLimit);
    setLineupDialog({
      periodIndex,
      mode,
      module: periodModule || recentModule || moduleOptionsForFormat(periodFormat)[0] || "",
      lineupPlayerIds: initialLineup,
      lineupStarterCount: period.lineupStarterCount,
      lineupGoalkeeperId: period.lineupGoalkeeperId,
      positions: { ...(period.lineupPositions ?? {}) },
      drawings: [...(period.lineupDrawings ?? [])],
      tool: "select",
      color: "#facc15",
      lineWidth: 3,
      lineStyle: "solid",
      arrowHeads: "end",
      geometry: "freehand",
      optionsOpen: false,
      selectedPlayerId: null,
      selectedDrawingId: null,
      activeDrawing: null,
      drawingDrag: null,
    });
  }

  function saveLineupDialog() {
    if (!lineupDialog) return;
    const lineupPeriod = planDraft.periods[lineupDialog.periodIndex];
    writeRecentLineupModule(match.teamId, lineupPeriod?.format ?? matchFormat, lineupDialog.module);
    setPlanDraft((prev) => {
      const periods = prev.periods.map((period, idx) =>
        idx === lineupDialog.periodIndex
          ? (() => {
              const limit = startersLimitForPeriod({ ...period, module: lineupDialog.module }, matchFormat);
              const normalized = normalizePeriodLineup(lineupDialog, convokedById, limit, selectedPlayerIds);
              const { lineupPlayerIds } = normalized;
              return {
              ...period,
              lineupManual:true, rotationAuto:false, rotationLocks: undefined,
              module: lineupDialog.module,
              ...normalized,
              lineupPlayerIds,
              lineupPositions: lineupDialog.positions,
              lineupGoalkeeperId: lineupDialog.lineupGoalkeeperId,
              lineupDrawings: lineupDialog.drawings,
              lineupDetectedModule: detectLineupModuleLabel(
                lineupPlayerIds,
                lineupDialog.positions,
                lineupDialog.module,
                period.format ?? matchFormat,
                limit,
                convokedById,lineupDialog.lineupGoalkeeperId,
              ),
              boardConfirmed: false,
              };
            })()
          : period,
      );
      return { ...prev, periods };
    });
    setLineupDialog(null);
  }

  function updateInlinePeriod(periodIndex: number, changes: Partial<MatchPlanPeriodRuntime>, alternativeId?: string) {
    setPlanDraft(previous => {
      const periods = previous.periods.map((period, index) => {
        if (index !== periodIndex) return period;
        if (alternativeId) return { ...period, lineupAlternatives: (period.lineupAlternatives ?? []).map(alternative => alternative.id === alternativeId ? { ...alternative, ...changes } : alternative) };
        return { ...period, ...changes, lineupManual:true, rotationAuto:false, rotationLocks: undefined, lineupDetectedModule: null, boardConfirmed: false };
      });
      return { ...previous, periods };
    });
  }


  function updatePeriodTiming(periodIndex: number, changes: Partial<MatchPlanPeriodRuntime>) {
    setPlanDraft(previous => {
      const periods = previous.periods.map((period, index) => {
        if (index !== periodIndex) return period;
        let updated = { ...period, ...changes };
        matchPeriodParts(updated, !!previous.fourthTime).forEach((minutes, part) => {
          if (part === 0 || (part === 1 ? updated.secondPart : updated.additionalParts?.[part - 2])) return;
          const segment = matchRotationPart(updated, part, minutes);
          updated = updateMatchRotationPart(updated, part, {
            ...segment,
            lineupGoalkeeperId: updated.lineupGoalkeeperId,
            ...(autoReserveRuleEnabled && !updated.lineupManual
              ? { rotationAuto: true }
              : {
                  lineupManual: true,
                  lineupPlayerIds: updated.lineupPlayerIds,
                  lineupStarterCount: updated.lineupStarterCount,
                  lineupPositions: updated.lineupPositions,
                }),
          });
        });
        return updated;
      });
      return { ...previous, periods: autoReserveRuleEnabled
        ? applyScuolaCalcioPeriodRotation(periods, selectedPlayerIds, matchFormat, convokedById)
        : periods };
    });
  }

  function changeFractionCount(index: number, delta: number) {
    const period = planDraft.periods[index];
    const parts = matchPeriodParts(period, !!planDraft.fourthTime);
    const count = parts.length + delta;
    if (count < 1 || count > matchPeriodPartLimit(periodMinutes(period.minutes))) return;
    const removed = count < parts.length ? matchRotationPart(period, count, parts[count]) : undefined;
    if (removed && (removed.lineupPlayerIds?.length || removed.boardId || removed.rotationLocks) &&
        !window.confirm("Ridurre le frazioni? Lo schieramento della parte rimossa resta salvato e riappare se aumenti di nuovo il numero.")) return;
    updatePeriodTiming(index, { fractionCount: count });
  }

  function updatePeriodPart(periodIndex: number, part: number, changes: Partial<MatchPlanPeriodRuntime>) {
    setPlanDraft(previous => {
      const periods = previous.periods.map((period, index) => index !== periodIndex ? period
        : updateMatchRotationPart(period, part, {
            ...matchRotationPart(period, part, matchPeriodParts(period, !!previous.fourthTime)[part]),
            ...changes, lineupManual:true, rotationAuto: false, rotationLocks: undefined, boardConfirmed: false,
          }));
      return { ...previous, periods };
    });
  }

  function addLineupAlternatives(periodIndex: number, minimum = false) {
    const stamp = Date.now();
    setPlanDraft(previous => ({ ...previous, periods: previous.periods.map((period, index) => {
      if (index !== periodIndex) return period;
      const alternatives = [...(period.lineupAlternatives ?? [])];
      const target = minimum ? Math.max(2, alternatives.length) : alternatives.length + 1;
      while (alternatives.length < target) alternatives.push(copyLineupAlternative(period, `${period.key}-${stamp}-${alternatives.length + 1}`, `Alternativa ${alternatives.length + 1}`));
      return { ...period, lineupAlternatives: alternatives };
    }) }));
  }

  function useLineupAlternative(periodIndex: number, alternativeId: string) {
    setPlanDraft(previous => {
      const periods = previous.periods.map((period, index) => {
        if (index !== periodIndex) return period;
        const alternative = period.lineupAlternatives?.find(item => item.id === alternativeId);
        return alternative ? {...applyLineupAlternative(period, alternative),rotationAuto:false,rotationLocks:undefined} : period;
      });
      return { ...previous, periods: autoReserveRuleEnabled ? applyScuolaCalcioPeriodRotation(periods, selectedPlayerIds, matchFormat, convokedById) : periods };
    });
  }

  function setPeriodPlayerReserveStatus(playerId: number, reserve: boolean, periodIndex: number) {
    setPlanDraft((prev) => {
      const first = prev.periods[periodIndex];
      if (!first) return prev;
      const selected = new Set(selectedPlayerIds);
      const limit = startersLimitForPeriod(first, matchFormat);
      const { lineupPlayerIds, lineupStarterCount } = changeMatchLineupStatus(
        { ...first, lineupPlayerIds: first.lineupPlayerIds ?? selectedPlayersOrdered }, limit, playerId, reserve, selected,
      );
      const nextPeriods = prev.periods.map((period, index) =>
        index === periodIndex ? { ...period, lineupPlayerIds, lineupStarterCount, rotationAuto:false, rotationLocks: undefined, boardConfirmed: false } : period,
      );
      const adjusted =
        autoReserveRuleEnabled
          ? applyScuolaCalcioPeriodRotation(nextPeriods, selectedPlayerIds, matchFormat, convokedById)
          : nextPeriods;
      return { ...prev, periods: adjusted };
    });
  }

  useEffect(() => {
    if (!canViewMatchPlan || !callupsLoaded || matchRosterLoading) return;
    const allowedIds = new Set(selectableTeamPlayers.map((p) => p.id));
    const next = new Set<number>();
    for (const c of callups) {
      if (String(c.status ?? "").toLowerCase() === "unavailable") continue;
      if (allowedIds.has(c.playerId)) next.add(c.playerId);
    }
    setSelectedPlayerIds((prev) => {
      if (prev.size !== next.size) return next;
      for (const id of prev) if (!next.has(id)) return next;
      return prev;
    });
    setSelectionSource({ callups, players: selectableTeamPlayers });
  }, [callups, callupsLoaded, canViewMatchPlan, matchRosterLoading, selectableTeamPlayers]);

  useEffect(() => {
    const next = normalizePlanPeriodsForSection(
      ensurePlanPeriods(match.matchPlan ?? null, defaultPeriodsForTeam(matchSection, teamName, teamCategory)),
      matchSection,
    );
    const hasFourth = next.periods.some((p) => p.key === "t4");
    if (next.fourthTime && !hasFourth) {
      next.periods = [
        ...next.periods,
        {
          key: "t4",
          label: "4° tempo",
          minutes: next.periods[2]?.minutes || next.periods[0]?.minutes || "15",
          module: next.periods[2]?.module || next.periods[0]?.module || "",
          lineupPlayerIds: [],
        },
      ];
    }
    if (!next.fourthTime && hasFourth) {
      next.periods = next.periods.filter((p) => p.key !== "t4");
    }
    if(matchSection==="scuola_calcio"&&!next.tournamentDaySinglePeriod){
      const initialized=hydrateMatchSolutions<MatchPlanPeriodRuntime,MatchPlanData>(next);
      savedSolutionsKey.current=solutionsKey(initialized,initialized.activeSolutionId!);
      const requested=new URLSearchParams(window.location.search).get("solutionId");
      const target=editingSolutionRef.current??matchSolutionOptions.find(o=>o.id===requested)?.id??initialized.activeSolutionId!;
      editingSolutionRef.current=target;
      setPlanDraft(editMatchSolution<MatchPlanPeriodRuntime,MatchPlanData>(initialized,initialized.activeSolutionId!,target));
    }else{editingSolutionRef.current=null;savedSolutionsKey.current=solutionsKey(next,editingSolution);setPlanDraft(next);}
    setConvocationDateInput(toDateInputValue(next.convocationAt));
    setConvocationTimeInput(toTimeInputValue(next.convocationAt));
    setDisciplineDraft({ playerId: 0, cardType: "giallo", reason: "fallo_di_gioco", notes: "", suspensionGames: null });
  }, [match.matchPlan, matchSection, teamName, teamCategory]);

  useEffect(() => {
    // A pending roster/callup response is not an empty user selection. Wait for
    // the selection derived from these exact inputs before touching saved order.
    if (!selectionReady) return;
    setPlanDraft((prev) => {
      const nextPeriods: MatchPlanPeriodRuntime[] = prev.periods.map((period, idx) => {
        const groups = splitMatchLineup(period, startersLimitForPeriod(period, matchFormat), selectedPlayerIds);
        let lineup = groups.lineupPlayerIds;
        // 1st period: keep manual order, but ensure all convocated players are present.
        if (idx === 0 && !period.lineupManual && selectedPlayersOrdered.length > 0) {
          if (lineup.length === 0) {
            lineup = [...selectedPlayersOrdered];
          } else {
            const existing = new Set(lineup);
            const missing = selectedPlayersOrdered.filter((id) => !existing.has(id));
            if (missing.length > 0) lineup = [...lineup, ...missing];
          }
        }
        const prevLineup = period.lineupPlayerIds ?? [];
        const lineupChanged =
          prevLineup.length !== lineup.length || prevLineup.some((id, ix) => id !== lineup[ix]);
        const count = period.lineupStarterCount == null ? undefined : groups.lineupStarterCount;
        return { ...period, lineupPlayerIds: lineup, lineupStarterCount: count, ...(lineupChanged ? { boardConfirmed: false } : {}) };
      });

      // Refresh automatic units across the whole game; preserve manual choices.
      if (autoReserveRuleEnabled && nextPeriods.length >= 2) {
        const adjusted = applyScuolaCalcioPeriodRotation(nextPeriods, selectedPlayerIds, matchFormat, convokedById);
        nextPeriods.splice(0, nextPeriods.length, ...adjusted);
      }

      const changed=JSON.stringify(nextPeriods)!==JSON.stringify(prev.periods);
      return changed ? { ...prev, periods: nextPeriods } : prev;
    });
  }, [selectionReady, selectedPlayersOrdered, selectedPlayerIds, autoReserveRuleEnabled, matchFormat]);

  async function saveMatchMeeting() {
    if (!canManageMatchPlan || savingMeeting) return;
    const convocationAt = combineDateAndTimeToIso(convocationDateInput, convocationTimeInput);
    if (!convocationAt) {
      const title = !/^\d{4}-\d{2}-\d{2}$/.test(convocationDateInput)
        ? "Controlla la data del ritrovo: l’anno deve avere quattro cifre."
        : "Controlla data e orario del ritrovo.";
      toast({ title, variant: "destructive" });
      return;
    }
    if (!planDraft.convocationPlace?.trim()) {
      toast({ title: "Indica il luogo del ritrovo.", variant: "destructive" });
      return;
    }
    setSavingMeeting(true);
    try {
      await apiFetch(`/api/matches/${match.id}/meeting`, {
        method: "PATCH",
        body: JSON.stringify({ convocationAt, convocationPlace: planDraft.convocationPlace }),
      });
      void qc.invalidateQueries({ queryKey: ["/api/matches"] });
      toast({ title: "Ritrovo salvato" });
    } catch (error) {
      toast({ title: error instanceof Error ? error.message : "Impossibile salvare il ritrovo.", variant: "destructive" });
    } finally {
      setSavingMeeting(false);
    }
  }

  async function saveMatchPlanAndCallups() {
    if (!canManageMatchPlan) return false;
    try {
      const selected = new Set(selectedPlayerIds);
      const selectedKeys = new Set(Array.from(selected).map(String));
      const savedKeeper = (id: number | null | undefined) => id != null && !selected.has(id) ? null : id;
      const operativePlan=matchSection==="scuola_calcio"?activeMatchSolution<MatchPlanPeriodRuntime,MatchPlanData>(planDraft,editingSolution):planDraft;
      const reportSourceChanged=matchSection==='scuola_calcio'&&savedReport.success&&(
        solutionPlanKey(savedReportPlan,p=>startersLimitForPeriod(p,matchFormat))!==solutionPlanKey(operativePlan,p=>startersLimitForPeriod(p,matchFormat))||(savedReportPlan.activeSolutionId??(savedReportPlan.fourthTime?'four':'three'))!==operativePlan.activeSolutionId);
      if(reportSourceChanged&&!window.confirm('La soluzione attiva è diversa da quella del resoconto già registrato. Salvare la nuova preparazione mantenendo gli effettivi? Il resoconto sarà segnalato da verificare; nessun riallineamento delle formazioni sarà automatico.'))return false;
      const reportForNewPeriodCount = savedReport.success && savedReport.data.periods.length !== operativePlan.periods.length
        ? toggleFourthPeriod({ ...operativePlan, postMatchReport: savedReport.data }, !!operativePlan.fourthTime).postMatchReport
        : undefined;
      const normalizedPlan: MatchPlanData = {
        ...operativePlan,
        postMatchReport: reportForNewPeriodCount,
        postMatchReportNeedsReview:savedReportPlan.postMatchReportNeedsReview||reportSourceChanged,
        postMatchReportSolutionId:savedReportPlan.postMatchReportSolutionId??(savedReport.success?(savedReportPlan.activeSolutionId??(savedReportPlan.periods.some(p=>p.key==='t4')?'four':'three')):undefined),
        matchGoalkeeperId: savedKeeper(operativePlan.matchGoalkeeperId),
        ...(operativePlan.fourthPeriodDraft ? { fourthPeriodDraft: { ...operativePlan.fourthPeriodDraft, lineupGoalkeeperId: savedKeeper(operativePlan.fourthPeriodDraft.lineupGoalkeeperId) } } : {}),
        periods: operativePlan.periods.map((p) => {
          const normalized = normalizePeriodLineup(p, convokedById, startersLimitForPeriod(p, matchFormat), selected);
          const { lineupPlayerIds } = normalized;
          const lineupPositions = Object.fromEntries(
            Object.entries(p.lineupPositions ?? {}).filter(([id]) => selectedKeys.has(id)),
          );
          return {
            ...p,
            ...normalized,
            lineupGoalkeeperId: savedKeeper(p.lineupGoalkeeperId),
            lineupPlayerIds,
            lineupPositions,
            lineupAlternatives: (p.lineupAlternatives ?? []).map(alternative => ({
              ...copyLineupAlternative(alternative, alternative.id, alternative.title),
              ...normalizePeriodLineup(alternative, convokedById, startersLimitForPeriod({ ...p, ...alternative }, matchFormat), selected),
              lineupGoalkeeperId: savedKeeper(alternative.lineupGoalkeeperId),
              lineupPositions: Object.fromEntries(Object.entries(alternative.lineupPositions ?? {}).filter(([id]) => selectedKeys.has(id))),
            })),
            ...(p.secondPart?{secondPart:{...p.secondPart,...normalizePeriodLineup(p.secondPart,convokedById,startersLimitForPeriod({...p,...p.secondPart},matchFormat),selected),lineupGoalkeeperId:savedKeeper(p.secondPart.lineupGoalkeeperId),lineupPositions:Object.fromEntries(Object.entries(p.secondPart.lineupPositions??{}).filter(([id])=>selectedKeys.has(id)))}}:{}),
            ...(p.additionalParts ? { additionalParts: p.additionalParts.map(part => ({
              ...part,
              ...normalizePeriodLineup(part, convokedById, startersLimitForPeriod({ ...p, ...part }, matchFormat), selected),
              lineupGoalkeeperId: savedKeeper(part.lineupGoalkeeperId),
              lineupPositions: Object.fromEntries(Object.entries(part.lineupPositions ?? {}).filter(([id]) => selectedKeys.has(id))),
            })) } : {}),
            lineupDetectedModule: detectLineupModuleLabel(
              lineupPlayerIds,
              lineupPositions,
              p.module,
              p.format ?? matchFormat,
              splitMatchLineup(normalized, startersLimitForPeriod(p, matchFormat)).starters.length,
              convokedById,p.lineupGoalkeeperId,
            ),
          };
        }),
      };
      if(normalizedPlan.lineupSolutions){
        const cleanPeriod=(p:MatchPlanPeriodRuntime):MatchPlanPeriodRuntime=>({...p,
          ...normalizePeriodLineup(p,convokedById,startersLimitForPeriod(p,matchFormat),selected),
          lineupGoalkeeperId:savedKeeper(p.lineupGoalkeeperId),
          lineupPositions:Object.fromEntries(Object.entries(p.lineupPositions??{}).filter(([id])=>selectedKeys.has(id))),
          lineupAlternatives:(p.lineupAlternatives??[]).map(a=>({...a,...normalizePeriodLineup(a,convokedById,startersLimitForPeriod({...p,...a},matchFormat),selected),lineupGoalkeeperId:savedKeeper(a.lineupGoalkeeperId),lineupPositions:Object.fromEntries(Object.entries(a.lineupPositions??{}).filter(([id])=>selectedKeys.has(id)))})),
          ...(p.secondPart?{secondPart:cleanPeriod({...p.secondPart,format:p.secondPart.format??p.format})}:{}),
          ...(p.additionalParts?{additionalParts:p.additionalParts.map(part=>cleanPeriod({...part,format:part.format??p.format}))}:{}),
        });
        normalizedPlan.lineupSolutions=Object.fromEntries(Object.entries(normalizedPlan.lineupSolutions).map(([id,snapshot])=>[id,{...snapshot,matchGoalkeeperId:savedKeeper(snapshot.matchGoalkeeperId),periods:snapshot.periods.map(cleanPeriod),...(snapshot.fourthPeriodDraft?{fourthPeriodDraft:cleanPeriod(snapshot.fourthPeriodDraft)}:{})}]));
        normalizedPlan.lineupSolutions[normalizedPlan.activeSolutionId!]=solutionSnapshot(normalizedPlan);
      }
      await apiFetch(`/api/matches/${match.id}/plan`, {
        method: "PUT",
        body: JSON.stringify({
          playerIds: Array.from(selectedPlayerIds),
          matchPlan: normalizedPlan,
        }),
      });
      savedSolutionsKey.current=solutionsKey(normalizedPlan,normalizedPlan.activeSolutionId??editingSolution);
      qc.invalidateQueries({ queryKey: ["/api/matches"] });
      qc.invalidateQueries({ queryKey: ["/api/matches", match.id, "callups"] });
      toast({ title: matchSection==="scuola_calcio"?"Soluzioni e schieramenti salvati":"Rosa e schieramenti salvati",description:matchSection==="scuola_calcio"?`Per la partita: ${matchSolutionOptions.find(o=>o.id===operativePlan.activeSolutionId)?.label}`:undefined });
      setPlanOpen(true);
      return true;
    } catch (err: any) {
      if (isNoopMatchUpdateError(err)) {
        qc.invalidateQueries({ queryKey: ["/api/matches"] });
        qc.invalidateQueries({ queryKey: ["/api/matches", match.id, "callups"] });
        toast({ title: "Rosa e schieramenti salvati" });
        setPlanOpen(true);
        return true;
      }
      toast({ title: err?.message ?? "Errore salvataggio piano partita", variant: "destructive" });
      return false;
    }
  }

  function addDisciplineCard() {
    if (!disciplineDraft.playerId) return;
    setPlanDraft((prev) => ({
      ...prev,
      disciplineCards: [
        ...(prev.disciplineCards ?? []),
        {
          ...disciplineDraft,
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          notes: disciplineDraft.notes?.trim() || undefined,
          suspensionGames:
            disciplineDraft.cardType === "rosso" || disciplineDraft.cardType === "doppio_giallo"
              ? Math.max(1, Number(disciplineDraft.suspensionGames) || 1)
              : null,
        },
      ],
    }));
    setDisciplineDraft({ playerId: 0, cardType: "giallo", reason: "fallo_di_gioco", notes: "", suspensionGames: null });
  }

  function removeDisciplineCard(id: string) {
    setPlanDraft((prev) => ({
      ...prev,
      disciplineCards: (prev.disciplineCards ?? []).filter((card) => card.id !== id),
    }));
  }

  const [callupReviewOpen, setCallupReviewOpen] = useState(false);
  const [publishingCallups, setPublishingCallups] = useState(false);
  async function publishCallupsToParents() {
    if (publishingCallups) return;
    setPublishingCallups(true);
    try {
      const payload = {
        convocationAt: planDraft.convocationAt ?? null,
        convocationPlace: planDraft.convocationPlace ?? null,
      };
      if (!await saveMatchPlanAndCallups()) return;
      const result = await apiFetch(`/api/matches/${match.id}/callups/publish`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      const copied = result?.clipboardText && navigator.clipboard?.writeText
        ? await navigator.clipboard.writeText(String(result.clipboardText)).then(() => true, () => false)
        : false;
      setCallupReviewOpen(false);
      toast({
        title: "Convocazione pubblicata",
        description: `Notifiche genitori: ${result?.notifications ?? 0}. ${copied ? "Testo bacheca copiato negli appunti." : ""}`,
      });
    } catch (err: any) {
      toast({ title: err?.message ?? "Errore pubblicazione convocazione", variant: "destructive" });
    } finally {
      setPublishingCallups(false);
    }
  }

  async function exportCallupPdf() {
    const players = selectableTeamPlayers.filter((p) => selectedPlayerIds.has(p.id));
    if (players.length === 0) {
      toast({ title: "Nessun convocato", description: "Seleziona e salva almeno un convocato prima di creare il PDF." });
      return;
    }
    setExportingCallupPdf(true);
    setGeneratedCallupPdf(null);
    try {
      const date = match.date ? new Date(match.date) : null;
      const datePart = date && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : "data";
      const filename = `${(teamName || "squadra").toLowerCase().replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "") || "squadra"}-${datePart}-convocazione.pdf`;
      const artifact=await prepareServerCallupPdf(match.id,filename);
      setGeneratedCallupPdf({ filename:artifact.filename, url:artifact.previewUrl ?? artifact.url, downloadUrl:artifact.url, artifact });
      toast({
        title: "PDF convocazione pronto",
        description: "Puoi aprirlo o scaricarlo dai pulsanti della convocazione.",
      });
    } catch (err: any) {
      toast({ title: err?.message ?? "Impossibile generare il PDF convocazione", variant: "destructive" });
    } finally {
      setExportingCallupPdf(false);
    }
  }

  const lineupPeriod = lineupDialog ? planDraft.periods[lineupDialog.periodIndex] : null;
  const lineupFormat = lineupPeriod ? lineupPeriod.format ?? matchFormat : matchFormat;
  const lineupLimit = lineupPeriod ? startersLimitForPeriod({ ...lineupPeriod, module: lineupDialog?.module ?? lineupPeriod.module }, matchFormat) : 0;
  const lineupSlots = lineupDialog ? formationSlotsForLineup(lineupDialog.module, lineupFormat, lineupLimit) : [];
  const dialogGroups = splitMatchLineup(lineupDialog, lineupLimit);
  const lineupStarters = dialogGroups.starters;
  const lineupReserves = dialogGroups.reserves;
  const lineupSelected = new Set(lineupDialog?.lineupPlayerIds ?? []);
  const dialogKeeper = lineupKeeper(lineupDialog,lineupStarters,id=>!!convokedById.get(id)&&isGoalkeeperPlayer(convokedById.get(id)!));
  const orderedDialogStarters=dialogKeeper===null?lineupStarters:[dialogKeeper,...lineupStarters.filter(id=>id!==dialogKeeper)];
  const lineupStarterPlayers = lineupStarters.map((id) => convokedById.get(id)).filter((p): p is Player => Boolean(p));
  const lineupAvailablePlayers = convokedPlayers.filter((player) => selectedPlayerIds.has(player.id));
  const lineupModuleOptions = moduleOptionsForFormat(lineupFormat);
  const lineupReadOnly = lineupDialog?.mode === "view";
  const lineupDetectedModule = lineupDialog
    ? detectLineupModuleLabel(lineupDialog.lineupPlayerIds, lineupDialog.positions, lineupDialog.module, lineupFormat, lineupStarters.length, convokedById,lineupDialog.lineupGoalkeeperId)
    : "";
  const lineupColors = ["#facc15", "#ffffff", "#38bdf8", "#22c55e", "#ef4444", "#111827"];
  const lineupPitchPoint = (event: { currentTarget: EventTarget & Element; clientX: number; clientY: number }) => {
    const target = event.currentTarget;
    const rect = (target.closest("[data-lineup-pitch]") as HTMLElement | null)?.getBoundingClientRect() ?? target.getBoundingClientRect();
    const portraitPoint = {
      x: Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100)),
      y: Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100)),
    };
    return lineupPointFromPortrait(portraitPoint);
  };

  const callupViewer = useAuth();
  const logisticsOnly=callupViewer.role==='secretary';
  useEffect(()=>{setGeneratedCallupPdf(null);},[callupViewer.profileKey,callupViewer.club?.id,callupViewer.user?.id,callupViewer.role,callupViewer.section]);
  const eligibility = useQuery<import("@/components/dashboard/CallupRulesCard").Eligibility | null>({
    queryKey: ["/api/matches", match.id, "callup-eligibility", callupViewer.user?.id, callupViewer.role, callupViewer.section],
    queryFn: () => apiFetch("/api/matches/" + match.id + "/callup-eligibility"),
    enabled: canManageMatchPlan && loadMatchDetails,
    refetchOnMount: "always",
  });
  const eventContext = useMatchPlayerEventContext(match.id, canManageMatchPlan && loadMatchDetails);
  const eventContextByPlayer = new Map((Array.isArray(eventContext.data) ? eventContext.data : []).map(row => [row.playerId, row]));
  const eligibilityByPlayer = new Map(eligibility.data?.rows.map(row => [row.id, row]));
  const callupRoster = sortedTeamPlayers.map(p => {
    const rule = eligibility.data?.rule;
    const row = eligibilityByPlayer.get(p.id);
    const unavailability = parentUnavailableCallupsByPlayer.has(p.id) ? "Indisponibile dai genitori" : playerUnavailableLabel(p).replace(/^\s*-\s*/, "");
    const unavailable = Boolean(unavailability) || p.available === false;
    const otherEvent = eventContextByPlayer.get(p.id);
    const state = otherEvent?.blocked || (rule && unavailable) ? "blocked" : row?.state;
    const evidence = row && rule ? [row.present + "/" + rule.sessions + " presenze", row.conduct && "Condotta " + row.conduct, ...(row.alerts ?? []), ...row.reasons] : [];
    return { id: p.id, name: (p.jerseyNumber ? p.jerseyNumber + " · " : "") + p.lastName + " " + p.firstName,
      called: selectedPlayerIds.has(p.id), disabled: unavailable || state === "blocked" || state === "pending", state, conductAlert: row?.conductBlocked ? "blocked" as const : row?.alerts?.length ? "warning" as const : undefined,
      note: [...evidence, unavailability, ...otherEvent?.notes ?? []].filter(Boolean).join(" · "), highlighted: Boolean(otherEvent?.notes.length && !otherEvent.blocked) };
  });
  const changeCallup = (id: number, called: boolean)=>setSelectedPlayerIds(previous=>{const next=new Set(previous);if(called)next.add(id);else next.delete(id);return next;});
  const cardActions = !workspace && !onOpenMatch;

  const body = onOpenMatch ? null : <>
        <MatchWorkspacePanel active={activePanel("gara")}>
        {workspace && <h2 className="text-xl font-semibold">Gara e ritrovo</h2>}
        {isHome && <ActivityFieldInfo date={match.date} matchId={match.id}/>}
        {isHome && ["director", "technical_director", "sporting_director", "coach", "fitness_coach", "athletic_director", "team_manager"].includes(callupViewer.role ?? "") && <Button asChild size="sm" variant="outline"><Link href={`/disposizione-campi?date=${format(matchDate,"yyyy-MM-dd")}`}>Disposizione campi</Link></Button>}
        <div className="flex justify-end"><div className="flex items-center gap-0.5 shrink-0">
            {canDeleteMatch && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 text-muted-foreground hover:text-destructive"
                    title="Elimina partita"
                    aria-label="Elimina partita"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Eliminare questa partita?</AlertDialogTitle>
                    <AlertDialogDescription>
                      {homeLabel} vs {awayLabel} — {format(matchDate, "d MMMM yyyy", { locale: itLocale })}.
                      L&apos;operazione non può essere annullata.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Annulla</AlertDialogCancel>
                    <AlertDialogAction
                      className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                      disabled={deleteMatch.isPending}
                      onClick={() => deleteMatch.mutate()}
                    >
                      Elimina
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
            {canEditSchedule && !editingSchedule && (
              <Button
                size="sm" variant="ghost"
                className="h-7 text-xs gap-1 text-muted-foreground hover:text-primary"
                onClick={() => { setDetailsOpen(true); setEditingSchedule(true); }}
              >
                <Pencil className="w-3 h-3" /> Modifica
              </Button>
            )}
          </div></div>
        {workspace && <dl className="grid grid-cols-2 gap-3 rounded-lg border bg-background p-3 text-sm">
          <div><dt className="text-muted-foreground">Campo</dt><dd className="break-words font-medium">{match.location || "Da definire"}</dd></div>
          <div><dt className="text-muted-foreground">Competizione</dt><dd className="break-words font-medium">{match.competition || "Da definire"}</dd></div>
          {match.isPostponed && <div className="col-span-2"><dt className="text-muted-foreground">Recupero</dt>
            <dd className="font-medium">{match.rescheduleDate && !match.rescheduleTbd
              ? format(new Date(match.rescheduleDate), "EEE d MMM yyyy · HH:mm", { locale: itLocale }) : "Da concordare"}</dd></div>}
        </dl>}
        {match.notes && <p className="compact-match-inline-notes">{match.notes}</p>}

        {/* Schedule editor */}
        {editingSchedule && canEditSchedule && (
          <div className="bg-muted/40 rounded-lg p-3 space-y-3 border">
            <p className="text-xs font-semibold text-muted-foreground">Modifica data/orario e stato</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs">Avversario<Input aria-label="Avversario del programma" value={scheduleOpponent} onChange={e=>setScheduleOpponent(e.target.value)}/></label>
              <label className="space-y-1 text-xs">Competizione<Input aria-label="Competizione del programma" value={scheduleCompetition} onChange={e=>setScheduleCompetition(e.target.value)}/></label>
              <label className="space-y-1 text-xs">Casa o trasferta<select aria-label="Casa o trasferta del programma" className="block w-full rounded-md border bg-background p-2" value={scheduleHomeAway} onChange={e=>setScheduleHomeAway(e.target.value as 'home'|'away')}><option value="home">Casa</option><option value="away">Trasferta</option></select></label>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Data e orario</Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Input
                  type="date"
                  value={newDateDay}
                  onChange={(e) => setNewDateDay(e.target.value)}
                  className="h-8 text-sm"
                />
                <Input
                  type="text"
                  value={newDateTime}
                  onChange={(e) => setNewDateTime(formatTimeInputLive(e.target.value))}
                  className="h-8 text-sm"
                  placeholder="10:00 o 1000"
                  inputMode="numeric"
                  autoComplete="off"
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Luogo partita</Label>
              <Input
                type="text"
                value={scheduleLocation}
                onChange={(e) => setScheduleLocation(e.target.value)}
                className="h-8 text-sm"
                placeholder="Es. Campo sportivo, indirizzo o localita"
                autoComplete="off"
              />
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id={`postponed-${match.id}`}
                checked={isPostponed}
                onCheckedChange={v => setIsPostponed(!!v)}
              />
              <Label htmlFor={`postponed-${match.id}`} className="text-xs cursor-pointer">
                Partita rinviata
              </Label>
            </div>
            {isPostponed && (
              <div className="pl-5 space-y-2">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id={`tbd-${match.id}`}
                    checked={rescheduleTbd}
                    onCheckedChange={v => setRescheduleTbd(!!v)}
                  />
                  <Label htmlFor={`tbd-${match.id}`} className="text-xs cursor-pointer">
                    Data recupero da concordare
                  </Label>
                </div>
                {!rescheduleTbd && (
                  <div className="space-y-1">
                    <Label className="text-xs">Data presunta recupero</Label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <Input
                        type="date"
                        value={rescheduleDateDay}
                        onChange={(e) => setRescheduleDateDay(e.target.value)}
                        className="h-8 text-sm"
                      />
                      <Input
                        type="text"
                        value={rescheduleDateTime}
                        onChange={(e) => setRescheduleDateTime(formatTimeInputLive(e.target.value))}
                        className="h-8 text-sm"
                        placeholder="10:00 o 1000"
                        inputMode="numeric"
                        autoComplete="off"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
            <div className="flex gap-2 justify-end">
              <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setEditingSchedule(false)}>
                Annulla
              </Button>
              <Button size="sm" className="h-7 text-xs gap-1" onClick={saveSchedule} disabled={patch.isPending}>
                <CheckCircle className="w-3 h-3" /> Salva
              </Button>
            </div>
          </div>
        )}

        </MatchWorkspacePanel>

        {/* Convocazioni / schieramenti */}
        {canViewMatchPlan && tournamentDayMode && (
          <div className="space-y-3" hidden={workspaceSection === "resoconto"}>
            {workspace && <PlayerEventRequests kind="match" eventId={match.id} teamId={match.teamId}
              candidates={rosterForMatch.filter(player => player.teamId !== match.teamId && (("isSupplemental" in player && player.isSupplemental) || ("supplementalTeamId" in player && player.supplementalTeamId === match.teamId)))
                .map(player => ({ id:player.id, name:`${player.lastName} ${player.firstName}` }))} />}
            {workspace || !onOpenMatch
              ? <TournamentDayCallups key={match.id} matchId={match.id} initialTab={workspaceSection==="schieramenti"?"lineups":"callups"} />
              : <Button type="button" variant="outline" onClick={onOpenMatch}>Convocazione giornata</Button>}
          </div>
        )}
        {canViewMatchPlan && !tournamentDayMode && (
          <div hidden={activePanel("resoconto")} className={workspace ? "space-y-3" : "pt-2 border-t border-border/40 space-y-2"}>
            <MatchWorkspacePanel active={activePanel("convocati")}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                <ListChecks className="w-3 h-3" /> Convocazione e preparazione partita
              </span>
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1.5 px-2 text-xs"
                  disabled={exportingCallupPdf}
                  onClick={exportCallupPdf}
                >
                  {exportingCallupPdf ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                  {exportingCallupPdf ? "Esporto..." : "Export convocazione"}
                </Button>
                {generatedCallupPdf && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-7 gap-1.5 px-2 text-xs"
                      onClick={() => downloadGeneratedPdf(generatedCallupPdf.downloadUrl, generatedCallupPdf.filename)}
                    >
                      <Download className="h-3.5 w-3.5" />
                      Scarica
                    </Button>
                  </>
                )}
                {!workspace && (canManageMatchPlan ? (
                  <Button size="sm" variant="ghost" className="h-6 text-xs gap-1" onClick={() => setPlanOpen((v) => !v)}>
                    <Pencil className="w-3 h-3" /> {planOpen ? "Chiudi" : "Gestisci"}
                  </Button>
                ) : (
                  <Badge variant="outline" className="text-[10px]">solo lettura</Badge>
                ))}
              </div>
            </div>
            {workspace && <>
              {eligibility.data && <details className="rounded-lg border bg-muted/30 px-3 py-2 text-sm">
                <summary className="cursor-pointer font-medium">Regole convocazioni · {eligibility.data.rule.minimum} su {eligibility.data.rule.sessions}</summary>
                <p className="mt-2 text-xs text-muted-foreground">Presenze minime sugli allenamenti settimanali a partire da lunedì {eligibility.data.weekStart.split("-").reverse().join("/")}. Soglia di blocco per insufficienze settimanali: {eligibility.data.rule.insufficientConductLimit ?? 2}. Assenze e insufficienze sotto soglia sono segnalate nella lista. {eligibility.data.rule.allowUnratedConduct ? "La regola ammette anche la condotta ancora da registrare." : "La condotta ancora da registrare richiede verifica."} La riga di ciascun giocatore spiega gli eventuali blocchi.</p>
              </details>}
              {eligibility.isError && <p role="alert" className="text-sm text-destructive">Impossibile caricare la verifica delle regole di convocazione.</p>}
              {!logisticsOnly && <PlayerEventRequests kind="match" eventId={match.id} teamId={match.teamId}
                candidates={rosterForMatch
                  .filter(player => player.teamId !== match.teamId && (("isSupplemental" in player && player.isSupplemental) || ("supplementalTeamId" in player && player.supplementalTeamId === match.teamId)))
                  .map(player => ({ id:player.id, name:`${player.lastName} ${player.firstName}` }))} />}
              <MatchCallupRoster roster={canManageMatchPlan ? callupRoster : callupRoster.filter(player => player.called)}
                onCallup={canManageMatchPlan ? changeCallup : undefined} />
              {canManageMatchPlan && <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="outline" disabled={!selectedPlayerIds.size || !planDraft.convocationAt || !planDraft.convocationPlace}
                  onClick={() => setCallupReviewOpen(true)}>Rivedi e pubblica</Button>
                <Button type="button" onClick={saveMatchPlanAndCallups}>Salva piano partita</Button>
              </div>}
            </>}
            </MatchWorkspacePanel>
            <Dialog open={callupReviewOpen} onOpenChange={open => { if (!publishingCallups) setCallupReviewOpen(open); }}>
              <DialogContent className="max-h-[90dvh] overflow-y-auto">
                <DialogHeader><DialogTitle>Rivedi convocazione</DialogTitle><DialogDescription>Pubblicando salvi il piano e avvisi le famiglie interessate.</DialogDescription></DialogHeader>
                <ul className="max-h-60 divide-y overflow-y-auto rounded-lg border px-3 text-sm">{callupRoster.filter(player => player.called).map(player => <li className="py-2" key={player.id}><strong>{player.name}</strong>{player.disabled && <p className="text-xs text-destructive">{player.note || "Indisponibile"}</p>}</li>)}</ul>
                {callupRoster.some(player => player.called && player.state && player.state !== "eligible") && <p role="alert" className="text-sm text-destructive">Rimuovi i giocatori selezionati che risultano indisponibili o da verificare.</p>}
                <div className="flex justify-end gap-2"><Button variant="outline" disabled={publishingCallups} onClick={() => setCallupReviewOpen(false)}>Torna alla lista</Button><Button disabled={publishingCallups || eligibility.isPending || eligibility.isError || callupRoster.some(player => player.called && player.state && player.state !== "eligible")} onClick={publishCallupsToParents}>{publishingCallups ? "Pubblicazione…" : "Pubblica"}</Button></div>
              </DialogContent>
            </Dialog>
            <MatchWorkspacePanel active={activePanel("schieramenti")}>
            <div className="text-[11px] text-muted-foreground">
              Convocati: {selectedPlayerIds.size} ·
              <a href={canOpenBoard ? tacticalUrl : "#"} onClick={async event=>{if(matchSection!=="scuola_calcio"||!canManageMatchPlan)return;event.preventDefault();if(canOpenBoard&&await saveMatchPlanAndCallups())window.location.assign(tacticalUrl);}} className={cn("ml-1 underline underline-offset-2", !canOpenBoard && "pointer-events-none opacity-50")}>
                Lavagna preparazione partita
              </a>
            </div>
            </MatchWorkspacePanel>
            {!canManageMatchPlan && <div className="space-y-3">
              <MatchWorkspacePanel active={activePanel("gara")}>
              <section className="rounded-xl border bg-background p-3 text-xs"><h4 className="mb-2 font-semibold">Partita e ritrovo</h4><p>{planDraft.convocationAt ? format(new Date(planDraft.convocationAt), "d MMM yyyy · HH:mm", {locale:itLocale}) : "Orario convocazione da definire"} · {planDraft.convocationPlace || "Luogo convocazione da definire"}</p></section>
              </MatchWorkspacePanel>
              <MatchWorkspacePanel active={activePanel("schieramenti")}>
              <MatchRotationComparison summary={buildMatchRotationSummary(planDraft,selectedPlayersOrdered.map(id=>convokedById.get(id)).filter((p):p is Player=>!!p),playerLimitForFormat(matchFormat))} />
              </MatchWorkspacePanel>
            </div>}
            {planOpen && canManageMatchPlan && (
              <div className="match-plan-editor rounded-md border border-border/60 bg-muted/20 p-1 sm:p-3 space-y-3">
                <MatchWorkspacePanel active={activePanel("gara")}>
                <section className="rounded-xl border bg-background p-3 space-y-3" aria-label="Partita e ritrovo">
                  <h4 className="text-sm font-semibold">Partita e ritrovo</h4>
                  <p className="text-xs text-muted-foreground">{format(matchDate, "EEEE d MMMM yyyy · HH:mm", {locale:itLocale})} · {match.location || "Campo da definire"} · {matchFormat}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Orario convocazione</Label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <Input
                        className="h-8 text-xs"
                        type="date"
                        max="9999-12-31"
                        aria-label="Data del ritrovo"
                        aria-invalid={!!convocationDateInput && !/^\d{4}-\d{2}-\d{2}$/.test(convocationDateInput)}
                        value={convocationDateInput}
                        onChange={(e) => {
                          const nextDate = e.target.value;
                          setConvocationDateInput(nextDate);
                          const nextIso = combineDateAndTimeToIso(nextDate, convocationTimeInput);
                          setPlanDraft((prev) => ({ ...prev, convocationAt: nextIso ?? "" }));
                        }}
                      />
                      <Input
                        className="h-8 text-xs"
                        type="text"
                        value={convocationTimeInput}
                        onChange={(e) => {
                          const nextTime = formatTimeInputLive(e.target.value);
                          setConvocationTimeInput(nextTime);
                          const nextIso = combineDateAndTimeToIso(convocationDateInput, nextTime);
                          setPlanDraft((prev) => ({ ...prev, convocationAt: nextIso ?? "" }));
                        }}
                        onBlur={(e) => {
                          const normalized = normalizeTime24(e.target.value);
                          if (!normalized) return;
                          setConvocationTimeInput(normalized);
                          const nextIso = combineDateAndTimeToIso(convocationDateInput, normalized);
                          setPlanDraft((prev) => ({ ...prev, convocationAt: nextIso ?? "" }));
                        }}
                        placeholder="HH:mm"
                        inputMode="numeric"
                        pattern="^([01]\\d|2[0-3]):([0-5]\\d)$"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Luogo convocazione (Maps)</Label>
                    <Input
                      className="h-8 text-xs"
                      value={planDraft.convocationPlace ?? ""}
                      onChange={(e) => setPlanDraft((prev) => ({ ...prev, convocationPlace: e.target.value }))}
                      placeholder="Es. Campo sportivo ..."
                    />
                  </div>
                </div>
                {planDraft.convocationPlace && (
                  <a
                    className="text-[11px] text-primary underline underline-offset-2"
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(planDraft.convocationPlace)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Apri su Google Maps
                  </a>
                )}

                {workspace && <div className="flex justify-end"><Button type="button" disabled={savingMeeting} onClick={saveMatchMeeting}>
                  {savingMeeting ? "Salvataggio…" : "Salva ritrovo"}
                </Button></div>}
                </section>
                </MatchWorkspacePanel>
                <MatchWorkspacePanel active={activePanel("schieramenti")}>
                {matchSection==="scuola_calcio"&&<section aria-label="Soluzioni della partita" className="mb-3 space-y-3 rounded-xl border bg-background p-3">
                  <h4 className="text-sm font-semibold">Soluzioni della partita</h4>
                  <div className="flex flex-wrap gap-2">{matchSolutionOptions.filter(o=>!o.optional).map(option=><Button key={option.id} type="button" size="sm" variant={editingSolution===option.id?"default":"outline"} aria-pressed={editingSolution===option.id} onClick={()=>editSolution(option.id)}>{option.label}</Button>)}</div>
                  <div className="flex flex-wrap gap-x-5 gap-y-3">{matchSolutionOptions.filter(o=>o.optional).map(option=><label key={option.id} className="flex items-center gap-2 text-xs"><Checkbox checked={editingSolution===option.id} onCheckedChange={checked=>editSolution(checked?option.id:option.fourth?"four":"three")} />Apri {option.label.toLowerCase()}{planDraft.lineupSolutions?.[option.id]?" · presente":""}</label>)}</div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs"><div><p>In preparazione: <strong>{matchSolutionOptions.find(o=>o.id===editingSolution)?.label}</strong></p><p className="mt-1">Per la partita: <strong>{matchSolutionOptions.find(o=>o.id===(planDraft.activeSolutionId??editingSolution))?.label}</strong></p></div>{editingSolution!==planDraft.activeSolutionId&&<Button type="button" size="sm" variant="outline" onClick={useSolutionForMatch}>Usa questa soluzione per la partita</Button>}</div>
                  <p className="text-xs text-muted-foreground">Ogni soluzione conserva durate, frazioni, formazioni e minutaggi propri. Salva piano partita le salva tutte; solo quella scelta alimenta il resoconto.</p>
                  {planUnsaved&&<p role="status" className="text-xs font-semibold text-amber-700">Modifiche da salvare: il resoconto non è ancora aggiornato.</p>}
                  <Button type="button" size="sm" variant="outline" aria-expanded={comparisonOpen} onClick={()=>setComparisonOpen(v=>!v)}>{comparisonOpen?'Chiudi confronto':'Confronta soluzioni'}</Button>
                  {comparisonOpen&&<MatchSolutionComparison solutions={planDraft.lineupSolutions??{}} editing={editingSolution} live={planDraft} players={convokedPlayers} limit={playerLimitForFormat(matchFormat)}/>}
                </section>}
                <MatchRotationComparison
                  summary={buildMatchRotationSummary(planDraft,selectedPlayersOrdered.map(id=>convokedById.get(id)).filter((p):p is Player=>!!p),playerLimitForFormat(matchFormat))}
                  showActual={!workspace && (matchSection!=="scuola_calcio"||editingSolution===planDraft.activeSolutionId)}
                  roster={workspace ? undefined : callupRoster}
                  onCallup={changeCallup}
                  onStatus={selectComparisonCell}
                  onBenchAll={() => setResetLineupsMode("bench")}
                  automatic={false}

                  timing={<div className="mb-3 space-y-2 rounded-lg border bg-muted/20 p-2 sm:p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h5 className="text-sm font-semibold">Durata e frazioni</h5>
                      {matchSection === "scuola_calcio" && !planDraft.lineupSolutions && (
                        <label className="flex items-center gap-2 text-xs">
                          <Checkbox checked={!!planDraft.fourthTime} onCheckedChange={value => {
                            try {
                              const next = toggleFourthPeriod(planDraft, value === true);
                              setPlanDraft({ ...next, periods: applyScuolaCalcioPeriodRotation(next.periods, selectedPlayerIds, matchFormat, convokedById) });
                            } catch (error) { toast({ title: (error as Error).message, variant: "destructive" }); }
                          }} />
                          Abilita 4° tempo
                        </label>
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2 lg:grid-cols-4">
                      {planDraft.periods.map((period, index) => {
                        const total = periodMinutes(period.minutes);
                        const parts = matchPeriodParts(period, !!planDraft.fourthTime);
                        const durationCounts = new Map<number, number>();
                        for (const part of parts) {
                          const seconds = Math.round(part * 60);
                          durationCounts.set(seconds, (durationCounts.get(seconds) ?? 0) + 1);
                        }
                        return <div key={period.key} className="min-w-0 space-y-2 rounded-lg border bg-background p-2">
                          <p className="text-xs font-semibold">{period.label}</p>
                          <div className="flex flex-wrap items-end gap-2">
                            <label className="min-w-16 flex-1 text-xs">Durata (min)
                              <Input type="number" min={1} max={180} step={0.5} value={total} onChange={event => {
                                const minutes = Number(event.target.value);
                                if (minutes < 1 || minutes > 180) return;
                                if (parts.length > matchPeriodPartLimit(minutes)) {
                                  toast({ title: "Riduci prima il numero di frazioni per usare questa durata." });
                                  return;
                                }
                                updatePeriodTiming(index, { minutes: String(minutes), firstPartMinutes: null });
                              }} />
                            </label>
                            <div className="space-y-0.5 text-xs">
                              <p>Dividi in più parti</p>
                              <div className="flex h-9 items-center rounded-md border">
                                <output className="min-w-7 px-1 text-center font-semibold" aria-label={period.label + ", numero di parti"}>{parts.length}</output>
                                <Button type="button" variant="ghost" size="icon" className="h-8 w-7" aria-label={period.label + ", meno parti"} disabled={parts.length <= 1} onClick={() => changeFractionCount(index, -1)}>▼</Button>
                                <Button type="button" variant="ghost" size="icon" className="h-8 w-7" aria-label={period.label + ", più parti"} disabled={parts.length >= matchPeriodPartLimit(total)} onClick={() => changeFractionCount(index, 1)}>▲</Button>
                              </div>
                            </div>
                          </div>
                          <p className="text-xs text-primary">{parts.length === 1 ? "Tempo intero · " + matchMinutesLabel(total)
                            : [...durationCounts].map(([seconds, count]) => (count > 1 ? count + " × " : "") + matchMinutesLabel(seconds / 60)).join(" + ")}</p>
                          {parts.length === 2 && <label className="block text-xs">Prima parte (min)
                            <Input className="mt-1" type="number" min={0.25} max={total - 0.25} step={0.25} value={firstPartDuration(period)} onChange={event => {
                              const minutes = Number(event.target.value);
                              if (minutes >= 0.25 && minutes <= total - 0.25) updatePeriodTiming(index, { firstPartMinutes: minutes });
                            }} />
                          </label>}
                        </div>;
                      })}
                    </div>
                  </div>}
                  controls={<div className="flex flex-wrap items-center gap-3 rounded-lg border bg-background p-2 text-xs"><Button type="button" size="sm" variant="outline" onClick={() => setResetLineupsMode("clear")}>Azzera schieramenti</Button><label className="min-w-0 max-w-full">Portiere per tutta la partita<ScrollableSelect aria-label="Portiere per tutta la partita" value={String(planDraft.matchGoalkeeperId??"")} onValueChange={value=>chooseMatchKeeper("all",value?Number(value):null)}><option value="">Nessuna assegnazione unica</option>{convokedPlayers.map(p=><option key={p.id} value={p.id}>{p.lastName} {p.firstName}</option>)}</ScrollableSelect></label><span>{planDraft.periods.length} tempi · {planDraft.periods.map(p=>periodMinutes(p.minutes)).join(' / ')} min</span>{autoReserveRuleEnabled && <Button type="button" size="sm" variant="ghost" onClick={() => setPlanDraft(previous => ({...previous, periods:applyScuolaCalcioPeriodRotation(previous.periods.map(p => ({...p, ...(p.rotationLocks ? {rotationLocks:{}} : {}), ...(p.secondPart ? { secondPart: { ...p.secondPart, ...(p.secondPart.rotationLocks ? { rotationLocks: {} } : {}) } } : {}), ...(p.additionalParts ? { additionalParts: p.additionalParts.map(part => ({ ...part, ...(part.rotationLocks ? { rotationLocks: {} } : {}) })) } : {})})), selectedPlayerIds, matchFormat, convokedById)}))}>Libera scelte fissate</Button>}
{autoReserveRuleEnabled && <Button type="button" size="sm" variant="outline" onClick={()=>{if(window.confirm('Calcolare i tempi successivi mantenendo il primo? Le scelte manuali successive saranno sostituite.'))setPlanDraft(previous=>({...previous,periods:applyScuolaCalcioPeriodRotation(previous.periods,selectedPlayerIds,matchFormat,convokedById,true)}));}}>Calcola tempi successivi</Button>}</div>}
                  renderPitch={unit => {
                    const runtime = rotationUnits(planDraft.periods).find(u => u.period.key === unit.key);
                    if (!runtime) return null;
                    const period = { ...runtime.period, label: unit.label, minutes: String(unit.minutes) };
                    const starters=splitMatchLineup(period,startersLimitForPeriod(period,matchFormat),selectedPlayerIds).starters;
                    const keeper=lineupKeeper(period,starters,id=>!!convokedById.get(id)&&isGoalkeeperPlayer(convokedById.get(id)!));
                    return <><p className="text-[10px] text-muted-foreground">{period.rotationAuto && !period.lineupManual ? "Automatico" : "Manuale"}</p>
                      <ScrollableSelect aria-label={"Portiere "+unit.label} value={String(keeper??"")} onValueChange={value=>chooseMatchKeeper(unit.key,value?Number(value):null)} className="w-full min-w-0 text-xs"><option value="">Portiere da scegliere</option>{convokedPlayers.map(p=><option key={p.id} value={p.id}>{p.lastName} {p.firstName}</option>)}</ScrollableSelect>
                      <MatchDraftLineupPreview period={period} matchFormat={matchFormat} selectedIds={selectedPlayerIds} playersById={convokedById}/>
                      <Button type="button" variant="ghost" size="sm" className="w-full px-0 text-[10px]" onClick={() => setPreviewBoard({ ...period, boardUrl: undefined, boardTitle: undefined })}>Ingrandisci</Button><Button type="button" variant="ghost" size="sm" disabled={!selectedPlayerIds.size} className="h-auto w-full whitespace-normal px-1 text-[10px]" onClick={async()=>{if(await saveMatchPlanAndCallups())window.location.assign(`${tacticalBaseUrl}&periodKey=${unit.key}${period.boardId&&period.boardConfirmed?`&boardId=${period.boardId}`:""}`);}}>Salva e apri lavagna</Button></>;
                  }}
                  footer={<div className="sticky bottom-0 z-10 flex justify-end border-t bg-background p-2"><Button type="button" onClick={saveMatchPlanAndCallups}>Salva piano partita</Button></div>}
                />
                <Dialog open={resetLineupsMode !== null} onOpenChange={open => { if (!open) setResetLineupsMode(null); }}>
                  <DialogContent className="w-[calc(100%-1rem)] max-w-md">
                    <DialogHeader>
                      <DialogTitle>{resetLineupsMode === "bench" ? "Tutti riserve" : "Azzera schieramenti"}</DialogTitle>
                      <DialogDescription>
                        {resetLineupsMode === "bench"
                          ? "Metti tutti i convocati come riserve in ogni tempo. Potrai scegliere i titolari dalla tabella nell’ordine che preferisci."
                          : "Svuota gli slot e le scelte fissate di tutti i tempi. Potrai ripartire a mano."}
                        {" "}Convocati, durate, alternative e resoconto restano disponibili.
                      </DialogDescription>
                    </DialogHeader>
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button variant="outline" onClick={() => setResetLineupsMode(null)}>Annulla</Button>
                      <Button onClick={() => {
                        const bench = resetLineupsMode === "bench" ? selectedPlayerIds : undefined;
                        setPlanDraft(previous => clearMatchLineups<MatchPlanPeriodRuntime, MatchPlanData>(previous, bench));
                        setResetLineupsMode(null);
                      }}>{resetLineupsMode === "bench" ? "Metti tutti in panchina" : "Azzera tutti gli slot"}</Button>
                    </div>
                  </DialogContent>
                </Dialog>
                <details className="rounded-lg border p-3"><DisclosureSummary className="text-xs font-semibold">Lavora sui possibili schieramenti</DisclosureSummary>{planDraft.periods.map((previewPeriod,previewPeriodIndex)=><div key={previewPeriod.key}>                <Button type="button" variant="outline" className="mt-3 min-h-10 w-full whitespace-normal" aria-expanded={openAlternativePeriods.has(previewPeriod.key)} onClick={() => {
                  if (!openAlternativePeriods.has(previewPeriod.key)) addLineupAlternatives(previewPeriodIndex, true);
                  setOpenAlternativePeriods(previous => { const next = new Set(previous); if (next.has(previewPeriod.key)) next.delete(previewPeriod.key); else next.add(previewPeriod.key); return next; });
                }}>Lavora sui possibili schieramenti — {previewPeriod.label}</Button>
                {openAlternativePeriods.has(previewPeriod.key) && <section className="mt-3 space-y-3" aria-label={`Possibili schieramenti ${previewPeriod.label}`}>
                  <p className="text-xs text-muted-foreground">Le alternative non cambiano lo schieramento attuale. Usa questo schieramento per applicarne una; Salva piano partita conserva attuale e alternative.</p>
                  <div className="flex flex-wrap gap-1 lg:hidden" aria-label={`Scegli alternativa ${previewPeriod.label}`}>
                    {[{ id: "current", title: "Attuale" }, ...(previewPeriod.lineupAlternatives ?? [])].map(item => <Button key={item.id} type="button" size="sm" variant={(activeAlternative[previewPeriod.key] ?? "current") === item.id ? "default" : "outline"} onClick={() => setActiveAlternative(previous => ({ ...previous, [previewPeriod.key]: item.id }))}>{item.title}</Button>)}
                  </div>
                  <div className="grid min-w-0 gap-3 lg:grid-cols-3">
                    <div className={cn("min-w-0 rounded-lg border bg-background p-2", (activeAlternative[previewPeriod.key] ?? "current") !== "current" && "hidden lg:block")}>
                      <h5 className="mb-2 text-sm font-semibold">Attuale — {previewPeriod.label}</h5>
                      <MatchDraftLineupPreview period={previewPeriod} matchFormat={matchFormat} selectedIds={selectedPlayerIds} playersById={convokedById} editorLabel={`Confronto attuale ${previewPeriod.label}`} onChange={changes => updateInlinePeriod(previewPeriodIndex, changes)} /><Button type="button" size="sm" variant="outline" className="mt-2 w-full" onClick={() => openLineupDialog(previewPeriodIndex, "edit")}>Strumenti avanzati</Button>
                    </div>
                    {(previewPeriod.lineupAlternatives ?? []).map(alternative => <div key={alternative.id} className={cn("min-w-0 rounded-lg border bg-background p-2", activeAlternative[previewPeriod.key] !== alternative.id && "hidden lg:block")}>
                      <h5 className="mb-2 text-sm font-semibold">{alternative.title} — {previewPeriod.label}</h5>
                      <MatchDraftLineupPreview period={{ ...previewPeriod, ...alternative }} matchFormat={matchFormat} selectedIds={selectedPlayerIds} playersById={convokedById} editorLabel={`${alternative.title} ${previewPeriod.label}`} onChange={changes => updateInlinePeriod(previewPeriodIndex, changes, alternative.id)} />
                      <Button type="button" variant="outline" className="mt-2 w-full" onClick={() => useLineupAlternative(previewPeriodIndex, alternative.id)}>Usa questo schieramento</Button>
                    </div>)}
                  </div>
                  <Button type="button" variant="outline" className="min-h-10 gap-2" onClick={() => addLineupAlternatives(previewPeriodIndex)}><Plus className="h-4 w-4" />Aggiungi alternativa</Button>
                </section>}
                  {openAlternativePeriods.has(previewPeriod.key) && matchPeriodParts(previewPeriod, !!planDraft.fourthTime).slice(1).map((minutes, index, parts) => {
                    const part = index + 1;
                    const period = matchRotationPart(previewPeriod, part, minutes);
                    return <div key={period.key} className="mt-3 rounded-lg border p-3">
                      <h5 className="mb-2 text-xs font-semibold">{matchPeriodLabel(previewPeriod.key, part, parts.length + 1)} · Modifica schieramento</h5>
                      <MatchDraftLineupPreview period={period} matchFormat={matchFormat} selectedIds={selectedPlayerIds} playersById={convokedById} onChange={changes => updatePeriodPart(previewPeriodIndex, part, changes)} />
                    </div>;
                  })}
                </div>)}</details>
                </MatchWorkspacePanel>
                <MatchWorkspacePanel active={activePanel("convocati")}>
                <details className="rounded-lg border p-3" onToggle={event => setAttendanceOpen(event.currentTarget.open)}>
                  <DisclosureSummary className="text-sm font-semibold">Confronta presenze</DisclosureSummary>
                  {attendanceOpen && <div className="mt-3">
                    <MatchAttendanceComparison period={attendancePeriod} onPeriodChange={setAttendancePeriod} matchDate={match.date}
                      events={comparisonEvents} players={attendanceComparisonPlayers()}
                      loading={trainingLoading || attendanceLoading || !callupsLoaded && !callupError}
                      error={trainingError?.message ?? attendanceError?.message ?? callupError?.message}
                      onRetry={() => {
                        if (trainingError) void refetchTraining();
                        if (attendanceError) void refetchAttendance();
                        if (callupError) void refetchCallups();
                      }} />
                  </div>}
                </details>
                </MatchWorkspacePanel>
                <MatchWorkspacePanel active={activePanel("schieramenti")}>
                {false && matchSection === "settore_giovanile" && (
                  <div className="rounded-md border border-border/60 bg-background/80 p-2 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Label className="text-xs font-semibold text-muted-foreground">Cartellini partita</Label>
                      <Badge variant="outline" className="text-[10px]">{planDraft.disciplineCards?.length ?? 0}</Badge>
                    </div>
                    {(planDraft.disciplineCards ?? []).length > 0 && (
                      <div className="space-y-1">
                        {(planDraft.disciplineCards ?? []).map((card) => {
                          const player = sortedTeamPlayers.find((p) => p.id === card.playerId);
                          return (
                            <div key={card.id} className="flex items-center justify-between gap-2 rounded border bg-muted/20 px-2 py-1 text-xs">
                              <span className="min-w-0 truncate">
                                {player ? `${player.lastName} ${player.firstName}` : "Giocatore"} · {card.cardType} · {card.reason.replace(/_/g, " ")}
                                {card.notes ? ` · ${card.notes}` : ""}
                              </span>
                              <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-[10px]" onClick={() => removeDisciplineCard(card.id)}>
                                Rimuovi
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_120px_150px]">
                      <Select
                        value={disciplineDraft.playerId ? String(disciplineDraft.playerId) : ""}
                        onValueChange={(value) => setDisciplineDraft((prev) => ({ ...prev, playerId: Number(value) }))}
                      >
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue placeholder="Giocatore" />
                        </SelectTrigger>
                        <SelectContent>
                          {sortedTeamPlayers.map((player) => (
                            <SelectItem key={player.id} value={String(player.id)}>
                              {player.lastName} {player.firstName}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Select
                        value={disciplineDraft.cardType}
                        onValueChange={(value) => setDisciplineDraft((prev) => ({ ...prev, cardType: value as MatchDisciplineCard["cardType"] }))}
                      >
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="giallo">Giallo</SelectItem>
                          <SelectItem value="rosso">Rosso</SelectItem>
                        </SelectContent>
                      </Select>
                      <Select
                        value={disciplineDraft.reason}
                        onValueChange={(value) => setDisciplineDraft((prev) => ({ ...prev, reason: value as MatchDisciplineCard["reason"] }))}
                      >
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="proteste">Proteste</SelectItem>
                          <SelectItem value="fallo_di_gioco">Fallo di gioco</SelectItem>
                          <SelectItem value="altro">Altro</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
                      <Input
                        className="h-8 text-xs"
                        value={disciplineDraft.notes ?? ""}
                        onChange={(e) => setDisciplineDraft((prev) => ({ ...prev, notes: e.target.value }))}
                        placeholder="Nota opzionale"
                      />
                      <Button type="button" size="sm" className="h-8 text-xs" disabled={!disciplineDraft.playerId} onClick={addDisciplineCard}>
                        Aggiungi cartellino
                      </Button>
                    </div>
                  </div>
                )}
                <details className="space-y-2 rounded border p-2">
                  <DisclosureSummary className="cursor-pointer py-1 text-xs font-semibold">Opzioni avanzate dei tempi: formato e ordinamento</DisclosureSummary>
                  {planDraft.periods.map((p, i) => {
                    const periodFormat = p.format ?? matchFormat;
                    let periodBoardUrl = p.boardUrl || (p.boardId ? `/tactical-board?boardId=${p.boardId}&teamId=${match.teamId ?? ""}&matchId=${match.id}&periodKey=${p.key}&returnTo=${encodeURIComponent(returnToMatchUrl)}` : "");
                    if (periodBoardUrl.startsWith("/tactical-board?")) {
                      const boardParams = new URLSearchParams(periodBoardUrl.split("?")[1]);
                      boardParams.set("returnTo", returnToMatchUrl);
                      if(matchSection==="scuola_calcio")boardParams.set("solutionId",editingSolution);
                      periodBoardUrl = `/tactical-board?${boardParams}`;
                    }
                    const lineupIds = (p.lineupPlayerIds ?? [])
                      .filter((id) => selectedPlayerIds.has(id));
                    const startersLimit = startersLimitForPeriod(p, matchFormat);
                    const starters = splitMatchLineup(p, startersLimit, selectedPlayerIds).starters.length;
                    const hasLineup = lineupIds.length > 0;
                    const detectedPeriodModule = hasLineup
                      ? detectLineupModuleLabel(lineupIds, p.lineupPositions, p.module, periodFormat, starters, convokedById,p.lineupGoalkeeperId)
                      : "";
                    return (
                      <div key={p.key} className="rounded-md border border-border/60 bg-background/80 p-2 space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-[150px_1fr] gap-2 items-end">
                          <div className="text-[11px] text-muted-foreground">{p.label} ({matchSection==="scuola_calcio"?periodMinutes(p.minutes):p.minutes} min)</div>
                          <div className="space-y-1">
                            {friendlyNextFormat && (
                              <label className="inline-flex items-center gap-2 text-[11px] text-muted-foreground">
                                <Checkbox
                                  checked={periodFormat === friendlyNextFormat}
                                  onCheckedChange={(v) =>
                                    setPlanDraft((prev) => {
                                      const nextFormat = v === true ? friendlyNextFormat : matchFormat;
                                      const nextPeriods = prev.periods.map((x, ix) => {
                                        if (ix !== i) return x;
                                        const valid = moduleOptionsForFormat(nextFormat);
                                        const currentModule = valid.includes(x.module ?? "") ? x.module ?? "" : "";
                                        return { ...x, format: nextFormat, module: currentModule, lineupAlternatives: (x.lineupAlternatives ?? []).map(alternative => ({ ...alternative, module: valid.includes(alternative.module) ? alternative.module : "" })), boardConfirmed: false };
                                      });
                                      const adjusted =
                                        autoReserveRuleEnabled
                                          ? applyScuolaCalcioPeriodRotation(nextPeriods, selectedPlayerIds, matchFormat, convokedById)
                                          : nextPeriods;
                                      return { ...prev, periods: adjusted };
                                    })
                                  }
                                />
                                Usa formato annata successiva ({friendlyNextFormat})
                              </label>
                            )}
                            <div className="h-8 rounded-md border border-input bg-muted/30 px-2 py-1.5 text-xs text-muted-foreground w-full">
                              Modulo rilevato: <span className="font-semibold text-foreground">{detectedPeriodModule || p.lineupDetectedModule || p.module || `Formato ${periodFormat}`}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                          <span>Titolari: {starters}/{startersLimit} · Totale: {lineupIds.length}</span>
                          {lineupIds.length === 0 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-6 text-[11px]"
                              onClick={() =>
                                setPlanDraft((prev) => {
                                  const nextPeriods = prev.periods.map((x, ix) =>
                                    ix === i ? { ...x, lineupPlayerIds: [...selectedPlayersOrdered], lineupStarterCount: Math.min(selectedPlayersOrdered.length, startersLimit), boardConfirmed: false } : x,
                                  );
                                  const adjusted =
                                    autoReserveRuleEnabled
                                      ? applyScuolaCalcioPeriodRotation(nextPeriods, selectedPlayerIds, matchFormat, convokedById)
                                      : nextPeriods;
                                  return { ...prev, periods: adjusted };
                                })
                              }
                            >
                              Carica convocati
                            </Button>
                          )}
                        </div>

                        <details className="rounded border border-border/60 p-2">
                          <DisclosureSummary className="cursor-pointer text-xs font-medium">Ordina o sposta giocatori tra i tempi</DisclosureSummary>
                        {lineupIds.length > 0 ? (
                          <div
                            className="rounded border bg-muted/20 p-1.5 space-y-1"
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={(e) => {
                              e.preventDefault();
                              let dragged = Number(e.dataTransfer.getData("text/plain"));
                              let sourceIndex = i;
                              try {
                                const raw = e.dataTransfer.getData("application/x-ftb-player");
                                if (raw) {
                                  const parsed = JSON.parse(raw) as { playerId?: number; periodIndex?: number };
                                  if (Number.isFinite(parsed.playerId)) dragged = Number(parsed.playerId);
                                  if (Number.isFinite(parsed.periodIndex)) sourceIndex = Number(parsed.periodIndex);
                                }
                              } catch {
                                // keep plain fallback
                              }
                              if (!Number.isFinite(dragged) || dragged <= 0) return;
                              setPlanDraft((prev) => ({
                                ...prev,
                                      periods: (() => {
                                        const moved =
                                          sourceIndex === i
                                            ? prev.periods
                                            : movePlayerBetweenPeriods(prev.periods, sourceIndex, i, dragged);
                                        if (autoReserveRuleEnabled) {
                                          return applyScuolaCalcioPeriodRotation(moved, selectedPlayerIds, matchFormat, convokedById);
                                        }
                                        return moved;
                                      })(),
                              }));
                            }}
                          >
                            {lineupIds.map((playerId, idx) => {
                              const player = convokedById.get(playerId);
                              if (!player) return null;
                              const isReserve = idx >= starters;
                              return (
                                <div
                                  key={`${p.key}-${playerId}`}
                                  draggable
                                  onDragStart={(e) => {
                                    e.dataTransfer.setData("text/plain", String(playerId));
                                    e.dataTransfer.setData(
                                      "application/x-ftb-player",
                                      JSON.stringify({ playerId, periodIndex: i }),
                                    );
                                  }}
                                  onDragOver={(e) => e.preventDefault()}
                                  onDrop={(e) => {
                                    e.preventDefault();
                                    let dragged = Number(e.dataTransfer.getData("text/plain"));
                                    let sourceIndex = i;
                                    try {
                                      const raw = e.dataTransfer.getData("application/x-ftb-player");
                                      if (raw) {
                                        const parsed = JSON.parse(raw) as { playerId?: number; periodIndex?: number };
                                        if (Number.isFinite(parsed.playerId)) dragged = Number(parsed.playerId);
                                        if (Number.isFinite(parsed.periodIndex)) sourceIndex = Number(parsed.periodIndex);
                                      }
                                    } catch {
                                      // keep plain fallback
                                    }
                                    if (!Number.isFinite(dragged) || dragged <= 0) return;
                                    setPlanDraft((prev) => ({
                                      ...prev,
                                      periods: (() => {
                                        const moved =
                                          sourceIndex === i
                                            ? prev.periods.map((x, ix) => {
                                                if (ix !== i) return x;
                                                const current = (x.lineupPlayerIds ?? []).filter((id) => selectedPlayerIds.has(id));
                                                return { ...x, rotationAuto:false, rotationLocks: undefined, lineupPlayerIds: reorderIds(current, dragged, playerId) };
                                              })
                                            : movePlayerBetweenPeriods(prev.periods, sourceIndex, i, dragged, playerId);
                                        if (autoReserveRuleEnabled) {
                                          return applyScuolaCalcioPeriodRotation(moved, selectedPlayerIds, matchFormat, convokedById);
                                        }
                                        return moved;
                                      })(),
                                    }));
                                  }}
                                  className={cn(
                                    "flex items-center justify-between rounded border px-2 py-1 text-xs cursor-move",
                                    isReserve
                                      ? "border-amber-300 bg-amber-50/80 text-amber-900 dark:border-amber-700 dark:bg-amber-900/30 dark:text-amber-200"
                                      : "border-emerald-300 bg-emerald-50/80 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-200",
                                  )}
                                  title="Trascina per ordinare titolari/riserve"
                                >
                                  <span className="truncate pr-2">
                                    {player.jerseyNumber ? `${player.jerseyNumber} · ` : ""}{player.firstName} {player.lastName}
                                  </span>
                                  <span className="shrink-0 text-[10px] font-semibold">
                                    {isReserve ? "RISERVA" : "TITOLARE"}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div
                            className="rounded border border-dashed p-2 text-[11px] text-muted-foreground italic"
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={(e) => {
                              e.preventDefault();
                              let dragged = Number(e.dataTransfer.getData("text/plain"));
                              let sourceIndex = i;
                              try {
                                const raw = e.dataTransfer.getData("application/x-ftb-player");
                                if (raw) {
                                  const parsed = JSON.parse(raw) as { playerId?: number; periodIndex?: number };
                                  if (Number.isFinite(parsed.playerId)) dragged = Number(parsed.playerId);
                                  if (Number.isFinite(parsed.periodIndex)) sourceIndex = Number(parsed.periodIndex);
                                }
                              } catch {
                                // keep plain fallback
                              }
                              if (!Number.isFinite(dragged) || dragged <= 0) return;
                              setPlanDraft((prev) => ({
                                ...prev,
                                periods: (() => {
                                  const moved =
                                    sourceIndex === i
                                      ? prev.periods
                                      : movePlayerBetweenPeriods(prev.periods, sourceIndex, i, dragged);
                                  if (autoReserveRuleEnabled) {
                                    return applyScuolaCalcioPeriodRotation(moved, selectedPlayerIds, matchFormat, convokedById);
                                  }
                                  return moved;
                                })(),
                              }));
                            }}
                          >
                            Nessun giocatore nel riquadro di questo tempo. Trascina qui da un altro tempo.
                          </div>
                        )}

                        </details>
                        {hasLineup && (
                          <div className="rounded-lg border border-emerald-300 bg-emerald-50/70 p-2 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-semibold text-emerald-900">Schieramento impostato {p.label}</p>
                                <p className="truncate text-[11px] text-emerald-700">{p.boardTitle ?? "Preparazione tattica"}</p>
                                {p.boardId && (
                                  <p className={`mt-1 inline-flex rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                    p.boardConfirmed === false ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"
                                  }`}>
                                    {p.boardConfirmed === false ? "Da confermare" : "Confermato"}
                                  </p>
                                )}
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openLineupDialog(i, "view")}
                                  className="rounded-md bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                                >
                                  Anteprima
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openLineupDialog(i, "edit")}
                                  className="rounded-md border border-emerald-500 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
                                >
                                  Prepara schieramento
                                </button>
                                {p.boardId && periodBoardUrl && (
                                  <button
                                    type="button"
                                    onClick={() => setPreviewBoard({ ...p, boardUrl: periodBoardUrl })}
                                    className="rounded-md border border-emerald-500 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
                                  >
                                    Lavagna completa
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        )}
                        {!hasLineup && (
                          <div className="flex justify-end">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 text-[11px]"
                              disabled={selectedPlayerIds.size === 0}
                              onClick={() => openLineupDialog(i, "edit")}
                            >
                              Imposta schieramento
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </details>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button type="button" size="sm" variant="outline" className="h-8 text-xs" disabled={!canOpenBoard} asChild>
                    <a href={tacticalUrl} onClick={async event=>{if(matchSection!=="scuola_calcio")return;event.preventDefault();if(await saveMatchPlanAndCallups())window.location.assign(tacticalUrl);}}>Apri lavagna con prefill</a>
                  </Button>
                  {!workspace && <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    disabled={selectedPlayerIds.size === 0 || !planDraft.convocationAt || !planDraft.convocationPlace}
                    onClick={() => setCallupReviewOpen(true)}
                  >
                    Rivedi e pubblica
                  </Button>}
                  <Button size="sm" className="h-8 text-xs gap-1.5" onClick={saveMatchPlanAndCallups}>
                    <CheckCircle className="w-3.5 h-3.5" /> Salva piano partita
                  </Button>
                </div>
                </MatchWorkspacePanel>
              </div>
            )}
          </div>
        )}

        {workspace ? renderNotes() : <details open={editingPreNotes || postMenuOpen || undefined} className="rounded-lg border bg-background p-3"><DisclosureSummary className="text-xs font-semibold">Note, allegati e resoconto</DisclosureSummary><div className="mt-3 space-y-3">{renderNotes()}</div></details>}
  </>;

  function renderNotes() {
    const review = savedReportPlan.postMatchConfirmation;
    const reviewedReport = matchReportSchema.safeParse(review?.report);
    const reportRotation = canViewMatchPlan ? buildMatchRotationSummary(
      savedReportPlan,
      reportPlayers.map(player => {
        const found = convokedById.get(player.id);
        return found ?? { id: player.id, firstName: "", lastName: player.name };
      }),
      playerLimitForFormat(matchFormat),
    ) : undefined;
    const fractionBoundaries = canViewMatchPlan && postMenuOpen ? reportFractionBoundaries(
      reportPeriods, new Set(reportPlayers.map(player => player.id)), period => startersLimitForPeriod(period, matchFormat),
    ) : [];
    let plannedReport: MatchReport | null = null;
    if (canViewMatchPlan && postMenuOpen) {
      try { plannedReport = prefillReport(); } catch { /* The saved lineup remains available in the matrix. */ }
    }
    return <>
        <MatchWorkspacePanel active={activePanel("gara")}>
        {/* Pre-match notes */}
        {(canEditPreNotes || match.preMatchNotes || canViewMatchPlan || ["admin", "presidente", "director", "sporting_director"].includes(callupViewer.role ?? "")) && (
          <div className="pt-2 border-t border-border/40">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                <ClipboardList className="w-3 h-3" /> Note pre-partita
              </span>
              {canEditPreNotes && !editingPreNotes && (
                <Button
                  size="sm" variant="ghost"
                  className="h-6 text-xs gap-1 text-muted-foreground hover:text-primary"
                  onClick={() => { setEditingPreNotes(true); setPreNoteValue(match.preMatchNotes ?? ""); setTimeout(() => preTextareaRef.current?.focus(), 50); }}
                >
                  <Pencil className="w-3 h-3" />
                  {match.preMatchNotes ? "Modifica" : "Aggiungi"}
                </Button>
              )}
              {editingPreNotes && (
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={() => setEditingPreNotes(false)}>Annulla</Button>
                  <Button size="sm" className="h-6 text-xs gap-1" disabled={patch.isPending} onClick={savePreNotes}>
                    <CheckCircle className="w-3 h-3" /> Salva
                  </Button>
                </div>
              )}
            </div>
            {editingPreNotes ? (
              <Textarea
                ref={preTextareaRef}
                value={preNoteValue}
                onChange={e => setPreNoteValue(e.target.value)}
                placeholder="Es: ritrovo ore 14:30, indicazioni tattiche, comunicazioni pre-gara..."
                rows={3}
                className="text-xs resize-none"
              />
            ) : match.preMatchNotes ? (
              <p className="text-sm bg-blue-50 dark:bg-blue-950/30 rounded-md px-3 py-2 italic text-foreground/80 leading-relaxed">
                {match.preMatchNotes}
              </p>
            ) : null}
            {(canViewMatchPlan || ["admin", "presidente", "director", "sporting_director"].includes(callupViewer.role ?? "")) && (
              <div className="mt-2"><LineupSheetDownload matchId={match.id} /></div>
            )}
          </div>
        )}

        </MatchWorkspacePanel>
        <MatchWorkspacePanel active={activePanel("resoconto")}>
        {matchSection==='scuola_calcio'&&<section aria-label="Soluzione utilizzata dal resoconto" className="mb-3 space-y-1 rounded-lg border p-3 text-xs">
          <strong>Soluzione salvata per la partita: {matchSolutionOptions.find(o=>o.id===savedReportPlan.activeSolutionId)?.label??`${reportPeriods.length} tempi`}</strong>
          <p>{rotationUnits(reportPeriods).map(u=>`${matchPeriodLabel(reportPeriods[u.index].key,u.part,matchPeriodParts(reportPeriods[u.index],!!savedReportPlan.fourthTime).length)}: ${u.minutes} min`).join(' · ')}</p>
          {savedReportPlan.postMatchReportSolutionId&&<p>Effettivi compilati sulla soluzione: {matchSolutionOptions.find(o=>o.id===savedReportPlan.postMatchReportSolutionId)?.label}</p>}
          {reportNeedsReview&&<p role="alert" className="font-semibold text-amber-700">Preparazione ed effettivi da verificare: gli effettivi registrati sono stati conservati. Controlla le differenze prima di confermare il resoconto.</p>}
        </section>}
        {workspace && <h2 className="text-xl font-semibold">Resoconto</h2>}
        {/* Post-match notes */}
        {callupViewer.role === "coach" && canManageMatchPlan && refertoModel &&
          <SchoolMatchReferto key={`${match.id}:${refertoModel}`} matchId={match.id} model={refertoModel} matchTitle={`${homeLabel} – ${awayLabel}`} />}
        {!logisticsOnly&&(canEditPostNotes || isPast || hasPostNotes) && (
          <div className="pt-2 border-t border-border/40">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                <FileText className="w-3 h-3" /> Note post-partita
                {hasPostNotes && <Badge variant="secondary" className="text-[10px] h-5">presenti</Badge>}
              </span>
              {canEditPostNotes && <MatchReportEditFrame inline={!!workspace} open={postMenuOpen}
                onOpenChange={open=>{if(!open||canOpenSavedReport())setPostMenuOpen(open);}} onStart={startPostNoteEditor} existing={hasPostNotes}>
                    <p className="text-xs font-semibold text-muted-foreground">Modifica resoconto</p>
                    {matchSection==='scuola_calcio'&&savedReport.success&&<div className="space-y-2 border-b pb-3 text-xs"><p>Il resoconto esistente resta conservato. Per sostituire la bozza con la preparazione attiva salvata usa il comando seguente; i dati online cambiano solo dopo Salva e conferma resoconto.</p><Button type="button" size="sm" variant="outline" onClick={()=>{if(window.confirm('Ricreare la bozza dalla soluzione attiva salvata? Nella bozza saranno sostituiti formazioni, minutaggi, gol, sostituzioni e note dei tempi. Il resoconto salvato resta invariato finché non confermi il salvataggio.')){setPostReportDraft(prefillReport());}}}>Riparti dalla soluzione salvata</Button></div>}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs gap-1.5"
                        disabled={postFilesLoading} onClick={() => postFileInputRef.current?.click()}
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Carica da dispositivo
                      </Button>
                      <CameraCapture className="h-8 text-xs" disabled={postFilesLoading} onCapture={file => void addPostAttachmentsFromFileList([file])} />
                      <input
                        ref={postFileInputRef}
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png,.webp,image/*,application/pdf"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          void addPostAttachmentsFromFileList(Array.from(e.target.files ?? []));
                          e.target.value = "";
                        }}
                      />
                    </div>
                    {postAttachments.length > 0 && (
                      <div className="rounded-md border border-border/60 bg-muted/20 p-2">
                        <p className="text-[11px] font-medium text-muted-foreground mb-1">Allegati da salvare</p>
                        <div className="flex flex-wrap gap-1.5">
                          {postAttachments.map((attachment, index) => (
                            <div key={index} className="flex min-w-0 items-center gap-1">
                              <span className="break-all text-xs">{attachment.fileName}</span>
                              <Button type="button" variant="ghost" size="sm" disabled={postFilesLoading}
                                onClick={() => setPostAttachments(items => items.filter((_, i) => i !== index))}>Rimuovi</Button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    <div className="space-y-2">
                      <Label className="text-xs text-muted-foreground">Risultato</Label>
                      <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
                        <div className="space-y-1">
                          <span className="block truncate text-[11px] font-medium text-foreground">{clubLabel}</span>
                          <Input
                            type="number"
                            min={0}
                            inputMode="numeric"
                            value={postReportDraft && matchReportScore(postReportDraft) ? matchReportScore(postReportDraft)!.goalsFor : postOwnGoalsValue}
                            readOnly={!!postReportDraft && !!matchReportScore(postReportDraft)}
                            onChange={(e) => setPostOwnGoalsValue(e.target.value)}
                            placeholder="0"
                            className="h-9 text-center text-base font-bold"
                          />
                        </div>
                        <span className="pb-2 text-sm font-bold text-muted-foreground">-</span>
                        <div className="space-y-1">
                          <span className="block truncate text-[11px] font-medium text-foreground">{match.opponent}</span>
                          <Input
                            type="number"
                            min={0}
                            inputMode="numeric"
                            value={postReportDraft && matchReportScore(postReportDraft) ? matchReportScore(postReportDraft)!.goalsAgainst : postOpponentGoalsValue}
                            readOnly={!!postReportDraft && !!matchReportScore(postReportDraft)}
                            onChange={(e) => setPostOpponentGoalsValue(e.target.value)}
                            placeholder="0"
                            className="h-9 text-center text-base font-bold"
                          />
                        </div>
                      </div>
                    </div>
                    {canManageMatchPlan && (
                      postReportDraft ? <MatchReportEditor value={postReportDraft} onChange={setPostReportDraft}
                        players={reportPlayers} limit={reportPlayerLimits} rotation={reportRotation} planned={plannedReport}
                        boundaries={fractionBoundaries} onPendingLineupChange={setPendingReportLineup} /> :
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" variant="outline" size="sm" disabled={!reportPlayers.length} onClick={() => {
                          try { setPostReportDraft(prefillReport()); }
                          catch (error) { toast({ title: (error as Error).message, variant: "destructive" }); }
                        }}>Compila dal piano del mister</Button>
                        <Button type="button" variant="ghost" size="sm" disabled={!reportPlayers.length} onClick={() => setPostReportDraft({
                          version: 1, goals: [], substitutions: [],
                          periods: reportPeriods.map(period => ({ minutes: periodMinutes(period.minutes), starters: [] })),
                          fractionOverrides: fractionBoundaries.map(boundary => boundary.key),
                        })}>Compila manualmente</Button>
                      </div>
                    )}
                    {canManageMatchPlan && usesChampionshipSeason(matchSection) && (
                      <div className="rounded-md border border-border/60 bg-muted/20 p-2 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <Label className="text-xs font-semibold text-muted-foreground">Cartellini e squalifiche</Label>
                          <Badge variant="outline" className="text-[10px]">{planDraft.disciplineCards?.length ?? 0}</Badge>
                        </div>
                        {(planDraft.disciplineCards ?? []).length > 0 && (
                          <div className="space-y-1">
                            {(planDraft.disciplineCards ?? []).map((card) => {
                              const player = sortedTeamPlayers.find((p) => p.id === card.playerId);
                              const suspensionLabel =
                                card.cardType === "rosso" || card.cardType === "doppio_giallo"
                                  ? ` · squalifica ${card.suspensionGames ?? 1} giorn.`
                                  : "";
                              return (
                                <div key={card.id} className="flex items-center justify-between gap-2 rounded border bg-background px-2 py-1 text-xs">
                                  <span className="min-w-0 truncate">
                                    {player ? `${player.lastName} ${player.firstName}` : "Giocatore"} · {card.cardType.replace(/_/g, " ")} · {card.reason.replace(/_/g, " ")}
                                    {suspensionLabel}
                                    {card.notes ? ` · ${card.notes}` : ""}
                                  </span>
                                  <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-[10px]" onClick={() => removeDisciplineCard(card.id)}>
                                    Rimuovi
                                  </Button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_120px_150px]">
                          <Select
                            value={disciplineDraft.playerId ? String(disciplineDraft.playerId) : ""}
                            onValueChange={(value) => setDisciplineDraft((prev) => ({ ...prev, playerId: Number(value) }))}
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue placeholder="Giocatore" />
                            </SelectTrigger>
                            <SelectContent>
                              {sortedTeamPlayers.map((player) => (
                                <SelectItem key={player.id} value={String(player.id)}>
                                  {player.lastName} {player.firstName}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Select
                            value={disciplineDraft.cardType}
                            onValueChange={(value) =>
                              setDisciplineDraft((prev) => ({
                                ...prev,
                                cardType: value as MatchDisciplineCard["cardType"],
                                suspensionGames: value === "rosso" || value === "doppio_giallo" ? prev.suspensionGames ?? 1 : null,
                              }))
                            }
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="giallo">Giallo</SelectItem>
                              <SelectItem value="doppio_giallo">Doppio giallo</SelectItem>
                              <SelectItem value="rosso">Rosso</SelectItem>
                            </SelectContent>
                          </Select>
                          <Select
                            value={disciplineDraft.reason}
                            onValueChange={(value) => setDisciplineDraft((prev) => ({ ...prev, reason: value as MatchDisciplineCard["reason"] }))}
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="proteste">Proteste</SelectItem>
                              <SelectItem value="fallo_di_gioco">Fallo di gioco</SelectItem>
                              <SelectItem value="altro">Altro</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[120px_1fr_auto]">
                          <Input
                            type="number"
                            min={1}
                            className="h-8 text-xs"
                            value={disciplineDraft.suspensionGames ?? ""}
                            disabled={disciplineDraft.cardType === "giallo"}
                            onChange={(e) => setDisciplineDraft((prev) => ({ ...prev, suspensionGames: e.target.value ? Number(e.target.value) : null }))}
                            placeholder="Giornate"
                          />
                          <Input
                            className="h-8 text-xs"
                            value={disciplineDraft.notes ?? ""}
                            onChange={(e) => setDisciplineDraft((prev) => ({ ...prev, notes: e.target.value }))}
                            placeholder="Nota / giudice sportivo"
                          />
                          <Button type="button" size="sm" className="h-8 text-xs" disabled={!disciplineDraft.playerId} onClick={addDisciplineCard}>
                            Aggiungi
                          </Button>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          Il 4° giallo genera automaticamente una giornata di squalifica. Rosso e doppio giallo usano le giornate indicate.
                        </p>
                      </div>
                    )}
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Spazio note</Label>
                      <Textarea
                        value={postNoteValue}
                        onChange={(e) => setPostNoteValue(e.target.value)}
                        placeholder="Es: analisi gara, aspetti da migliorare, osservazioni..."
                        rows={4}
                        className="text-xs resize-none"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <Button type="button" size="sm" variant="ghost" className="h-8 text-xs" disabled={postFilesLoading} onClick={() => setPostMenuOpen(false)}>
                        Annulla
                      </Button>
                      <Button type="button" size="sm" className="h-8 text-xs gap-1.5" disabled={patch.isPending || pendingReportLineup || postFilesLoading} onClick={savePostNotes}>
                        <CheckCircle className="w-3.5 h-3.5" />
                        {workspace ? "Salva e conferma resoconto" : "Salva"}
                      </Button>
                    </div>
              </MatchReportEditFrame>}
            </div>
            {workspace && !postMenuOpen && match.result && <p className="my-3 text-right text-sm">Risultato finale <strong>{match.result}</strong></p>}
            {workspace && reportRotation && !postMenuOpen && <MatchReportLineups rotation={reportRotation} report={savedReport.success ? savedReport.data : undefined} players={reportPlayers} />}
            {workspace && reportRotation && !postMenuOpen && <p className="my-2 text-sm text-muted-foreground">
              {reportRotation.reportConfirmed ? reviewedReport.success ? "Effettivi avallati con correzioni del dirigente." : "Effettivi confermati dal dirigente."
                : reportRotation.hasReport ? "In attesa della verifica del dirigente." : "Minuti effettivi da registrare."}
            </p>}
            {postView.note ? (
              <p className="text-sm bg-muted/40 rounded-md px-3 py-2 italic text-foreground/80 leading-relaxed">
                {postView.note}
              </p>
            ) : hasPostNotes ? null : canEditPostNotes ? null : (
              <p className="text-xs text-muted-foreground italic">Nessuna nota inserita.</p>
            )}
            {postView.attachments.length > 0 && (
              <ul className="mt-2 space-y-1" aria-label="Allegati del resoconto">
                {postView.attachments.map((attachment, index) => <li key={index} className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="break-all">{attachment.fileName}</span>
                  {attachment.fileData ? <Button type="button" size="sm" variant="outline" onClick={() => {
                    try { downloadDocument(attachment.fileData!, attachment.fileName); }
                    catch (error) { toast({ title: "Impossibile scaricare l’allegato", description: (error as Error).message, variant: "destructive" }); }
                  }}>Scarica</Button> : <span className="text-muted-foreground">File non disponibile</span>}
                </li>)}
              </ul>
            )}
            {canViewMatchPlan && savedReport.success && (
              <div className="mt-2 space-y-3 rounded-md border p-3">
                <MatchReportSummary report={savedReport.data} players={reportPlayers} limit={reportPlayerLimits}
                  rotation={workspace ? reportRotation : undefined} manualChangesOnly={!!workspace} />
                {review?.confirmedAt && (reviewedReport.success || review.notes) && <MatchReportReviewSummary
                  report={savedReport.data} reviewed={reviewedReport.success ? reviewedReport.data : savedReport.data}
                  players={reportPlayers} limit={reportPlayerLimits} rotation={reportRotation} notes={review.notes} />}
              </div>
            )}
          </div>
        )}
        </MatchWorkspacePanel>
    </>;
  }

  return (<>
    {workspace ? (
      <div className={cn("mx-auto max-w-6xl space-y-4",workspaceSection==="schieramenti"&&"match-lineup-workspace")}>
        <header ref={workspaceHeader} data-testid="match-workspace-header" className="relative space-y-2 rounded-xl border bg-background p-3 shadow-sm sm:p-4 lg:sticky lg:top-0 lg:z-20">
          <Button type="button" variant="ghost" size="sm" className="gap-2 pl-0" onClick={workspace.onBack}>
            <ArrowLeft className="h-4 w-4" /> Torna al calendario
          </Button>
          <h1 className="break-words text-xl font-semibold leading-tight sm:text-2xl">{homeLabel} – {awayLabel}</h1>
          <p className="text-sm text-muted-foreground">
            {teamName} · {format(matchDate, "EEE d MMM yyyy · HH:mm", { locale: itLocale })} · {isHome ? "Casa" : "Trasferta"}
            {isPostponedOriginalView && " · Rinviata"}{isRecoveryView && " · Recupero"}
          </p>
          <nav aria-label="Sezioni della partita" className="hidden flex-wrap gap-2 sm:flex">
            {workspaceSections.map(section => <Button key={section.id} type="button" size="sm"
              variant={workspaceSection === section.id ? "secondary" : "ghost"}
              aria-current={workspaceSection === section.id ? "page" : undefined}
              onClick={() => switchWorkspaceSection(section.id)}>{section.label}</Button>)}
          </nav>
          <label className="flex items-center gap-3 text-sm sm:hidden">Sezione
            <select aria-label="Sezione della partita" className="min-w-0 flex-1 rounded-md border bg-muted px-3 py-2 font-medium" value={workspaceSection}
              onChange={event => switchWorkspaceSection(event.target.value as MatchWorkspaceSection)}>
              {workspaceSections.map(section => <option key={section.id} value={section.id}>{section.label}</option>)}
            </select>
          </label>
        </header>
        <div className="match-workspace-body min-w-0 space-y-3 rounded-xl border bg-card p-3 sm:p-5">{body}</div>
      </div>
    ) : (
      <Card ref={cardRef} id={`match-${match.id}`} className={cn("compact-match-card min-w-0 max-w-full", statusColor,
        bulkSelectEnabled && bulkSelected && "ring-2 ring-primary/50 ring-offset-2 ring-offset-background")}>
        <CardContent className="p-0">
        <CompactMatchHeading preparationStatus={logisticsOnly?undefined:preparation} nextMatch={nextMatch} date={match.date} home={homeLabel} away={awayLabel} result={match.result}
          selection={bulkSelectEnabled && onBulkToggle ? <Checkbox checked={!!bulkSelected} onCheckedChange={()=>onBulkToggle()} aria-label="Seleziona partita per azioni di gruppo"/> : undefined}
          metadata={<><span className="match-location-tag rounded border bg-muted/30">{isHome ? "Casa" : "Trasferta"}</span>{match.competition&&<span><Trophy/>{match.competition}</span>}{match.location&&<span><MapPin/>{match.location}</span>}{match.isPostponed&&<span className="text-amber-700 dark:text-amber-400"><AlertTriangle/>Rinviata · {match.rescheduleTbd ? "recupero da concordare" : match.rescheduleDate ? format(new Date(match.rescheduleDate),"d MMM yyyy · HH:mm",{locale:itLocale}) : "data recupero non definita"}</span>}{isRecoveryView&&<span className="text-emerald-700 dark:text-emerald-400"><RotateCcw/>Recupero{match.__originalDate ? " del " + format(new Date(match.__originalDate),"d MMM yyyy",{locale:itLocale}) : ""}</span>}{!isPast&&!match.isPostponed&&<span className="text-primary"><Clock/>In programma</span>}</>}
          indicators={logisticsOnly?undefined:onOpenMatch ? (canViewMatchPlan && (callupsLoaded || match.callupCount!==undefined) ? <span><ListChecks/>{callupsLoaded?selectedPlayerIds.size:match.callupCount} convocati</span> : undefined) : <>{canViewMatchPlan&&<span><ListChecks/>Convocati: {callupsLoaded ? selectedPlayerIds.size : match.callupCount??"…"}</span>}{(canEditPreNotes||match.preMatchNotes)&&<span><ClipboardList/>Pre: {match.preMatchNotes ? "presenti" : "—"}</span>}{(canEditPostNotes||isPast||hasPostNotes)&&<span><FileText/>Post: {hasPostNotes ? "presenti" : "—"}{postView.attachments.length>0 ? " · " + postView.attachments.length + " allegati" : ""}</span>}{canViewMatchPlan&&!canManageMatchPlan&&<span className="ml-auto rounded border px-1.5 py-0.5 text-[10px]">Solo lettura piano</span>}</>}
          actions={<><Button type="button" size="sm" variant="outline" className="h-8 gap-1.5 px-2 text-xs" aria-label={logisticsOnly?"Modifica programma":onOpenMatch ? "Apri partita" : detailsOpen ? "Chiudi scheda partita" : "Apri scheda partita"} onClick={logisticsOnly?()=>{setDetailsOpen(true);setEditingSchedule(true);}:onOpenMatch ?? (()=>{setDetailsOpen(!detailsOpen);if(!detailsOpen&&canManageMatchPlan)setPlanOpen(true);})}><Eye className="h-3.5 w-3.5"/><span className={onOpenMatch ? "whitespace-nowrap" : "match-open-label"}>{logisticsOnly?"Modifica programma":onOpenMatch ? "Apri partita" : detailsOpen ? "Chiudi scheda" : "Apri scheda"}</span></Button>
          {cardActions && <Popover open={actionsOpen} onOpenChange={setActionsOpen}><PopoverTrigger asChild><Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label="Azioni partita"><MoreHorizontal className="h-4 w-4"/></Button></PopoverTrigger><PopoverContent align="end" className="w-56 space-y-1 p-2">
            {canEditSchedule&&<Button type="button" variant="ghost" className="h-8 w-full justify-start text-xs" onClick={()=>{setDetailsOpen(true);setEditingSchedule(true);setActionsOpen(false);}}><Pencil className="mr-2 h-3.5 w-3.5"/>Modifica data e luogo</Button>}
            {canViewMatchPlan&&<Button type="button" variant="ghost" className="h-8 w-full justify-start text-xs" disabled={exportingCallupPdf} onClick={()=>{setDetailsOpen(true);setActionsOpen(false);void exportCallupPdf();}}><Download className="mr-2 h-3.5 w-3.5"/>Export convocazione</Button>}
            {!logisticsOnly&&<Button type="button" variant="ghost" className="h-8 w-full justify-start text-xs" onClick={()=>{setDetailsOpen(true);setActionsOpen(false);}}><FileText className="mr-2 h-3.5 w-3.5"/>Note e altre azioni</Button>}
          </PopoverContent></Popover>}</>}
        />
          {!onOpenMatch && <CompactMatchDetails open={detailsOpen} onOpenChange={setDetailsOpen}>{body}</CompactMatchDetails>}
        </CardContent>
      </Card>
    )}
    <Dialog open={!!lineupDialog} onOpenChange={(open) => !open && setLineupDialog(null)}>
      <DialogContent className="max-w-6xl max-h-[90vh] overflow-auto">
        <DialogHeader>
          <DialogTitle>
            {lineupReadOnly ? "Anteprima schieramento" : "Prepara schieramento"}
            {lineupPeriod ? ` - ${lineupPeriod.label}` : ""}
          </DialogTitle>
          <DialogDescription>
            Lavagna essenziale per modulo, titolari e riserve del tempo selezionato.
          </DialogDescription>
        </DialogHeader>
        {lineupDialog && lineupPeriod && (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-4">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <ScrollableSelect
                  value={lineupDialog.module}
                  disabled
                  className="h-9 rounded-md border border-input bg-muted/30 px-2 text-sm text-muted-foreground"
                >
                  <option value="">Modulo base ({lineupFormat})</option>
                  {lineupModuleOptions.map((module) => (
                    <option key={module} value={module}>{module}</option>
                  ))}
                </ScrollableSelect>
                <div className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1.5 text-xs text-emerald-800">
                  Rilevato: <span className="font-semibold">{lineupDetectedModule || "posiziona i titolari"}</span>
                </div>
                <div className="ml-auto flex flex-wrap items-center gap-1 rounded-md border bg-background p-1">
                  {(["select", "pen", "arrow"] as const).map((tool) => (
                    <Button
                      key={tool}
                      type="button"
                      variant={lineupDialog.tool === tool ? "default" : "ghost"}
                      size="sm"
                      className="h-7 px-2 text-xs"
                      disabled={lineupReadOnly}
                      onClick={() => setLineupDialog((prev) => prev ? { ...prev, tool, activeDrawing: null, selectedPlayerId: null, optionsOpen: tool !== "select" } : prev)}
                    >
                      {tool === "select" ? "Seleziona" : tool === "pen" ? "Disegna" : "Freccia"}
                    </Button>
                  ))}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    disabled={lineupReadOnly || lineupDialog.drawings.length === 0}
                    onClick={() => setLineupDialog((prev) => prev ? { ...prev, drawings: [], activeDrawing: null, selectedDrawingId: null } : prev)}
                  >
                    Pulisci
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    disabled={lineupReadOnly || !lineupDialog.selectedDrawingId}
                    onClick={() => setLineupDialog((prev) => prev ? {
                      ...prev,
                      drawings: prev.drawings.filter((drawing) => drawing.id !== prev.selectedDrawingId),
                      selectedDrawingId: null,
                    } : prev)}
                  >
                    Elimina
                  </Button>
                  <span className="mx-1 h-5 w-px bg-border" />
                  {lineupColors.map((color) => (
                    <button
                      key={color}
                      type="button"
                      aria-label={`Colore ${color}`}
                      disabled={lineupReadOnly}
                      onClick={() => setLineupDialog((prev) => prev ? { ...prev, color } : prev)}
                      className={cn(
                        "h-5 w-5 rounded-full border shadow-sm",
                        lineupDialog.color === color ? "ring-2 ring-primary ring-offset-1" : "border-muted-foreground/30",
                      )}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>
              </div>
              {!lineupReadOnly && lineupDialog.tool !== "select" && lineupDialog.optionsOpen && (
                <div className="absolute z-30 mt-[-6px] w-[280px] rounded-lg border bg-white p-3 text-xs shadow-xl">
                  {lineupDialog.tool === "arrow" && (
                    <div className="space-y-2">
                      <label className="block font-semibold text-slate-700">
                        Tracciato
                        <ScrollableSelect
                          value={lineupDialog.geometry}
                          className="mt-1 h-8 w-full rounded-md border bg-white px-2 text-xs"
                          onValueChange={(e) => setLineupDialog((prev) => prev ? { ...prev, geometry: e as LineupDrawing["geometry"] } : prev)}
                        >
                          <option value="freehand">Mano libera</option>
                          <option value="straight">Retta</option>
                          <option value="conduzione-freehand">Conduzione libera</option>
                          <option value="conduzione-straight">Conduzione retta</option>
                        </ScrollableSelect>
                      </label>
                      <label className="block font-semibold text-slate-700">
                        Punte
                        <ScrollableSelect
                          value={lineupDialog.arrowHeads}
                          className="mt-1 h-8 w-full rounded-md border bg-white px-2 text-xs"
                          onValueChange={(e) => setLineupDialog((prev) => prev ? { ...prev, arrowHeads: e as LineupDrawing["arrowHeads"] } : prev)}
                        >
                          <option value="end">Verso la fine</option>
                          <option value="start">Verso l'inizio</option>
                          <option value="both">Entrambe le estremita</option>
                          <option value="none">Senza punta</option>
                        </ScrollableSelect>
                      </label>
                    </div>
                  )}
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <label className="font-semibold text-slate-700">
                      Linea
                      <ScrollableSelect
                        value={lineupDialog.lineStyle}
                        className="mt-1 h-8 w-full rounded-md border bg-white px-2 text-xs"
                        onValueChange={(e) => setLineupDialog((prev) => prev ? { ...prev, lineStyle: e as LineupDrawing["lineStyle"] } : prev)}
                      >
                        <option value="solid">Continua</option>
                        <option value="dashed" disabled={isLineupConduzioneGeometry(lineupDialog.geometry)}>Tratteggio</option>
                      </ScrollableSelect>
                    </label>
                    <label className="font-semibold text-slate-700">
                      Spessore
                      <ScrollableSelect
                        value={lineupDialog.lineWidth}
                        className="mt-1 h-8 w-full rounded-md border bg-white px-2 text-xs"
                        onValueChange={(e) => setLineupDialog((prev) => prev ? { ...prev, lineWidth: Number(e) } : prev)}
                      >
                        {[2, 3, 4, 5].map((width) => (
                          <option key={width} value={width}>{width}</option>
                        ))}
                      </ScrollableSelect>
                    </label>
                  </div>
                </div>
              )}

              <div
                data-lineup-pitch
                className="relative mx-auto aspect-[10/16] min-h-[560px] w-full max-w-[560px] overflow-hidden rounded-lg border-4 border-green-300 bg-green-700"
                onPointerDown={(event) => {
                  if (lineupDialog.tool === "select") {
                    setLineupDialog((prev) => prev ? { ...prev, selectedPlayerId: null, selectedDrawingId: null } : prev);
                  }
                  if (lineupReadOnly || lineupDialog.tool === "select") return;
                  const point = lineupPitchPoint(event);
                  const drawing: LineupDrawing = {
                    id: `draw-${Date.now()}`,
                    tool: lineupDialog.tool,
                    color: lineupDialog.color,
                    width: lineupDialog.lineWidth,
                    lineStyle: isLineupConduzioneGeometry(lineupDialog.geometry) ? "solid" : lineupDialog.lineStyle,
                    arrowHeads: lineupDialog.tool === "arrow" ? lineupDialog.arrowHeads : "none",
                    geometry: lineupDialog.tool === "arrow" ? lineupDialog.geometry : "freehand",
                    points: [point],
                  };
                  setLineupDialog((prev) => prev ? { ...prev, activeDrawing: drawing, selectedDrawingId: null, selectedPlayerId: null } : prev);
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={(event) => {
                  if (lineupReadOnly || !lineupDialog.activeDrawing) return;
                  const point = lineupPitchPoint(event);
                  setLineupDialog((prev) => {
                    if (!prev?.activeDrawing) return prev;
                    const points = prev.activeDrawing.tool === "arrow"
                      ? (isLineupStraightGeometry(prev.activeDrawing.geometry)
                        ? [prev.activeDrawing.points[0], point]
                        : [...prev.activeDrawing.points, point])
                      : [...prev.activeDrawing.points, point];
                    return { ...prev, activeDrawing: { ...prev.activeDrawing, points } };
                  });
                }}
                onPointerUp={(event) => {
                  if (lineupReadOnly || !lineupDialog.activeDrawing) return;
                  setLineupDialog((prev) => {
                    if (!prev?.activeDrawing) return prev;
                    const drawing = finishLineupDrawing(prev.activeDrawing);
                    return {
                      ...prev,
                      drawings: drawing.points.length >= 2 ? [...prev.drawings, drawing] : prev.drawings,
                      activeDrawing: null,
                    };
                  });
                  event.currentTarget.releasePointerCapture(event.pointerId);
                }}
              >
                <div className="absolute inset-[4%] rounded-lg border-2 border-white/70" />
                <div className="absolute left-[4%] top-1/2 h-0.5 w-[92%] bg-white/60" />
                <div className="absolute left-1/2 top-1/2 h-[13%] w-[22%] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/60" />
                <div className="absolute bottom-[4%] left-[30%] h-[17%] w-[40%] border-2 border-b-0 border-white/60" />
                <div className="absolute left-[30%] top-[4%] h-[17%] w-[40%] border-2 border-t-0 border-white/60" />
                <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none">
                  <defs>
                    <marker id="lineup-arrow-head" markerWidth="5" markerHeight="5" refX="4" refY="2.5" orient="auto">
                      <path d="M 0 0 L 5 2.5 L 0 5 z" fill="context-stroke" />
                    </marker>
                  </defs>
                  {[...lineupDialog.drawings, ...(lineupDialog.activeDrawing ? [lineupDialog.activeDrawing] : [])].map((drawing) => {
                    if (drawing.points.length < 2) return null;
                    const displayPoints = lineupPointsToPortrait(drawing.points);
                    const straightDrawing = drawing.tool === "arrow" && isLineupStraightGeometry(drawing.geometry);
                    const d = isLineupConduzioneGeometry(drawing.geometry)
                      ? lineupConduzionePath(displayPoints, straightDrawing, Math.max(1.2, (drawing.width ?? 3) * 0.45))
                      : lineupDrawingPath(displayPoints, straightDrawing);
                    const selected = lineupDialog.selectedDrawingId === drawing.id;
                    const arrowFrom = displayPoints.length > 1 ? displayPoints[displayPoints.length - 2] : displayPoints[0];
                    const arrowTip = displayPoints[displayPoints.length - 1];
                    return (
                      <g key={drawing.id}>
                        <path d={d} fill="none" stroke="rgba(15,23,42,0.24)" strokeWidth={(drawing.width ?? 3) * 1.15} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" strokeDasharray={drawing.lineStyle === "dashed" ? "8 6" : undefined} />
                        <path
                          d={d}
                          fill="none"
                          stroke={drawing.color}
                          strokeWidth={(drawing.width ?? 3) * (selected ? 0.72 : 0.6)}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          vectorEffect="non-scaling-stroke"
                          className={cn(!lineupReadOnly && lineupDialog.tool === "select" && "pointer-events-auto cursor-move")}
                          opacity={selected ? 1 : 0.96}
                          strokeDasharray={drawing.lineStyle === "dashed" ? "8 6" : undefined}
                          onPointerDown={(event) => {
                            if (lineupReadOnly || lineupDialog.tool !== "select") return;
                            event.stopPropagation();
                            const point = lineupPitchPoint(event as any);
                            setLineupDialog((prev) => prev ? {
                              ...prev,
                              selectedDrawingId: drawing.id,
                              selectedPlayerId: null,
                              drawingDrag: { id: drawing.id, last: point },
                            } : prev);
                            (event.currentTarget as SVGPathElement).setPointerCapture(event.pointerId);
                          }}
                          onPointerMove={(event) => {
                            if (lineupReadOnly || lineupDialog.tool !== "select" || lineupDialog.drawingDrag?.id !== drawing.id) return;
                            event.stopPropagation();
                            const point = lineupPitchPoint(event as any);
                            const dx = point.x - lineupDialog.drawingDrag.last.x;
                            const dy = point.y - lineupDialog.drawingDrag.last.y;
                            setLineupDialog((prev) => {
                              if (!prev?.drawingDrag || prev.drawingDrag.id !== drawing.id) return prev;
                              return {
                                ...prev,
                                drawingDrag: { id: drawing.id, last: point },
                                drawings: prev.drawings.map((item) =>
                                  item.id === drawing.id
                                    ? { ...item, points: item.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) }
                                    : item,
                                ),
                              };
                            });
                          }}
                          onPointerUp={(event) => {
                            if (lineupReadOnly) return;
                            event.stopPropagation();
                            setLineupDialog((prev) => prev ? { ...prev, drawingDrag: null } : prev);
                            (event.currentTarget as SVGPathElement).releasePointerCapture(event.pointerId);
                          }}
                        />
                        {drawing.tool === "arrow" && (drawing.arrowHeads === "end" || drawing.arrowHeads === "both") && (
                          <path d={lineupArrowHeadPath(arrowTip, arrowFrom, Math.max(2.5, (drawing.width ?? 3) * 0.95))} fill="none" stroke={drawing.color} strokeWidth={(drawing.width ?? 3) * 0.42} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                        )}
                        {drawing.tool === "arrow" && (drawing.arrowHeads === "start" || drawing.arrowHeads === "both") && (
                          <path d={lineupArrowHeadPath(displayPoints[0], displayPoints[1] ?? arrowTip, Math.max(2.5, (drawing.width ?? 3) * 0.95))} fill="none" stroke={drawing.color} strokeWidth={(drawing.width ?? 3) * 0.42} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                        )}
                      </g>
                    );
                  })}
                </svg>
                {lineupSlots.map((slot, idx) => {
                  const candidatePlayerId = orderedDialogStarters[idx] ?? null;
                  const playerId = candidatePlayerId;
                  const dataIndex = playerId===null?idx:lineupStarters.indexOf(playerId);
                  const player = playerId ? convokedById.get(playerId) : null;
                  const position = playerId ? lineupDialog.positions[String(playerId)] ?? slot : slot;
                  const displayPosition = lineupPointToPortrait(position);
                  return (
                    <div
                      key={`lineup-slot-${idx}`}
                      className={cn(
                        "absolute flex w-28 -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1",
                        !lineupReadOnly && lineupDialog.tool === "select" && playerId && "cursor-grab active:cursor-grabbing",
                      )}
                      style={{ left: `${displayPosition.x}%`, top: `${displayPosition.y}%` }}
                      draggable={!lineupReadOnly && lineupDialog.tool === "select" && !!playerId}
                      onDragStart={(event) => {
                        if (!playerId) return;
                        event.dataTransfer.setData("application/x-lineup-player", String(playerId));
                      }}
                      onDragEnd={(event) => {
                        if (!playerId || lineupReadOnly) return;
                        const rect = event.currentTarget.parentElement?.getBoundingClientRect();
                        if (!rect) return;
                        const x = Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100));
                        const y = Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100));
                        const position = lineupPointFromPortrait({ x, y });
                        setLineupDialog((prev) => prev ? {
                          ...prev,
                          positions: { ...prev.positions, [String(playerId)]: position },
                        } : prev);
                      }}
                      onClick={(event) => {
                        if (!playerId || lineupReadOnly || lineupDialog.tool !== "select") return;
                        event.stopPropagation();
                        setLineupDialog((prev) => prev ? { ...prev, selectedPlayerId: playerId, selectedDrawingId: null } : prev);
                      }}
                    >
                      <div className={cn(
                        "flex h-9 w-9 items-center justify-center rounded-full border-2 border-white text-xs font-bold text-white shadow",
                        slot.role === "goalkeeper" ? "bg-yellow-500" : "bg-blue-500",
                      )}>
                        {player?.jerseyNumber ?? (slot.role === "goalkeeper" ? "GK" : idx + 1)}
                      </div>
                      {player && (
                        <span className="max-w-20 truncate rounded bg-black/45 px-1 py-0.5 text-[10px] font-semibold text-white">
                          {shortPlayerLabel(player)}
                        </span>
                      )}
                      {lineupDialog.selectedPlayerId === playerId && player && !lineupReadOnly && (
                        <div
                          className="absolute left-1/2 top-10 z-20 w-48 -translate-x-1/2 rounded-lg border bg-white p-2 text-[11px] shadow-xl"
                          onClick={(event) => event.stopPropagation()}
                          onMouseDown={(event) => event.stopPropagation()}
                          onPointerDown={(event) => event.stopPropagation()}
                          onPointerUp={(event) => event.stopPropagation()}
                        >
                          <p className="mb-1 truncate font-semibold text-slate-900">{player.firstName} {player.lastName}</p>
                          <ScrollableSelect
                            className="h-7 w-full rounded border bg-white px-1 text-[11px]"
                            value={String(playerId)}
                            onClick={(event) => event.stopPropagation()}
                            onMouseDown={(event) => event.stopPropagation()}
                            onPointerDown={(event) => event.stopPropagation()}
                            onPointerUp={(event) => event.stopPropagation()}
                            onValueChange={(e) => {
                              const nextId = e ? Number(e) : null;
                              setLineupDialog((prev) => {
                                if (!prev) return prev;
                                return {
                                  ...prev,
                                  selectedPlayerId: nextId,
                                  ...(slot.role==="goalkeeper"?{lineupGoalkeeperId:nextId}:{}),
                                  lineupPlayerIds: replaceLineupPlayerAtSlot(prev.lineupPlayerIds, Math.max(0, dataIndex), playerId, nextId),
                                  lineupStarterCount: prev.lineupStarterCount == null || playerId ? prev.lineupStarterCount : Math.min(lineupLimit, prev.lineupStarterCount + 1),
                                };
                              });
                            }}
                          >
                            {lineupAvailablePlayers
                               .filter((p) => slot.role === "goalkeeper" || p.id!==dialogKeeper || p.id===playerId)
                              .map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.jerseyNumber ? `${p.jerseyNumber} - ` : ""}{p.firstName} {p.lastName}
                              </option>
                            ))}
                          </ScrollableSelect>
                          <button
                            type="button"
                            className="mt-1 w-full rounded bg-red-50 px-2 py-1 font-semibold text-red-700 hover:bg-red-100"
                            onClick={() => setLineupDialog((prev) => prev ? {
                              ...prev,
                              selectedPlayerId: null,
                              lineupPlayerIds: replaceLineupPlayerAtSlot(prev.lineupPlayerIds, Math.max(0, dataIndex), playerId, null),
                              lineupStarterCount: prev.lineupStarterCount == null ? undefined : Math.max(0, prev.lineupStarterCount - 1),
                            } : prev)}
                          >
                            Rimuovi dallo slot
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="space-y-3">
              <div className="rounded-lg border bg-muted/20 p-3">
                <p className="text-sm font-semibold">Titolari</p>
                <div className="mt-2 max-h-48 space-y-1 overflow-auto">
                  {lineupStarterPlayers.length > 0 ? lineupStarterPlayers.map((player) => (
                    <div key={`lineup-starter-${player.id}`} className="flex items-center justify-between rounded border bg-background px-2 py-1 text-xs">
                      <span className="truncate">{player.jerseyNumber ? `${player.jerseyNumber} - ` : ""}{player.firstName} {player.lastName}</span>
                      <span className={cn(
                        "ml-2 rounded px-1.5 py-0.5 text-[10px] font-semibold",
                        player.id===dialogKeeper ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800",
                      )}>
                        {player.id===dialogKeeper ? "GK" : "Titolare"}
                      </span>
                    </div>
                  )) : (
                    <p className="text-xs text-muted-foreground">Nessun titolare selezionato.</p>
                  )}
                </div>
              </div>
              <div className="rounded-lg border bg-muted/20 p-3">
                <p className="text-sm font-semibold">Riserve</p>
                <div className="mt-2 max-h-48 space-y-1 overflow-auto">
                  {lineupReserves.length > 0 ? lineupReserves.map((id) => {
                    const player = convokedById.get(id);
                    if (!player) return null;
                    return (
                      <div key={`lineup-reserve-${id}`} className="flex items-center justify-between rounded border bg-background px-2 py-1 text-xs">
                        <span className="truncate">{player.jerseyNumber ? `${player.jerseyNumber} - ` : ""}{player.firstName} {player.lastName}</span>
                        {!lineupReadOnly && (
                          <button
                            type="button"
                            className="text-muted-foreground hover:text-destructive"
                            onClick={() => setLineupDialog((prev) => prev ? { ...prev, lineupPlayerIds: prev.lineupPlayerIds.filter((pid) => pid !== id) } : prev)}
                          >
                            Rimuovi
                          </button>
                        )}
                      </div>
                    );
                  }) : (
                    <p className="text-xs text-muted-foreground">Nessuna riserva selezionata.</p>
                  )}
                </div>
              </div>
              {!lineupReadOnly && (
                <div className="rounded-lg border bg-muted/20 p-3">
                  <p className="text-sm font-semibold">Aggiungi convocato</p>
                  <div className="mt-2 max-h-56 space-y-1 overflow-auto">
                    {lineupAvailablePlayers.filter((p) => !lineupSelected.has(p.id)).map((player) => (
                      <button
                        key={`lineup-add-${player.id}`}
                        type="button"
                        className="flex w-full items-center justify-between rounded border bg-background px-2 py-1 text-left text-xs hover:bg-muted"
                        onClick={() => setLineupDialog((prev) => prev ? { ...prev, lineupPlayerIds: [...prev.lineupPlayerIds, player.id] } : prev)}
                      >
                        <span>{player.jerseyNumber ? `${player.jerseyNumber} - ` : ""}{player.firstName} {player.lastName}</span>
                        <span className="text-muted-foreground">aggiungi</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {lineupPeriod.boardUrl && (
                <Button type="button" variant="outline" size="sm" asChild>
                  <a href={lineupPeriod.boardUrl}>Apri lavagna tattica completa</a>
                </Button>
              )}
            </div>
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setLineupDialog(null)}>
            Chiudi
          </Button>
          {!lineupReadOnly && (
            <Button type="button" onClick={saveLineupDialog}>
              Salva schieramento
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={!!previewBoard} onOpenChange={(open) => !open && setPreviewBoard(null)}>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-1rem)] max-w-6xl overflow-y-auto p-0">
        <DialogHeader className="px-4 pt-4">
          <DialogTitle>{previewBoard?.boardTitle ?? "Lavagna partita"}</DialogTitle>
          <DialogDescription>Anteprima collegata a {previewBoard?.label ?? "tempo partita"}.</DialogDescription>
        </DialogHeader>
        {previewBoard?.boardUrl ? (
          <iframe
            title={previewBoard.boardTitle ?? "Anteprima lavagna"}
            src={previewBoard.boardUrl}
            className="h-[72vh] w-full border-0"
          />
        ) : previewBoard ? (
          <div className="mx-auto w-full max-w-xl px-3 pb-4">
            <MatchDraftLineupPreview
              period={previewBoard}
              matchFormat={matchFormat}
              selectedIds={selectedPlayerIds}
              playersById={convokedById}
            />
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
    </>
  );
}

interface TeamCalendarProps { overrideTeamId?: number; detailMatchId?: number; }

export default function TeamCalendar(props: TeamCalendarProps = {}) {
  return <TechnicalTeamCalendar {...props}/>;
}
function TechnicalTeamCalendar({ overrideTeamId, detailMatchId }: TeamCalendarProps = {}) {
  const tournamentSocietyChoice = useTournamentSocietyChoice();
  const [, legacyParams] = useRoute("/calendari/:teamId");
  const [, scuolaCalcioParams] = useRoute("/scuola-calcio/calendari/:teamId");
  const [, settoreGiovanileParams] = useRoute("/settore-giovanile/calendari/:teamId");
  const [, primaSquadraParams] = useRoute("/prima-squadra/calendari/:teamId");
  const [calendarPath, setLocation] = useLocation();
  const search = useSearch();
  const calendarRef = useRef<HTMLDivElement>(null);
  const calendarScroll = useRef<number | null>(null);
  const { role, user, section } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: myClub } = useGetMyClub();
  const clubLabel = myClub?.name?.trim() || CLUB_NAME;
  const clubImportAliases = useMemo(() => {
    const club = myClub as { name?: string | null; legalName?: string | null } | null | undefined;
    return [club?.name, club?.legalName]
      .map((value) => String(value ?? "").trim())
      .filter((value, index, list) => value.length >= 3 && list.findIndex((item) => item.toLowerCase() === value.toLowerCase()) === index);
  }, [myClub]);
  const importFileRef = useRef<HTMLInputElement>(null);
  const importPdfFileRef = useRef<HTMLInputElement>(null);
  const importTournamentImageRef = useRef<HTMLInputElement>(null);
  const importTournamentProgramRef = useRef<HTMLInputElement>(null);
  const importTournamentProgramCloneRef = useRef<HTMLInputElement>(null);
  const importTournamentSmartInternalRef = useRef<HTMLInputElement>(null);
  const importTournamentAiRef = useRef<HTMLInputElement>(null);
  const [tournamentReadingReview,setTournamentReadingReview]=useState<MatchPdfImportResult['readingReview']>();
  /** Evita di azzerare il file PDF quando si passa dal filtro al dialog scelta sezione. */
  const pdfKeepPendingWhilePickerRef = useRef(false);
  const pdfImportModeRef = useRef<"federation" | "tournament">("federation");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewRows, setPreviewRows] = useState<MatchImportRow[]>([]);
  const [selectedRows, setSelectedRows] = useState<boolean[]>([]);
  const [previewSource, setPreviewSource] = useState<"excel" | "pdf" | "immagine" | "programma" | "ai">("excel");
  const [previewBulkDate, setPreviewBulkDate] = useState("");
  const [pdfFilterOpen, setPdfFilterOpen] = useState(false);
  const [pendingPdfFile, setPendingPdfFile] = useState<File | null>(null);
  const [pdfCategoryFilter, setPdfCategoryFilter] = useState("");
  const [pdfClubFilter, setPdfClubFilter] = useState("");
  const [pdfDiscovering, setPdfDiscovering] = useState(false);
  const [pdfSectionPickerOpen, setPdfSectionPickerOpen] = useState(false);
  const [pdfSectionCandidates, setPdfSectionCandidates] = useState<string[]>([]);
  const [pdfSectionChoice, setPdfSectionChoice] = useState("");
  const [pdfImportReferenceDate, setPdfImportReferenceDate] = useState("");
  const [pdfOcrStatus, setPdfOcrStatus] = useState<string | null>(null);
  const [imageOcrStatus, setImageOcrStatus] = useState<string | null>(null);
  const [smartInternalStatus, setSmartInternalStatus] = useState<string | null>(null);
  const [aiImportStatus, setAiImportStatus] = useState<string | null>(null);
  const matchQuery = new URLSearchParams(search);
  const requestedMatchId = Number(matchQuery.get("openMatchId"));
  const openMatchIdFromQuery = Number.isSafeInteger(requestedMatchId) && requestedMatchId > 0 ? requestedMatchId : null;
  const requestedMatchView = matchQuery.get("matchView");
  const requestedTimelineView = matchQuery.get("matchTimeline");
  useEffect(() => {
    if (detailMatchId) return;
    const scroller = calendarRef.current?.closest("main");
    if (!scroller) return;
    if (openMatchIdFromQuery) scroller.scrollTop = 0;
    else if (calendarScroll.current !== null) {
      scroller.scrollTop = calendarScroll.current;
      calendarScroll.current = null;
    }
  }, [detailMatchId, openMatchIdFromQuery]);
  const initialPhaseTab = useMemo(() => {
    const phase = new URLSearchParams(window.location.search).get("phase");
    return phase === "andata" || phase === "ritorno" || phase === "campionato" || phase === "autunnale" || phase === "primaverile" || phase === "tornei" || phase === "amichevoli"
      ? phase
      : "autunnale";
  }, []);
  const [phaseTab, setPhaseTab] = useState<TeamCalendarPhaseTab>(initialPhaseTab);
  const [duplicateImportOpen, setDuplicateImportOpen] = useState(false);
  const [createMatchOpen, setCreateMatchOpen] = useState(false);
  const [createTournamentOpen, setCreateTournamentOpen] = useState(false);
  const [createSharedTournamentOpen, setCreateSharedTournamentOpen] = useState(false);
  const [editingTournament, setEditingTournament] = useState<null | {
    originalCompetition: string;
    name: string;
    location: string;
    startDate: string;
    endDate: string;
    overnight: boolean;
    overnightFrom: string;
    overnightTo: string;
    overnightNotes: string;
    /** YYYY-MM-DD per import PDF torneo senza date nel testo. */
    pdfReferenceDate: string;
    groups: ManualTournamentForm["groups"];
    matches: ManualTournamentForm["matches"];
    finals: ManualTournamentForm["finals"];
  }>(null);
  const [pendingImportRows, setPendingImportRows] = useState<MatchImportRow[] | null>(null);
  const [pendingImportConflictIds, setPendingImportConflictIds] = useState<number[]>([]);
  const [duplicateImportExamples, setDuplicateImportExamples] = useState<string[]>([]);
  const [matchSearchText, setMatchSearchText] = useState("");
  const [matchTournamentFilter, setMatchTournamentFilter] = useState("");
  const [pdfImportMode, setPdfImportMode] = useState<"federation" | "tournament">("federation");
  const [tournamentProgramSelection, setTournamentProgramSelection] = useState<Record<string, string>>({});
  const [pendingTournamentProgram, setPendingTournamentProgram] = useState<TournamentProgramEntry[]>([]);
  const [pendingTournamentScores, setPendingTournamentScores] = useState<Record<string, TournamentProgramScore>>({});
  const [tournamentProgramVersion, setTournamentProgramVersion] = useState(0);
  const [tournamentScoreVersion, setTournamentScoreVersion] = useState(0);
  const [matchVenueFilter, setMatchVenueFilter] = useState<MatchVenueFilter>("all");
  const [matchSquadFilter, setMatchSquadFilter] = useState<SquadLetterFilter>("all");
  const [matchFiltersOpen, setMatchFiltersOpen] = useState(false);
  const [scheduleFilter, setScheduleFilter] = useState<ScheduleFilterOpts>(() => ({
    ...EMPTY_SCHEDULE_FILTER,
  }));
  const [selectedMatchIds, setSelectedMatchIds] = useState<Set<number>>(() => new Set());
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState<null | { ids: number[]; kind: "selection" | "duplicates" }>(
    null,
  );
  const [newMatchForm, setNewMatchForm] = useState({
    opponent: "",
    date: "",
    time: "",
    homeAway: "home" as "home" | "away",
    competition: "",
    location: "",
  });
  const [manualTournamentForm, setManualTournamentForm] = useState<ManualTournamentForm>(() => defaultManualTournamentForm());

  const routeTeamId =
    legacyParams?.teamId ??
    scuolaCalcioParams?.teamId ??
    settoreGiovanileParams?.teamId ??
    primaSquadraParams?.teamId;
  const teamId = overrideTeamId ?? (routeTeamId ? parseInt(routeTeamId) : null);
  const isStandalone = !overrideTeamId;

  const canManageMatchCalendar = [
    "admin",
    "presidente",
    "director",
    "secretary",
    "sporting_director",
    "technical_director",
  ].includes(role ?? "");
  const canImportExport = canManageMatchCalendar;
  const canManageTournament = canManageMatchCalendar;

  // Segreteria, Direttore Sportivo, Amministratore → gestione logistica partita
  const canEditSchedule  = canManageMatchCalendar;
  // stessa categoria: note pre-partita (indicazioni operative/logistiche)
  const canEditPreNotes  = canManageMatchCalendar;
  const canEditPostNotes = [
    "coach",
    "fitness_coach",
    "athletic_director",
    "technical_director",
  ].includes(role ?? "");

  const { data: matches = [], isLoading } = useQuery<Match[]>({
    queryKey: ["/api/matches", teamId],
    queryFn: () => apiFetch(`/api/matches${teamId ? `?teamId=${teamId}` : ""}`),
    enabled: !!teamId,
  });

  const { data: teams = [], isLoading: teamsLoading } = useQuery<Team[]>({
    queryKey: ["/api/teams"],
    queryFn: () => apiFetch("/api/teams"),
  });

  const team = teams.find(t => t.id === teamId);
  const inferredTeamSection = inferMatchSectionFromTeam(team?.name, team?.category);
  const currentSection: MatchSection =
    inferredTeamSection ??
    normalizeMatchSection(team?.clubSection) ??
    normalizeMatchSection(section) ??
    "scuola_calcio";

  const teamUsesChampionshipSeason = usesChampionshipSeason(currentSection);
  const teamChampionshipsPath = sectionChampionshipsPath(currentSection);
  const championshipSection = currentSection;
  const { data: championshipTurns } = useQuery<{
    groups: { fixtures: { linkedMatchId?: number; leg?: string }[] }[];
  }[]>({
    queryKey: ["/api/championships", championshipSection, "team-calendar", teamId],
    queryFn: () => apiFetch(`/api/championships?section=${championshipSection}`),
    enabled: teamUsesChampionshipSeason && Boolean(teamId),
  });

  useEffect(() => {
    if (!team) return;
    if (teamUsesChampionshipSeason && (phaseTab === "autunnale" || phaseTab === "primaverile")) {
      setPhaseTab("campionato");
      return;
    }
    if (!teamUsesChampionshipSeason && ["campionato", "andata", "ritorno"].includes(phaseTab)) {
      setPhaseTab("autunnale");
    }
  }, [phaseTab, team, teamUsesChampionshipSeason]);

  const { players: teamPlayers = [] } = useTeamPlayers(teamId);
  const isAssignedStaffForTeam = !!team && !!user?.id && Array.isArray(team.assignedStaff)
    && team.assignedStaff.some((s) => s.userId === user.id);
  const canEditTournamentScores =
    canImportExport ||
    role === "technical_director" ||
    (["coach", "fitness_coach", "athletic_director"].includes(role ?? "") && isAssignedStaffForTeam);
  const canManageMatchPlan = role === "coach" && isAssignedStaffForTeam;
  const canViewMatchPlan = (["coach", "fitness_coach", "athletic_director"].includes(role ?? "") && isAssignedStaffForTeam) || role === "technical_director";
  const importMutation = useMutation({
    mutationFn: async (file: File) => {
      const rows = await parseMatchCalendarExcelFile(file);
      const recognized: MatchImportRow[] = [];
      for (const row of rows) {
        const m = mapExcelRowToMatch(row);
        if (m) recognized.push(m);
      }
      return { recognized, total: rows.length };
    },
    onSuccess: ({ recognized, total }) => {
      if (recognized.length === 0) {
        toast({
          title: "Nessuna partita riconosciuta",
          description: `Righe analizzate: ${total}. Prova con un file più pulito o usa il modello.`,
          variant: "destructive",
        });
        return;
      }
      setPreviewSource("excel");
      setPreviewRows(recognized);
      setSelectedRows(recognized.map(() => true));
      setPreviewOpen(true);
    },
    onError: (e: Error) => toast({ title: e.message || "Errore analisi file", variant: "destructive" }),
  });

  const importPdfMutation = useMutation({
    mutationFn: async (input: {
      file: File;
      searchTerms: string[];
      clubHint: string;
      sectionTitleHints: string[];
      societyHint: string;
      pdfMode: "federation" | "tournament";
      /** ISO: solo import torneo, se impostata in dialog o in Modifica torneo. */
      fallbackDateIso?: string;
    }) => {
      if (!team) throw new Error("Squadra non valida");
      setPdfOcrStatus(null);
      const parsed = await parseMatchCalendarPdfFile(input.file, {
        teamName: team.name,
        clubName: input.clubHint.trim() || clubLabel,
        clubAliases: clubImportAliases,
        searchTerms: input.searchTerms,
        sectionTitleHints: input.sectionTitleHints,
        societyHint: input.societyHint,
        documentMode: input.pdfMode,
        fallbackDateIso: input.fallbackDateIso,
        ocrProgress: (event) => {
          console.info("[pdf-ocr]", event);
          switch (event.phase) {
            case "loading":
              setPdfOcrStatus("Preparazione OCR in corso…");
              break;
            case "processing":
              setPdfOcrStatus(
                `Lettura OCR pagina ${event.page}/${event.totalPages}…`,
              );
              break;
            case "done":
              setPdfOcrStatus(
                event.addedDateLines > 0
                  ? `OCR completato: ${event.addedDateLines} righe data aggiunte.`
                  : "OCR completato: nessuna data aggiuntiva trovata.",
              );
              break;
            case "skipped":
              setPdfOcrStatus(`OCR non eseguito: ${event.reason}`);
              break;
            case "error":
              setPdfOcrStatus(`OCR non disponibile: ${event.reason}`);
              break;
          }
        },
      });
      return parsed;
    },
    onSuccess: (parsed) => {
      setPendingTournamentProgram(parsed.tournamentProgram ?? []);
      setPendingTournamentScores(parsed.tournamentScores ?? {});
      if (parsed.recognized.length === 0) {
        toast({
          title: "Nessuna partita riconosciuta nel PDF",
          description: `Righe con data analizzate: ${parsed.totalDateLines}.`,
          variant: "destructive",
        });
        return;
      }
      setPreviewSource("pdf");
      setPreviewRows(parsed.recognized);
      setSelectedRows(parsed.recognized.map(() => true));
      setPreviewOpen(true);
    },
    onError: (e: Error) => toast({ title: e.message || "Errore analisi PDF", variant: "destructive" }),
    onSettled: () => {
      setPendingPdfFile(null);
      setPdfSectionPickerOpen(false);
      setPdfSectionCandidates([]);
      setPdfSectionChoice("");
      setPdfOcrStatus(null);
    },
  });

  const importTournamentImageMutation = useMutation({
    mutationFn: async (file: File) => {
      if (!team) throw new Error("Squadra non valida");
      setImageOcrStatus("Lettura OCR immagine in corso...");
      toast({
        title: "Analisi immagine torneo",
        description: "Lettura OCR in corso...",
      });
      const parsed = await parseTournamentImageFile(file, {
        teamName: team.name,
        clubName: clubLabel,
        clubAliases: clubImportAliases,
        societyHint: clubLabel,
        documentMode: "tournament",
        unifiedTournamentProgram: true,
      });
      return tournamentSocietyChoice.choose(parsed, `Torneo: ${file.name.replace(/\.[^.]+$/, "")}`);
    },
    onSuccess: (parsed) => {
      if (!parsed) return;
      setPendingTournamentProgram(parsed.tournamentProgram ?? []);
      setPendingTournamentScores(parsed.tournamentScores ?? {});
      if (parsed.recognized.length === 0) {
        toast({
          title: "Nessuna partita riconosciuta nell'immagine",
          description: `Righe con orario analizzate: ${parsed.totalDateLines}.`,
          variant: "destructive",
        });
        return;
      }
      setPreviewSource("immagine");
      setPreviewRows(parsed.recognized);
      setPreviewBulkDate("");
      setSelectedRows(parsed.recognized.map(() => true));
      setPreviewOpen(true);
    },
    onError: (e: Error) => toast({ title: e.message || "Errore analisi immagine", variant: "destructive" }),
    onSettled: () => setImageOcrStatus(null),
  });

  async function parseTournamentProgramFileWithTwinEngines(file: File, title = "Analisi programma torneo") {
      if (!team) throw new Error("Squadra non valida");
      pdfImportModeRef.current = "tournament";
      setPdfImportMode("tournament");
      setPdfOcrStatus(null);
      setImageOcrStatus(null);

      const isImage =
        file.type.startsWith("image/") ||
        /\.(jpe?g|png|webp|gif|bmp)$/i.test(file.name);

      if (isImage) {
        setImageOcrStatus("Lettura programma torneo da immagine in corso...");
        toast({
          title,
          description: "Lettura dell'immagine in corso...",
        });
        const parsed = await parseTournamentImageFile(file, {
          teamName: team.name,
          clubName: clubLabel,
          clubAliases: clubImportAliases,
          societyHint: clubLabel,
          documentMode: "tournament",
          unifiedTournamentProgram: true,
        });

        return parsed;
      }

      setPdfOcrStatus("Lettura programma torneo da PDF in corso...");
      toast({
        title,
        description: "Lettura del PDF in corso...",
      });
      const searchTerms = buildPdfImportSearchTerms({
        categoryLine: team.name,
        clubLine: clubLabel,
        teamName: team.name,
        clubName: clubLabel,
      });
      return parseMatchCalendarPdfFile(file, {
        teamName: team.name,
        clubName: clubLabel,
        clubAliases: clubImportAliases,
        searchTerms,
        sectionTitleHints: [],
        societyHint: clubLabel,
        documentMode: "tournament",
        unifiedTournamentProgram: true,
        ocrProgress: (event) => {
          console.info("[pdf-ocr]", event);
          switch (event.phase) {
            case "loading":
              setPdfOcrStatus("Preparazione OCR in corso...");
              break;
            case "processing":
              setPdfOcrStatus(`Lettura OCR pagina ${event.page}/${event.totalPages}...`);
              break;
            case "done":
              setPdfOcrStatus(
                event.addedDateLines > 0
                  ? `OCR completato: ${event.addedDateLines} righe data aggiunte.`
                  : "OCR completato: nessuna data aggiuntiva trovata.",
              );
              break;
            case "skipped":
              setPdfOcrStatus(`OCR non eseguito: ${event.reason}`);
              break;
            case "error":
              setPdfOcrStatus(`OCR non disponibile: ${event.reason}`);
              break;
          }
        },
      });
  }

  async function parseTournamentProgramCloneFileWithTwinEngines(
    file: File,
    title = "Analisi programma torneo clone",
  ) {
      if (!team) throw new Error("Squadra non valida");
      console.log("[CLONE-RUNTIME-CHECK] parser clone called", {
        parserVariant: "clone",
        fileName: file.name,
      });
      pdfImportModeRef.current = "tournament";
      setPdfImportMode("tournament");
      setPdfOcrStatus(null);
      setImageOcrStatus(null);

      const isImage =
        file.type.startsWith("image/") ||
        /\.(jpe?g|png|webp|gif|bmp)$/i.test(file.name);
      const hasUsefulTournamentParse = (parsed: MatchPdfImportResult) =>
        parsed.recognized.length > 0 ||
        (parsed.tournamentProgram?.length ?? 0) > 0 ||
        Object.keys(parsed.tournamentScores ?? {}).length > 0;
      const parseUsefulness = (parsed: MatchPdfImportResult) =>
        (parsed.readingReview?.complete?100000:0)+
        parsed.recognized.length * 4 +
        (parsed.tournamentProgram?.length ?? 0) * 2 +
        Object.keys(parsed.tournamentScores ?? {}).length;
      const chooseBetterTournamentParse = (baseParsed: MatchPdfImportResult, cloneParsed: MatchPdfImportResult) =>
        parseUsefulness(cloneParsed) > parseUsefulness(baseParsed) ? cloneParsed : baseParsed;

      if (isImage) {
        setImageOcrStatus("Lettura programma torneo da immagine in corso...");
        toast({
          title,
          description: "Lettura dell'immagine in corso...",
        });
        const baseParsed = await parseTournamentImageFile(file, {
          teamName: team.name,
          clubName: clubLabel,
          clubAliases: clubImportAliases,
          societyHint: clubLabel,
          documentMode: "tournament",
          unifiedTournamentProgram: true,
        });
        if (hasUsefulTournamentParse(baseParsed) && baseParsed.recognized.length > 0 && baseParsed.readingReview?.complete!==false) {

          return baseParsed;
        }
        const cloneParsed = await parseTournamentImageFileClone(file, {
          teamName: team.name,
          clubName: clubLabel,
          clubAliases: clubImportAliases,
          societyHint: clubLabel,
          documentMode: "tournament",
          unifiedTournamentProgram: true,
        });
        console.log("[CLONE-RUNTIME-CHECK] final importable rows", cloneParsed.recognized.length);
        if (cloneParsed.parserDebug) console.info("[tournament-clone-parser]", cloneParsed.parserDebug);
        const selectedParsed = chooseBetterTournamentParse(baseParsed, cloneParsed);

        return selectedParsed;
      }

      setPdfOcrStatus("Lettura programma torneo da PDF in corso...");
      toast({
        title,
        description: "Lettura del PDF in corso...",
      });
      const searchTerms = buildPdfImportSearchTerms({
        categoryLine: team.name,
        clubLine: clubLabel,
        teamName: team.name,
        clubName: clubLabel,
      });
      const baseParsed = await parseMatchCalendarPdfFile(file, {
        teamName: team.name,
        clubName: clubLabel,
        clubAliases: clubImportAliases,
        searchTerms,
        sectionTitleHints: [],
        societyHint: clubLabel,
        documentMode: "tournament",
        unifiedTournamentProgram: true,
        ocrProgress: (event) => {
          console.info("[pdf-ocr]", event);
          switch (event.phase) {
            case "loading":
              setPdfOcrStatus("Preparazione OCR in corso...");
              break;
            case "processing":
              setPdfOcrStatus(`Lettura OCR pagina ${event.page}/${event.totalPages}...`);
              break;
            case "done":
              setPdfOcrStatus(
                event.addedDateLines > 0
                  ? `OCR completato: ${event.addedDateLines} righe data aggiunte.`
                  : "OCR completato: nessuna data aggiuntiva trovata.",
              );
              break;
            case "skipped":
              setPdfOcrStatus(`OCR non eseguito: ${event.reason}`);
              break;
            case "error":
              setPdfOcrStatus(`OCR non disponibile: ${event.reason}`);
              break;
          }
        },
      });
      if (hasUsefulTournamentParse(baseParsed) && baseParsed.recognized.length > 0 && baseParsed.readingReview?.complete!==false) return baseParsed;
      const cloneParsed = await parseMatchCalendarPdfFileClone(file, {
        teamName: team.name,
        clubName: clubLabel,
        clubAliases: clubImportAliases,
        searchTerms,
        sectionTitleHints: [],
        societyHint: clubLabel,
        documentMode: "tournament",
        unifiedTournamentProgram: true,
        ocrProgress: (event) => {
          console.info("[pdf-ocr-clone]", event);
          switch (event.phase) {
            case "loading":
              setPdfOcrStatus("Preparazione OCR in corso...");
              break;
            case "processing":
              setPdfOcrStatus(`Lettura OCR pagina ${event.page}/${event.totalPages}...`);
              break;
            case "done":
              setPdfOcrStatus(
                event.addedDateLines > 0
                  ? `OCR completato: ${event.addedDateLines} righe data aggiunte.`
                  : "OCR completato: nessuna data aggiuntiva trovata.",
              );
              break;
            case "skipped":
              setPdfOcrStatus(`OCR non eseguito: ${event.reason}`);
              break;
            case "error":
              setPdfOcrStatus(`OCR non disponibile: ${event.reason}`);
              break;
          }
        },
      });
      console.log("[CLONE-RUNTIME-CHECK] final importable rows", cloneParsed.recognized.length);
      if (cloneParsed.parserDebug) console.info("[tournament-clone-parser]", cloneParsed.parserDebug);
      return chooseBetterTournamentParse(baseParsed, cloneParsed);
  }

  const importTournamentProgramMutation = useMutation({
    mutationFn: async (file: File) => {
      setTournamentReadingReview(undefined);
      let parsed = auditTournamentReading(await parseTournamentProgramCloneFileWithTwinEngines(file, "Analisi programma torneo"));
      if(parsed.readingReview?.complete===false){
        setImageOcrStatus('Verifica visiva AI del programma in corso…');
        try{
          const form=new FormData();form.append('file',file);form.append('teamName',team?.name??'');form.append('clubName',clubLabel);form.append('category',team?.category??team?.name??'');
          const firstDate=parsed.tournamentProgram?.find(row=>row.date)?.date;if(firstDate)form.append('referenceDate',firstDate);
          const response=await fetch(withApi('/api/tournament-ai/parse'),{method:'POST',credentials:'include',body:form});
          if(!response.ok)throw Error(response.status===503?'Verifica AI non disponibile: la lettura locale resta da controllare.':'Verifica AI non completata: la lettura locale resta da controllare.');
          parsed=reviewTournamentVision(await response.json() as TournamentVisionResult,parsed);
          if(parsed.readingReview?.source==='ai'){
            const aliases=[clubLabel,...clubImportAliases];
            parsed.recognized=(parsed.tournamentProgram??[]).flatMap(row=>{
              const home=aiTournamentSideMatchesOwnTeam(row.homeTeam,aliases),away=aiTournamentSideMatchesOwnTeam(row.awayTeam,aliases);
              return home!==away?[{date:row.date,opponent:home?row.awayTeam:row.homeTeam,homeAway:home?'home' as const:'away' as const,competition:`Torneo: ${file.name.replace(/\.[^.]+$/,'')}`,location:row.group??null}]:[];
            });
          }
        }catch(error){parsed={...parsed,readingReview:{...parsed.readingReview!,complete:false,warnings:[...parsed.readingReview!.warnings,error instanceof Error?error.message:'Verifica AI non completata.']}};}
      }
      return tournamentSocietyChoice.choose(parsed, `Torneo: ${file.name.replace(/\.[^.]+$/, "")}`);
    },
    onSuccess: (parsed) => {
      if (!parsed) return;
      setTournamentReadingReview(parsed.readingReview);
      setPendingTournamentProgram(parsed.tournamentProgram ?? []);
      setPendingTournamentScores(parsed.tournamentScores ?? {});
      if (parsed.recognized.length === 0) {
        const fallbackRows = tournamentFallbackRowsFromProgram(parsed.tournamentProgram ?? []);
        if (fallbackRows.length > 0) {
          toast({
            title: "Programma torneo letto",
            description: "Non ho riconosciuto automaticamente la societa': seleziona le gare e indica il lato della tua squadra.",
          });
          setPreviewSource("programma");
          setPreviewRows(fallbackRows);
          setPreviewBulkDate("");
          setSelectedRows(fallbackRows.map(() => false));
          setPreviewOpen(true);
          return;
        }
        toast({
          title: "Programma torneo non importabile automaticamente",
          description:
            parsed.readingReview?.warnings.at(-1) ?? ((parsed.tournamentProgram?.length ?? 0) > 0
              ? "Il programma e' stato letto, ma non sono state trovate partite della societa' da importare."
              : "File non leggibile in modo affidabile: carica il torneo manualmente o prova un file piu' chiaro."),
          variant: "destructive",
        });
        return;
      }
      setPreviewSource("programma");
      setPreviewRows(parsed.recognized);
      setPreviewBulkDate("");
      setSelectedRows(parsed.recognized.map(() => true));
      setPreviewOpen(true);
    },
    onError: (e: Error) => {
      toast({ title: e.message || "Errore analisi programma torneo", variant: "destructive" });
    },
    onSettled: () => {
      setPdfOcrStatus(null);
      setImageOcrStatus(null);
    },
  });

  const importTournamentProgramCloneMutation = useMutation({
    mutationFn: async (file: File) => {
      const parsed = await parseTournamentProgramCloneFileWithTwinEngines(file, "Analisi programma torneo clone");
      return tournamentSocietyChoice.choose(parsed, `Torneo: ${file.name.replace(/\.[^.]+$/, "")}`);
    },
    onSuccess: (parsed) => {
      if (!parsed) return;
      console.log("[CLONE-RUNTIME-CHECK] final importable rows", parsed.recognized.length);
      setPendingTournamentProgram(parsed.tournamentProgram ?? []);
      setPendingTournamentScores(parsed.tournamentScores ?? {});
      if (parsed.recognized.length === 0) {
        const fallbackRows = tournamentFallbackRowsFromProgram(parsed.tournamentProgram ?? []);
        if (fallbackRows.length > 0) {
          toast({
            title: "Programma torneo clone letto",
            description: "Non ho riconosciuto automaticamente la societa': seleziona le gare e indica il lato della tua squadra.",
          });
          setPreviewSource("programma");
          setPreviewRows(fallbackRows);
          setPreviewBulkDate("");
          setSelectedRows(fallbackRows.map(() => false));
          setPreviewOpen(true);
          return;
        }
        toast({
          title: "Programma torneo clone non importabile automaticamente",
          description:
            (parsed.tournamentProgram?.length ?? 0) > 0
              ? "Il programma e' stato letto dal clone, ma non sono state trovate partite della societa' da importare."
              : "File non leggibile in modo affidabile dal clone: carica il torneo manualmente o prova un file piu' chiaro.",
          variant: "destructive",
        });
        return;
      }
      setPreviewSource("programma");
      setPreviewRows(parsed.recognized);
      setPreviewBulkDate("");
      setSelectedRows(parsed.recognized.map(() => true));
      setPreviewOpen(true);
    },
    onError: (e: Error) => {
      toast({ title: e.message || "Errore analisi programma torneo clone", variant: "destructive" });
    },
    onSettled: () => {
      setPdfOcrStatus(null);
      setImageOcrStatus(null);
    },
  });

  const importTournamentSmartInternalMutation = useMutation({
    mutationFn: async (file: File) => {
      const sizeMb = file.size / (1024 * 1024);
      setSmartInternalStatus(
        sizeMb >= 20
          ? `Lettura interna di ${file.name} (${sizeMb.toFixed(1)} MB). Sto estraendo testo, orari, campi, squadre e gironi...`
          : `Lettura interna di ${file.name}: controllo torneo, date, orari, campi e squadre...`,
      );
      return parseTournamentProgramCloneFileWithTwinEngines(file, "Importazione intelligente interna");
    },
    onSuccess: (parsed) => {
      setPendingTournamentProgram(parsed.tournamentProgram ?? []);
      setPendingTournamentScores(parsed.tournamentScores ?? {});
      if (parsed.recognized.length === 0) {
        const fallbackRows = tournamentFallbackRowsFromProgram(parsed.tournamentProgram ?? []);
        if (fallbackRows.length > 0) {
          toast({
            title: "Torneo letto dal parser interno",
            description: "Non ho riconosciuto automaticamente la societa': seleziona le gare e indica il lato della tua squadra.",
          });
          setPreviewSource("programma");
          setPreviewRows(fallbackRows);
          setPreviewBulkDate("");
          setSelectedRows(fallbackRows.map(() => false));
          setPreviewOpen(true);
          return;
        }
        toast({
          title: "Torneo non importabile automaticamente",
          description:
            (parsed.tournamentProgram?.length ?? 0) > 0
              ? "Il programma e' stato letto, ma non sono state trovate partite della societa' da importare."
              : "File non leggibile in modo affidabile dal parser interno: carica il torneo manualmente o prova un file piu' chiaro.",
          variant: "destructive",
        });
        return;
      }
      setPreviewSource("programma");
      setPreviewRows(parsed.recognized);
      setPreviewBulkDate("");
      setSelectedRows(parsed.recognized.map(() => true));
      setPreviewOpen(true);
      toast({
        title: "Importazione interna pronta",
        description: `${parsed.recognized.length} partita/e riconosciute. Controlla l'anteprima prima di salvare.`,
      });
    },
    onError: (e: Error) => {
      toast({ title: e.message || "Errore importazione intelligente interna", variant: "destructive" });
    },
    onSettled: () => {
      setPdfOcrStatus(null);
      setImageOcrStatus(null);
      setSmartInternalStatus(null);
    },
  });

  const importTournamentAiMutation = useMutation({
    mutationFn: async (file: File) => {
      if (!team) throw new Error("Squadra non valida");
      const sizeMb = file.size / (1024 * 1024);
      setAiImportStatus(
        sizeMb >= 20
          ? `Caricamento e analisi AI di ${file.name} (${sizeMb.toFixed(1)} MB). Puo' richiedere fino a 1-2 minuti...`
          : `Caricamento e analisi AI di ${file.name}...`,
      );
      const form = new FormData();
      form.append("file", file);
      form.append("teamName", team.name);
      form.append("clubName", clubLabel);
      form.append("category", team.category ?? team.name);
      const response = await fetch(withApi("/api/tournament-ai/parse"), {
        method: "POST",
        credentials: "include",
        body: form,
      });
      if (!response.ok) {
        const raw = await response.text();
        let message = raw.trim();
        try {
          const parsed = JSON.parse(raw) as { error?: unknown; message?: unknown };
          message = String(parsed.error ?? parsed.message ?? message);
        } catch {
          message = message.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
        }
        throw new Error(message || "Errore importazione intelligente");
      }
      return response.json() as Promise<TournamentAiParseResponse>;
    },
    onSuccess: (parsed) => {
      const aliases = [team?.name, team?.category, clubLabel, ...clubImportAliases]
        .map((value) => String(value ?? "").trim())
        .filter(Boolean);
      const { rows, selected, program } = aiTournamentRowsFromResponse(parsed, aliases);
      setPendingTournamentProgram(program);
      setPendingTournamentScores({});
      if (rows.length === 0) {
        toast({
          title: "Nessuna partita riconosciuta dall'AI",
          description: parsed.warnings[0] ?? "Il file e' stato letto, ma non contiene partite strutturate importabili.",
          variant: "destructive",
        });
        return;
      }
      setPreviewSource("ai");
      setPreviewRows(rows);
      setPreviewBulkDate("");
      setSelectedRows(selected);
      setPreviewOpen(true);
      if (!selected.some(Boolean)) {
        toast({
          title: "Partite lette dall'AI",
          description: "Non ho riconosciuto automaticamente la squadra del club: seleziona manualmente le gare da importare.",
        });
      } else {
        toast({
          title: "Importazione intelligente pronta",
          description: `${rows.length} partita/e lette. Controlla l'anteprima prima di salvare.`,
        });
      }
    },
    onError: (e: Error) => toast({ title: e.message || "Errore importazione intelligente", variant: "destructive" }),
    onSettled: () => setAiImportStatus(null),
  });

  const applyImportMutation = useMutation({
    mutationFn: async (input: { rows: MatchImportRow[]; replaceConflictIds?: number[] }) => {
      if (!teamId) throw new Error("Squadra non valida");
      const { rows, replaceConflictIds } = input;
      const tournamentImport=pdfImportModeRef.current==="tournament";
      if (!tournamentImport && replaceConflictIds?.length) {
        for (const id of replaceConflictIds) {
          await apiFetch(`/api/matches/${id}`, { method: "DELETE" });
        }
      }
      let ok = 0;
      if(tournamentImport){
        const scheduled=rows.map(m=>{
          const previous=matches.find(item=>replaceConflictIds?.includes(item.id)&&item.competition===m.competition&&matchImportFingerprint(item)===matchImportFingerprint(m));
          return {...m,notes:cleanImageTournamentImportNotes(stripTournamentFallbackFixtureNotes(m.notes))??undefined,
            ...(previous?{updateId:previous.id,expectedDate:previous.date}:{})};
        });
        await apiFetch("/api/match-schedule-import",{method:"POST",body:JSON.stringify({id:crypto.randomUUID(),teamId,rows:scheduled})});
        ok=scheduled.length;
      }else for (const m of rows) {
        await apiFetch("/api/matches", {
          method: "POST",
          body: JSON.stringify({
            opponent: m.opponent,
            date: m.date,
            teamId,
            homeAway: m.homeAway,
            competition: m.competition ?? undefined,
            location: m.location ?? undefined,
            notes: cleanImageTournamentImportNotes(stripTournamentFallbackFixtureNotes(m.notes)) ?? undefined,
          }),
        });
        ok++;
      }
      if (pdfImportModeRef.current === "tournament" && pendingTournamentProgram.length > 0) {
        const competition = rows.find((row) => (row.competition ?? "").trim())?.competition ?? "";
        if (competition.trim()) {
          const program = mergeTournamentProgramDatesFromPreview(pendingTournamentProgram, rows);
          const scores = { ...getTournamentScoresForEdit(competition), ...pendingTournamentScores };
          if (!tournamentDocsLoaded) {
            setTournamentProgram(teamId, competition, program);
            setTournamentScores(teamId, competition, scores);
          }
          await saveTournamentState(
            competition,
            program,
            scores,
            getTournamentPdfReferenceDateForEdit(competition),
          );
          setTournamentProgramVersion((v) => v + 1);
          setTournamentScoreVersion((v) => v + 1);
        }
      }
      return ok;
    },
    onSuccess: (ok) => {
      qc.invalidateQueries({ queryKey: ["/api/matches", teamId] });
      qc.invalidateQueries({ queryKey: ["/api/tournament-documents", teamId] });
      setPreviewOpen(false);
      setDuplicateImportOpen(false);
      setPendingImportRows(null);
      setPendingTournamentProgram([]);
      setPendingTournamentScores({});
      setPendingImportConflictIds([]);
      setDuplicateImportExamples([]);
      toast({
        title: "Import completato",
        description: `${ok} partite importate (${previewSource.toUpperCase()}).`,
      });
    },
    onError: (e: Error) => toast({ title: e.message || "Errore import", variant: "destructive" }),
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: async (ids: number[]) => {
      for (const id of ids) {
        await apiFetch(`/api/matches/${id}`, { method: "DELETE" });
      }
      return ids.length;
    },
    onSuccess: (n) => {
      qc.invalidateQueries({ queryKey: ["/api/matches", teamId] });
      setSelectedMatchIds(new Set());
      toast({ title: "Eliminazione completata", description: `${n} partite eliminate.` });
    },
    onError: (e: Error) => toast({ title: e.message || "Errore eliminazione", variant: "destructive" }),
  });

  const deleteTournamentMutation = useMutation({
    mutationFn: async (group: TournamentCardGroup) => {
      for (const match of group.matches) {
        await apiFetch(`/api/matches/${match.id}`, { method: "DELETE" });
      }
      await deleteTournamentState(group.competition);
      return { count: group.matches.length, competition: group.competition };
    },
    onSuccess: ({ count, competition }) => {
      qc.invalidateQueries({ queryKey: ["/api/matches", teamId] });
      qc.invalidateQueries({ queryKey: ["/api/tournament-documents", teamId] });
      setSelectedMatchIds(new Set());
      toast({ title: "Torneo eliminato", description: `${competition}: ${count} partite/eventi eliminati.` });
    },
    onError: (e: Error) => toast({ title: e.message || "Errore eliminazione torneo", variant: "destructive" }),
  });

  const updateTournamentMutation = useMutation({
    mutationFn: async (input: {
      originalCompetition: string;
      name: string;
      location: string;
      startDate: string;
      endDate: string;
      overnight: boolean;
      overnightFrom: string;
      overnightTo: string;
      overnightNotes: string;
      pdfReferenceDate: string;
      groups: ManualTournamentForm["groups"];
      matches: ManualTournamentForm["matches"];
      finals: ManualTournamentForm["finals"];
    }) => {
      const name = input.name.trim();
      if (!name) throw new Error("Inserisci il nome del torneo");
      if (!input.startDate) throw new Error("Inserisci la data iniziale del torneo");
      const group = tournamentGroups.find((g) => g.competition === input.originalCompetition);
      if (!group) throw new Error("Torneo non trovato");
      if (!teamId) throw new Error("Squadra non valida");
      const groups = manualTournamentGroupsForSave({
        ...defaultManualTournamentForm(),
        groups: input.groups,
      });
      const completedMatches = input.matches;
      const qualifying = completedMatches
        .map((row, index): TournamentProgramEntry | null => {
          const homeTeam = row.homeTeam.trim();
          const awayTeam = row.awayTeam.trim();
          if (!homeTeam || !awayTeam) return null;
          const date = parseManualTournamentDateTime(row.date, row.time, input.startDate);
          if (!date) return null;
          return {
            id: row.id || `edit-gironi-${Date.now()}-${index}`,
            date,
            homeTeam,
            awayTeam,
            phase: "Gironi",
            group: row.group.trim() || tournamentGroupForTeam(homeTeam, groups) || tournamentGroupForTeam(awayTeam, groups) || "Gironi",
          };
        })
        .filter((entry): entry is TournamentProgramEntry => Boolean(entry));
      const finals = input.finals
        .map((row, index): TournamentProgramEntry | null => {
          const date = parseManualTournamentDateTime(row.date, row.time, input.endDate || input.startDate);
          if (!date) return null;
          return {
            id: row.id || `edit-finali-${Date.now()}-${index}`,
            date,
            homeTeam: row.homeTeam.trim() || row.label.trim() || `Finale ${index + 1}`,
            awayTeam: row.awayTeam.trim() || "da completare",
            phase: "Finali",
            group: row.label.trim() || "Finali",
          };
        })
        .filter((entry): entry is TournamentProgramEntry => Boolean(entry));
      const program = [...qualifying, ...finals].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
      if (program.length === 0) throw new Error("Inserisci almeno una partita nel programma torneo");
      const logistics = tournamentLogisticsFromForm({
        ...defaultManualTournamentForm(),
        startDate: input.startDate,
        endDate: input.endDate,
        overnight: input.overnight,
        overnightFrom: input.overnightFrom,
        overnightTo: input.overnightTo,
        overnightNotes: input.overnightNotes,
      });
      const notes = tournamentNotesFromLogistics(logistics);
      const previous=getTournamentProgramForEdit(input.originalCompetition);
      const existing=[...group.matches];
      const aliases=new Set([clubLabel,...clubImportAliases].map(normalizeTournamentText));
      const planned=program.map(entry=>{
        const prior=previous.find(item=>item.id===entry.id);
        const inferred=aliases.has(normalizeTournamentText(entry.homeTeam))?"home":aliases.has(normalizeTournamentText(entry.awayTeam))?"away":"none";
        const matchesOwn=(side:"home"|"away")=>existing.some(match=>match.homeAway===side&&normalizeTournamentText(match.opponent)===normalizeTournamentText(side==="home"?entry.awayTeam:entry.homeTeam));
        const ownSide=prior?.ownSide??(inferred!=="none"?inferred:matchesOwn("home")?"home":matchesOwn("away")?"away":"none");
        return {...entry,ownSide} as TournamentProgramEntry;
      });
      const used=new Set<number>();
      const rows=planned.filter(entry=>entry.ownSide==="home"||entry.ownSide==="away").map(entry=>{
        const prior=previous.find(item=>item.id===entry.id);
        const side=entry.ownSide as "home"|"away";
        const opponent=side==="home"?entry.awayTeam:entry.homeTeam;
        const oldOpponent=prior?(prior.ownSide==="away"?prior.homeTeam:prior.awayTeam):opponent;
        const current=existing.find(match=>!used.has(match.id)&&
          new Date(match.date).getTime()===new Date(prior?.date??entry.date).getTime()&&
          [oldOpponent,prior?prior.homeTeam+" - "+prior.awayTeam:""].some(value=>normalizeTournamentText(value)===normalizeTournamentText(match.opponent)));
        if(current)used.add(current.id);
        return {opponent,date:entry.date,homeAway:side,competition:name,location:input.location.trim()||null,notes,
          ...(current?{updateId:current.id,expectedDate:current.date}:{})};
      });
      if(!rows.length)throw Error("La società non è riconosciuta nel programma. Importa il documento e scegli la società oppure usa il torneo condiviso.");
      await apiFetch("/api/match-schedule-import",{method:"POST",body:JSON.stringify({id:crypto.randomUUID(),teamId,rows})});
      program.splice(0,program.length,...planned);
      if (teamId) {
        const previousScores = getTournamentScoresForEdit(input.originalCompetition);
        if (input.originalCompetition.trim() !== name) {
          if (!tournamentDocsLoaded) setTournamentPdfReferenceDate(teamId, input.originalCompetition, null);
          await deleteTournamentState(input.originalCompetition);
        }
        if (!tournamentDocsLoaded) setTournamentPdfReferenceDate(teamId, name, input.pdfReferenceDate.trim() || null);
        if (!tournamentDocsLoaded) setTournamentProgram(teamId, name, program);
        await saveTournamentState(name, program, previousScores, input.pdfReferenceDate.trim() || null);
      }
      return program.length;
    },
    onSuccess: (n) => {
      qc.invalidateQueries({ queryKey: ["/api/matches", teamId] });
      setEditingTournament(null);
      toast({ title: "Torneo aggiornato", description: `${n} partite/eventi aggiornati.` });
    },
    onError: (e: Error) => toast({ title: e.message || "Errore aggiornamento torneo", variant: "destructive" }),
  });

  function updateTournamentProgramScore(competition: string, entryId: string, score: TournamentProgramScore) {
    if (!teamId) return;
    const next = {
      ...getTournamentScoresForEdit(competition),
      [entryId]: score,
    };
    if (score.homeScore == null || score.awayScore == null) {
      delete next[entryId];
    }
    if (!tournamentDocsLoaded) setTournamentScores(teamId, competition, next);
    void saveTournamentState(
      competition,
      getTournamentProgramForEdit(competition),
      next,
      getTournamentPdfReferenceDateForEdit(competition),
    );
    setTournamentScoreVersion((v) => v + 1);
  }

  function updateTournamentProgramEntry(competition: string, entryId: string, patch: Partial<TournamentProgramEntry>) {
    if (!teamId) return;
    const current = getTournamentProgramForEdit(competition);
    const next = current.map((entry) => (entry.id === entryId ? { ...entry, ...patch } : entry));
    if (!tournamentDocsLoaded) setTournamentProgram(teamId, competition, next);
    void saveTournamentState(
      competition,
      next,
      getTournamentScoresForEdit(competition),
      getTournamentPdfReferenceDateForEdit(competition),
    );
    setTournamentProgramVersion((v) => v + 1);
  }

  function updateTournamentProgramGroups(competition: string, program: TournamentProgramEntry[]) {
    if (!teamId) return;
    if (!tournamentDocsLoaded) setTournamentProgram(teamId, competition, program);
    void saveTournamentState(
      competition,
      program,
      getTournamentScoresForEdit(competition),
      getTournamentPdfReferenceDateForEdit(competition),
    );
    setTournamentProgramVersion((v) => v + 1);
  }

  function updateTournamentPointsRule(competition: string, rule: TournamentPointsRule) {
    if (!teamId) return;
    if (!tournamentDocsLoaded) setTournamentPointsRule(teamId, competition, rule);
    void saveTournamentState(
      competition,
      getTournamentProgramForEdit(competition),
      getTournamentScoresForEdit(competition),
      getTournamentPdfReferenceDateForEdit(competition),
      rule,
    );
    qc.setQueryData<{ documents: TournamentDocumentApi[]; states?: TournamentStateApi[] }>(
      ["/api/tournament-documents", teamId],
      (current) => {
        const normalizedCompetition = normalizeTournamentKeyPart(competition);
        const documents = current?.documents ?? [];
        const states = current?.states ?? [];
        const existing = states.find((state) => state.normalizedCompetition === normalizedCompetition);
        if (!existing) return current;
        return {
          documents,
          states: states.map((state) =>
            state.normalizedCompetition === normalizedCompetition ? { ...state, pointsRule: rule } : state,
          ),
        };
      },
    );
  }

  function updateTournamentFinalsRule(competition: string, rule: TournamentFinalsRule) {
    if (!teamId) return;
    void saveTournamentState(
      competition,
      getTournamentProgramForEdit(competition),
      getTournamentScoresForEdit(competition),
      getTournamentPdfReferenceDateForEdit(competition),
      getTournamentPointsRuleForEdit(competition),
      rule,
    );
    qc.setQueryData<{ documents: TournamentDocumentApi[]; states?: TournamentStateApi[] }>(
      ["/api/tournament-documents", teamId],
      (current) => {
        const normalizedCompetition = normalizeTournamentKeyPart(competition);
        const documents = current?.documents ?? [];
        const states = current?.states ?? [];
        const existing = states.find((state) => state.normalizedCompetition === normalizedCompetition);
        if (!existing) return current;
        return {
          documents,
          states: states.map((state) =>
            state.normalizedCompetition === normalizedCompetition ? { ...state, finalsRule: rule } : state,
          ),
        };
      },
    );
  }

  const createMatchMutation = useMutation({
    mutationFn: async () => {
      if (!teamId) throw new Error("Squadra non valida");
      if (!newMatchForm.opponent.trim()) throw new Error("Inserisci l'avversario");
      if (!newMatchForm.date) throw new Error("Inserisci la data");
      const normalizedTime = normalizeTime24(newMatchForm.time);
      if (!normalizedTime) throw new Error("Inserisci orario in formato 24h HH:mm");
      const matchIso = combineDateAndTimeToIso(newMatchForm.date, normalizedTime);
      if (!matchIso) throw new Error("Data o orario non validi");
      return apiFetch("/api/matches", {
        method: "POST",
        body: JSON.stringify({
          opponent: newMatchForm.opponent.trim(),
          date: matchIso,
          teamId,
          homeAway: newMatchForm.homeAway,
          competition: newMatchForm.competition.trim() || null,
          location: newMatchForm.location.trim() || null,
        }),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/matches", teamId] });
      setCreateMatchOpen(false);
      setNewMatchForm({
        opponent: "",
        date: "",
        time: "",
        homeAway: "home",
        competition: "",
        location: "",
      });
      toast({ title: "Partita creata" });
    },
    onError: (e: Error) => toast({ title: e.message || "Errore creazione partita", variant: "destructive" }),
  });

  const createTournamentMutation = useMutation({
    mutationFn: async () => {
      if (!teamId) throw new Error("Squadra non valida");
      const name = manualTournamentForm.name.trim();
      if (!name) throw new Error("Inserisci il nome del torneo");
      if (!manualTournamentForm.startDate) throw new Error("Inserisci la data iniziale del torneo");
      const groups = manualTournamentGroupsForSave(manualTournamentForm);
      if (groups.length === 0) throw new Error("Inserisci almeno un girone o un elenco squadre");
      const completedMatches = manualTournamentForm.matches;
      const qualifying = completedMatches
        .map((row, index): TournamentProgramEntry | null => {
          const homeTeam = row.homeTeam.trim();
          const awayTeam = row.awayTeam.trim();
          if (!homeTeam || !awayTeam) return null;
          const date = parseManualTournamentDateTime(row.date, row.time, manualTournamentForm.startDate);
          if (!date) return null;
          return {
            id: `manual-gironi-${Date.now()}-${index}`,
            date,
            homeTeam,
            awayTeam,
            phase: "Gironi",
            group: row.group.trim() || tournamentGroupForTeam(homeTeam, groups) || tournamentGroupForTeam(awayTeam, groups) || "Gironi",
          };
        })
        .filter((entry): entry is TournamentProgramEntry => Boolean(entry));
      const finals = manualTournamentForm.finals
        .map((row, index): TournamentProgramEntry | null => {
          const date = parseManualTournamentDateTime(row.date, row.time, manualTournamentForm.endDate || manualTournamentForm.startDate);
          if (!date) return null;
          const label = row.label.trim() || `Finale ${index + 1}`;
          const homeTeam = row.homeTeam.trim() || label;
          const awayTeam = row.awayTeam.trim() || "da completare";
          return {
            id: `manual-finali-${Date.now()}-${index}`,
            date,
            homeTeam,
            awayTeam,
            phase: "Finali",
            group: "Finali",
          };
        })
        .filter((entry): entry is TournamentProgramEntry => Boolean(entry));
      const program = [...qualifying, ...finals].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
      if (program.length === 0) throw new Error("Inserisci almeno una partita nel programma torneo");
      const logistics = tournamentLogisticsFromForm(manualTournamentForm);
      const notes = tournamentNotesFromLogistics(logistics);
      const aliases=new Set([clubLabel,...clubImportAliases].map(normalizeTournamentText));
      const planned=program.map(entry=>({...entry,ownSide:aliases.has(normalizeTournamentText(entry.homeTeam))?"home":aliases.has(normalizeTournamentText(entry.awayTeam))?"away":"none"} as TournamentProgramEntry));
      const rows=planned.filter(entry=>entry.ownSide!=="none").map(entry=>({opponent:entry.ownSide==="home"?entry.awayTeam:entry.homeTeam,date:entry.date,homeAway:entry.ownSide,competition:name,location:manualTournamentForm.location.trim()||null,notes}));
      if(!rows.length)throw Error("Inserisci il nome della società tra le squadre oppure usa il torneo condiviso per assegnare le gare.");
      await apiFetch("/api/match-schedule-import",{method:"POST",body:JSON.stringify({id:crypto.randomUUID(),teamId,rows})});
      program.splice(0,program.length,...planned);
      if (!tournamentDocsLoaded) setTournamentProgram(teamId, name, program);
      await saveTournamentState(name, program, {}, manualTournamentForm.startDate);
      return program.length;
    },
    onSuccess: (count) => {
      qc.invalidateQueries({ queryKey: ["/api/matches", teamId] });
      qc.invalidateQueries({ queryKey: ["/api/tournament-documents", teamId] });
      setTournamentProgramVersion((v) => v + 1);
      setCreateTournamentOpen(false);
      setManualTournamentForm(defaultManualTournamentForm());
      toast({ title: "Torneo creato", description: `${count} partite/eventi inseriti nel programma.` });
    },
    onError: (e: Error) => toast({ title: e.message || "Errore creazione torneo", variant: "destructive" }),
  });

  const sorted = useMemo(
    () => [...matches].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()),
    [matches],
  );
  const autunnale = useMemo(() => sorted.filter((m) => matchPhase(m) === "autunnale"), [sorted]);
  const primaverile = useMemo(() => sorted.filter((m) => matchPhase(m) === "primaverile"), [sorted]);
  const campionato = useMemo(
    () => sorted.filter((m) => {
      const phase = matchPhase(m);
      return phase === "autunnale" || phase === "primaverile";
    }),
    [sorted],
  );
  const championshipLegs = useMemo(() => {
    const legs = new Map<number, Set<string>>();
    for (const fixture of (championshipTurns ?? []).flatMap(item => item.groups.flatMap(group => group.fixtures))) {
      if (!fixture.linkedMatchId || (fixture.leg !== "andata" && fixture.leg !== "ritorno")) continue;
      const turns = legs.get(fixture.linkedMatchId) ?? new Set<string>();
      turns.add(fixture.leg);
      legs.set(fixture.linkedMatchId, turns);
    }
    const andata: Match[] = [], ritorno: Match[] = [];
    for (const match of campionato) {
      const turns = legs.get(match.id);
      const note = String(match.notes ?? '').split('[FTB_MATCH_PLAN]')[0].match(/\b(andata|ritorno)\b/i)?.[1]?.toLowerCase();
      const turn = turns?.size === 1 ? [...turns][0] : turns ? undefined : note;
      if (turn === "andata") andata.push(match);
      if (turn === "ritorno") ritorno.push(match);
    }
    return { andata, ritorno };
  }, [campionato, championshipTurns]);
  const tornei = useMemo(() => sorted.filter((m) => matchPhase(m) === "tornei"), [sorted]);
  const amichevoli = useMemo(() => sorted.filter((m) => matchPhase(m) === "amichevoli"), [sorted]);

  const torneoGroupCount = useMemo(() => {
    const keys = new Set<string>();
    for (const m of tornei) {
      keys.add(((m.competition ?? "").trim() || "Senza competizione"));
    }
    return keys.size;
  }, [tornei]);

  const listFilterOpts = useMemo(
    () => ({
      search: matchSearchText,
      tournament: matchTournamentFilter,
      venue: matchVenueFilter,
      squad: matchSquadFilter,
      schedule: scheduleFilter,
    }),
    [matchSearchText, matchTournamentFilter, matchVenueFilter, matchSquadFilter, scheduleFilter],
  );

  const autunnaleFiltered = useMemo(
    () => autunnale.filter((m) => matchPassesListFilters(m, team?.name, listFilterOpts)),
    [autunnale, team?.name, listFilterOpts],
  );
  const primaverileFiltered = useMemo(
    () => primaverile.filter((m) => matchPassesListFilters(m, team?.name, listFilterOpts)),
    [primaverile, team?.name, listFilterOpts],
  );
  const campionatoFiltered = useMemo(
    () => campionato.filter((m) => matchPassesListFilters(m, team?.name, listFilterOpts)),
    [campionato, team?.name, listFilterOpts],
  );
  const selectedSharedTournamentId = Number(new URLSearchParams(window.location.search).get("sharedTournament"));
  const selectedLegacyTournament=new URLSearchParams(search).get("legacyTournament")??"";
  const [legacyTournamentView,setLegacyTournamentView]=useState<"program"|"callups"|"results"|"docs">("program");
  const [legacyTournamentOwn,setLegacyTournamentOwn]=useState(false);
  const torneiFiltered = useMemo(
    () => tornei.filter((m) => (!selectedSharedTournamentId || m.notes?.includes(`[FTB_SHARED_TOURNAMENT:${selectedSharedTournamentId}]`)) && matchPassesListFilters(m, team?.name, listFilterOpts)),
    [tornei, team?.name, listFilterOpts, selectedSharedTournamentId],
  );
  const amichevoliFiltered = useMemo(
    () => amichevoli.filter((m) => matchPassesListFilters(m, team?.name, listFilterOpts)),
    [amichevoli, team?.name, listFilterOpts],
  );

  const tournamentGroups = useMemo(() => {
    if (phaseTab !== "tornei") return [];
    return groupTorneoMatchesByCompetition(torneiFiltered);
  }, [phaseTab, torneiFiltered]);
  const MatchListContainer = phaseTab === "tornei" ? "details" : "div";

  type TournamentDocumentApi = {
    id: number;
    teamId: number;
    competition: string;
    normalizedCompetition: string;
    fileName: string;
    fileType: string;
    fileSize: number;
    dataUrl: string;
    createdAt: string;
  };
  type TournamentStateApi = {
    id: number;
    teamId: number;
    competition: string;
    normalizedCompetition: string;
    program: TournamentProgramEntry[];
    scores: Record<string, TournamentProgramScore>;
    pointsRule: TournamentPointsRule;
    finalsRule: TournamentFinalsRule;
    pdfReferenceDate?: string | null;
    updatedAt: string;
  };

  const { data: tournamentDocsResponse } = useQuery<{ documents: TournamentDocumentApi[]; states?: TournamentStateApi[] }>({
    queryKey: ["/api/tournament-documents", teamId],
    queryFn: () => apiFetch(`/api/tournament-documents?teamId=${teamId}&metadata=1`),
    enabled: !!teamId && phaseTab === "tornei",
  });
  const tournamentDocsLoaded = Boolean(tournamentDocsResponse);

  const tournamentStateByCompetition = useMemo(() => {
    const map = new Map<string, TournamentStateApi>();
    (tournamentDocsResponse?.states ?? []).forEach((state) => {
      map.set(state.normalizedCompetition, state);
    });
    return map;
  }, [tournamentDocsResponse?.states]);

  function getTournamentState(competition: string): TournamentStateApi | undefined {
    return tournamentStateByCompetition.get(normalizeTournamentKeyPart(competition));
  }

  function getTournamentProgramForEdit(competition: string): TournamentProgramEntry[] {
    if (!teamId) return [];
    const program = getTournamentState(competition)?.program ?? (!tournamentDocsLoaded ? getTournamentProgram(teamId, competition) : []);
    return dedupeTournamentProgramEntries(program);
  }

  function getTournamentScoresForEdit(competition: string): Record<string, TournamentProgramScore> {
    if (!teamId) return {};
    return getTournamentState(competition)?.scores ?? (!tournamentDocsLoaded ? getTournamentScores(teamId, competition) : {});
  }

  function getTournamentPdfReferenceDateForEdit(competition: string): string | null {
    if (!teamId) return null;
    return getTournamentState(competition)?.pdfReferenceDate ?? (!tournamentDocsLoaded ? getTournamentPdfReferenceDate(teamId, competition) : null);
  }

  function getTournamentPointsRuleForEdit(competition: string): TournamentPointsRule {
    if (!teamId) return { win: 3, draw: 1, loss: 0 };
    return getTournamentState(competition)?.pointsRule ?? (!tournamentDocsLoaded ? getTournamentPointsRule(teamId, competition) : { win: 3, draw: 1, loss: 0 });
  }

  function getTournamentFinalsRuleForEdit(competition: string): TournamentFinalsRule {
    return getTournamentState(competition)?.finalsRule ?? "cross12";
  }

  function applyTournamentStateToCache(state: TournamentStateApi) {
    qc.setQueryData<{ documents: TournamentDocumentApi[]; states?: TournamentStateApi[] }>(
      ["/api/tournament-documents", teamId],
      (current) => {
        const documents = current?.documents ?? [];
        const states = current?.states ?? [];
        const nextStates = states.filter((item) => item.normalizedCompetition !== state.normalizedCompetition);
        nextStates.push(state);
        return { documents, states: nextStates };
      },
    );
  }

  function removeTournamentStateFromCache(competition: string) {
    const normalizedCompetition = normalizeTournamentKeyPart(competition);
    qc.setQueryData<{ documents: TournamentDocumentApi[]; states?: TournamentStateApi[] }>(
      ["/api/tournament-documents", teamId],
      (current) => ({
        documents: (current?.documents ?? []).filter((item) => item.normalizedCompetition !== normalizedCompetition),
        states: (current?.states ?? []).filter((item) => item.normalizedCompetition !== normalizedCompetition),
      }),
    );
  }

  async function saveTournamentState(
    competition: string,
    program: TournamentProgramEntry[],
    scores: Record<string, TournamentProgramScore>,
    pdfReferenceDate: string | null,
    pointsRule: TournamentPointsRule = getTournamentPointsRuleForEdit(competition),
    finalsRule: TournamentFinalsRule = getTournamentFinalsRuleForEdit(competition),
  ) {
    if (!teamId) return;
    const currentProgram = getTournamentProgramForEdit(competition);
    const cleanProgram = dedupeTournamentProgramEntries(program);
    const programToSave =
      currentProgram.length > cleanProgram.length ||
      tournamentProgramFutureWeight(currentProgram) > tournamentProgramFutureWeight(cleanProgram)
        ? currentProgram
        : cleanProgram;
    const state = await apiFetch("/api/tournament-documents/state", {
      method: "PUT",
      body: JSON.stringify({ teamId, competition, program: programToSave, scores, pointsRule, finalsRule, pdfReferenceDate }),
    }) as TournamentStateApi;
    applyTournamentStateToCache(state);
    return state;
  }

  async function deleteTournamentState(competition: string) {
    if (!teamId) return;
    await apiFetch(
      `/api/tournament-documents/state?teamId=${teamId}&competition=${encodeURIComponent(competition)}`,
      { method: "DELETE" },
    );
    removeTournamentStateFromCache(competition);
  }

  function apiDocToStored(d: TournamentDocumentApi): StoredTournamentAttachment {
    return {
      id: String(d.id),
      name: d.fileName,
      type: d.fileType,
      size: d.fileSize,
      uploadedAt: d.createdAt,
      dataUrl: d.dataUrl,
    };
  }

  const tournamentAttachmentsByCompetition = useMemo(() => {
    const docs = tournamentDocsResponse?.documents ?? [];
    const map: Record<string, StoredTournamentAttachment[]> = {};
    for (const g of tournamentGroups) {
      const c = g.competition;
      const norm = normalizeTournamentKeyPart(c);
      map[c] = docs
        .filter((d) => d.normalizedCompetition === norm)
        .map(apiDocToStored)
        .sort((a, b) => new Date(a.uploadedAt).getTime() - new Date(b.uploadedAt).getTime());
    }
    return map;
  }, [tournamentDocsResponse?.documents, tournamentGroups]);

  const tournamentProgramsByCompetition = useMemo(() => {
    if (!teamId) return {};
    const map: Record<string, TournamentProgramEntry[]> = {};
    for (const g of tournamentGroups) {
      map[g.competition] = getTournamentProgramForEdit(g.competition);
    }
    return map;
  }, [teamId, tournamentGroups, tournamentProgramVersion, tournamentStateByCompetition, tournamentDocsLoaded]);

  const tournamentScoresByCompetition = useMemo(() => {
    if (!teamId) return {};
    const map: Record<string, Record<string, TournamentProgramScore>> = {};
    for (const g of tournamentGroups) {
      map[g.competition] = getTournamentScoresForEdit(g.competition);
    }
    return map;
  }, [teamId, tournamentGroups, tournamentScoreVersion, tournamentStateByCompetition, tournamentDocsLoaded]);

  const tournamentPointsRulesByCompetition = useMemo(() => {
    if (!teamId) return {};
    const map: Record<string, TournamentPointsRule> = {};
    for (const g of tournamentGroups) {
      map[g.competition] = getTournamentPointsRuleForEdit(g.competition);
    }
    return map;
  }, [teamId, tournamentGroups, tournamentStateByCompetition, tournamentDocsLoaded]);

  const tournamentFinalsRulesByCompetition = useMemo(() => {
    if (!teamId) return {};
    const map: Record<string, TournamentFinalsRule> = {};
    for (const g of tournamentGroups) {
      map[g.competition] = getTournamentFinalsRuleForEdit(g.competition);
    }
    return map;
  }, [teamId, tournamentGroups, tournamentStateByCompetition]);

  const matchAdvancedFiltersActive =
    matchTournamentFilter.trim() !== "" ||
    matchVenueFilter !== "all" ||
    matchSquadFilter !== "all" ||
    scheduleTimeFilterActive(scheduleFilter);
  const matchFiltersActive = matchSearchText.trim() !== "" || matchAdvancedFiltersActive;

  useEffect(() => {
    if (matchAdvancedFiltersActive) setMatchFiltersOpen(true);
  }, [matchAdvancedFiltersActive]);

  const importActionsBusy =
    importMutation.isPending ||
    importPdfMutation.isPending ||
    importTournamentImageMutation.isPending ||
    importTournamentProgramMutation.isPending ||
    importTournamentProgramCloneMutation.isPending ||
    importTournamentSmartInternalMutation.isPending ||
    importTournamentAiMutation.isPending ||
    applyImportMutation.isPending ||
    bulkDeleteMutation.isPending ||
    deleteTournamentMutation.isPending;

  function togglePhaseMatchSelection(id: number) {
    setSelectedMatchIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function appendLocalTournamentDocument(competition: string, file: File) {
    if (!teamId || !canImportExport) return;
    try {
      const dataUrl = await fileToDataUrl(file);
      await apiFetch("/api/tournament-documents", {
        method: "POST",
        body: JSON.stringify({
          teamId,
          competition,
          fileName: file.name,
          fileType: file.type || "application/octet-stream",
          fileSize: file.size,
          dataUrl,
        }),
      });
      await qc.invalidateQueries({ queryKey: ["/api/tournament-documents", teamId] });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Salvataggio documento fallito";
      toast({ title: msg, variant: "destructive" });
    }
  }

  async function renameTournamentDocument(documentId: string, fileName: string) {
    if (!teamId || !canImportExport) return;
    try {
      await apiFetch(`/api/tournament-documents/${encodeURIComponent(documentId)}`, {
        method: "PATCH",
        body: JSON.stringify({ fileName }),
      });
      await qc.invalidateQueries({ queryKey: ["/api/tournament-documents", teamId] });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Rinomina documento fallita";
      toast({ title: msg, variant: "destructive" });
    }
  }

  function openTournamentEdit(group: TournamentCardGroup) {
    const firstLoc = group.matches.map((m) => (m.location ?? "").trim()).find(Boolean) ?? "";
    const firstMatch = group.matches[0];
    const lastMatch = group.matches[group.matches.length - 1];
    const logistics = group.matches.map((m) => decodeTournamentLogistics(m.notes)).find(Boolean) ?? null;
    const pdfRef = getTournamentPdfReferenceDateForEdit(group.competition) ?? "";
    const programRows = tournamentEditRowsFromProgram(
      getTournamentProgramForEdit(group.competition),
      group.matches,
      logistics?.startDate || toDateInputValue(firstMatch?.date),
    );
    setEditingTournament({
      originalCompetition: group.competition,
      name: group.competition,
      location: firstLoc,
      startDate: logistics?.startDate || toDateInputValue(firstMatch?.date),
      endDate: logistics?.endDate || toDateInputValue(lastMatch?.date),
      overnight: logistics?.overnight ?? false,
      overnightFrom: logistics?.departureDate ?? "",
      overnightTo: logistics?.returnDate ?? "",
      overnightNotes: logistics?.notes ?? "",
      pdfReferenceDate: pdfRef,
      groups: programRows.groups,
      matches: programRows.matches,
      finals: programRows.finals,
    });
  }

  function deleteTournament(group: TournamentCardGroup) {
    deleteTournamentMutation.mutate(group);
  }

  const renderPhaseImportToolbar = (phaseItems: Match[]) =>
    canImportExport && team && teamId ? (
      <div className="match-list-tools mb-3 flex flex-wrap items-start gap-2 rounded-xl border bg-card p-2.5">
        <details open={new URLSearchParams(window.location.search).has("importPdf") || undefined}><DisclosureSummary className="rounded-lg border px-3 py-2 text-xs font-medium">Importa / esporta</DisclosureSummary><div className="flex flex-wrap items-center gap-1.5 pt-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1.5"
            onClick={() => downloadMatchCalendarTemplate(team.name)}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Importa modello
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1.5"
            onClick={() => {
              exportMatchesToExcel(matches, team.name);
              toast({ title: "Export avviato" });
            }}
          >
            <Download className="w-3.5 h-3.5" />
            Esporta
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1.5"
            disabled={importActionsBusy}
            onClick={() => importFileRef.current?.click()}
          >
            <Upload className="w-3.5 h-3.5" />
            Carica Excel
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1.5"
            disabled={importActionsBusy}
            onClick={() => {
              pdfImportModeRef.current = "federation";
              setPdfImportMode("federation");
              importPdfFileRef.current?.click();
            }}
          >
            <FileText className="w-3.5 h-3.5" />
            Carica PDF federazione
          </Button>
          {phaseTab === "tornei" && (
            <>


              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs gap-1.5 border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                disabled={importActionsBusy || importTournamentProgramMutation.isPending}
                onClick={() => importTournamentProgramRef.current?.click()}
              >
                <Upload className="w-3.5 h-3.5" />
                {importTournamentProgramMutation.isPending ? "Analisi programma..." : "Carica programma torneo"}
              </Button>


              <Button
                type="button"
                variant="default"
                size="sm"
                className="h-8 text-xs gap-1.5"
                disabled={importActionsBusy}
                onClick={() => setCreateSharedTournamentOpen(true)}
              >
                <Plus className="w-3.5 h-3.5" />
                Crea torneo
              </Button>
            </>
          )}

        </div>

        </details>
        <details open={phaseItems.some(m=>selectedMatchIds.has(m.id)) || undefined}><DisclosureSummary className="rounded-lg border px-3 py-2 text-xs font-medium">Gestisci elenco · {phaseItems.filter(m=>selectedMatchIds.has(m.id)).length}/{phaseItems.length}</DisclosureSummary><div className="flex flex-wrap items-center gap-1.5 pt-3">
          <span className="text-xs text-muted-foreground mr-2">
            {phaseItems.filter((m) => selectedMatchIds.has(m.id)).length}/{phaseItems.length} in fase
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1.5"
            disabled={importActionsBusy || phaseItems.length === 0}
            onClick={() => setSelectedMatchIds(new Set(phaseItems.map((m) => m.id)))}
          >
            <ListChecks className="w-3.5 h-3.5" />
            Seleziona tutto
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1.5"
            disabled={importActionsBusy || phaseItems.length === 0}
            onClick={() => {
              setSelectedMatchIds((prev) => {
                const next = new Set(prev);
                phaseItems.forEach((m) => next.delete(m.id));
                return next;
              });
            }}
          >
            Deseleziona
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1.5"
            disabled={
              importActionsBusy ||
              phaseItems.filter((m) => selectedMatchIds.has(m.id)).length === 0
            }
            onClick={() => {
              const ids = phaseItems.filter((m) => selectedMatchIds.has(m.id)).map((m) => m.id);
              if (ids.length === 0) return;
              setBulkDeleteConfirm({ ids, kind: "selection" });
            }}
          >
            <Trash2 className="w-3.5 h-3.5" />
            Elimina
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1.5"
            disabled={importActionsBusy || phaseItems.length === 0}
            onClick={() => {
              const dupIds = getDuplicateMatchIdsToRemove(phaseItems);
              if (dupIds.length === 0) {
                toast({
                  title: "Nessun duplicato",
                  description: "In questa fase non ci sono partite con stessa data, avversario e casa/trasferta.",
                });
                return;
              }
              setSelectedMatchIds(new Set(dupIds));
              toast({
                title: "Duplicati selezionati",
                description: `${dupIds.length} partita/e duplicate evidenziate. Usa «Elimina» per rimuoverle o «Elimina duplicati».`,
              });
            }}
          >
            <Search className="w-3.5 h-3.5" />
            Ricerca duplicati
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1.5"
            disabled={importActionsBusy || phaseItems.length === 0}
            onClick={() => {
              const dupIds = getDuplicateMatchIdsToRemove(phaseItems);
              if (dupIds.length === 0) {
                toast({
                  title: "Nessun duplicato",
                  description: "Non c’è nulla da rimuovere in questa fase.",
                });
                return;
              }
              setBulkDeleteConfirm({ ids: dupIds, kind: "duplicates" });
            }}
          >
            <Files className="w-3.5 h-3.5" />
            Elimina duplicati
          </Button>
        </div></details>
          <Button
            type="button"
            variant="default"
            size="sm"
            className="h-8 text-xs gap-1.5 "
            onClick={() => setCreateMatchOpen(true)}
          >
            <Plus className="w-3.5 h-3.5" />
            Crea partita
          </Button>
      </div>
    ) : null;

  const activePhase = useMemo(() => {
    if (phaseTab === "andata" || phaseTab === "ritorno") {
      const rows = championshipLegs[phaseTab];
      return { items: buildMatchTimelineItems(rows.filter(match => matchPassesListFilters(match, team?.name, listFilterOpts))), rawCount: rows.length };
    }
    if (phaseTab === "campionato") return { items: buildMatchTimelineItems(campionatoFiltered), rawCount: campionato.length };
    if (phaseTab === "primaverile") return { items: buildMatchTimelineItems(primaverileFiltered), rawCount: primaverile.length };
    if (phaseTab === "tornei") {
    const rows=selectedSharedTournamentId?torneiFiltered:torneiFiltered.filter(match=>!match.notes?.includes("[FTB_SHARED_TOURNAMENT:")&&(!selectedLegacyTournament||match.competition===selectedLegacyTournament));
      return {items:buildMatchTimelineItems(rows),rawCount:rows.length};
    }
    if (phaseTab === "amichevoli") return { items: buildMatchTimelineItems(amichevoliFiltered), rawCount: amichevoli.length };
    return { items: buildMatchTimelineItems(autunnaleFiltered), rawCount: autunnale.length };
  }, [phaseTab, championshipLegs, team?.name, listFilterOpts, campionatoFiltered, autunnaleFiltered, primaverileFiltered, torneiFiltered, amichevoliFiltered, campionato.length, autunnale.length, primaverile.length, tornei.length, amichevoli.length, selectedSharedTournamentId,selectedLegacyTournament]);

  const orderedPhaseItems = upcomingFirst(activePhase.items);
  const upcomingPhaseItems = orderedPhaseItems.filter(item => isUpcomingMatch(item));
  const historicalPhaseItems = orderedPhaseItems.filter(item => !isUpcomingMatch(item));
  const nextPhaseId = upcomingPhaseItems[0]?.id;
  const requestedMatch = openMatchIdFromQuery ? matches.find(item => item.id === openMatchIdFromQuery && item.teamId === teamId) : undefined;
  const requestedTimeline = requestedMatch ? buildMatchTimelineItems([requestedMatch]) : [];
  const workspaceMatch = requestedTimeline.find(item => item.__timelineView === requestedTimelineView)
    ?? requestedTimeline.find(item => item.__timelineView === "recovery") ?? requestedTimeline[0];
  const initialWorkspaceSection = MATCH_WORKSPACE_SECTIONS.find(item => item.id === requestedMatchView)?.id ?? "gara";
  function openMatchWorkspace(match: MatchTimelineItem) {
    calendarScroll.current = calendarRef.current?.closest("main")?.scrollTop ?? 0;
    const params = new URLSearchParams(search);
    params.set("openMatchId", String(match.id));
    params.set("phase", phaseTab);
    if (match.__timelineView) params.set("matchTimeline", match.__timelineView);
    setLocation(`${calendarPath}?${params}`);
  }
  function closeMatchWorkspace() {
    const params = new URLSearchParams(search);
    params.delete("openMatchId");
    params.delete("matchView");
    params.delete("matchTimeline");
    if (requestedMatch && calendarScroll.current === null && !params.has("phase")) {
      const phase = matchPhase(requestedMatch);
      const nextPhase = teamUsesChampionshipSeason && (phase === "autunnale" || phase === "primaverile") ? "campionato" : phase;
      setPhaseTab(nextPhase);
      params.set("phase", nextPhase);
    }
    setLocation(params.size ? `${calendarPath}?${params}` : calendarPath, { replace: true });
  }
  const renderPhaseMatch = (m: MatchTimelineItem) => {
    const originalPostponedView = m.__timelineView === "postponed-original";
    return <MatchCard key={m.id + "-" + (m.__timelineView ?? "standard")} match={m} nextMatch={m.id === nextPhaseId && !originalPostponedView}
      canEditPreNotes={canEditPreNotes && !originalPostponedView} canEditPostNotes={canEditPostNotes && !originalPostponedView}
      canEditSchedule={canEditSchedule && !originalPostponedView} canDeleteMatch={canImportExport && !originalPostponedView}
      canManageMatchPlan={canManageMatchPlan && !originalPostponedView} canViewMatchPlan={canViewMatchPlan && !originalPostponedView}
      teamPlayers={teamPlayers} teamTrainingSchedule={team?.trainingSchedule ?? null} matchSection={currentSection}
      teamName={team?.name ?? ""} teamCategory={team?.category ?? undefined} bulkSelectEnabled={canImportExport && !originalPostponedView}
      bulkSelected={selectedMatchIds.has(m.id)} onBulkToggle={() => togglePhaseMatchSelection(m.id)} onOpenMatch={role==='secretary'?undefined:() => openMatchWorkspace(m)} />;
  };


  const renderTournamentResults = (group: TournamentCardGroup) => (<details key={group.competition} className="rounded-xl border bg-card p-3">
              <DisclosureSummary className="text-sm font-medium">{selectedSharedTournamentId ? "Risultati e classifica del torneo" : group.competition}</DisclosureSummary>
              {Array.from(new Map(group.matches.map(game => {
                const actual = matches.find(item => item.id === game.id);
                const date = new Date(actual?.isPostponed && actual.rescheduleDate ? actual.rescheduleDate : game.date);
                const day = date.toLocaleDateString("it-IT", { timeZone:"Europe/Rome" });
                return [day, game.id] as const;
              })).entries()).map(([day, id]) => (
                <button key={day} type="button" className="mt-2 mr-2 rounded-lg border px-3 py-2 text-sm font-medium hover:bg-muted"
                  onClick={() => {
                    const params = new URLSearchParams(search);
                    params.set("openMatchId",String(id)); params.set("phase","tornei"); params.set("matchView","convocati");
                    params.delete("matchTimeline");
                    setLocation(calendarPath+"?"+params);
                  }}>Convocazione giornata · {day}</button>
              ))}
              <div className="mt-3"><TournamentGroupedCards
              groups={[group]}
              clubLabel={clubLabel}
              programSelection={tournamentProgramSelection}
              onProgramChange={(competition, value) =>
                setTournamentProgramSelection((prev) => ({ ...prev, [competition]: value }))
              }
              canUploadDocuments={canImportExport && !group.matches.some(match => match.notes?.includes("[FTB_SHARED_TOURNAMENT:"))}
              canManageTournament={canManageTournament && !group.matches.some(match => match.notes?.includes("[FTB_SHARED_TOURNAMENT:"))}
              canEditTournamentScores={canEditTournamentScores}
              attachmentsByCompetition={tournamentAttachmentsByCompetition}
              programsByCompetition={tournamentProgramsByCompetition}
              scoresByCompetition={tournamentScoresByCompetition}
              pointsRulesByCompetition={tournamentPointsRulesByCompetition}
              finalsRulesByCompetition={tournamentFinalsRulesByCompetition}
              onEditTournament={openTournamentEdit}
              onDeleteTournament={deleteTournament}
              onLocalDocumentSelected={appendLocalTournamentDocument}
              onDocumentRename={renameTournamentDocument}
              onTournamentScoreChange={updateTournamentProgramScore}
              onTournamentPointsRuleChange={updateTournamentPointsRule}
              onTournamentFinalsRuleChange={updateTournamentFinalsRule}
              onTournamentProgramEntryChange={updateTournamentProgramEntry}
              onTournamentProgramGroupsChange={updateTournamentProgramGroups}
              /></div>
            </details>);
  if (!teamId) return <div className="p-6 text-muted-foreground">Squadra non trovata.</div>;
  if (detailMatchId) {
    const match = matches.find(item => item.id === detailMatchId && item.teamId === teamId);
    if (isLoading || !team) return <p role="status" className="p-4 text-sm text-muted-foreground">Caricamento scheda partita...</p>;
    if (!match) return <p role="alert" className="p-4 text-sm text-destructive">Scheda partita non disponibile per questa squadra.</p>;
    return <MatchCard startExpanded key={match.id} match={match} canEditPreNotes={canEditPreNotes} canEditPostNotes={canEditPostNotes}
      canEditSchedule={canEditSchedule} canDeleteMatch={false} canManageMatchPlan={canManageMatchPlan} canViewMatchPlan={canViewMatchPlan}
      teamPlayers={teamPlayers} teamTrainingSchedule={team.trainingSchedule ?? null} matchSection={currentSection}
      teamName={team.name} teamCategory={team.category ?? undefined} bulkSelectEnabled={false} bulkSelected={false} onBulkToggle={() => {}} />;
  }


  return (
    <>
    {tournamentSocietyChoice.dialog}
    {openMatchIdFromQuery && role!=='secretary' && (
      workspaceMatch && team ? <MatchCard key={`${workspaceMatch.id}-${workspaceMatch.__timelineView ?? "standard"}`}
        match={workspaceMatch}
        workspace={{ initialSection: canViewMatchPlan && workspaceMatch.__timelineView !== "postponed-original" ? initialWorkspaceSection : initialWorkspaceSection === "resoconto" ? "resoconto" : "gara", onBack: closeMatchWorkspace }}
        canEditPreNotes={canEditPreNotes && workspaceMatch.__timelineView !== "postponed-original"}
        canEditPostNotes={canEditPostNotes && workspaceMatch.__timelineView !== "postponed-original"}
        canEditSchedule={canEditSchedule && workspaceMatch.__timelineView !== "postponed-original"}
        canDeleteMatch={canImportExport && workspaceMatch.__timelineView !== "postponed-original"}
        canManageMatchPlan={canManageMatchPlan && workspaceMatch.__timelineView !== "postponed-original"}
        canViewMatchPlan={canViewMatchPlan && workspaceMatch.__timelineView !== "postponed-original"}
        teamPlayers={teamPlayers} teamTrainingSchedule={team.trainingSchedule ?? null} matchSection={currentSection}
        teamName={team.name} teamCategory={team.category ?? undefined} />
      : <div className="space-y-3">
          <Button type="button" variant="outline" onClick={closeMatchWorkspace}>Torna al calendario</Button>
          <p role={isLoading || teamsLoading ? "status" : "alert"}>{isLoading || teamsLoading ? "Caricamento scheda partita…" : "Scheda partita non disponibile per questa squadra."}</p>
        </div>
    )}
    <div ref={calendarRef} hidden={!!openMatchIdFromQuery&&role!=='secretary'} className="relative min-w-0 w-full overflow-x-clip">
    {(pdfOcrStatus || importPdfMutation.isPending) && (
      <div
        className="fixed bottom-4 right-4 z-[1000] max-w-sm rounded-md border border-border bg-background/95 px-4 py-3 shadow-lg backdrop-blur"
        role="status"
        aria-live="polite"
      >
        <p className="text-xs font-medium text-foreground">
          {pdfOcrStatus ?? "Analisi PDF in corso…"}
        </p>
      </div>
    )}
    {(aiImportStatus || importTournamentAiMutation.isPending) && (
      <div
        className="fixed bottom-4 right-4 z-[1001] max-w-sm rounded-md border border-violet-200 bg-background/95 px-4 py-3 shadow-lg backdrop-blur"
        role="status"
        aria-live="polite"
      >
        <div className="flex items-start gap-2.5">
          <Loader2 className="mt-0.5 h-4 w-4 animate-spin text-violet-600" />
          <div className="space-y-1">
            <p className="text-xs font-semibold text-foreground">Importazione intelligente in corso</p>
            <p className="text-xs text-muted-foreground">
              {aiImportStatus ?? "Analisi AI del torneo in corso..."}
            </p>
            <p className="text-[11px] text-muted-foreground">
              Non chiudere questa pagina: al termine si aprira' l'anteprima modificabile.
            </p>
          </div>
        </div>
      </div>
    )}
    {(smartInternalStatus || importTournamentSmartInternalMutation.isPending) && (
      <div
        className="fixed bottom-4 right-4 z-[1001] max-w-sm rounded-md border border-violet-200 bg-background/95 px-4 py-3 shadow-lg backdrop-blur"
        role="status"
        aria-live="polite"
      >
        <div className="flex items-start gap-2.5">
          <Loader2 className="mt-0.5 h-4 w-4 animate-spin text-violet-600" />
          <div className="space-y-1">
            <p className="text-xs font-semibold text-foreground">Importazione intelligente interna in corso</p>
            <p className="text-xs text-muted-foreground">
              {smartInternalStatus ?? "Analisi interna del torneo in corso..."}
            </p>
            <p className="text-[11px] text-muted-foreground">
              Non chiudere questa pagina: al termine si aprira' l'anteprima modificabile.
            </p>
          </div>
        </div>
      </div>
    )}
    <div className="w-full max-w-full min-w-0 sm:max-w-6xl mx-auto">
      <div className="flex items-center gap-3 mb-5 sm:mb-6">
        {isStandalone && (
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => window.history.back()}>
            <ArrowLeft className="w-4 h-4" />
          </Button>
        )}
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Trophy className="w-6 h-6 text-primary" />
            {team?.name ?? `Squadra #${teamId}`}
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">Calendario Partite — Stagione 2025/2026</p>
        </div>
      </div>

      <input
        ref={importFileRef}
        type="file"
        accept=".xlsx,.xls"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) importMutation.mutate(f);
        }}
      />
      <input
        ref={importPdfFileRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={async (e) => {
          const picked = e.target.files?.[0];
          if (!picked || !team) {
            e.target.value = "";
            return;
          }
          try {
            // Cloniamo subito in memoria: evita errori di permessi del file originale
            // quando l'utente conferma l'import dopo alcuni passaggi UI.
            const raw = await picked.arrayBuffer();
            const safeFile = new File([raw], picked.name, {
              type: picked.type || "application/pdf",
              lastModified: picked.lastModified,
            });
            setPendingPdfFile(safeFile);
            if (pdfImportModeRef.current === "federation") {
              setPdfCategoryFilter(team.name);
            }
            setPdfClubFilter("");
            if (pdfImportModeRef.current === "tournament" && teamId) {
              setPdfImportReferenceDate("");
              const filt = matchTournamentFilter.trim().toLowerCase();
              if (filt) {
                const g = tournamentGroups.find(
                  (x) =>
                    x.competition.toLowerCase().includes(filt) ||
                    filt.includes(x.competition.toLowerCase()),
                );
                if (g) {
                  const stored = getTournamentPdfReferenceDateForEdit(g.competition);
                  if (stored) setPdfImportReferenceDate(stored);
                }
              }
            } else {
              setPdfImportReferenceDate("");
            }
            setPdfFilterOpen(true);
          } catch (err: any) {
            toast({
              title: "Impossibile leggere il PDF selezionato",
              description: err?.message ?? "Controlla che il file sia accessibile e riprova.",
              variant: "destructive",
            });
          } finally {
            e.target.value = "";
          }
        }}
      />

      <input
        ref={importTournamentProgramRef}
        aria-label="Programma torneo PDF o immagine"
        type="file"
        accept=".pdf,application/pdf,.jpg,.jpeg,.png,.webp,image/*"
        className="hidden"
        onChange={async (e) => {
          const picked = e.target.files?.[0];
          e.target.value = "";
          if (!picked) return;
          importTournamentProgramMutation.mutate(picked);
        }}
      />


      <input
        ref={importTournamentAiRef}
        type="file"
        accept=".pdf,application/pdf,.jpg,.jpeg,.png,.webp,.gif,.bmp,image/*,.doc,.docx,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.xls,.xlsx,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="hidden"
        onChange={async (e) => {
          const picked = e.target.files?.[0];
          e.target.value = "";
          if (!picked) return;
          importTournamentAiMutation.mutate(picked);
        }}
      />
      <div className="mt-5 sm:mt-6 min-w-0">
      {imageOcrStatus && (
        <div className="mb-3 rounded-md border bg-muted/30 px-3 py-2 text-sm text-muted-foreground" role="status" aria-live="polite">
          {imageOcrStatus}
        </div>
      )}
      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Caricamento...</div>
      ) : (
        <div className="space-y-4 min-w-0">
          {!(phaseTab === "tornei" && selectedSharedTournamentId) && <div className="match-phase-overview grid grid-cols-2 xl:grid-cols-4 gap-2 min-w-0">
            {teamUsesChampionshipSeason ? (
              <>
                <button
                  type="button"
                  onClick={() => setPhaseTab("campionato")}
                  className={cn(
                    "text-left rounded-xl border p-4 transition-all hover:bg-muted/40",
                    phaseTab === "campionato" ? "border-emerald-500/50 bg-emerald-500/5 ring-1 ring-emerald-500/20" : "border-border",
                  )}
                >
                  <div className="flex items-center gap-2 mb-1">
                    <div className="w-9 h-9 rounded-lg bg-emerald-500/15 flex items-center justify-center">
                      <ListChecks className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    </div>
                    <span className="font-semibold text-sm">Tutto il campionato</span>
                  </div>
                  <p className="text-2xl font-bold tabular-nums">{campionato.length}</p>
                  <p className="text-xs text-muted-foreground">gare di campionato</p>
                </button>
                {(["andata", "ritorno"] as const).map(turn => (
                  <button key={turn} type="button" aria-pressed={phaseTab === turn} onClick={() => setPhaseTab(turn)}
                    className={cn("rounded-xl border p-4 text-left transition-colors hover:bg-muted/40",
                      phaseTab === turn ? "border-emerald-500/50 bg-emerald-500/5 ring-1 ring-emerald-500/20" : "border-border")}>
                    <span className="text-sm font-semibold">{turn === "andata" ? "Andata" : "Ritorno"}</span>
                    <p className="text-2xl font-bold tabular-nums">{championshipLegs[turn].length}</p>
                    <p className="text-xs text-muted-foreground">gare del girone</p>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setLocation(teamChampionshipsPath)}
                  className="text-left rounded-xl border border-border p-4 transition-all hover:bg-muted/40"
                >
                  <div className="flex items-center gap-2 mb-1">
                    <div className="w-9 h-9 rounded-lg bg-blue-500/15 flex items-center justify-center">
                      <Trophy className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                    </div>
                    <span className="font-semibold text-sm">Classifica girone</span>
                  </div>
                  <p className="text-2xl font-bold tabular-nums">{campionato.length > 0 ? 1 : 0}</p>
                  <p className="text-xs text-muted-foreground">risultati e graduatoria</p>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setPhaseTab("autunnale")}
                  className={cn(
                    "text-left rounded-xl border p-4 transition-all hover:bg-muted/40",
                    phaseTab === "autunnale" ? "border-amber-500/50 bg-amber-500/5 ring-1 ring-amber-500/20" : "border-border",
                  )}
                >
                  <div className="flex items-center gap-2 mb-1">
                    <div className="w-9 h-9 rounded-lg bg-amber-500/15 flex items-center justify-center">
                      <Leaf className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                    </div>
                    <span className="font-semibold text-sm">Fase autunnale</span>
                  </div>
                  <p className="text-2xl font-bold tabular-nums">{autunnale.length}</p>
                  <p className="text-xs text-muted-foreground">partite (ago–gen)</p>
                </button>
                <button
                  type="button"
                  onClick={() => setPhaseTab("primaverile")}
                  className={cn(
                    "text-left rounded-xl border p-4 transition-all hover:bg-muted/40",
                    phaseTab === "primaverile" ? "border-pink-500/50 bg-pink-500/5 ring-1 ring-pink-500/20" : "border-border",
                  )}
                >
                  <div className="flex items-center gap-2 mb-1">
                    <div className="w-9 h-9 rounded-lg bg-pink-500/15 flex items-center justify-center">
                      <Flower2 className="w-4 h-4 text-pink-700 dark:text-pink-400" />
                    </div>
                    <span className="font-semibold text-sm">Fase primaverile</span>
                  </div>
                  <p className="text-2xl font-bold tabular-nums">{primaverile.length}</p>
                  <p className="text-xs text-muted-foreground">partite (feb–lug)</p>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setPhaseTab("tornei")}
              className={cn(
                "text-left rounded-xl border p-4 transition-all hover:bg-muted/40",
                phaseTab === "tornei" ? "border-violet-500/50 bg-violet-500/5 ring-1 ring-violet-500/20" : "border-border",
              )}
            >
              <div className="flex items-center gap-2 mb-1">
                <div className="w-9 h-9 rounded-lg bg-violet-500/15 flex items-center justify-center">
                  <Trophy className="w-4 h-4 text-violet-700 dark:text-violet-400" />
                </div>
                <span className="font-semibold text-sm">Tornei</span>
              </div>
              <p className="text-2xl font-bold tabular-nums">{torneoGroupCount}</p>
              <p className="text-xs text-muted-foreground">tornei registrati</p>
            </button>
            <button
              type="button"
              onClick={() => setPhaseTab("amichevoli")}
              className={cn(
                "text-left rounded-xl border p-4 transition-all hover:bg-muted/40",
                phaseTab === "amichevoli" ? "border-sky-500/50 bg-sky-500/5 ring-1 ring-sky-500/20" : "border-border",
              )}
            >
              <div className="flex items-center gap-2 mb-1">
                <div className="w-9 h-9 rounded-lg bg-sky-500/15 flex items-center justify-center">
                  <Handshake className="w-4 h-4 text-sky-700 dark:text-sky-400" />
                </div>
                <span className="font-semibold text-sm">Amichevoli</span>
              </div>
              <p className="text-2xl font-bold tabular-nums">{amichevoli.length}</p>
              <p className="text-xs text-muted-foreground">partite non ufficiali</p>
            </button>
          </div>}

          {!(phaseTab === "tornei" && selectedSharedTournamentId) && renderPhaseImportToolbar(activePhase.items)}

          {phaseTab === "tornei" && teamId && !selectedLegacyTournament && <SharedTournamentHub key={teamId} teamId={teamId} teams={teams} canManage={canManageTournament} open={createSharedTournamentOpen} onOpenChange={setCreateSharedTournamentOpen}
            resultsPanel={selectedSharedTournamentId ? <div className="space-y-2">{tournamentGroups.map(renderTournamentResults)}</div> : undefined}
            callupsPanel={selectedSharedTournamentId && canViewMatchPlan ? <div className="space-y-3">
              {Array.from(new Map(torneiFiltered.map(game=>[new Date(game.isPostponed&&game.rescheduleDate?game.rescheduleDate:game.date).toLocaleDateString("sv-SE",{timeZone:"Europe/Rome"}),game.id])).entries()).sort(([a],[b])=>a.localeCompare(b)).map(([day,id])=><details key={day} className="rounded-lg border p-3">
                <DisclosureSummary>Convocazione · {day.split("-").reverse().join("/")}</DisclosureSummary>
                <Button className="mt-2" size="sm" onClick={()=>{const params=new URLSearchParams(search);params.set("openMatchId",String(id));params.set("phase","tornei");params.set("matchView","convocati");params.delete("matchTimeline");setLocation(calendarPath+"?"+params);}}>Apri convocazione e schieramenti</Button>
              </details>)}
            </div> : undefined} />}

          {phaseTab==="tornei"&&!selectedSharedTournamentId&&team&&(()=>{
            const legacyGroups=tournamentGroups.filter(group=>!group.matches.every(match=>match.notes?.includes("[FTB_SHARED_TOURNAMENT:")));
            const group=legacyGroups.find(item=>item.competition===selectedLegacyTournament);
            const navigate=(name:string)=>{const params=new URLSearchParams(search);params.set("phase","tornei");if(name)params.set("legacyTournament",name);else params.delete("legacyTournament");params.delete("openMatchId");setLocation(calendarPath+"?"+params);setLegacyTournamentView("program");};
            if(!group)return legacyGroups.map(item=><Button key={item.competition} variant="outline" className="w-full justify-between h-auto py-3 whitespace-normal" onClick={()=>navigate(item.competition)}>{item.competition}<ChevronDown className="w-4 h-4 shrink-0"/></Button>);
            const program=tournamentProgramsByCompetition[group.competition]??[];
            const actual=matches.filter(match=>match.competition===group.competition&&match.teamId===teamId);
            const dates=[...new Map(actual.map(match=>[new Date(match.date).toLocaleDateString("sv-SE",{timeZone:"Europe/Rome"}),match.id])).entries()].sort(([a],[b])=>a.localeCompare(b));
            const shown=program.filter(entry=>!legacyTournamentOwn||entry.ownSide==="home"||entry.ownSide==="away"||actual.some(match=>new Date(match.date).getTime()===new Date(entry.date).getTime()&&normalizeTournamentText(match.opponent)===normalizeTournamentText(match.homeAway==="home"?entry.awayTeam:entry.homeTeam)));
            return <section className="rounded-xl border bg-card p-3 space-y-3">
              <div className="flex flex-wrap justify-between items-center gap-2"><h3 className="font-semibold">{group.competition}</h3><Button size="sm" variant="outline" onClick={()=>navigate("")}>Tutti i tornei</Button></div>
              <div className="flex flex-wrap gap-2">{([["program","Programma e campi"],["callups","Convocazioni"],["results","Risultati"],["docs","Info e documenti"]] as const).filter(([id])=>id!=="callups"||canViewMatchPlan).map(([id,label])=><Button key={id} size="sm" variant={legacyTournamentView===id?"default":"outline"} onClick={()=>setLegacyTournamentView(id)}>{label}</Button>)}</div>
              {legacyTournamentView==="program"&&<>
                <div className="flex flex-wrap gap-2 items-center"><Button size="sm" variant={!legacyTournamentOwn?"default":"outline"} onClick={()=>setLegacyTournamentOwn(false)}>Tutte le gare</Button><Button size="sm" variant={legacyTournamentOwn?"default":"outline"} onClick={()=>setLegacyTournamentOwn(true)}>Mie gare</Button>{canManageTournament&&<Button size="sm" variant="outline" onClick={()=>openTournamentEdit(group)}>Modifica programma</Button>}<span className="text-xs text-muted-foreground">{shown.length} gare</span></div>
                <div className="divide-y">{shown.map(entry=>{const game=actual.find(match=>new Date(match.date).getTime()===new Date(entry.date).getTime()&&normalizeTournamentText(match.opponent)===normalizeTournamentText(match.homeAway==="home"?entry.awayTeam:entry.homeTeam));return <div key={entry.id} className="py-2 flex flex-wrap items-center gap-2 text-sm"><strong className="text-primary">{new Date(entry.date).toLocaleString("it-IT",{timeZone:"Europe/Rome",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"})}</strong><span className="flex-1 min-w-0 break-words">{entry.homeTeam} – {entry.awayTeam}</span>{entry.group&&<small>{entry.group}</small>}{game&&role!=="secretary"&&<Button size="sm" variant="outline" onClick={()=>openMatchWorkspace(buildMatchTimelineItems([game])[0])}>Apri gara</Button>}</div>;})}</div>
              </>}
              {legacyTournamentView==="callups"&&dates.map(([day,id])=><Button key={day} size="sm" variant="outline" className="w-full justify-start" onClick={()=>{const params=new URLSearchParams(search);params.set("openMatchId",String(id));params.set("matchView","convocati");setLocation(calendarPath+"?"+params);}}>Convocazione giornata · {day.split("-").reverse().join("/")}</Button>)}
              {legacyTournamentView==="results"&&<>{renderTournamentResults(group)}<details className="rounded-lg border p-2"><DisclosureSummary>Dettaglio gare dell’annata</DisclosureSummary><div className="space-y-2">{buildMatchTimelineItems(actual).map(renderPhaseMatch)}</div></details></>}
              {legacyTournamentView==="docs"&&<div className="space-y-2">{canImportExport&&<label className="block text-sm">Carica documento<input type="file" className="block w-full text-sm" onChange={event=>{const file=event.target.files?.[0];if(file)void appendLocalTournamentDocument(group.competition,file);event.target.value="";}}/></label>}{(tournamentAttachmentsByCompetition[group.competition]??[]).map(doc=><ExportFileLink key={doc.id} className="block text-primary underline break-words" href={doc.dataUrl} download={doc.name}>{doc.name}</ExportFileLink>)}{canManageTournament&&<Button size="sm" variant="outline" onClick={()=>openTournamentEdit(group)}>Modifica informazioni torneo</Button>}</div>}
            </section>;
          })()}
          {(phaseTab !== "tornei" || !!selectedSharedTournamentId) && <MatchListContainer className="space-y-3">
          {phaseTab === "tornei" && <DisclosureSummary className="text-sm font-medium">Elenco partite · {activePhase.rawCount}</DisclosureSummary>}
          {phaseTab === "tornei" && !!selectedSharedTournamentId && renderPhaseImportToolbar(activePhase.items)}
          {team && teamId && (
            <div className="rounded-xl border border-border/80 bg-card text-card-foreground shadow-sm">
              <div className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
                <div className="relative min-w-0 flex-1">
                  <Label htmlFor="match-list-search" className="sr-only">Cerca avversario, competizione, luogo o note</Label>
                  <Search aria-hidden="true" className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground"/>
                  <Input id="match-list-search" type="search" value={matchSearchText} onChange={event=>setMatchSearchText(event.target.value)} placeholder="Cerca avversario, competizione o note…" className="h-9 pl-8"/>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-9 shrink-0 justify-between gap-3 px-2 text-xs hover:bg-transparent"
                  aria-expanded={matchFiltersOpen}
                  onClick={() => setMatchFiltersOpen((o) => !o)}
                >
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    <Filter className="w-4 h-4 text-primary shrink-0" />
                    Filtri elenco partite
                    {matchFiltersActive && (
                      <span className="text-[10px] rounded-full px-2 py-0.5 bg-primary/10 text-primary border border-primary/20">
                        attivi
                      </span>
                    )}
                  </span>
                  <ChevronDown className={cn("w-4 h-4 text-muted-foreground transition-transform", matchFiltersOpen && "rotate-180")} />
                </Button>
              </div>
              {matchFiltersOpen ? (
                <div className="px-4 pb-4 sm:px-5 sm:pb-5 space-y-5 border-t border-border/60">
                    <div className="grid grid-cols-1 md:grid-cols-[1fr_minmax(0,240px)] gap-4 items-end">
                      <div className="min-w-0 space-y-1.5">
                        <span className="text-xs font-medium text-muted-foreground block">Casa / trasferta</span>
                        <div className="flex rounded-md border border-border bg-background p-0.5 gap-0.5">
                          <Button
                            type="button"
                            size="sm"
                            variant={matchVenueFilter === "all" ? "secondary" : "ghost"}
                            className="h-8 flex-1 text-xs"
                            onClick={() => setMatchVenueFilter("all")}
                          >
                            Tutte
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant={matchVenueFilter === "home" ? "secondary" : "ghost"}
                            className="h-8 flex-1 text-xs"
                            onClick={() => setMatchVenueFilter("home")}
                          >
                            Casa
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant={matchVenueFilter === "away" ? "secondary" : "ghost"}
                            className="h-8 flex-1 text-xs"
                            onClick={() => setMatchVenueFilter("away")}
                          >
                            Trasferta
                          </Button>
                        </div>
                      </div>
                    </div>

                    <div className="min-w-0 space-y-1.5">
                      <Label htmlFor="match-list-tournament" className="text-xs font-medium text-muted-foreground">
                        Nome torneo
                      </Label>
                      <Input
                        id="match-list-tournament"
                        value={matchTournamentFilter}
                        onChange={(e) => setMatchTournamentFilter(e.target.value)}
                        placeholder="Filtra per testo nella competizione (coppa, trofeo, nome torneo…)"
                        className="h-9"
                      />
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        Nella tab Tornei restringe l&apos;elenco sotto ai filtri; tutte le partite torneo restano in un unico elenco ordinato per data e orario.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-10 items-start pt-1 border-t border-border/50">
                      <div className="min-w-0 space-y-3">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                          Data e orario
                        </p>
                        <ScheduleFilterFields
                          value={scheduleFilter}
                          onChange={setScheduleFilter}
                          idPrefix="team-cal"
                          includeExactTime={false}
                        />
                      </div>
                      <div className="min-w-0 space-y-3 lg:border-l lg:border-border/50 lg:pl-10 pt-6 lg:pt-0 border-t lg:border-t-0 border-border/50">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                          Squadra (sq.A / sq.B)
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {(["all", "a", "b", "c"] as const).map((k) => (
                            <Button
                              key={k}
                              type="button"
                              size="sm"
                              variant={matchSquadFilter === k ? "secondary" : "outline"}
                              className="h-8 text-xs px-3"
                              onClick={() => setMatchSquadFilter(k)}
                            >
                              {k === "all" ? "Tutte" : `sq.${k.toUpperCase()}`}
                            </Button>
                          ))}
                        </div>
                        {!teamNameHasSquadMarker(team.name) && (
                          <p className="text-[11px] text-muted-foreground leading-relaxed">
                            Con «sq.A», «sq.B»… nel nome squadra il filtro restringe l&apos;elenco; altrimenti le opzioni non hanno effetto.
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="border-t border-border/50 pt-4">
                      <ScheduleFilterExactBlock
                        value={scheduleFilter}
                        onChange={setScheduleFilter}
                        idPrefix="team-cal"
                        variant="plain"
                      />
                    </div>

                    <div className="flex justify-end border-t border-border/50 pt-4">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-9 gap-1.5"
                        disabled={!matchFiltersActive}
                        onClick={() => {
                          setMatchSearchText("");
                          setMatchTournamentFilter("");
                          setMatchVenueFilter("all");
                          setMatchSquadFilter("all");
                          setScheduleFilter({ ...EMPTY_SCHEDULE_FILTER });
                        }}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Azzera filtri
                      </Button>
                    </div>
                  </div>
              ) : null}
            </div>
          )}

          {activePhase.items.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-muted-foreground text-sm">
                {matchFiltersActive && activePhase.rawCount > 0
                  ? "Nessuna partita in questa fase corrisponde ai filtri. Modifica i criteri sopra o usa «Azzera filtri»."
                  : "Nessuna partita in questa fase."}
              </CardContent>
            </Card>
          ) : <>
            <p className="flex flex-wrap gap-4 text-[11px] text-muted-foreground"><span>● Da preparare</span><span className="text-amber-700 dark:text-amber-300">● Da completare</span><span className="text-emerald-700 dark:text-emerald-300">● Preparazione completa</span></p>
            {upcomingPhaseItems.map(renderPhaseMatch)}
            {historicalPhaseItems.length > 0 && <details className="rounded-xl border bg-card p-3" open={matchFiltersActive || undefined}>
              <DisclosureSummary className="text-sm font-medium">Partite passate e rinviate · {historicalPhaseItems.length}</DisclosureSummary>
              <div className="mt-3 space-y-3">{historicalPhaseItems.map(renderPhaseMatch)}</div>
            </details>}
          </>}
          </MatchListContainer>}
        </div>
      )}
      </div>
    </div>
      <Dialog
        open={createMatchOpen}
        onOpenChange={setCreateMatchOpen}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Crea partita</DialogTitle>
            <DialogDescription>
              Inserisci i dati principali per aggiungere una nuova partita al calendario.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="new-match-opponent">Avversario</Label>
              <Input
                id="new-match-opponent"
                value={newMatchForm.opponent}
                onChange={(e) => setNewMatchForm((p) => ({ ...p, opponent: e.target.value }))}
                placeholder="Es. AFFRICO SSD A R.L."
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="new-match-date">Data</Label>
                <Input
                  id="new-match-date"
                  type="date"
                  value={newMatchForm.date}
                  onChange={(e) => setNewMatchForm((p) => ({ ...p, date: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="new-match-time">Orario (24h)</Label>
                <Input
                  id="new-match-time"
                  type="text"
                  value={newMatchForm.time}
                  onChange={(e) =>
                    setNewMatchForm((p) => ({ ...p, time: formatTimeInputLive(e.target.value) }))
                  }
                  placeholder="10:00 o 1000"
                  inputMode="numeric"
                  autoComplete="off"
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>Casa / Trasferta</Label>
                <div className="flex rounded-md border border-border bg-background p-0.5 gap-0.5">
                  <Button
                    type="button"
                    size="sm"
                    variant={newMatchForm.homeAway === "home" ? "secondary" : "ghost"}
                    className="h-8 flex-1 text-xs"
                    onClick={() => setNewMatchForm((p) => ({ ...p, homeAway: "home" }))}
                  >
                    Casa
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={newMatchForm.homeAway === "away" ? "secondary" : "ghost"}
                    className="h-8 flex-1 text-xs"
                    onClick={() => setNewMatchForm((p) => ({ ...p, homeAway: "away" }))}
                  >
                    Trasferta
                  </Button>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="new-match-competition">Competizione</Label>
                <Input
                  id="new-match-competition"
                  value={newMatchForm.competition}
                  onChange={(e) => setNewMatchForm((p) => ({ ...p, competition: e.target.value }))}
                  placeholder="Es. Campionato, Torneo, Amichevole"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="new-match-location">Luogo</Label>
                <Input
                  id="new-match-location"
                  value={newMatchForm.location}
                  onChange={(e) => setNewMatchForm((p) => ({ ...p, location: e.target.value }))}
                  placeholder="Es. Campo sportivo..."
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setCreateMatchOpen(false)}>
              Annulla
            </Button>
            <Button type="button" disabled={createMatchMutation.isPending} onClick={() => createMatchMutation.mutate()}>
              {createMatchMutation.isPending ? "Salvataggio..." : "Crea partita"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={createTournamentOpen}
        onOpenChange={(open) => {
          setCreateTournamentOpen(open);
          if (!open) setManualTournamentForm(defaultManualTournamentForm());
        }}
      >
        <DialogContent className="max-w-4xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Crea torneo</DialogTitle>
            <DialogDescription>
              Inserisci programma, gironi e finali quando il file non e&apos; leggibile o vuoi creare il torneo manualmente.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="manual-tournament-name">Nome torneo</Label>
                <Input
                  id="manual-tournament-name"
                  value={manualTournamentForm.name}
                  onChange={(e) => setManualTournamentForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="Es. Torneo Villa Medicea"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="manual-tournament-location">Luogo</Label>
                <Input
                  id="manual-tournament-location"
                  value={manualTournamentForm.location}
                  onChange={(e) => setManualTournamentForm((p) => ({ ...p, location: e.target.value }))}
                  placeholder="Campo, impianto, comune..."
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="manual-tournament-start">Data inizio</Label>
                <Input
                  id="manual-tournament-start"
                  type="date"
                  value={manualTournamentForm.startDate}
                  onChange={(e) => setManualTournamentForm((p) => ({ ...p, startDate: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="manual-tournament-end">Data fine</Label>
                <Input
                  id="manual-tournament-end"
                  type="date"
                  value={manualTournamentForm.endDate}
                  onChange={(e) => setManualTournamentForm((p) => ({ ...p, endDate: e.target.value }))}
                />
              </div>
            </div>

            <div className="rounded-lg border border-border/70 bg-muted/20 p-3 space-y-3">
              <label className="flex items-center gap-2 text-sm font-medium">
                <Checkbox
                  checked={manualTournamentForm.overnight}
                  onCheckedChange={(checked) => setManualTournamentForm((p) => ({ ...p, overnight: checked === true }))}
                />
                Torneo con pernottamento
              </label>
                  {manualTournamentForm.overnight ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="manual-tournament-overnight-from">Data partenza</Label>
                    <Input
                      id="manual-tournament-overnight-from"
                      type="date"
                      value={manualTournamentForm.overnightFrom}
                      onChange={(e) => setManualTournamentForm((p) => ({ ...p, overnightFrom: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="manual-tournament-overnight-to">Data ritorno</Label>
                    <Input
                      id="manual-tournament-overnight-to"
                      type="date"
                      value={manualTournamentForm.overnightTo}
                      onChange={(e) => setManualTournamentForm((p) => ({ ...p, overnightTo: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1 md:col-span-2">
                    <Label htmlFor="manual-tournament-overnight-notes">Note pernottamento</Label>
                    <Textarea
                      id="manual-tournament-overnight-notes"
                      className="min-h-20"
                      value={manualTournamentForm.overnightNotes}
                      onChange={(e) => setManualTournamentForm((p) => ({ ...p, overnightNotes: e.target.value }))}
                      placeholder="Hotel, ritrovo, trasporto, pasti, referente..."
                    />
                  </div>
                </div>
              ) : null}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label>Gironi e squadre</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={() => setManualTournamentForm((p) => ({
                    ...p,
                    groups: [...p.groups, { id: `group-${Date.now()}`, name: `Girone ${String.fromCharCode(65 + p.groups.length)}`, teams: [""] }],
                  }))}
                >
                  <Plus className="w-3.5 h-3.5 mr-1" />
                  Girone
                </Button>
              </div>
              {manualTournamentForm.groups.map((group, groupIndex) => (
                <div key={group.id} className="rounded-lg border border-border/70 p-3 space-y-2">
                  <Input
                    value={group.name}
                    onChange={(e) => setManualTournamentForm((p) => ({
                      ...p,
                      groups: p.groups.map((item) => item.id === group.id ? { ...item, name: e.target.value } : item),
                    }))}
                    placeholder="Nome girone"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {group.teams.map((team, teamIndex) => (
                      <Input
                        key={`${group.id}-${teamIndex}`}
                        list="manual-tournament-team-options"
                        value={team}
                        onChange={(e) => setManualTournamentForm((p) => ({
                          ...p,
                          groups: p.groups.map((item) => item.id === group.id
                            ? { ...item, teams: item.teams.map((value, idx) => idx === teamIndex ? e.target.value : value) }
                            : item),
                        }))}
                        placeholder={`Squadra ${teamIndex + 1}`}
                      />
                    ))}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => setManualTournamentForm((p) => ({
                      ...p,
                      groups: p.groups.map((item, idx) => item.id === group.id
                        ? { ...item, teams: [...item.teams, ""] }
                        : item),
                    }))}
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" />
                    Squadra
                  </Button>
                </div>
              ))}
              <datalist id="manual-tournament-team-options">
                {tournamentAllTeamsForInput(manualTournamentForm.groups).map((teamName) => <option key={teamName} value={teamName} />)}
              </datalist>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label>Turni di gioco / programma gironi</Label>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => setManualTournamentForm((p) => ({
                      ...p,
                      matches: completeTournamentRoundRobinMatches(p),
                    }))}
                  >
                    Genera mancanti
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => setManualTournamentForm((p) => ({
                      ...p,
                      matches: [...p.matches, { id: `match-${Date.now()}`, date: "", time: "", group: p.groups[0]?.name || "Girone A", homeTeam: "", awayTeam: "" }],
                    }))}
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" />
                    Partita
                  </Button>
                </div>
              </div>
              {manualTournamentForm.matches.map((row) => {
                const teamListId = `manual-match-teams-${row.id}`;
                const groupOptions = tournamentGroupSelectOptions(manualTournamentForm.groups, row.group);
                const teamOptions = tournamentTeamsForInput(manualTournamentForm.groups, row.group);
                return (
                  <TournamentFixtureDisclosure key={row.id} homeTeam={row.homeTeam} awayTeam={row.awayTeam} date={row.date} time={row.time} field={row.group} contentClassName="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Input type="date" value={row.date} onChange={(e) => setManualTournamentForm((p) => ({ ...p, matches: p.matches.map((item) => item.id === row.id ? { ...item, date: e.target.value } : item) }))} />
                    <Input placeholder="Ora" inputMode="numeric" value={row.time} onChange={(e) => setManualTournamentForm((p) => ({ ...p, matches: p.matches.map((item) => item.id === row.id ? { ...item, time: formatTimeInputLive(e.target.value) } : item) }))} />
                    <Select value={row.group} onValueChange={(value) => setManualTournamentForm((p) => ({ ...p, matches: p.matches.map((item) => item.id === row.id ? { ...item, group: value, homeTeam: "", awayTeam: "" } : item) }))}>
                      <SelectTrigger>
                        <SelectValue placeholder="Girone/Campo" />
                      </SelectTrigger>
                      <SelectContent>
                        {groupOptions.map((groupName) => (
                          <SelectItem key={groupName} value={groupName}>{groupName}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input list={teamListId} placeholder="Squadra 1" value={row.homeTeam} onChange={(e) => setManualTournamentForm((p) => ({ ...p, matches: p.matches.map((item) => item.id === row.id ? { ...item, homeTeam: e.target.value } : item) }))} />
                    <Input list={teamListId} placeholder="Squadra 2" value={row.awayTeam} onChange={(e) => setManualTournamentForm((p) => ({ ...p, matches: p.matches.map((item) => item.id === row.id ? { ...item, awayTeam: e.target.value } : item) }))} />
                    <datalist id={teamListId}>
                      {teamOptions.map((teamName) => <option key={teamName} value={teamName} />)}
                    </datalist>
                  </TournamentFixtureDisclosure>
                );
              })}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label>Finali / fase finale</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={() => setManualTournamentForm((p) => ({
                    ...p,
                    finals: [...p.finals, { id: `final-${Date.now()}`, date: "", time: "", label: "Finale", homeTeam: "da completare", awayTeam: "da completare" }],
                  }))}
                >
                  <Plus className="w-3.5 h-3.5 mr-1" />
                  Finale
                </Button>
              </div>
              {manualTournamentForm.finals.map((row) => (
                <TournamentFixtureDisclosure key={row.id} homeTeam={row.homeTeam} awayTeam={row.awayTeam} date={row.date} time={row.time} contentClassName="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Input type="date" value={row.date} onChange={(e) => setManualTournamentForm((p) => ({ ...p, finals: p.finals.map((item) => item.id === row.id ? { ...item, date: e.target.value } : item) }))} />
                  <Input placeholder="Ora" inputMode="numeric" value={row.time} onChange={(e) => setManualTournamentForm((p) => ({ ...p, finals: p.finals.map((item) => item.id === row.id ? { ...item, time: formatTimeInputLive(e.target.value) } : item) }))} />
                  <Input list="manual-final-labels" placeholder="Nome finale" value={row.label} onChange={(e) => setManualTournamentForm((p) => ({ ...p, finals: p.finals.map((item) => item.id === row.id ? { ...item, label: e.target.value } : item) }))} />
                  <Input list="manual-final-teams" placeholder="Squadra 1" value={row.homeTeam} onChange={(e) => setManualTournamentForm((p) => ({ ...p, finals: p.finals.map((item) => item.id === row.id ? { ...item, homeTeam: e.target.value } : item) }))} />
                  <Input list="manual-final-teams" placeholder="Squadra 2" value={row.awayTeam} onChange={(e) => setManualTournamentForm((p) => ({ ...p, finals: p.finals.map((item) => item.id === row.id ? { ...item, awayTeam: e.target.value } : item) }))} />
                  </TournamentFixtureDisclosure>
              ))}
              <datalist id="manual-final-labels">
                {["Finale 1° - 2° posto", "Finale 3° - 4° posto", "Finale 5° - 6° posto", "Finali"].map((label) => <option key={label} value={label} />)}
              </datalist>
              <datalist id="manual-final-teams">
                {["da completare", ...tournamentAllTeamsForInput(manualTournamentForm.groups)].map((teamName) => <option key={teamName} value={teamName} />)}
              </datalist>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setCreateTournamentOpen(false)}>
              Annulla
            </Button>
            <Button type="button" disabled={createTournamentMutation.isPending} onClick={() => createTournamentMutation.mutate()}>
              {createTournamentMutation.isPending ? "Creazione..." : "Crea torneo"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!editingTournament}
        onOpenChange={(open) => {
          if (!open) setEditingTournament(null);
        }}
      >
        <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Modifica torneo</DialogTitle>
            <DialogDescription>
              Aggiorna dati generali, gironi, squadre e accoppiamenti. Punteggi e regole restano nella scheda torneo.
            </DialogDescription>
          </DialogHeader>
          {editingTournament ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="edit-tournament-name">Nome torneo</Label>
                  <Input
                    id="edit-tournament-name"
                    value={editingTournament.name}
                    onChange={(e) =>
                      setEditingTournament((prev) => prev ? { ...prev, name: e.target.value } : prev)
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="edit-tournament-location">Luogo</Label>
                  <Input
                    id="edit-tournament-location"
                    value={editingTournament.location}
                    onChange={(e) =>
                      setEditingTournament((prev) => prev ? { ...prev, location: e.target.value } : prev)
                    }
                    placeholder="da completare"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="edit-tournament-start">Data inizio</Label>
                  <Input
                    id="edit-tournament-start"
                    type="date"
                    value={editingTournament.startDate}
                    onChange={(e) => setEditingTournament((prev) => prev ? { ...prev, startDate: e.target.value } : prev)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="edit-tournament-end">Data fine</Label>
                  <Input
                    id="edit-tournament-end"
                    type="date"
                    value={editingTournament.endDate}
                    onChange={(e) => setEditingTournament((prev) => prev ? { ...prev, endDate: e.target.value } : prev)}
                  />
                </div>
              </div>
              <div className="rounded-lg border border-border/70 bg-muted/20 p-3 space-y-3">
                <label className="flex items-center gap-2 text-sm font-medium">
                  <Checkbox
                    checked={editingTournament.overnight}
                    onCheckedChange={(checked) => setEditingTournament((prev) => prev ? { ...prev, overnight: checked === true } : prev)}
                  />
                  Torneo con pernottamento
                </label>
                {editingTournament.overnight ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="edit-tournament-departure">Data partenza</Label>
                      <Input
                        id="edit-tournament-departure"
                        type="date"
                        value={editingTournament.overnightFrom}
                        onChange={(e) => setEditingTournament((prev) => prev ? { ...prev, overnightFrom: e.target.value } : prev)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="edit-tournament-return">Data ritorno</Label>
                      <Input
                        id="edit-tournament-return"
                        type="date"
                        value={editingTournament.overnightTo}
                        onChange={(e) => setEditingTournament((prev) => prev ? { ...prev, overnightTo: e.target.value } : prev)}
                      />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <Label htmlFor="edit-tournament-overnight-notes">Note pernottamento</Label>
                      <Textarea
                        id="edit-tournament-overnight-notes"
                        className="min-h-20"
                        value={editingTournament.overnightNotes}
                        onChange={(e) => setEditingTournament((prev) => prev ? { ...prev, overnightNotes: e.target.value } : prev)}
                        placeholder="Hotel, ritrovo, trasporto, pasti, referente..."
                      />
                    </div>
                  </div>
                ) : null}
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label>Gironi e squadre</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => setEditingTournament((prev) => prev ? {
                      ...prev,
                      groups: [...prev.groups, { id: `edit-group-${Date.now()}`, name: `Girone ${String.fromCharCode(65 + prev.groups.length)}`, teams: [""] }],
                    } : prev)}
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" />
                    Girone
                  </Button>
                </div>
                {editingTournament.groups.map((group) => (
                  <div key={group.id} className="rounded-lg border border-border/70 p-3 space-y-2">
                    <div className="flex gap-2">
                      <Input
                        value={group.name}
                        onChange={(e) => setEditingTournament((prev) => prev ? {
                          ...prev,
                          groups: prev.groups.map((item) => item.id === group.id ? { ...item, name: e.target.value } : item),
                        } : prev)}
                        placeholder="Nome girone"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-10 w-10 shrink-0 text-muted-foreground hover:text-destructive"
                        onClick={() => setEditingTournament((prev) => prev ? {
                          ...prev,
                          groups: prev.groups.filter((item) => item.id !== group.id),
                        } : prev)}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {group.teams.map((teamName, teamIndex) => (
                        <div key={`${group.id}-${teamIndex}`} className="flex gap-2">
                          <Input
                            list="edit-tournament-team-options"
                            value={teamName}
                            onChange={(e) => setEditingTournament((prev) => prev ? {
                              ...prev,
                              groups: prev.groups.map((item) => item.id === group.id
                                ? { ...item, teams: item.teams.map((value, idx) => idx === teamIndex ? e.target.value : value) }
                                : item),
                            } : prev)}
                            placeholder={`Squadra ${teamIndex + 1}`}
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-10 w-10 shrink-0 text-muted-foreground hover:text-destructive"
                            onClick={() => setEditingTournament((prev) => prev ? {
                              ...prev,
                              groups: prev.groups.map((item) => item.id === group.id
                                ? { ...item, teams: item.teams.filter((_, idx) => idx !== teamIndex) }
                                : item),
                            } : prev)}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      ))}
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs"
                      onClick={() => setEditingTournament((prev) => prev ? {
                        ...prev,
                        groups: prev.groups.map((item) => item.id === group.id ? { ...item, teams: [...item.teams, ""] } : item),
                      } : prev)}
                    >
                      <Plus className="w-3.5 h-3.5 mr-1" />
                      Squadra
                    </Button>
                  </div>
                ))}
                <datalist id="edit-tournament-team-options">
                  {tournamentAllTeamsForInput(editingTournament.groups).map((teamName) => <option key={teamName} value={teamName} />)}
                </datalist>
              </div>
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label>Turni di gioco / accoppiamenti</Label>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs"
                      onClick={() => setEditingTournament((prev) => prev ? {
                        ...prev,
                        matches: completeTournamentRoundRobinMatches({
                          groups: prev.groups,
                          matches: prev.matches,
                          startDate: prev.startDate,
                        }),
                      } : prev)}
                    >
                      Genera mancanti
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs"
                      onClick={() => setEditingTournament((prev) => prev ? {
                        ...prev,
                        matches: [...prev.matches, { id: `edit-match-${Date.now()}`, date: "", time: "", group: prev.groups[0]?.name || "Girone A", homeTeam: "", awayTeam: "" }],
                      } : prev)}
                    >
                      <Plus className="w-3.5 h-3.5 mr-1" />
                      Partita
                    </Button>
                  </div>
                </div>
                {editingTournament.matches.map((row) => {
                  const teamListId = `edit-match-teams-${row.id}`;
                  const groupOptions = tournamentGroupSelectOptions(editingTournament.groups, row.group);
                  const teamOptions = tournamentTeamsForInput(editingTournament.groups, row.group);
                  return (
                    <TournamentFixtureDisclosure key={row.id} homeTeam={row.homeTeam} awayTeam={row.awayTeam} date={row.date} time={row.time} field={row.group} contentClassName="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <Input type="date" value={row.date} onChange={(e) => setEditingTournament((prev) => prev ? { ...prev, matches: prev.matches.map((item) => item.id === row.id ? { ...item, date: e.target.value } : item) } : prev)} />
                      <Input placeholder="Ora" inputMode="numeric" value={row.time} onChange={(e) => setEditingTournament((prev) => prev ? { ...prev, matches: prev.matches.map((item) => item.id === row.id ? { ...item, time: formatTimeInputLive(e.target.value) } : item) } : prev)} />
                      <Select value={row.group} onValueChange={(value) => setEditingTournament((prev) => prev ? { ...prev, matches: prev.matches.map((item) => item.id === row.id ? { ...item, group: value, homeTeam: "", awayTeam: "" } : item) } : prev)}>
                        <SelectTrigger>
                          <SelectValue placeholder="Girone/Campo" />
                        </SelectTrigger>
                        <SelectContent>
                          {groupOptions.map((groupName) => (
                            <SelectItem key={groupName} value={groupName}>{groupName}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Input list={teamListId} placeholder="Squadra 1" value={row.homeTeam} onChange={(e) => setEditingTournament((prev) => prev ? { ...prev, matches: prev.matches.map((item) => item.id === row.id ? { ...item, homeTeam: e.target.value } : item) } : prev)} />
                      <Input list={teamListId} placeholder="Squadra 2" value={row.awayTeam} onChange={(e) => setEditingTournament((prev) => prev ? { ...prev, matches: prev.matches.map((item) => item.id === row.id ? { ...item, awayTeam: e.target.value } : item) } : prev)} />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-10 w-10 text-muted-foreground hover:text-destructive"
                        onClick={() => setEditingTournament((prev) => prev ? { ...prev, matches: prev.matches.filter((item) => item.id !== row.id) } : prev)}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                      <datalist id={teamListId}>
                        {teamOptions.map((teamName) => <option key={teamName} value={teamName} />)}
                      </datalist>
                  </TournamentFixtureDisclosure>
                  );
                })}
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label>Finali / fase finale</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => setEditingTournament((prev) => prev ? {
                      ...prev,
                      finals: [...prev.finals, { id: `edit-final-${Date.now()}`, date: "", time: "", label: "Finale", homeTeam: "da completare", awayTeam: "da completare" }],
                    } : prev)}
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" />
                    Finale
                  </Button>
                </div>
                {editingTournament.finals.map((row) => (
                  <TournamentFixtureDisclosure key={row.id} homeTeam={row.homeTeam} awayTeam={row.awayTeam} date={row.date} time={row.time} contentClassName="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Input type="date" value={row.date} onChange={(e) => setEditingTournament((prev) => prev ? { ...prev, finals: prev.finals.map((item) => item.id === row.id ? { ...item, date: e.target.value } : item) } : prev)} />
                    <Input placeholder="Ora" inputMode="numeric" value={row.time} onChange={(e) => setEditingTournament((prev) => prev ? { ...prev, finals: prev.finals.map((item) => item.id === row.id ? { ...item, time: formatTimeInputLive(e.target.value) } : item) } : prev)} />
                    <Input list="edit-final-labels" placeholder="Nome finale" value={row.label} onChange={(e) => setEditingTournament((prev) => prev ? { ...prev, finals: prev.finals.map((item) => item.id === row.id ? { ...item, label: e.target.value } : item) } : prev)} />
                    <Input list="edit-final-teams" placeholder="Squadra 1" value={row.homeTeam} onChange={(e) => setEditingTournament((prev) => prev ? { ...prev, finals: prev.finals.map((item) => item.id === row.id ? { ...item, homeTeam: e.target.value } : item) } : prev)} />
                    <Input list="edit-final-teams" placeholder="Squadra 2" value={row.awayTeam} onChange={(e) => setEditingTournament((prev) => prev ? { ...prev, finals: prev.finals.map((item) => item.id === row.id ? { ...item, awayTeam: e.target.value } : item) } : prev)} />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-10 w-10 text-muted-foreground hover:text-destructive"
                      onClick={() => setEditingTournament((prev) => prev ? { ...prev, finals: prev.finals.filter((item) => item.id !== row.id) } : prev)}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </TournamentFixtureDisclosure>
                ))}
                <datalist id="edit-final-labels">
                  {["Finale 1° - 2° posto", "Finale 3° - 4° posto", "Finale 5° - 6° posto", "Finali"].map((label) => <option key={label} value={label} />)}
                </datalist>
                <datalist id="edit-final-teams">
                  {["da completare", ...tournamentAllTeamsForInput(editingTournament.groups)].map((teamName) => <option key={teamName} value={teamName} />)}
                </datalist>
              </div>
              <div className="space-y-1">
                <Label htmlFor="edit-tournament-pdf-ref">Data di riferimento PDF (facoltativa)</Label>
                <Input
                  id="edit-tournament-pdf-ref"
                  type="date"
                  value={editingTournament.pdfReferenceDate}
                  onChange={(e) =>
                    setEditingTournament((prev) =>
                      prev ? { ...prev, pdfReferenceDate: e.target.value } : prev,
                    )
                  }
                />
                <p className="text-xs text-muted-foreground">
                  Usata come fallback quando il PDF torneo ha solo orari e accoppiamenti. Valida sul browser in uso (non sul server).
                </p>
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setEditingTournament(null)}>
              Annulla
            </Button>
            <Button
              type="button"
              disabled={!editingTournament || updateTournamentMutation.isPending}
              onClick={() => {
                if (editingTournament) updateTournamentMutation.mutate(editingTournament);
              }}
            >
              {updateTournamentMutation.isPending ? "Salvataggio..." : "Salva"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={pdfFilterOpen}
        onOpenChange={(open) => {
          setPdfFilterOpen(open);
          if (!open && !pdfKeepPendingWhilePickerRef.current) setPendingPdfFile(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {pdfImportMode === "tournament" ? "Filtro import PDF torneo" : "Filtro import PDF federazione"}
              {team ? ` — ${team.name}` : ""}
            </DialogTitle>
            <DialogDescription>
              {pdfImportMode === "tournament"
                ? "Usa questo flusso per programmi torneo con gironi, orari e fase finale. Indica categoria e società come compaiono nel PDF."
                : "Puoi scrivere una categoria generica (es. Pulcini): dopo «Analizza» il sistema legge i titoli nel PDF e, se serve, ti fa scegliere 1°/2° anno, misti, ecc. Se indichi già il titolo completo, si usa quello. Società come nel PDF negli accoppiamenti; date da «N GIORNATA»."}
            </DialogDescription>
          </DialogHeader>
          {pendingPdfFile && (
            <p className="text-xs text-muted-foreground truncate" title={pendingPdfFile.name}>
              File: {pendingPdfFile.name}
            </p>
          )}
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="pdf-cat-filter">Titolo sezione / categoria nel PDF</Label>
              <Input
                id="pdf-cat-filter"
                value={pdfCategoryFilter}
                onChange={(e) => setPdfCategoryFilter(e.target.value)}
                placeholder="Es. Pulcini A7 II anno, Esordienti..."
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pdf-club-filter">
                {pdfImportMode === "tournament"
                  ? "Società della tua squadra nel torneo"
                  : "Società negli accoppiamenti (consigliato per PDF federali)"}
              </Label>
              <Input
                id="pdf-club-filter"
                value={pdfClubFilter}
                onChange={(e) => setPdfClubFilter(e.target.value)}
                placeholder={pdfImportMode === "tournament" ? "Come nel PDF" : "Nome come nel PDF federazione"}
              />
            </div>
            {pdfImportMode === "tournament" && (
              <div className="space-y-1">
                <Label htmlFor="pdf-ref-date-import">Data di riferimento PDF (facoltativa)</Label>
                <Input
                  id="pdf-ref-date-import"
                  type="date"
                  value={pdfImportReferenceDate}
                  onChange={(e) => setPdfImportReferenceDate(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Se il programma non espone le date nel testo, tutte le partite useranno questo giorno finché nel PDF non compare una riga data.
                  Puoi impostarla anche in Modifica torneo (resta salvata per quel torneo su questo browser).
                </p>
              </div>
            )}
          </div>
          {pdfOcrStatus && (
            <p
              className="text-xs text-muted-foreground"
              role="status"
              aria-live="polite"
            >
              {pdfOcrStatus}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => { setPendingPdfFile(null); setPdfFilterOpen(false); }}>
              Annulla
            </Button>
            <Button
              type="button"
              disabled={!pendingPdfFile || !team || importPdfMutation.isPending || pdfDiscovering}
              onClick={async () => {
                if (!pendingPdfFile || !team) return;
                const searchTerms = buildPdfImportSearchTerms({
                  categoryLine: pdfCategoryFilter,
                  clubLine: pdfClubFilter,
                  teamName: team.name,
                  clubName: clubLabel,
                });
                if (searchTerms.length === 0) {
                  toast({ title: "Inserisci almeno un termine di ricerca", variant: "destructive" });
                  return;
                }
                const societyHint = pdfClubFilter.trim() || clubLabel;
                const runImport = (sectionTitleHints: string[]) => {
                  setPdfFilterOpen(false);
                  importPdfMutation.mutate({
                    file: pendingPdfFile,
                    searchTerms,
                    clubHint: pdfClubFilter,
                    sectionTitleHints,
                    societyHint,
                    pdfMode: pdfImportModeRef.current,
                    fallbackDateIso:
                      pdfImportModeRef.current === "tournament"
                        ? ymdLocalNoonToIso(pdfImportReferenceDate)
                        : undefined,
                  });
                };
                if (isGenericPdfCategoryHint(pdfCategoryFilter)) {
                  setPdfDiscovering(true);
                  try {
                    const titles = await discoverPdfSectionTitles(pendingPdfFile, {
                      categoryLoose: pdfCategoryFilter.trim(),
                      searchTerms,
                    });
                    setPdfDiscovering(false);
                    if (titles.length > 1) {
                      pdfKeepPendingWhilePickerRef.current = true;
                      setPdfSectionCandidates(titles);
                      setPdfSectionChoice(titles[0] ?? "");
                      setPdfSectionPickerOpen(true);
                      setPdfFilterOpen(false);
                      queueMicrotask(() => {
                        pdfKeepPendingWhilePickerRef.current = false;
                      });
                      return;
                    }
                    if (titles.length === 1) {
                      runImport([titles[0]]);
                      return;
                    }
                  } catch {
                    setPdfDiscovering(false);
                    toast({ title: "Impossibile leggere le sezioni dal PDF", variant: "destructive" });
                    return;
                  }
                  setPdfDiscovering(false);
                }
                runImport(
                  pdfCategoryFilter
                    .split(/[,;]/)
                    .map((s) => s.trim())
                    .filter(Boolean),
                );
              }}
            >
              {pdfDiscovering ? "Ricerca sezioni…" : "Analizza PDF"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={pdfSectionPickerOpen}
        onOpenChange={(open) => {
          setPdfSectionPickerOpen(open);
          if (!open) setPendingPdfFile(null);
        }}
      >
        <DialogContent className="max-w-lg max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>Seleziona la sezione nel PDF</DialogTitle>
            <DialogDescription>
              Abbiamo trovato più intestazioni compatibili con «{pdfCategoryFilter.trim()}». Scegli quella corretta (1°/2° anno, misti, ecc.).
            </DialogDescription>
          </DialogHeader>
          {pendingPdfFile && (
            <p className="text-xs text-muted-foreground truncate shrink-0" title={pendingPdfFile.name}>
              File: {pendingPdfFile.name}
            </p>
          )}
          <RadioGroup
            value={pdfSectionChoice}
            onValueChange={setPdfSectionChoice}
            className="gap-0 overflow-y-auto max-h-[45vh] pr-1"
          >
            {pdfSectionCandidates.map((title, idx) => (
              <div
                key={`${idx}-${title}`}
                className="flex items-start gap-3 rounded-lg border border-border/80 p-3 mb-2 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5"
              >
                <RadioGroupItem value={title} id={`pdf-sec-${idx}`} className="mt-0.5 shrink-0" />
                <Label htmlFor={`pdf-sec-${idx}`} className="text-sm font-normal leading-snug cursor-pointer flex-1">
                  {title}
                </Label>
              </div>
            ))}
          </RadioGroup>
          {pdfOcrStatus && (
            <p
              className="text-xs text-muted-foreground shrink-0"
              role="status"
              aria-live="polite"
            >
              {pdfOcrStatus}
            </p>
          )}
          <DialogFooter className="shrink-0 gap-2 sm:gap-0">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setPdfSectionPickerOpen(false);
                setPendingPdfFile(null);
              }}
            >
              Annulla
            </Button>
            <Button
              type="button"
              disabled={!pendingPdfFile || !team || !pdfSectionChoice || importPdfMutation.isPending}
              onClick={() => {
                if (!pendingPdfFile || !team || !pdfSectionChoice) return;
                const file = pendingPdfFile;
                const searchTerms = buildPdfImportSearchTerms({
                  categoryLine: pdfSectionChoice,
                  clubLine: pdfClubFilter,
                  teamName: team.name,
                  clubName: clubLabel,
                });
                setPdfSectionPickerOpen(false);
                importPdfMutation.mutate({
                  file,
                  searchTerms,
                  clubHint: pdfClubFilter,
                  sectionTitleHints: [pdfSectionChoice],
                  societyHint: pdfClubFilter.trim() || clubLabel,
                  pdfMode: pdfImportModeRef.current,
                  fallbackDateIso:
                    pdfImportModeRef.current === "tournament"
                      ? ymdLocalNoonToIso(pdfImportReferenceDate)
                      : undefined,
                });
              }}
            >
              Usa questa sezione
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-w-[calc(100vw-1rem)] sm:max-w-3xl max-h-[92vh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Anteprima import {previewSource.toUpperCase()}</DialogTitle>
            <DialogDescription>
              Seleziona le partite da importare. La spunta include la riga; il cestino la rimuove dall&apos;anteprima.
            </DialogDescription>
          </DialogHeader>
          {(previewSource === "immagine" || previewSource === "programma") && previewRows.some((row) => !importRowHasValidDate(row)) && (
            <div className="flex flex-wrap items-end gap-2 rounded-md border bg-muted/20 p-3">
              <div className="space-y-1">
                <Label htmlFor="preview-bulk-date" className="text-xs">
                  Data unica eventi
                </Label>
                <Input
                  id="preview-bulk-date"
                  type="date"
                  className="h-9 w-44"
                  value={previewBulkDate}
                  onChange={(e) => setPreviewBulkDate(e.target.value)}
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!previewBulkDate}
                onClick={() => {
                  setPreviewRows((rows) =>
                    rows.map((row, idx) => {
                      if (!selectedRows[idx] || importRowHasValidDate(row)) return row;
                      const time = getImageTournamentMissingTime(row) ?? "15:00";
                      const iso = combineDateAndTimeToIso(previewBulkDate, time);
                      return iso ? { ...row, date: iso } : row;
                    }),
                  );
                }}
              >
                Applica alle selezionate
              </Button>
            </div>
          )}
          {pdfImportModeRef.current === "tournament" && (
            <div className="rounded-md border bg-muted/20 px-3 py-2 text-sm">
              <span className="font-medium">Programma torneo letto: </span>
              <span className="tabular-nums">
                {previewTournamentProgramCount(previewSource, previewRows, pendingTournamentProgram)}
              </span>
              <span className="text-muted-foreground"> gare</span>
              {tournamentReadingReview&&<div className="mt-2 text-xs" role={tournamentReadingReview.complete?'status':'alert'}>
                <p>{tournamentReadingReview.source==='ai'?'Verifica visiva AI':'Lettura locale'} · {tournamentReadingReview.complete?'conteggio delle righe verificato':'completezza da verificare'}</p>
                {tournamentReadingReview.warnings.map((warning,i)=><p key={i}>{warning}</p>)}
              </div>}
              {previewTournamentProgramCount(previewSource, previewRows, pendingTournamentProgram) === 0 && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Nessuna altra gara del torneo riconosciuta: la scheda mostrerÃ  solo le partite della societÃ .
                </p>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Button type="button" size="sm" variant="outline" onClick={() => setSelectedRows(previewRows.map(() => true))}>
              Seleziona tutte
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setSelectedRows(previewRows.map(() => false))}>
              Deseleziona tutte
            </Button>
            <span className="text-muted-foreground whitespace-nowrap">
              {selectedRows.filter(Boolean).length}/{previewRows.length} selezionate
            </span>
          </div>
          <div className="max-h-[45vh] overflow-auto rounded-md border">
            <div className="divide-y sm:hidden">
              {previewRows.map((row, idx) => {
                const fallbackMeta = parseTournamentFallbackFixtureMeta(row);
                return (
                  <div key={`${row.date}-${row.opponent}-${idx}-mobile`} className="space-y-3 p-3">
                    <div className="flex items-start justify-between gap-3">
                      <label className="flex min-w-0 items-center gap-2 text-sm font-semibold">
                        <input
                          type="checkbox"
                          checked={!!selectedRows[idx]}
                          onChange={(e) =>
                            setSelectedRows((prev) => {
                              const next = [...prev];
                              next[idx] = e.target.checked;
                              return next;
                            })
                          }
                        />
                        <span>Riga {idx + 1}</span>
                      </label>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                        title="Rimuovi dalla lista"
                        aria-label="Rimuovi dalla lista"
                        onClick={() => {
                          setPreviewRows((rows) => rows.filter((_, i) => i !== idx));
                          setSelectedRows((prev) => prev.filter((_, i) => i !== idx));
                        }}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                    <div className="grid gap-2 text-sm">
                      <div>
                        <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Data</div>
                        <div className="mt-1">
                          {importRowHasValidDate(row) ? (
                            format(new Date(row.date), "dd/MM/yyyy HH:mm")
                          ) : (
                            <div className="space-y-1">
                              <Input
                                type="date"
                                className="h-9"
                                aria-label="Data partita"
                                onChange={(e) => {
                                  const time = getImageTournamentMissingTime(row) ?? "15:00";
                                  const iso = combineDateAndTimeToIso(e.target.value, time);
                                  if (!iso) return;
                                  setPreviewRows((rows) =>
                                    rows.map((r, i) => (i === idx ? { ...r, date: iso } : r)),
                                  );
                                }}
                              />
                              <div className="text-xs text-muted-foreground">
                                {getImageTournamentMissingTime(row) ?? "orario da verificare"}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Avversario</div>
                        <div className="mt-1 break-words font-medium">{row.opponent || "-"}</div>
                      </div>
                      <div>
                        <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Tipo</div>
                        <div className="mt-1">
                          {fallbackMeta ? (
                            <Select
                              value="pending"
                              onValueChange={(value) => {
                                setPreviewRows((rows) =>
                                  rows.map((current, i) => {
                                    if (i !== idx) return current;
                                    const meta = parseTournamentFallbackFixtureMeta(current);
                                    if (!meta) return current;
                                    if (value === "left") {
                                      return {
                                        ...current,
                                        opponent: meta.awayTeam,
                                        homeAway: "home",
                                        notes: stripTournamentFallbackFixtureNotes(current.notes),
                                      };
                                    }
                                    if (value === "right") {
                                      return {
                                        ...current,
                                        opponent: meta.homeTeam,
                                        homeAway: "away",
                                        notes: stripTournamentFallbackFixtureNotes(current.notes),
                                      };
                                    }
                                    return current;
                                  }),
                                );
                                setSelectedRows((prev) => {
                                  const next = [...prev];
                                  next[idx] = value === "left" || value === "right";
                                  return next;
                                });
                              }}
                            >
                              <SelectTrigger className="h-9 w-full">
                                <SelectValue placeholder="Scegli lato" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="pending">Scegli lato</SelectItem>
                                <SelectItem value="left">Mia squadra: {fallbackMeta.homeTeam}</SelectItem>
                                <SelectItem value="right">Mia squadra: {fallbackMeta.awayTeam}</SelectItem>
                              </SelectContent>
                            </Select>
                          ) : (
                            row.homeAway === "home" ? "Casa" : "Trasferta"
                          )}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Competizione</div>
                        <div className="mt-1 break-words">{row.competition ?? "-"}</div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            <table className="hidden w-full min-w-[720px] text-sm sm:table">
              <thead className="bg-muted/50 sticky top-0">
                <tr>
                  <th className="text-left p-2 w-10">#</th>
                  <th className="text-center p-2 w-10" title="Rimuovi riga">
                    <Trash2 className="w-4 h-4 inline text-muted-foreground" aria-hidden />
                  </th>
                  <th className="text-left p-2">Data</th>
                  <th className="text-left p-2">Avversario</th>
                  <th className="text-left p-2">Tipo</th>
                  <th className="text-left p-2">Competizione</th>
                </tr>
              </thead>
              <tbody>
                {previewRows.map((row, idx) => {
                  const fallbackMeta = parseTournamentFallbackFixtureMeta(row);
                  return (
                  <tr key={`${row.date}-${row.opponent}-${idx}`} className="border-t">
                    <td className="p-2">
                      <input
                        type="checkbox"
                        checked={!!selectedRows[idx]}
                        onChange={(e) =>
                          setSelectedRows((prev) => {
                            const next = [...prev];
                            next[idx] = e.target.checked;
                            return next;
                          })
                        }
                      />
                    </td>
                    <td className="p-2 text-center">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-muted-foreground hover:text-destructive"
                        title="Rimuovi dalla lista"
                        aria-label="Rimuovi dalla lista"
                        onClick={() => {
                          setPreviewRows((rows) => rows.filter((_, i) => i !== idx));
                          setSelectedRows((prev) => prev.filter((_, i) => i !== idx));
                        }}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </td>
                    <td className="p-2 whitespace-nowrap">
                      {importRowHasValidDate(row) ? (
                        format(new Date(row.date), "dd/MM/yyyy HH:mm")
                      ) : (
                        <div className="flex items-center gap-2">
                          <Input
                            type="date"
                            className="h-8 w-36"
                            aria-label="Data partita"
                            onChange={(e) => {
                              const time = getImageTournamentMissingTime(row) ?? "15:00";
                              const iso = combineDateAndTimeToIso(e.target.value, time);
                              if (!iso) return;
                              setPreviewRows((rows) =>
                                rows.map((r, i) => (i === idx ? { ...r, date: iso } : r)),
                              );
                            }}
                          />
                          <span className="text-xs text-muted-foreground">
                            {getImageTournamentMissingTime(row) ?? "orario da verificare"}
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="p-2">{row.opponent}</td>
                    <td className="p-2">
                      {fallbackMeta ? (
                        <Select
                          value="pending"
                          onValueChange={(value) => {
                            setPreviewRows((rows) =>
                              rows.map((current, i) => {
                                if (i !== idx) return current;
                                const meta = parseTournamentFallbackFixtureMeta(current);
                                if (!meta) return current;
                                if (value === "left") {
                                  return {
                                    ...current,
                                    opponent: meta.awayTeam,
                                    homeAway: "home",
                                    notes: stripTournamentFallbackFixtureNotes(current.notes),
                                  };
                                }
                                if (value === "right") {
                                  return {
                                    ...current,
                                    opponent: meta.homeTeam,
                                    homeAway: "away",
                                    notes: stripTournamentFallbackFixtureNotes(current.notes),
                                  };
                                }
                                return current;
                              }),
                            );
                            setSelectedRows((prev) => {
                              const next = [...prev];
                              next[idx] = value === "left" || value === "right";
                              return next;
                            });
                          }}
                        >
                          <SelectTrigger className="h-8 min-w-44">
                            <SelectValue placeholder="Scegli lato" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="pending">Scegli lato</SelectItem>
                            <SelectItem value="left">Mia squadra: {fallbackMeta.homeTeam}</SelectItem>
                            <SelectItem value="right">Mia squadra: {fallbackMeta.awayTeam}</SelectItem>
                          </SelectContent>
                        </Select>
                      ) : (
                        row.homeAway === "home" ? "Casa" : "Trasferta"
                      )}
                    </td>
                    <td className="p-2">{row.competition ?? "-"}</td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setPreviewOpen(false)}>
              Annulla
            </Button>
            <Button
              type="button"
              disabled={
                selectedRows.filter(Boolean).length === 0 ||
                previewRows.some((row, idx) => selectedRows[idx] && !importRowHasValidDate(row)) ||
                previewRows.some((row, idx) => selectedRows[idx] && parseTournamentFallbackFixtureMeta(row)) ||
                applyImportMutation.isPending
              }
              onClick={() => {
                const rows = previewRows.filter((_, idx) => selectedRows[idx]);
                const { conflictIds, examples } = findImportDuplicateConflicts(rows, matches);
                if (conflictIds.length > 0) {
                  setPendingImportRows(rows);
                  setPendingImportConflictIds(conflictIds);
                  setDuplicateImportExamples(examples);
                  setDuplicateImportOpen(true);
                  return;
                }
                applyImportMutation.mutate({ rows });
              }}
            >
              Importa selezionate
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={duplicateImportOpen} onOpenChange={setDuplicateImportOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Partite già presenti</DialogTitle>
            <DialogDescription>
              I dati che vuoi inserire coincidono con <strong>{pendingImportConflictIds.length}</strong> partita/e già in
              calendario (stessa data, avversario e tipo). Origine: anteprima {previewSource.toUpperCase()}.
            </DialogDescription>
          </DialogHeader>
          {duplicateImportExamples.length > 0 && (
            <ul className="text-sm text-muted-foreground list-disc pl-5 space-y-1 max-h-40 overflow-y-auto">
              {duplicateImportExamples.map((ex) => (
                <li key={ex}>{ex}</li>
              ))}
            </ul>
          )}
          <p className="text-sm text-muted-foreground">
            Vuoi creare duplicati (nuove righe oltre a quelle esistenti), sostituire le esistenti con queste, o annullare?
          </p>
          <DialogFooter className="flex-col sm:flex-row gap-2 sm:justify-end">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setDuplicateImportOpen(false);
                setPendingImportRows(null);
                setPendingImportConflictIds([]);
                setDuplicateImportExamples([]);
              }}
            >
              Annulla
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={!pendingImportRows?.length || applyImportMutation.isPending}
              onClick={() => {
                if (!pendingImportRows?.length) return;
                applyImportMutation.mutate({ rows: pendingImportRows });
              }}
            >
              Crea duplicato
            </Button>
            <Button
              type="button"
              disabled={!pendingImportRows?.length || applyImportMutation.isPending}
              onClick={() => {
                if (!pendingImportRows?.length) return;
                applyImportMutation.mutate({
                  rows: pendingImportRows,
                  replaceConflictIds: pendingImportConflictIds,
                });
              }}
            >
              Sostituisci
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={bulkDeleteConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setBulkDeleteConfirm(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {bulkDeleteConfirm?.kind === "duplicates"
                ? "Eliminare le partite duplicate?"
                : "Eliminare le partite selezionate?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {bulkDeleteConfirm?.kind === "duplicates"
                ? `Verranno rimosse ${bulkDeleteConfirm?.ids.length ?? 0} partite duplicate in questa fase (per ogni gruppo con stessa data, avversario e casa/trasferta resta la partita con ID più basso). L'operazione non può essere annullata.`
                : `Stai per eliminare ${bulkDeleteConfirm?.ids.length ?? 0} partite. L'operazione non può essere annullata.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={bulkDeleteMutation.isPending}>Annulla</AlertDialogCancel>
            <AlertDialogAction
              disabled={bulkDeleteMutation.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (bulkDeleteConfirm) bulkDeleteMutation.mutate(bulkDeleteConfirm.ids);
              }}
            >
              Elimina
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
    </>
  );
}

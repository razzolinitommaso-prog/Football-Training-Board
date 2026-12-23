import { archiveLineupPdf, ensureMatchDocumentsStorage, matchRefertoTemplate } from "../lib/match-documents";
import { customRefertoFieldsSchema, customRefertoSlots, refertoTemplateFields, refertoTemplateMarkSchema, matchRefertoModel, matchRefertoFieldsSchema, refertoSignerSlots, refertoProvince, refertoProvinces, piccoliAmiciSignatureSchema, type PiccoliAmiciFields, type PiccoliAmiciSignature, type MatchRefertoModel } from "@workspace/api-zod";
import { ensurePlayerLoans, matchLoanBlocks } from "../lib/player-loans";
import { ensureTournamentDayStorage, resolveTournamentDay, tournamentGamePlan, tournamentGameLocked, readTournamentGameDraft, tournamentLineupCleared, validTournamentGameDraft, buildTournamentGamePlan, type TournamentGameDraft } from "../lib/tournament-day-callups";
import { rosterMembers } from "../lib/training-roster-policy";
import { isArchivedPlayer, matchReportScore, matchReportScoreError } from "@workspace/api-zod";
import { createHash } from "node:crypto";
import { syncMatchTournamentReply } from "../lib/parent-tournament-availability";
import { activeMatchEligibility, callupRuleFailure, matchKickoff } from "../lib/callup-rules";
import { ensureCallupRulesStorage, notifyChild } from "../lib/callup-rule-storage";
import { trainingLocalDate, trainingOnlyAvailabilityOverride, WITHDRAWN_PLAYER_STATUS } from "@workspace/api-zod";
import { isDeepStrictEqual } from "node:util";
import { Router, type IRouter } from "express";
import {
  db,
  matchesTable,
  callUpsTable,
  clubsTable,
  clubMembershipsTable,
  playersTable,
  teamsTable,
  usersTable,
  teamStaffAssignmentsTable,
} from "@workspace/db";
import { eq, and, asc, desc, inArray, sql, notInArray } from "drizzle-orm";
import { normalizeSessionRole, resolveAllowedClubSections } from "../lib/club-scope";
import { composeNotesWithPlan, publicMatchNotesInput, splitPublicNotesAndPlan } from "../lib/match-plan-notes";
import { requireAuth } from "../lib/auth";
import { sendParentNotificationEmail } from "../lib/parent-email";
import { analyseMatchReport, defaultRotationCapacity, matchReportPlayerIds, matchReportSchema, rotationSummaryCapacity, parentPlayedMatch } from "@workspace/api-zod";

const router: IRouter = Router();

async function trainingOnlyCallupFailure(match: typeof matchesTable.$inferSelect, ids: number[]) {
  const kickoff = matchKickoff(match);
  if (!kickoff || !ids.length) return null;
  if (match.teamId) {
    const blockedLoan = (await matchLoanBlocks(match.clubId, match.teamId, trainingLocalDate(kickoff)))
      .find(row => ids.includes(row.playerId));
    if (blockedLoan) return "Giocatore non convocabile: richiesta approvata per " + blockedLoan.team + " nello stesso giorno.";
  }
  const players = await db.select().from(playersTable).where(and(eq(playersTable.clubId, match.clubId), inArray(playersTable.id, ids)));
  const blocked = players.find(player => trainingOnlyAvailabilityOverride(player, trainingLocalDate(kickoff)));
  return blocked ? `${blocked.lastName} ${blocked.firstName}: disponibilità forzata solo per allenamenti. Non convocabile per questa partita.` : null;
}

// Parent replies and historical duplicate rows must not inflate a saved callup.
function uniqueCoachCallups<T extends { playerId: number; status?: string | null }>(rows: T[]): T[] {
  const seen = new Set<number>();
  return rows.filter(row => {
    if (["available", "unavailable", "availability", "absent", "declined", "not_called"].includes(String(row.status ?? "").toLowerCase()) || seen.has(row.playerId)) return false;
    seen.add(row.playerId);
    return true;
  });
}


let ensuredParentAvailabilityColumns = false;

async function ensureParentAvailabilityColumns() {
  if (ensuredParentAvailabilityColumns) return;
  await db.execute(sql`ALTER TABLE call_ups ADD COLUMN IF NOT EXISTS parent_availability_status TEXT`);
  await db.execute(sql`ALTER TABLE call_ups ADD COLUMN IF NOT EXISTS parent_availability_reason TEXT`);
  await db.execute(sql`ALTER TABLE call_ups ADD COLUMN IF NOT EXISTS parent_availability_notes TEXT`);
  await db.execute(sql`ALTER TABLE call_ups ADD COLUMN IF NOT EXISTS parent_availability_updated_at TIMESTAMPTZ`);
  ensuredParentAvailabilityColumns = true;
}

async function parentUnavailableForMatch(matchId: number, playerIds: number[]): Promise<boolean> {
  if (!playerIds.length) return false;
  await ensureParentAvailabilityColumns();
  const replies = sqlRows<{ playerId: number; availability: string | null }>(await db.execute(sql`
    SELECT DISTINCT ON (player_id) player_id AS "playerId",
      coalesce(parent_availability_status, CASE WHEN lower(status) IN ('available', 'unavailable') THEN lower(status) END) AS availability
    FROM call_ups
    WHERE match_id = ${matchId}
      AND player_id IN (${sql.join(playerIds.map(id => sql`${id}`), sql`, `)})
      AND (parent_availability_status IS NOT NULL OR lower(status) IN ('available', 'unavailable'))
    ORDER BY player_id, parent_availability_updated_at DESC NULLS LAST, id DESC
  `));
  return replies.some(reply => reply.availability === "unavailable");
}

function sqlRows<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  const rows = (result as { rows?: unknown })?.rows;
  return Array.isArray(rows) ? rows as T[] : [];
}

const MATCH_CALENDAR_MANAGE_ROLES = [
  "admin",
  "presidente",
  "director",
  "secretary",
  "sporting_director",
  "technical_director",
];
const SCHEDULE_ROLES = MATCH_CALENDAR_MANAGE_ROLES;
const MATCH_CREATE_DELETE_ROLES = MATCH_CALENDAR_MANAGE_ROLES;
const POST_NOTES_ROLES = [
  "sporting_director",
  "coach",
  "fitness_coach",
  "athletic_director",
  "technical_director",
];
const MATCH_PLAN_EDIT_ROLES = ["coach"];
const MATCH_PLAN_VIEW_ROLES = ["coach", "fitness_coach", "athletic_director", "technical_director"];
const MATCH_SECTION_VALUES = new Set(["scuola_calcio", "settore_giovanile", "prima_squadra"]);
const DISCIPLINE_CARD_TYPES = new Set(["giallo", "doppio_giallo", "rosso"]);
const APP_TIME_ZONE = "Europe/Rome";

type CallupPdfMatch = {
  clubName: string;
  teamName?: string | null;
  opponent?: string | null;
  homeAway?: string | null;
  date?: Date | string | null;
  competition?: string | null;
  location?: string | null;
  notes?: string | null;
  preMatchNotes?: string | null;
  convocationAt?: string | null;
  convocationPlace?: string | null;
};

type CallupPdfPlayer = {
  firstName?: string | null;
  lastName?: string | null;
  playerName?: string | null;
};

function pdfEscape(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/\s+/g, " ")
    .trim();
}

function fileSafe(value: string): string {
  return pdfEscape(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "convocazione";
}

function formatPdfDateTime(value?: Date | string | null): string {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("it-IT", {
    timeZone: APP_TIME_ZONE,
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function callupPdfPlayerLabel(player: CallupPdfPlayer): string {
  return player.playerName?.trim() || `${player.lastName ?? ""} ${player.firstName ?? ""}`.trim() || "Giocatore";
}

function wrapPdfText(text: string, maxChars: number): string[] {
  const words = pdfEscape(text).split(" ").filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > maxChars && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [""];
}

type PdfLine = { text: string; size?: number; bold?: boolean; x?: number; y?: number };
type PdfPage = PdfLine[];

function addPdfFlowLine(state: { pages: PdfPage[]; page: PdfPage; y: number }, line: Omit<PdfLine, "x" | "y"> & { gap?: number }) {
  const gap = line.gap ?? 16;
  const nextY = state.y - gap;
  if (state.page.length > 0 && nextY < 58) {
    state.pages.push(state.page);
    state.page = [];
    state.y = 790;
  }
  state.y -= gap;
  state.page.push({ text: line.text, size: line.size, bold: line.bold, x: 50, y: state.y });
}

function buildCallupPdfBuffer(match: CallupPdfMatch, playersInput: CallupPdfPlayer[]): Buffer {
  const players = [...playersInput].sort((a, b) => callupPdfPlayerLabel(a).localeCompare(callupPdfPlayerLabel(b), "it"));
  const state = { pages: [] as PdfPage[], page: [] as PdfPage, y: 790 };
  const homeLabel = match.homeAway === "away" ? match.opponent || "Avversario" : match.clubName;
  const awayLabel = match.homeAway === "away" ? match.clubName : match.opponent || "Avversario";

  addPdfFlowLine(state, { text: "CONVOCAZIONE", size: 20, bold: true, gap: 0 });
  addPdfFlowLine(state, { text: match.clubName, size: 14, bold: true, gap: 24 });
  addPdfFlowLine(state, { text: `Squadra: ${match.teamName || "-"}`, bold: true, gap: 28 });
  addPdfFlowLine(state, { text: `Partita: ${homeLabel} vs ${awayLabel}` });
  addPdfFlowLine(state, { text: `Competizione: ${match.competition || "-"}` });
  addPdfFlowLine(state, { text: `Data e ora gara: ${formatPdfDateTime(match.date) || "-"}` });
  addPdfFlowLine(state, { text: `Luogo gara: ${match.location || "-"}` });
  addPdfFlowLine(state, { text: `Orario convocazione: ${formatPdfDateTime(match.convocationAt) || "-"}` });
  addPdfFlowLine(state, { text: `Luogo convocazione: ${match.convocationPlace || "-"}` });

  const notes = [match.preMatchNotes, match.notes].map((v) => v?.trim()).filter(Boolean).join(" - ");
  if (notes) {
    addPdfFlowLine(state, { text: "Note", bold: true, gap: 26 });
    wrapPdfText(notes, 86).slice(0, 5).forEach((text) => addPdfFlowLine(state, { text, size: 10, gap: 14 }));
  }

  addPdfFlowLine(state, { text: `Convocati (${players.length})`, size: 13, bold: true, gap: 30 });
  if (players.length === 0) {
    addPdfFlowLine(state, { text: "Nessun convocato", size: 10, gap: 18 });
  } else {
    players.forEach((player, index) => {
      wrapPdfText(`${index + 1}. ${callupPdfPlayerLabel(player)}`, 88).forEach((text, lineIndex) => {
        addPdfFlowLine(state, { text, size: 10, gap: lineIndex === 0 ? 18 : 12 });
      });
    });
  }

  state.page.push({ text: "Documento generato da Football Training Board", size: 9, x: 50, y: 34 });
  state.pages.push(state.page);
  return buildMatchPdfBuffer(state.pages);
}

function buildMatchPdfBuffer(pages: PdfPage[], graphics: string[] = [], escape = pdfEscape, logo?: string): Buffer {
  const buildContentStream = (lines: PdfLine[]) => {
    const out = ["BT"];
    for (const line of lines) {
      out.push(`/${line.bold ? "F2" : "F1"} ${line.size ?? 11} Tf`);
      out.push(`1 0 0 1 ${line.x ?? 50} ${line.y ?? 790} Tm (${escape(line.text)}) Tj`);
    }
    out.push("ET");
    return out.join("\n");
  };

  const pageObjectNumbers = pages.map((_, index) => 3 + index);
  const font1Object = 3 + pages.length;
  const font2Object = 4 + pages.length;
  const contentStartObject = 5 + pages.length;
  const pageObjects = pages.map((_, index) => {
    const contentObject = contentStartObject + index;
    const image = logo ? `/XObject << /ClubLogo ${contentStartObject + pages.length} 0 R >>` : "";
    return `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font1Object} 0 R /F2 ${font2Object} 0 R >> ${image} >> /Contents ${contentObject} 0 R >>`;
  });
  const contentObjects = pages.map((page, index) => {
    const content = [graphics[index], buildContentStream(page)].filter(Boolean).join("\n");
    return `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  });
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pageObjectNumbers.map((n) => `${n} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    ...pageObjects,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    ...contentObjects,
    ...(logo ? [`<< /Type /XObject /Subtype /Image /Width 144 /Height 144 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode] /Length ${logo.length + 1} >>\nstream\n${logo}>\nendstream`] : []),
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((obj, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach((offset) => {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf, "utf8");
}

type LineupPlayer = { firstName: string; lastName: string; jersey: number | null; birth: string | null; registration: string | null };
type LineupStaff = { role: string; firstName: string; lastName: string; registration: string | null };

function wrapLineupText(text: string, limit: number) {
  const lines: string[] = [];
  for (const word of text.trim().split(/\s+/)) {
    const chunks = word.match(new RegExp(`.{1,${limit}}`, "gu")) ?? [];
    for (const chunk of chunks) {
      const last = lines.at(-1);
      if (last && last.length + chunk.length + 1 <= limit) lines[lines.length - 1] = `${last} ${chunk}`;
      else lines.push(chunk);
    }
  }
  return lines;
}

function lineupPdfEscape(value: string) {
  return value.normalize("NFC").replace(/[^\x20-\x7e\xa0-\xff]/gu, char => pdfEscape(char) || " ")
    .replace(/[\\()]/g, "\\$&").replace(/[\xa0-\xff]/g, char => `\\${char.charCodeAt(0).toString(8)}`);
}

function buildLineupPdf(match: CallupPdfMatch, players: LineupPlayer[], staff: LineupStaff[], logo?: string) {
  const pages: PdfPage[] = [], graphics: string[] = [];
  let page: PdfPage = [], drawing: string[] = [], y = 0;
  const width = 531;
  function newPage() {
    page = [];
    drawing = logo ? ["q 62 0 0 62 500 738 cm /ClubLogo Do Q"] : [];
    pages.push(page);
    const away = match.homeAway === "away" || match.homeAway === "trasferta";
    y = 795;
    for (const [label, size, bold] of [
      [match.clubName, 13, true], ["DISTINTA GIOCATORI", 20, true],
      [`Squadra ospitante: ${away ? match.opponent : match.clubName}`, 10, false],
      [`Squadra ospitata: ${away ? match.clubName : match.opponent}`, 10, false],
      [`Competizione: ${match.competition || match.teamName || ""}`, 10, false],
      [`Gara: ${formatPdfDateTime(match.date) || "Data da definire"}${match.location ? `  |  Campo: ${match.location}` : ""}`, 10, false],
    ] as const) {
      for (const text of wrapLineupText(label, logo ? 64 : 78)) {
        page.push({ text, size, bold, x: 32, y });
        y -= size + 5;
      }
    }
    y -= 4;
    graphics.push("");
  }
  const wrapCells = (cells: string[], widths: number[]) => cells.map((cell, index) => wrapLineupText(cell, Math.floor((widths[index] - 8) / 5.5)));
  const rowHeight = (lines: string[][]) => Math.max(19, Math.max(...lines.map(value => value.length)) * 10 + 7);
  function row(cells: string[], widths: number[], header = false) {
    const lines = wrapCells(cells, widths);
    const height = rowHeight(lines);
    if (header) drawing.push(`q 0.88 0.94 0.89 rg 32 ${y - height} ${width} ${height} re f Q`);
    let x = 32;
    for (const [index, column] of widths.entries()) {
      drawing.push(`q 0.50 0.57 0.52 RG 0.5 w ${x} ${y - height} ${column} ${height} re S Q`);
      lines[index].forEach((text, line) => page.push({ text, bold: header, size: 9, x: x + 4, y: y - 13 - line * 10 }));
      x += column;
    }
    y -= height;
  }
  const playerColumns = [42, 29, 29, 41, 179, 68, 66, 77];
  const staffColumns = [111, 172, 65, 83, 100];
  const group = (rows: string[][], columns: number[], title: string[]) => {
    row(title, columns, true);
    for (const cells of rows) {
      if (y - rowHeight(wrapCells(cells, columns)) < 60) {
        graphics[graphics.length - 1] = drawing.join("\n");
        newPage();
        row(title, columns, true);
      }
      row(cells, columns);
    }
  };
  newPage();
  const playerRows = [...players].sort((a, b) => (a.jersey ?? Infinity) - (b.jersey ?? Infinity) || `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, "it")).map(player => {
    const iso = player.birth?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const italian = player.birth?.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/);
    const [day, month, year] = iso ? [iso[3], iso[2], iso[1]] : italian ? italian.slice(1) : ["", "", ""];
    return [String(player.jersey ?? ""), day, month, year, `${player.lastName} ${player.firstName}`,
      player.registration ? "Matricola" : "", player.registration ?? "", ""];
  });
  while (playerRows.length < 12) playerRows.push(Array(8).fill(""));
  group(playerRows, playerColumns, ["Maglia", "Gg", "Mm", "Anno", "Cognome e nome", "Tipo doc.", "Numero", "Rilasciato"]);
  const staffRows = staff.map(person => [person.role, `${person.lastName} ${person.firstName}`, person.registration ? "Tessera" : "", person.registration ?? "", ""]);
  while (staffRows.length < 2) staffRows.push(Array(5).fill(""));
  if (y < 275) { graphics[graphics.length - 1] = drawing.join("\n"); newPage(); }
  y -= 26;
  page.push({ text: "Staff assegnato alla squadra - verificare i presenti prima della firma", bold: true, size: 10, x: 32, y: y + 8 });
  group(staffRows, staffColumns, ["Ruolo", "Cognome e nome", "Tipo doc.", "Numero", "Firma"]);
  graphics[graphics.length - 1] = drawing.join("\n");
  pages.forEach((lines, index) => lines.push({ text: `Pagina ${index + 1} / ${pages.length}`, size: 9, x: 32, y: 30 }));
  return buildMatchPdfBuffer(pages, graphics, lineupPdfEscape, logo);
}

function normalizeMatchSection(value: unknown): string | undefined {
  const section = String(value ?? "").trim();
  return MATCH_SECTION_VALUES.has(section) ? section : undefined;
}

function parseRouteIdParam(value: string | string[] | undefined): number {
  if (Array.isArray(value)) return Number.parseInt(value[0] ?? "", 10);
  return Number.parseInt(value ?? "", 10);
}

function normalizeMatchPlan(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function preserveMatchReport(next: Record<string, unknown> | null, previous: unknown, confirmation?: unknown, savingLineups = false) {
  const old = normalizeMatchPlan(previous);
  // A lineup save may carry a cached report. Only the report editor can replace it
  // unless the number of periods changed (for example, adding a fourth period).
  const currentReport = savingLineups ? matchReportSchema.safeParse(old?.postMatchReport) : null;
  const keepRecordedReport = currentReport?.success && Array.isArray(next?.periods) &&
    next.periods.length === currentReport.data.periods.length;
  if (next && (next.postMatchReport === undefined || keepRecordedReport) && old?.postMatchReport !== undefined) {
    next.postMatchReport = old.postMatchReport;
  }
  if (next) {
    delete next.postMatchConfirmation;
    const before = matchReportSchema.safeParse(old?.postMatchReport);
    const after = matchReportSchema.safeParse(next.postMatchReport);
    if (confirmation && before.success && after.success &&
        isDeepStrictEqual(before.data, after.data)) {
      next.postMatchConfirmation = confirmation;
    }
  }
  if (next && next.matchGoalkeeperId === undefined && old?.matchGoalkeeperId !== undefined) {
    next.matchGoalkeeperId = old.matchGoalkeeperId;
  }
  if(next&&next.fourthPeriodDraft===undefined&&old?.fourthPeriodDraft!==undefined)next.fourthPeriodDraft=old.fourthPeriodDraft;
  // Older clients do not know about alternatives: omission must not erase them.
  if (next && Array.isArray(next.periods) && Array.isArray(old?.periods)) {
    const previousPeriods = new Map(old.periods.filter((period): period is Record<string, unknown> => Boolean(period) && typeof period === "object").map(period => [period.key, period]));
    for (const period of next.periods) {
      if (!period || typeof period !== "object" || Array.isArray(period)) continue;
      const previousPeriod = previousPeriods.get(period.key);
      for(const field of ["secondPart","thirdPartMinutes","firstPartMinutes","splitAtHalf","fractionCount","additionalParts"]){if(!Object.prototype.hasOwnProperty.call(period,field)&&previousPeriod?.[field]!==undefined)period[field]=previousPeriod[field];}
      const preserveLineupChoices = (current: Record<string, unknown>, previous: Record<string, unknown> | null | undefined) => {
        if (!previous || JSON.stringify(current.lineupPlayerIds) !== JSON.stringify(previous.lineupPlayerIds)) return;
        for (const field of ["lineupGoalkeeperId", "lineupManual"]) {
          if (current[field] === undefined && previous[field] !== undefined) current[field] = previous[field];
        }
      };
      preserveLineupChoices(period, previousPeriod);
      const second = normalizeMatchPlan(period.secondPart);
      if (second) preserveLineupChoices(second, normalizeMatchPlan(previousPeriod?.secondPart));
      const oldParts = Array.isArray(previousPeriod?.additionalParts) ? previousPeriod.additionalParts : [];
      if (Array.isArray(period.additionalParts)) {
        period.additionalParts.forEach((part: unknown, index: number) => {
          const current = normalizeMatchPlan(part);
          if (current) preserveLineupChoices(current, normalizeMatchPlan(oldParts[index]));
        });
      }
      // Keep an explicit bench boundary when an older client resaves the same lineup.
      if (period.lineupStarterCount === undefined && typeof previousPeriod?.lineupStarterCount === "number"
        && JSON.stringify(period.lineupPlayerIds) === JSON.stringify(previousPeriod.lineupPlayerIds)) {
        period.lineupStarterCount = previousPeriod.lineupStarterCount;
      }
      if (!Object.prototype.hasOwnProperty.call(period, "lineupAlternatives") && Array.isArray(previousPeriod?.lineupAlternatives)) {
        period.lineupAlternatives = previousPeriod.lineupAlternatives;
      }
    }
  }
  if(next&&old?.lineupSolutions&&next.lineupSolutions===undefined){
    next.lineupSolutions=JSON.parse(JSON.stringify(old.lineupSolutions));
    next.activeSolutionId=next.activeSolutionId??old.activeSolutionId;
    if(Array.isArray(next.periods)&&Array.isArray(old.periods)&&next.periods.length!==old.periods.length)
      next.activeSolutionId=next.periods.length===4?"four":"three";
  }
  // The selected root is also updated by existing board/report clients.
  if(next&&next.lineupSolutions&&typeof next.lineupSolutions==="object"&&!Array.isArray(next.lineupSolutions)&&typeof next.activeSolutionId==="string"){
    (next.lineupSolutions as Record<string,unknown>)[next.activeSolutionId]={periods:next.periods,fourthTime:!!next.fourthTime,fourthPeriodDraft:next.fourthPeriodDraft,matchGoalkeeperId:next.matchGoalkeeperId??null};
  }
  return next;
}

function validateMatchSolutions(plan:Record<string,unknown>|null):string|null{
  if(plan?.lineupSolutions===undefined&&plan?.activeSolutionId===undefined)return null;
  const error="Soluzioni della partita non valide: controlla la soluzione scelta e i suoi tempi.";
  const slots=normalizeMatchPlan(plan?.lineupSolutions),ids=["three","four","three-alt","four-alt"];
  if(!slots||typeof plan?.activeSolutionId!=="string"||!ids.includes(plan.activeSolutionId)||!slots[plan.activeSolutionId])return error;
  if(Object.keys(slots).some(id=>!ids.includes(id)))return error;
  for(const [id,value] of Object.entries(slots)){
    const snapshot=normalizeMatchPlan(value),four=id==="four"||id==="four-alt";
    if(!snapshot||!Array.isArray(snapshot.periods)||snapshot.periods.length!==(four?4:3)||!!snapshot.fourthTime!==four)return error;
    const keys=snapshot.periods.map(p=>normalizeMatchPlan(p)?.key);
    if(new Set(keys).size!==keys.length||!["t1","t2","t3",...(four?["t4"]:[])].every(key=>keys.includes(key)))return error;
    if(Object.keys(snapshot).some(key=>!["periods","fourthTime","fourthPeriodDraft","matchGoalkeeperId"].includes(key)))return error;
  }
  const active=slots[plan.activeSolutionId] as Record<string,unknown>;
  if(JSON.stringify(active.periods)!==JSON.stringify(plan.periods))return error;
  return null;
}

function validateMatchReport(plan: Record<string, unknown> | null, called: number[]): string | null {
  const solutionError=validateMatchSolutions(plan);
  if(solutionError)return solutionError;
  if (plan?.postMatchReport === undefined) return null;
  const parsed = matchReportSchema.safeParse(plan.postMatchReport);
  if (!parsed.success) return "Resoconto post-partita non valido: controlla giocatori, tempi e minuti.";
  const periods = Array.isArray(plan.periods) ? plan.periods : [];
  if (parsed.data.periods.length !== periods.length) return "I tempi del resoconto devono coincidere con quelli della partita.";
  return analyseMatchReport(parsed.data, called).errors[0] ?? matchReportScoreError(parsed.data);
}

function uniqueNumericIds(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(
    value
      .map((item) => Number(item))
      .filter((item) => Number.isFinite(item) && item > 0),
  )];
}

function normalizeCompetition(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function disciplinarySuspensionGamesForCard(card: { cardType: string; suspensionGames?: number | null }): number {
  if (card.suspensionGames != null && Number.isFinite(Number(card.suspensionGames))) {
    return Math.max(0, Math.floor(Number(card.suspensionGames)));
  }
  if (card.cardType === "rosso" || card.cardType === "doppio_giallo") return 1;
  return 0;
}

function normalizeDisciplineCards(matchPlan: unknown): Array<{ playerId: number; cardType: string; reason: string; notes?: string | null; suspensionGames?: number | null }> {
  const source = matchPlan && typeof matchPlan === "object" ? (matchPlan as { disciplineCards?: unknown }) : null;
  if (!Array.isArray(source?.disciplineCards)) return [];
  return source.disciplineCards
    .map((item) => {
      const card = item as { playerId?: unknown; cardType?: unknown; reason?: unknown; notes?: unknown; suspensionGames?: unknown };
      const cardType = String(card.cardType ?? "giallo");
      return {
        playerId: Number(card.playerId),
        cardType: DISCIPLINE_CARD_TYPES.has(cardType) ? cardType : "giallo",
        reason: String(card.reason ?? "altro"),
        notes: card.notes == null ? null : String(card.notes),
        suspensionGames: card.suspensionGames == null ? null : Number(card.suspensionGames),
      };
    })
    .filter((card) => Number.isFinite(card.playerId) && card.playerId > 0);
}

async function suspendedPlayerIdsForMatch(clubId: number, match: typeof matchesTable.$inferSelect, playerIds: number[]): Promise<Set<number>> {
  const cleanPlayerIds = [...new Set(playerIds.filter((id) => Number.isInteger(id) && id > 0))];
  if (!match.teamId || cleanPlayerIds.length === 0) return new Set();

  const targetCompetition = normalizeCompetition(match.competition);
  const rows = await db
    .select()
    .from(matchesTable)
    .where(and(eq(matchesTable.clubId, clubId), eq(matchesTable.teamId, match.teamId)))
    .orderBy(sql`${matchesTable.date} asc`, sql`${matchesTable.id} asc`);

  const yellowCounts = new Map<number, number>();
  const suspensionQueues = new Map<number, number>();
  const targetTime = new Date(match.date).getTime();

  for (const row of rows) {
    const rowTime = new Date(row.date).getTime();
    if (row.id === match.id || rowTime >= targetTime) break;
    if (targetCompetition && normalizeCompetition(row.competition) !== targetCompetition) continue;

    for (const [playerId, games] of Array.from(suspensionQueues.entries())) {
      if (games <= 0) continue;
      suspensionQueues.set(playerId, games - 1);
    }

    for (const card of normalizeDisciplineCards(row.matchPlan)) {
      if (!cleanPlayerIds.includes(card.playerId)) continue;
      if (card.cardType === "giallo") {
        const nextCount = (yellowCounts.get(card.playerId) ?? 0) + 1;
        if (nextCount >= 4) {
          yellowCounts.set(card.playerId, 0);
          suspensionQueues.set(card.playerId, (suspensionQueues.get(card.playerId) ?? 0) + 1);
        } else {
          yellowCounts.set(card.playerId, nextCount);
        }
        continue;
      }
      const games = disciplinarySuspensionGamesForCard(card);
      if (games > 0) {
        suspensionQueues.set(card.playerId, (suspensionQueues.get(card.playerId) ?? 0) + games);
      }
    }
  }

  return new Set(cleanPlayerIds.filter((playerId) => (suspensionQueues.get(playerId) ?? 0) > 0));
}

type CallupConflict = {
  playerId: number;
  requestedMatchId: number;
  requestedByTeamName: string | null;
};

function rowsFromDbExecute<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  return ((result as { rows?: T[] })?.rows ?? []) as T[];
}

async function sameDayCallupConflicts(clubId: number, match: typeof matchesTable.$inferSelect, playerIds: number[], onlyPublished = false, reader: Pick<typeof db,"execute">=db) {
  const cleanPlayerIds = [...new Set(playerIds.filter((id) => Number.isInteger(id) && id > 0))];
  if (cleanPlayerIds.length === 0) return [];

  const kickoff = matchKickoff(match);
  if (!kickoff) return [];
  const published = sql`(
    EXISTS (SELECT 1 FROM match_callup_publications p WHERE p.match_id=m.id AND p.snapshot->cu.player_id::text->>'type'='match_callup')
    OR EXISTS (SELECT 1 FROM tournament_day_callups d WHERE d.club_id=m.club_id AND d.team_id=m.team_id
      AND d.tournament_key=m.match_plan->'tournamentDay'->>'key' AND d.day::text=m.match_plan->'tournamentDay'->>'date'
      AND d.published_at IS NOT NULL AND d.snapshot->cu.player_id::text->>'type'='match_callup')
  )`;
  const result = await reader.execute(sql`
    SELECT
      cu.player_id AS "playerId",
      m.id AS "requestedMatchId",
      t.name AS "requestedByTeamName", m.team_id AS "teamId", m.competition, m.opponent, CASE WHEN m.is_postponed THEN m.reschedule_date ELSE m.date END AS date, ${published} AS published
    FROM matches m
    JOIN LATERAL (
      SELECT c.player_id FROM call_ups c WHERE c.match_id=m.id
        AND (c.status IS NULL OR lower(c.status) NOT IN ('declined','unavailable','absent','not_called','available','availability'))
      UNION
      SELECT p.key::integer FROM match_callup_publications publication, jsonb_each(publication.snapshot) p
        WHERE publication.match_id=m.id AND p.value->>'type'='match_callup'
      UNION
      SELECT p.key::integer FROM tournament_day_callups d, jsonb_each(d.snapshot) p
        WHERE d.club_id=m.club_id AND d.team_id=m.team_id AND d.tournament_key=m.match_plan->'tournamentDay'->>'key'
          AND d.day::text=m.match_plan->'tournamentDay'->>'date' AND d.published_at IS NOT NULL AND p.value->>'type'='match_callup'
    ) cu ON true
    LEFT JOIN teams t ON t.id = m.team_id
    WHERE m.club_id = ${clubId}
      AND cu.player_id IN ${sql.raw(`(${cleanPlayerIds.join(",")})`)}
      AND m.id <> ${match.id}
      AND COALESCE(m.team_id, 0) <> COALESCE(${match.teamId ?? 0}, 0)
      AND (m.is_postponed IS NOT TRUE OR (m.reschedule_tbd IS NOT TRUE AND m.reschedule_date IS NOT NULL))
      AND ((CASE WHEN m.is_postponed THEN m.reschedule_date ELSE m.date END) AT TIME ZONE 'Europe/Rome')::date = ${trainingLocalDate(kickoff)}::date
      AND ${onlyPublished ? published : sql`true`}
    ORDER BY m.date ASC, m.id ASC
  `);

  return rowsFromDbExecute<CallupConflict & {teamId:number;competition:string|null;opponent:string;date:Date|string;published:boolean}>(result);
}

function otherCallupLabel(conflict: Awaited<ReturnType<typeof sameDayCallupConflicts>>[number]) {
  return `${conflict.published?"Convocazione pubblicata":"Convocazione provvisoria"} · ${conflict.requestedByTeamName??"Altra squadra"} vs ${conflict.opponent} · ${new Date(conflict.date).toLocaleString("it-IT",{timeZone:"Europe/Rome"})}`;
}
function compactOtherCallupLabels(conflicts:Awaited<ReturnType<typeof sameDayCallupConflicts>>) {
  const groups=new Map<string,typeof conflicts>();
  for(const conflict of conflicts){
    const tournament=/^torneo\b/i.test(conflict.competition??"");
    const key=tournament?[conflict.teamId,conflict.competition,trainingLocalDate(new Date(conflict.date)),conflict.published].join("|"):String(conflict.requestedMatchId);
    const group=groups.get(key)??[];group.push(conflict);groups.set(key,group);
  }
  return [...groups.values()].map(group=>{
    const first=group[0];
    if(!/^torneo\b/i.test(first.competition??""))return otherCallupLabel(first);
    return `${first.published?"Convocazione pubblicata":"Convocazione provvisoria"} · ${first.requestedByTeamName??"Altra squadra"} · ${first.competition} · ${new Date(first.date).toLocaleDateString("it-IT",{timeZone:"Europe/Rome"})} · ${group.length} gare`;
  });
}

async function userCanManageAssignedTeamMatch(userId: number, clubId: number, role: string, teamId: number | null): Promise<boolean> {
  if (!teamId) return false;
  if (!MATCH_PLAN_EDIT_ROLES.includes(role)) return false;
  return userIsAssignedToMatchTeam(userId, clubId, teamId);
}

async function userIsAssignedToMatchTeam(userId: number, clubId: number, teamId: number | null): Promise<boolean> {
  if (!teamId) return false;
  const [assignment] = await db
    .select({ id: teamStaffAssignmentsTable.id })
    .from(teamStaffAssignmentsTable)
    .where(and(
      eq(teamStaffAssignmentsTable.userId, userId),
      eq(teamStaffAssignmentsTable.clubId, clubId),
      eq(teamStaffAssignmentsTable.teamId, teamId),
    ))
    .limit(1);
  return !!assignment;
}

async function userCanViewMatchPlan(userId: number, clubId: number, role: string, teamId: number | null): Promise<boolean> {
  if (["admin", "presidente", "director", "sporting_director"].includes(role)) return true;
  if (role === "technical_director") return true;
  if (!MATCH_PLAN_VIEW_ROLES.includes(role)) return false;
  return userIsAssignedToMatchTeam(userId, clubId, teamId);
}

async function enrichMatch(match: typeof matchesTable.$inferSelect, knownTeamName?: string | null) {
  let teamName: string | null = knownTeamName ?? null;
  if (knownTeamName === undefined && match.teamId) {
    const [team] = await db.select().from(teamsTable).where(and(eq(teamsTable.id, match.teamId), eq(teamsTable.clubId, match.clubId)));
    if (team) teamName = team.name;
  }
  const split = splitPublicNotesAndPlan(match.notes ?? null);
  const matchPlan = normalizeMatchPlan(match.matchPlan) ?? normalizeMatchPlan(split.plan);
  return {
    ...match,
    teamName,
    competition: match.competition ?? null,
    location: match.location ?? null,
    result: match.result ?? null,
    notes: split.publicNotes,
    matchPlan,
    preMatchNotes: match.preMatchNotes ?? null,
    postMatchNotes: match.postMatchNotes ?? null,
  };
}

router.get("/match-callup-summary", requireAuth, async (req, res): Promise<void> => {
  if(req.session.role==="secretary"){res.status(403).json({error:"Usa Supporto gare per la gestione organizzativa"});return;}
  const clubId = req.session.clubId;
  const userId = req.session.userId;
  const role = normalizeSessionRole(req.session.role);
  const clubWide = ["admin", "presidente", "director", "secretary", "sporting_director", "technical_director"].includes(role);
  if (!clubId || !userId || (!clubWide && !MATCH_PLAN_VIEW_ROLES.includes(role))) {
    res.status(403).json({ error: "Non autorizzato" });
    return;
  }
  const requestedSection = req.query.section;
  if (requestedSection !== undefined && (typeof requestedSection !== "string" || !MATCH_SECTION_VALUES.has(requestedSection))) {
    res.status(400).json({ error: "Sezione non valida" });
    return;
  }
  const section = typeof requestedSection === "string" ? requestedSection : normalizeMatchSection(req.session.section);
  const sections = await resolveAllowedClubSections(req, section);
  if (sections?.length === 0) { res.json([]); return; }
  const conditions = [
    eq(matchesTable.clubId, clubId),
    sql`lower(coalesce(${callUpsTable.status}, '')) NOT IN ('available', 'unavailable', 'availability', 'absent', 'declined', 'not_called')`,
  ];
  if (sections) conditions.push(inArray(teamsTable.clubSection, sections));
  if (!clubWide) conditions.push(sql`EXISTS (
    SELECT 1 FROM ${teamStaffAssignmentsTable}
    WHERE ${teamStaffAssignmentsTable.teamId} = ${matchesTable.teamId}
      AND ${teamStaffAssignmentsTable.clubId} = ${clubId}
      AND ${teamStaffAssignmentsTable.userId} = ${userId}
  )`);
  const records = await db.select({
    match: matchesTable,
    teamName: teamsTable.name,
    callupId: callUpsTable.id,
    playerId: callUpsTable.playerId,
    status: callUpsTable.status,
    firstName: playersTable.firstName,
    lastName: playersTable.lastName,
  }).from(matchesTable)
    .innerJoin(teamsTable, and(eq(teamsTable.id, matchesTable.teamId), eq(teamsTable.clubId, clubId)))
    .innerJoin(callUpsTable, eq(callUpsTable.matchId, matchesTable.id))
    .leftJoin(playersTable, and(eq(playersTable.id, callUpsTable.playerId), eq(playersTable.clubId, clubId)))
    .where(and(...conditions))
    .orderBy(asc(matchesTable.date), asc(matchesTable.id), asc(callUpsTable.id));
  const grouped = new Map<number, { match: Record<string, unknown>; callups: Array<{ id: number; playerId: number; status: string | null; playerName: string | null }> }>();
  for (const record of records) {
    let row = grouped.get(record.match.id);
    if (!row) {
      const split = splitPublicNotesAndPlan(record.match.notes ?? null);
      const plan = normalizeMatchPlan(record.match.matchPlan) ?? normalizeMatchPlan(split.plan);
      row = {
        match: {
          id: record.match.id, teamId: record.match.teamId, teamName: record.teamName,
          opponent: record.match.opponent, date: record.match.date,
          competition: record.match.competition, location: record.match.location, homeAway: record.match.homeAway,
          matchPlan: plan ? { convocationAt: plan.convocationAt ?? null, convocationPlace: plan.convocationPlace ?? null } : null,
        },
        callups: [],
      };
      grouped.set(record.match.id, row);
    }
    if (row.callups.some(callup => callup.playerId === record.playerId)) continue;
    row.callups.push({ id: record.callupId, playerId: record.playerId, status: record.status,
      playerName: record.firstName != null ? `${record.firstName} ${record.lastName ?? ""}`.trim() : null });
  }
  res.json([...grouped.values()]);
});

router.get("/matches", requireAuth, async (req, res): Promise<void> => {
  if(["parent","team_manager"].includes(req.session.role??"")){res.status(403).json({error:"Usa la consultazione dedicata al tuo profilo"});return;}
  const teamId = req.query.teamId ? parseInt(req.query.teamId as string) : null;
  const conditions: ReturnType<typeof eq>[] = [eq(matchesTable.clubId, req.session.clubId!) as any];
  if (teamId && !isNaN(teamId)) conditions.push(eq(matchesTable.teamId, teamId) as any);
  const sectionFilter = normalizeMatchSection(req.query.section) ?? (!teamId ? normalizeMatchSection(req.session.section) : undefined);
  if (sectionFilter) {
    const sectionTeams = await db.select({ id: teamsTable.id }).from(teamsTable)
      .where(and(eq(teamsTable.clubId, req.session.clubId!), eq(teamsTable.clubSection, sectionFilter)));
    const ids = sectionTeams.map(t => t.id);
    conditions.push((ids.length > 0 ? inArray(matchesTable.teamId, ids) : sql`false`) as any);
  }
  const matches = await db.select({ match: matchesTable, teamName: teamsTable.name,
    callupCount:sql<number>`(SELECT count(DISTINCT cu.player_id)::int FROM call_ups cu WHERE cu.match_id=${matchesTable.id}
      AND coalesce(lower(cu.status),'called') NOT IN ('available','unavailable','availability','absent','declined','not_called'))`,
  }).from(matchesTable)
    .leftJoin(teamsTable, and(eq(teamsTable.id, matchesTable.teamId), eq(teamsTable.clubId, matchesTable.clubId)))
    .where(and(...conditions)).orderBy(desc(matchesTable.date));
  const enriched = await Promise.all(matches.map(async ({ match, teamName, callupCount }) => ({...await enrichMatch(match,teamName),callupCount})));
  if (req.session.role === "admin") {
    res.json(enriched.map(({matchPlan, preMatchNotes, postMatchNotes, result, callupCount, ...schedule}) => schedule));
    return;
  }
  res.json(req.session.role === "secretary" ? enriched.map(({matchPlan, preMatchNotes, postMatchNotes, result, ...schedule})=>schedule) : enriched);
});

// Parser output stays unchanged. Applying a reviewed import is atomic and retry-safe.
router.post("/match-schedule-import",requireAuth,async(req,res)=>{
  const clubId=req.session.clubId!,role=req.session.role??"",{id,teamId,rows}=req.body;
  if(!MATCH_CREATE_DELETE_ROLES.includes(role)){res.status(403).json({error:"Non autorizzato a importare gare"});return;}
  if(typeof id!=="string"||!/^[-0-9a-f]{36}$/i.test(id)||!Number.isSafeInteger(teamId)||!Array.isArray(rows)||!rows.length||rows.length>500||rows.some(r=>!r||typeof r.opponent!=="string"||!r.opponent.trim()||typeof r.date!=="string"||!Number.isFinite(Date.parse(r.date))||!["home","away"].includes(r.homeAway)||r.updateId!==undefined&&!Number.isSafeInteger(r.updateId))){res.status(400).json({error:"Controlla righe, avversari, date e squadra dell’importazione"});return;}
  const targets=rows.filter(r=>r.updateId).map(r=>r.updateId);
  if(new Set(targets).size!==targets.length){res.status(400).json({error:"Due righe aggiornano la stessa gara"});return;}
  const signature=createHash("sha256").update(JSON.stringify({teamId,rows})).digest("hex");
  await db.execute(sql`CREATE TABLE IF NOT EXISTS match_schedule_imports(id uuid PRIMARY KEY,club_id integer NOT NULL REFERENCES clubs(id),signature text NOT NULL,match_ids jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now())`);
  try{
    const ids=await db.transaction(async tx=>{
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${id}))`);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'match-import:'+clubId+':'+teamId}))`);
      const prior=(await tx.execute(sql`SELECT * FROM match_schedule_imports WHERE id=${id}::uuid`)).rows[0];
      if(prior){if(prior.club_id!==clubId||prior.signature!==signature)throw Error("Identificativo import già utilizzato: ricarica l’anteprima");return prior.match_ids as number[];}
      const [team]=await tx.select().from(teamsTable).where(and(eq(teamsTable.id,teamId),eq(teamsTable.clubId,clubId)));
      if(!team)throw Error("Squadra non valida per questa società");
      const ids:number[]=[];
      for(const row of rows){
        const values={opponent:row.opponent.trim(),date:new Date(row.date),homeAway:row.homeAway,competition:row.competition??null,location:row.location??null};
        if(row.updateId){
          const [old]=await tx.select().from(matchesTable).where(and(eq(matchesTable.id,row.updateId),eq(matchesTable.clubId,clubId),eq(matchesTable.teamId,teamId)));
          if(!old)throw Error("Gara da aggiornare non trovata nella squadra selezionata");
          if(row.expectedDate&&old.date.toISOString()!==new Date(row.expectedDate).toISOString())throw Error("Una gara è cambiata: ricarica l’anteprima prima di aggiornarla");
          await tx.update(matchesTable).set(values).where(eq(matchesTable.id,old.id));ids.push(old.id);
        }else{
          const [duplicate]=await tx.select({id:matchesTable.id}).from(matchesTable).where(and(eq(matchesTable.clubId,clubId),eq(matchesTable.teamId,teamId),eq(matchesTable.date,values.date),eq(matchesTable.opponent,values.opponent),eq(matchesTable.homeAway,values.homeAway),
            /^torneo\b/i.test(values.competition??"")?sql`${matchesTable.competition} IS NOT DISTINCT FROM ${values.competition}`:undefined));
          if(duplicate){ids.push(duplicate.id);continue;}
          const [created]=await tx.insert(matchesTable).values({...values,clubId,teamId,seasonId:team.seasonId,notes:publicMatchNotesInput(row.notes)}).returning({id:matchesTable.id});ids.push(created.id);
        }
      }
      await tx.execute(sql`INSERT INTO match_schedule_imports(id,club_id,signature,match_ids) VALUES(${id}::uuid,${clubId},${signature},${JSON.stringify(ids)}::jsonb)`);return ids;
    });
    const imported=ids.length?await db.select({id:matchesTable.id,competition:matchesTable.competition}).from(matchesTable).where(and(eq(matchesTable.clubId,clubId),inArray(matchesTable.id,ids))):[];
    for(const match of imported)if(/^torneo\b/i.test(match.competition??""))await syncMatchTournamentReply(match.id);
    res.json({count:ids.length});
  }catch(e){res.status(409).json({error:e instanceof Error&&!("cause" in e)?e.message:"Importazione non completata. Riprova dalla stessa anteprima."});}
});

router.post("/matches", requireAuth, async (req, res): Promise<void> => {
  if (!MATCH_CREATE_DELETE_ROLES.includes(req.session.role ?? "")) {
    res.status(403).json({ error: "Non autorizzato a creare partite" });
    return;
  }
  const { opponent, date, teamId, seasonId, competition, location, homeAway, notes } = req.body;
  if (!opponent || !date) { res.status(400).json({ error: "opponent and date required" }); return; }
  if (teamId) {
    const nextTeamId = Number(teamId);
    if (!Number.isFinite(nextTeamId)) { res.status(400).json({ error: "Squadra non valida per questa societa" }); return; }
    const [team] = await db.select({ id: teamsTable.id }).from(teamsTable).where(and(eq(teamsTable.id, nextTeamId), eq(teamsTable.clubId, req.session.clubId!)));
    if (!team) { res.status(400).json({ error: "Squadra non valida per questa societa" }); return; }
  }
  const [match] = await db.insert(matchesTable).values({
    clubId: req.session.clubId!, opponent, date: new Date(date),
    teamId: teamId ?? null, seasonId: seasonId ?? null, competition: competition ?? null,
    location: location ?? null, homeAway: homeAway ?? "home", notes: publicMatchNotesInput(notes),
  }).returning();
  if (/^torneo\b/i.test(match.competition ?? "")) await syncMatchTournamentReply(match.id);
  const enriched = await enrichMatch(match);
  res.status(201).json(enriched);
});

router.patch("/matches/:id", requireAuth, async (req, res): Promise<void> => {
  const id = parseRouteIdParam(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const role = req.session.role ?? "";
  const userId = req.session.userId!;
  const clubId = req.session.clubId!;
  const { opponent, date, teamId, competition, location, homeAway, result, notes, preMatchNotes, postMatchNotes, matchPlan } = req.body;
  const updates: Record<string, unknown> = {};
  if(role==="secretary" && [matchPlan,preMatchNotes,postMatchNotes,result].some(value=>value!==undefined)){res.status(403).json({error:"La Segreteria gestisce il programma gare, non il resoconto tecnico"});return;}

  const [existing] = await db.select().from(matchesTable).where(and(eq(matchesTable.id, id), eq(matchesTable.clubId, clubId)));
  if (!existing) { res.status(404).json({ error: "Match not found" }); return; }

  const scheduleFields = [date, req.body.isPostponed, req.body.rescheduleDate, req.body.rescheduleTbd, preMatchNotes];
  const postNotesFields = [postMatchNotes, result];
  const matchPlanFields = [matchPlan];
  const wantsScheduleEdit = scheduleFields.some(f => f !== undefined);
  const wantsPostNotesEdit = postNotesFields.some(f => f !== undefined);
  const wantsMatchPlanEdit = matchPlanFields.some(f => f !== undefined);

  if (wantsScheduleEdit && !SCHEDULE_ROLES.includes(role)) {
    res.status(403).json({ error: "Non autorizzato a modificare data, orario o note pre-partita" }); return;
  }
  if (wantsPostNotesEdit && !POST_NOTES_ROLES.includes(role)) {
    res.status(403).json({ error: "Non autorizzato a modificare le note post-partita" }); return;
  }
  if (wantsMatchPlanEdit) {
    const canManage = await userCanManageAssignedTeamMatch(userId, clubId, role, existing.teamId ?? null);
    if (!canManage) {
      res.status(403).json({ error: "Non autorizzato a modificare convocazioni/schieramenti di questa squadra" }); return;
    }
  }

  if (opponent !== undefined && SCHEDULE_ROLES.includes(role)) updates.opponent = opponent;
  if (date !== undefined) updates.date = new Date(date);
  if (teamId !== undefined) {
    if (!SCHEDULE_ROLES.includes(role)) {
      res.status(403).json({ error: "Non autorizzato a modificare la squadra della partita" }); return;
    }
    if (teamId !== null) {
      const nextTeamId = Number(teamId);
      if (!Number.isFinite(nextTeamId)) { res.status(400).json({ error: "Squadra non valida per questa societa" }); return; }
      const [team] = await db.select({ id: teamsTable.id }).from(teamsTable).where(and(eq(teamsTable.id, nextTeamId), eq(teamsTable.clubId, clubId)));
      if (!team) { res.status(400).json({ error: "Squadra non valida per questa societa" }); return; }
    }
    updates.teamId = teamId;
  }
  if (competition !== undefined && SCHEDULE_ROLES.includes(role)) updates.competition = competition;
  if (location !== undefined && SCHEDULE_ROLES.includes(role)) updates.location = location;
  if (homeAway !== undefined && SCHEDULE_ROLES.includes(role)) updates.homeAway = homeAway;
  if (result !== undefined) updates.result = result;
  if (notes !== undefined) {
    const parsed = splitPublicNotesAndPlan(existing.notes ?? null);
    updates.notes = composeNotesWithPlan(publicMatchNotesInput(notes), parsed.plan);
  }
  if (preMatchNotes !== undefined) updates.preMatchNotes = preMatchNotes;
  if (postMatchNotes !== undefined) updates.postMatchNotes = postMatchNotes;
  if (matchPlan !== undefined) {
    const parsed = splitPublicNotesAndPlan(existing.notes ?? null);
    const nextPlan = preserveMatchReport(normalizeMatchPlan(matchPlan), existing.matchPlan ?? parsed.plan, existing.matchPlan?.postMatchConfirmation);
    const solutionError=validateMatchSolutions(nextPlan);
    if(solutionError){res.status(400).json({error:solutionError});return;}
    if (!nextPlan && normalizeMatchPlan(existing.matchPlan ?? parsed.plan)?.postMatchReport !== undefined) {
      res.status(400).json({ error: "Non puoi cancellare un piano con un resoconto post-partita." }); return;
    }
    if (nextPlan?.postMatchReport !== undefined) {
      const called = (await db.select().from(callUpsTable).where(eq(callUpsTable.matchId, id)))
        .filter(row => !["available", "unavailable", "availability", "absent", "declined", "not_called"].includes(String(row.status).toLowerCase()));
      const previous = matchReportSchema.safeParse(normalizeMatchPlan(existing.matchPlan ?? parsed.plan)?.postMatchReport);
      const error = validateMatchReport(nextPlan, [...called.map(row => row.playerId), ...matchReportPlayerIds(previous.data)]);
      if (error) { res.status(400).json({ error }); return; }
      const report = matchReportSchema.parse(nextPlan.postMatchReport);
      const total = matchReportScore(report);
      if (total) updates.result = (homeAway ?? existing.homeAway) === "home" ? `${total.goalsFor}-${total.goalsAgainst}` : `${total.goalsAgainst}-${total.goalsFor}`;
      const scores = String(updates.result !== undefined ? updates.result ?? "" : existing.result ?? "").match(/^(\d+)\s*[-:]\s*(\d+)$/);
      const own = (homeAway ?? existing.homeAway) === "home" ? 1 : 2;
      if (scores && report.goals.length > Number(scores[own])) {
        res.status(400).json({ error: "I marcatori superano i gol della squadra nel risultato." }); return;
      }
    }
    updates.notes = parsed.publicNotes;
    updates.matchPlan = nextPlan;
  }
  if (result !== undefined && matchPlan === undefined) {
    const saved = matchReportSchema.safeParse(normalizeMatchPlan(existing.matchPlan ?? splitPublicNotesAndPlan(existing.notes).plan)?.postMatchReport);
    const total = saved.success ? matchReportScore(saved.data) : null;
    if (total) {
      const expected = (homeAway ?? existing.homeAway) === "home" ? [total.goalsFor,total.goalsAgainst] : [total.goalsAgainst,total.goalsFor];
      const supplied = String(result ?? "").match(/^(\d+)\s*[-:]\s*(\d+)$/);
      if (!supplied || expected[0] !== Number(supplied[1]) || expected[1] !== Number(supplied[2])) {
        res.status(400).json({error:"Il risultato deriva dai singoli tempi: correggi i punteggi nel resoconto."}); return;
      }
    }
  }
  if (req.body.isPostponed !== undefined) updates.isPostponed = req.body.isPostponed;
  if (req.body.rescheduleDate !== undefined) updates.rescheduleDate = req.body.rescheduleDate ? new Date(req.body.rescheduleDate) : null;
  if (req.body.rescheduleTbd !== undefined) updates.rescheduleTbd = req.body.rescheduleTbd;

  if (Object.keys(updates).length === 0) {
    const enrichedCurrent = await enrichMatch(existing);
    res.json(role === "secretary" ? (({matchPlan,preMatchNotes,postMatchNotes,result,...schedule})=>schedule)(enrichedCurrent) : enrichedCurrent);
    return;
  }

  const [match] = await db.update(matchesTable).set(updates)
    .where(and(eq(matchesTable.id, id), eq(matchesTable.clubId, clubId),
      ...(matchPlan === undefined ? [] : [sql`${matchesTable.matchPlan} IS NOT DISTINCT FROM ${existing.matchPlan ? JSON.stringify(existing.matchPlan) : null}::jsonb`]))).returning();
  if (!match && matchPlan !== undefined) { res.status(409).json({ error: "Il piano è cambiato. Ricarica la partita prima di salvare." }); return; }
  if (!match) { res.status(404).json({ error: "Match not found" }); return; }
  if ((competition !== undefined || teamId !== undefined || date !== undefined) && /^torneo\b/i.test(match.competition ?? "")) await syncMatchTournamentReply(match.id);
  const enriched = await enrichMatch(match);
  res.json(role === "secretary" ? (({matchPlan,preMatchNotes,postMatchNotes,result,...schedule})=>schedule)(enriched) : enriched);
});

router.post("/matches/:id/report-confirmation", requireAuth, async (req, res): Promise<void> => {
  const { role, userId, clubId, section } = req.session;
  const id = parseRouteIdParam(req.params.id);
  if (role !== "team_manager" || !userId || !clubId) {
    res.status(403).json({ error: "Solo il dirigente assegnato può confermare il resoconto." });
    return;
  }
  if (!id) { res.status(400).json({ error: "Partita non valida." }); return; }
  const outcome = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('match-callups'), ${id})`);
    const [entry] = await tx.select({ match: matchesTable, team: teamsTable, sections: clubMembershipsTable.clubSection })
      .from(matchesTable)
      .innerJoin(teamsTable, and(eq(teamsTable.id, matchesTable.teamId), eq(teamsTable.clubId, clubId)))
      .innerJoin(teamStaffAssignmentsTable, and(eq(teamStaffAssignmentsTable.teamId, teamsTable.id),
        eq(teamStaffAssignmentsTable.clubId, clubId), eq(teamStaffAssignmentsTable.userId, userId)))
      .innerJoin(clubMembershipsTable, and(eq(clubMembershipsTable.clubId, clubId),
        eq(clubMembershipsTable.userId, userId), eq(clubMembershipsTable.role, "team_manager")))
      .where(and(eq(matchesTable.id, id), eq(matchesTable.clubId, clubId))).limit(1);
    if (!entry || (section && section.replace(/-/g, "_") !== entry.team.clubSection) ||
        !entry.sections.some(allowed => allowed.replace(/-/g, "_") === entry.team.clubSection)) {
      return { status: 403, error: "Squadra non assegnata." };
    }
    const { match, team } = entry;
    const date = match.isPostponed ? (match.rescheduleTbd ? null : match.rescheduleDate) : match.date;
    if (!date || date.getTime() >= Date.now()) {
      return { status: 400, error: "Il resoconto si conferma a partita conclusa." };
    }
    const plan = normalizeMatchPlan(match.matchPlan ?? splitPublicNotesAndPlan(match.notes ?? null).plan);
    if (!plan?.postMatchReport) return { status: 400, error: "Salva prima il resoconto con schieramenti e cambi effettivi." };
    const called = uniqueCoachCallups(await tx.select().from(callUpsTable).where(eq(callUpsTable.matchId, id)));
    const report = matchReportSchema.safeParse(plan.postMatchReport);
    const approved = matchReportSchema.safeParse(normalizeMatchPlan(plan.postMatchConfirmation)?.report);
    const reportRoster = [...new Set([...called.map(row => row.playerId), ...matchReportPlayerIds(report.data), ...matchReportPlayerIds(approved.data)])];
    const error = validateMatchReport(plan, reportRoster);
    if (error) return { status: 400, error };
    const savedReport = matchReportSchema.parse(plan.postMatchReport);
    const endsAt = date.getTime() + savedReport.periods.reduce((sum, period) => sum + period.minutes, 0) * 60_000;
    if (endsAt > Date.now()) return { status: 400, error: "Il resoconto si conferma a partita conclusa." };
    const expected = matchReportSchema.safeParse(req.body?.report);
    if (!expected.success || !isDeepStrictEqual(expected.data, savedReport)) {
      return { status: 409, error: "Il resoconto è cambiato. Ricarica la gara e verifica i nuovi dati." };
    }
    const periods = (plan.periods as Record<string, unknown>[]);
    const fallback = defaultRotationCapacity(team.name, team.category, team.clubSection);
    const analysis = analyseMatchReport(savedReport, reportRoster,
      periods.map(period => rotationSummaryCapacity(period, fallback)));
    if (analysis.errors.length || savedReport.periods.some(period => !period.starters.length)) {
      return { status: 400, error: analysis.errors[0] ?? "Indica lo schieramento effettivo di ogni tempo." };
    }
    const notes = typeof req.body?.notes === "string" ? req.body.notes.trim() : "";
    if (notes.length > 2000) return { status: 400, error: "La nota del dirigente può contenere al massimo 2000 caratteri." };
    let managerReport: typeof savedReport | undefined;
    if (req.body?.managerReport !== undefined) {
      const review = matchReportSchema.safeParse(req.body.managerReport);
      if (!review.success || review.data.periods.length !== savedReport.periods.length ||
          !isDeepStrictEqual(review.data.goals, savedReport.goals)) {
        return { status: 400, error: "Controlla i tempi della verifica. I marcatori restano quelli del mister." };
      }
      const reviewAnalysis = analyseMatchReport({ ...review.data, goals: [] }, reportRoster,
        periods.map(period => rotationSummaryCapacity(period, fallback)));
      if (reviewAnalysis.errors.length || review.data.periods.some(period => !period.starters.length)) {
        return { status: 400, error: reviewAnalysis.errors[0] ?? "Indica lo schieramento effettivo di ogni tempo." };
      }
      const reviewedEndsAt = date.getTime() + review.data.periods.reduce((sum, period) => sum + period.minutes, 0) * 60_000;
      if (reviewedEndsAt > Date.now()) return { status: 400, error: "Il resoconto si conferma a partita conclusa." };
      if (!isDeepStrictEqual(review.data, savedReport)) managerReport = review.data;
    }
    const existingConfirmation = normalizeMatchPlan(plan.postMatchConfirmation);
    if (existingConfirmation?.confirmedAt) {
      return isDeepStrictEqual(existingConfirmation.report, managerReport) &&
        (existingConfirmation.notes ?? "") === notes ? { status: 200 }
        : { status: 409, error: "Il resoconto è già stato avallato. Ricarica la gara per vedere la verifica registrata." };
    }
    const [updated] = await tx.update(matchesTable)
      .set({ matchPlan: { ...plan, postMatchConfirmation: { confirmedAt: new Date().toISOString(), confirmedBy: userId, ...(managerReport ? { report: managerReport } : {}), ...(notes ? { notes } : {}) } } })
      .where(and(eq(matchesTable.id, id), eq(matchesTable.clubId, clubId),
        sql`${matchesTable.matchPlan} IS NOT DISTINCT FROM ${match.matchPlan ? JSON.stringify(match.matchPlan) : null}::jsonb`))
      .returning({ id: matchesTable.id });
    return updated ? { status: 200 } : { status: 409, error: "Il resoconto è cambiato. Ricarica la gara e verifica i nuovi dati." };
  });
  res.status(outcome.status).json(outcome.error ? { error: outcome.error } : { confirmed: true });
});

router.delete("/matches/:id", requireAuth, async (req, res): Promise<void> => {
  if (!MATCH_CREATE_DELETE_ROLES.includes(req.session.role ?? "")) {
    res.status(403).json({ error: "Non autorizzato a eliminare partite" });
    return;
  }
  const id = parseRouteIdParam(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const [match] = await db.delete(matchesTable)
    .where(and(eq(matchesTable.id, id), eq(matchesTable.clubId, req.session.clubId!))).returning();
  if (!match) { res.status(404).json({ error: "Match not found" }); return; }
  res.sendStatus(204);
});

router.get("/matches/:id/player-event-context", requireAuth, async (req, res): Promise<void> => {
  const matchId = parseRouteIdParam(req.params.id);
  const { clubId, userId, role } = req.session;
  if (!matchId || !clubId || !userId) { res.sendStatus(400); return; }
  const [match] = await db.select().from(matchesTable).where(and(eq(matchesTable.id, matchId), eq(matchesTable.clubId, clubId)));
  if (!match?.teamId || role === "secretary" || !await userCanViewMatchPlan(userId, clubId, role ?? "", match.teamId)) {
    res.sendStatus(403); return;
  }
  const kickoff = matchKickoff(match);
  if (!kickoff) { res.json([]); return; }
  await ensurePlayerLoans();
  const day = trainingLocalDate(kickoff);
  const [blocks, assignments] = await Promise.all([
    matchLoanBlocks(clubId, match.teamId, day),
    db.execute(sql`
      SELECT r.player_id AS "playerId", r.primary_team_id AS "primaryTeamId", r.event_id AS "eventId",
        r.supplemental_team_id AS "supplementalTeamId", r.event_day::text AS day
      FROM player_event_requests r
      WHERE r.club_id=${clubId} AND r.kind='match' AND r.state='approved'
        AND ((r.primary_team_id=${match.teamId} AND abs(r.event_day-${day}::date)<=7) OR r.event_id=${matchId})
    `).then(sqlRows<{ playerId:number; primaryTeamId:number; supplementalTeamId:number; eventId:number; day:string }>),
  ]);
  const result = new Map<number, {playerId:number; blocked:boolean; notes:string[]}>();
  for (const block of blocks) result.set(block.playerId, { playerId:block.playerId, blocked:true, notes:[`Non convocabile · ${block.team} gioca lo stesso giorno`] });
  await ensureTournamentDayStorage();
  const roster = rosterMembers(await db.select().from(playersTable).where(eq(playersTable.clubId,clubId)),[match.teamId]);
  const conflicts=await sameDayCallupConflicts(clubId,match,roster.map(player=>player.id));
  for(const playerId of new Set(conflicts.map(row=>row.playerId))){
    const item=result.get(playerId)??{playerId,blocked:false,notes:[]};
    item.notes.push(...compactOtherCallupLabels(conflicts.filter(row=>row.playerId===playerId)));
    result.set(playerId,item);
  }
  const related = new Map<number, { teamId:number; playerId:number }[]>();
  for (const item of assignments) {
    const list = related.get(item.playerId) ?? [];
    list.push({ teamId: item.eventId === matchId ? item.primaryTeamId : item.supplementalTeamId, playerId:item.playerId });
    related.set(item.playerId, list);
  }
  if (related.size) {
    const rows = sqlRows<{ playerId:number; teamId:number; team:string; id:number; date:Date|string; rescheduleDate:Date|string|null;
      isPostponed:boolean|null; rescheduleTbd:boolean|null; notes:string|null; matchPlan:typeof match.matchPlan }>(await db.execute(sql`
      SELECT m.id, m.team_id AS "teamId", t.name AS team, m.date, m.reschedule_date AS "rescheduleDate",
        m.is_postponed AS "isPostponed", m.reschedule_tbd AS "rescheduleTbd", m.notes, m.match_plan AS "matchPlan",
        c.player_id AS "playerId"
      FROM matches m JOIN teams t ON t.id=m.team_id JOIN call_ups c ON c.match_id=m.id
      WHERE m.club_id=${clubId} AND m.id<>${matchId}
        AND c.player_id IN (${sql.join([...related.keys()].map(id => sql`${id}`), sql`,`)})
        AND lower(c.status) NOT IN ('available','unavailable','availability','absent','declined','not_called')
        AND abs(((coalesce(m.reschedule_date,m.date)) AT TIME ZONE 'Europe/Rome')::date-${day}::date)<=7
    `));
    const seen = new Set<string>();
    for (const row of rows) {
      if (!related.get(row.playerId)?.some(item => item.teamId === row.teamId)) continue;
      const key = row.playerId + "|" + row.id;
      if (seen.has(key)) continue;
      seen.add(key);
      const at = matchKickoff({ ...row, date:new Date(row.date),rescheduleDate:row.rescheduleDate ? new Date(row.rescheduleDate) : null });
      if (!at || trainingLocalDate(at) === day) continue;
      const plan = row.matchPlan ?? splitPublicNotesAndPlan(row.notes).plan;
      const played = parentPlayedMatch(plan, row.playerId);
      const entry = result.get(row.playerId) ?? { playerId:row.playerId, blocked:false, notes:[] };
      entry.notes.push(at < new Date() ? `Altra gara · ${row.team} · ${!played ? "minuti da registrare" : played.minutes + "′ giocati" + (played.periods.length ? " · tempi " + played.periods.join(", ") : "")}` :
        `Altra gara in programma · ${row.team} · ${at.toLocaleString("it-IT", {timeZone:"Europe/Rome",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})}`);
      result.set(row.playerId,entry);
    }
    for (const item of assignments) {
      if (item.eventId === matchId || item.day === day || result.get(item.playerId)?.notes.length) continue;
      result.set(item.playerId,{playerId:item.playerId,blocked:false,notes:[`Altra gara approvata · ${item.day}`]});
    }
  }
  res.json([...result.values()]);
});

router.get("/matches/:id/callup-eligibility", requireAuth, async (req, res): Promise<void> => {
  const id = parseRouteIdParam(req.params.id);
  const { clubId, userId, role } = req.session;
  if (!id || !clubId || !userId) { res.sendStatus(400); return; }
  const [match] = await db.select().from(matchesTable).where(and(eq(matchesTable.id, id), eq(matchesTable.clubId, clubId)));
  if (!match || !await userCanViewMatchPlan(userId, clubId, role ?? "", match.teamId)) { res.sendStatus(403); return; }
  res.json(await activeMatchEligibility(match));
});

router.get("/matches/:id/callups", requireAuth, async (req, res): Promise<void> => {
  const matchId = parseRouteIdParam(req.params.id);
  if (isNaN(matchId)) { res.status(400).json({ error: "Invalid id" }); return; }
  const [match] = await db.select().from(matchesTable).where(and(eq(matchesTable.id, matchId), eq(matchesTable.clubId, req.session.clubId!)));
  if (!match) { res.status(404).json({ error: "Match not found" }); return; }
  const canView = await userCanViewMatchPlan(req.session.userId!, req.session.clubId!, req.session.role ?? "", match.teamId ?? null);
  if (!canView) { res.status(403).json({ error: "Non autorizzato" }); return; }
  await ensureParentAvailabilityColumns();
  const rows = await db.select().from(callUpsTable).where(eq(callUpsTable.matchId, matchId));
  const callups = uniqueCoachCallups(rows);
  const metaRows = sqlRows<{
    id: number;
    playerId: number;
    parentAvailabilityStatus: string | null;
    parentAvailabilityReason: string | null;
    parentAvailabilityNotes: string | null;
    parentAvailabilityUpdatedAt: Date | string | null;
  }>(await db.execute(sql`
    SELECT id, player_id AS "playerId",
      parent_availability_status AS "parentAvailabilityStatus",
      parent_availability_reason AS "parentAvailabilityReason",
      parent_availability_notes AS "parentAvailabilityNotes",
      parent_availability_updated_at AS "parentAvailabilityUpdatedAt"
    FROM call_ups
    WHERE match_id = ${matchId}
    ORDER BY parent_availability_updated_at DESC NULLS LAST, id DESC
  `));
  // Historical duplicates may hold the latest parent reply on a different row.
  const metaByPlayer = new Map<number, typeof metaRows[number]>();
  for (const row of metaRows) {
    if (row.parentAvailabilityStatus && !metaByPlayer.has(row.playerId)) metaByPlayer.set(row.playerId, row);
  }
  // Opt in only for preparation: PDF, counts and existing consumers stay callups-only.
  const visibleRows = [...callups];
  if (req.query.includeParentAvailability === "1") {
    const seen = new Set(visibleRows.map(row => row.playerId));
    for (const row of rows) {
      if (seen.has(row.playerId)) continue;
      if (!metaByPlayer.has(row.playerId) && !["available", "unavailable", "availability"].includes(String(row.status).toLowerCase())) continue;
      visibleRows.push({ ...row, status: "availability" });
      seen.add(row.playerId);
    }
  }
  const enriched = await Promise.all(visibleRows.map(async (cu) => {
    const [player] = await db.select().from(playersTable).where(and(eq(playersTable.id, cu.playerId), eq(playersTable.clubId, req.session.clubId!)));
    const meta = metaByPlayer.get(cu.playerId);
    const legacyStatus = String(rows.find(row => row.playerId === cu.playerId && ["available", "unavailable"].includes(String(row.status).toLowerCase()))?.status ?? "").toLowerCase();
    return { ...cu,
      parentAvailabilityStatus: meta?.parentAvailabilityStatus ?? (legacyStatus || null),
      parentAvailabilityReason: meta?.parentAvailabilityReason ?? null,
      parentAvailabilityNotes: meta?.parentAvailabilityNotes ?? null,
      parentAvailabilityUpdatedAt: meta?.parentAvailabilityUpdatedAt ?? null,
      playerName: player ? `${player.firstName} ${player.lastName}` : null };
  }));
  res.json(enriched);
});

router.get("/matches/:id/callups/pdf", requireAuth, async (req, res): Promise<void> => {
  const matchId = parseRouteIdParam(req.params.id);
  if (isNaN(matchId)) { res.status(400).json({ error: "Invalid id" }); return; }
  const clubId = req.session.clubId!;
  const [match] = await db.select().from(matchesTable).where(and(eq(matchesTable.id, matchId), eq(matchesTable.clubId, clubId)));
  if (!match) { res.status(404).json({ error: "Match not found" }); return; }
  const canView = await userCanViewMatchPlan(req.session.userId!, clubId, req.session.role ?? "", match.teamId ?? null);
  if (!canView) { res.status(403).json({ error: "Non autorizzato" }); return; }

  const [club] = await db.select({ name: clubsTable.name }).from(clubsTable).where(eq(clubsTable.id, clubId));
  const [team] = match.teamId
    ? await db.select({ name: teamsTable.name }).from(teamsTable).where(and(eq(teamsTable.id, match.teamId), eq(teamsTable.clubId, clubId)))
    : [null];
  const callups = uniqueCoachCallups(await db.select().from(callUpsTable).where(eq(callUpsTable.matchId, matchId)));
  const playerIds = [...new Set(callups.map((callup) => callup.playerId).filter((id): id is number => Number(id) > 0))];
  const players = playerIds.length > 0
    ? await db
      .select({ id: playersTable.id, firstName: playersTable.firstName, lastName: playersTable.lastName })
      .from(playersTable)
      .where(and(eq(playersTable.clubId, clubId), inArray(playersTable.id, playerIds)))
    : [];
  const playerById = new Map(players.map((player) => [player.id, player]));
  const parsedNotes = splitPublicNotesAndPlan(match.notes);
  const matchPlan = normalizeMatchPlan(match.matchPlan) ?? normalizeMatchPlan(parsedNotes.plan);
  const buffer = buildCallupPdfBuffer(
    {
      clubName: club?.name ?? "Societa",
      teamName: team?.name ?? null,
      opponent: match.opponent,
      homeAway: match.homeAway,
      date: match.date,
      competition: match.competition,
      location: match.location,
      notes: parsedNotes.publicNotes,
      preMatchNotes: match.preMatchNotes,
      convocationAt: typeof matchPlan?.convocationAt === "string" ? matchPlan.convocationAt : null,
      convocationPlace: typeof matchPlan?.convocationPlace === "string" ? matchPlan.convocationPlace : null,
    },
    callups.map((callup) => {
      const player = playerById.get(callup.playerId);
      return player
        ? { firstName: player.firstName, lastName: player.lastName }
        : { playerName: `Giocatore ${callup.playerId}` };
    }),
  );
  const datePart = match.date instanceof Date && !Number.isNaN(match.date.getTime())
    ? match.date.toISOString().slice(0, 10)
    : "data";
  const filename = `${fileSafe(team?.name ?? "squadra")}-${datePart}-convocazione.pdf`;
  const disposition = String(req.query.disposition ?? "inline") === "attachment" ? "attachment" : "inline";
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Length", String(buffer.length));
  res.setHeader("Content-Disposition", `${disposition}; filename="${filename}"`);
  res.setHeader("Cache-Control", "private, no-store");
  res.end(buffer);
});

const sendLineupPdf: import("express").RequestHandler = async (req, res): Promise<void> => {
  const { clubId, userId } = req.session;
  const role = normalizeSessionRole(req.session.role);
  const matchId = Number(req.params.id);
  if (!Number.isSafeInteger(matchId) || matchId <= 0) { res.status(400).json({ error: "Partita non valida" }); return; }
  if (!clubId || !userId) { res.status(403).json({ error: "Accesso non autorizzato" }); return; }
  const [match] = await db.select().from(matchesTable).where(and(eq(matchesTable.id, matchId), eq(matchesTable.clubId, clubId)));
  if (!match?.teamId) { res.status(404).json({ error: "Partita non trovata" }); return; }
  const [team] = await db.select({ name: teamsTable.name, section: teamsTable.clubSection })
    .from(teamsTable).where(and(eq(teamsTable.id, match.teamId), eq(teamsTable.clubId, clubId)));
  if (!team) { res.status(404).json({ error: "Squadra non trovata" }); return; }
  const sections = await resolveAllowedClubSections(req, undefined);
  const [managerMembership] = role === "team_manager" ? await db.select({ sections: clubMembershipsTable.clubSection })
    .from(clubMembershipsTable).where(and(eq(clubMembershipsTable.clubId, clubId), eq(clubMembershipsTable.userId, userId), eq(clubMembershipsTable.role, "team_manager"))).limit(1) : [];
  const allowed = role === "team_manager"
    ? managerMembership?.sections.some(section => section.replace(/-/g, "_") === team.section) &&
      (!req.session.section || req.session.section.replace(/-/g, "_") === team.section) &&
      await userIsAssignedToMatchTeam(userId, clubId, match.teamId)
    : (!sections || sections.includes(team.section)) && await userCanViewMatchPlan(userId, clubId, role, match.teamId);
  if (!allowed) { res.status(403).json({ error: "Distinta riservata allo staff autorizzato dell’annata" }); return; }

  const callups = uniqueCoachCallups(await db.select().from(callUpsTable).where(eq(callUpsTable.matchId, matchId)));
  if (!callups.length) { res.status(409).json({ error: "Salva i convocati prima di scaricare la distinta." }); return; }
  const [players, assignments, [club]] = await Promise.all([
    db.select({ firstName: playersTable.firstName, lastName: playersTable.lastName, jersey: playersTable.jerseyNumber,
      birth: playersTable.dateOfBirth, registration: playersTable.registrationNumber }).from(playersTable)
      .where(and(eq(playersTable.clubId, clubId), inArray(playersTable.id, callups.map(callup => callup.playerId)))),
    db.select({ id: usersTable.id, firstName: usersTable.firstName, lastName: usersTable.lastName,
      role: clubMembershipsTable.role, registration: clubMembershipsTable.registrationNumber })
      .from(teamStaffAssignmentsTable).innerJoin(usersTable, eq(usersTable.id, teamStaffAssignmentsTable.userId))
      .innerJoin(clubMembershipsTable, and(eq(clubMembershipsTable.userId, usersTable.id), eq(clubMembershipsTable.clubId, clubId)))
      .where(and(eq(teamStaffAssignmentsTable.clubId, clubId), eq(teamStaffAssignmentsTable.teamId, match.teamId),
        inArray(clubMembershipsTable.role, ["coach", "team_manager"])))
      .orderBy(asc(clubMembershipsTable.role), asc(usersTable.lastName)),
    db.select({ name: clubsTable.name }).from(clubsTable).where(eq(clubsTable.id, clubId)),
  ]);
  if (!players.length) { res.status(409).json({ error: "Nessun convocato valido trovato per questa società." }); return; }
  const staff = [...new Map(assignments.map(person => [`${person.id}:${person.role}`, person])).values()]
    .map(person => ({ ...person, role: person.role === "team_manager" ? "Dirigente accompagnatore" : "Allenatore" }));
  const date = matchKickoff(match);
  const image = req.method === "POST" ? req.body?.logo : undefined;
  const logo = typeof image === "string" && image.length <= 90_000 && image.length % 2 === 0 && /^ffd8[0-9a-f]+ffd9$/.test(image) ? image : undefined;
  const buffer = buildLineupPdf({ clubName: club?.name ?? "Societa", teamName: team.name,
    opponent: match.opponent, homeAway: match.homeAway, date, competition: match.competition, location: match.location }, players, staff, logo);
  const filename = `${fileSafe(team.name)}-${date ? trainingLocalDate(date) : "data-da-definire"}-distinta.pdf`;
  await archiveLineupPdf(matchId, filename, buffer);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Cache-Control", "private, no-store");
  res.end(buffer);
};
router.route("/matches/:id/lineup-sheet/pdf").get(requireAuth, sendLineupPdf).post(requireAuth, sendLineupPdf);

let piccoliAmiciStorage: Promise<unknown> | undefined;
function ensurePiccoliAmiciStorage() {
  piccoliAmiciStorage ??= ensureMatchDocumentsStorage().then(() => db.execute(sql`
    CREATE TABLE IF NOT EXISTS piccoli_amici_match_reports (
      match_id integer PRIMARY KEY REFERENCES matches(id) ON DELETE CASCADE,
      fields jsonb NOT NULL,
      version integer NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `)).then(() => db.execute(sql`
    ALTER TABLE piccoli_amici_match_reports
      ADD COLUMN IF NOT EXISTS template_id integer REFERENCES match_referto_templates(id),
      ADD COLUMN IF NOT EXISTS has_signatures boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS model text NOT NULL DEFAULT 'piccoli-amici'
  `)).then(() => db.execute(sql`
    CREATE TABLE IF NOT EXISTS piccoli_amici_match_signatures (
      match_id integer NOT NULL REFERENCES piccoli_amici_match_reports(match_id) ON DELETE CASCADE,
      version integer NOT NULL,
      slot integer NOT NULL CONSTRAINT match_referto_signature_slot_range CHECK (slot BETWEEN 1 AND 9),
      signature jsonb NOT NULL,
      fields_snapshot jsonb NOT NULL,
      recorded_by integer NOT NULL,
      signed_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (match_id, version, slot)
    )
  `)).then(() => db.execute(sql`
    ALTER TABLE piccoli_amici_match_signatures DROP CONSTRAINT IF EXISTS piccoli_amici_match_signatures_slot_check
  `)).then(() => db.execute(sql`
    CREATE TABLE IF NOT EXISTS match_referto_club_names (
      club_id integer NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
      search_name text NOT NULL,
      name text NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (club_id, search_name)
    )
  `)).catch(error => {
    piccoliAmiciStorage = undefined;
    throw error;
  });
  return piccoliAmiciStorage;
}

const schoolMatchReferto: import("express").RequestHandler = async (req, res): Promise<void> => {
  const matchId = parseRouteIdParam(req.params.id);
  const { clubId, userId } = req.session;
  const role = normalizeSessionRole(req.session.role);
  if (!clubId || !userId || (role !== "coach" && role !== "team_manager")) {
    res.status(403).json({ error: "Referto riservato ad allenatori e dirigenti dell’annata." }); return;
  }
  if (!Number.isSafeInteger(matchId) || matchId <= 0) {
    res.status(400).json({ error: "Partita non valida." }); return;
  }
  const [entry] = await db.select({ match: matchesTable, team: teamsTable, clubName: clubsTable.name,
    officialName: clubsTable.legalName, legalProvince: clubsTable.legalProvince, operationalProvince: clubsTable.operationalProvince })
    .from(matchesTable)
    .innerJoin(teamsTable, and(eq(teamsTable.id, matchesTable.teamId), eq(teamsTable.clubId, clubId)))
    .innerJoin(clubsTable, eq(clubsTable.id, matchesTable.clubId))
    .where(and(eq(matchesTable.id, matchId), eq(matchesTable.clubId, clubId)));
  const model = matchRefertoModel(entry?.team.name, entry?.team.category);
  const legacy = req.path.includes("/piccoli-amici-referto");
  if (!entry || !model || entry.team.clubSection !== "scuola_calcio" || (legacy && model !== "piccoli-amici")) {
    res.status(404).json({ error: "Referto Scuola Calcio non disponibile per questa partita." }); return;
  }
  const sections = await resolveAllowedClubSections(req, undefined);
  const [membership] = await db.select({ sections: clubMembershipsTable.clubSection, registration: clubMembershipsTable.registrationNumber,
    firstName: usersTable.firstName, lastName: usersTable.lastName })
    .from(clubMembershipsTable).innerJoin(usersTable, eq(usersTable.id, clubMembershipsTable.userId))
    .where(and(eq(clubMembershipsTable.clubId, clubId),
      eq(clubMembershipsTable.userId, userId), eq(clubMembershipsTable.role, role))).limit(1);
  if (!membership?.sections.some(section => section.replace(/-/g, "_") === entry.team.clubSection)
    || (sections && !sections.includes(entry.team.clubSection))
    || (req.session.section && req.session.section.replace(/-/g, "_") !== entry.team.clubSection)
    || !await userIsAssignedToMatchTeam(userId, clubId, entry.team.id)) {
    res.status(403).json({ error: "Referto riservato allo staff assegnato all’annata." }); return;
  }
  res.setHeader("Cache-Control", "private, no-store");

  await ensurePiccoliAmiciStorage();
  const template = await matchRefertoTemplate(matchId, clubId);
  if (req.path.endsWith("/template")) {
    if (!template || String(template.id) !== req.query.id) { res.status(404).json({ error: "Modello non disponibile" }); return; }
    await sendMatchTemplatePdf(res, clubId, template.id); return;
  }

  if (req.method === "POST") {
    const signature = piccoliAmiciSignatureSchema.safeParse(req.body);
    if (!signature.success || !(template ? customRefertoSlots(template) : refertoSignerSlots(model)).includes(signature.data.slot)) {
      res.status(400).json({ error: "Controlla i dati del firmatario, la firma e la conferma." }); return;
    }
    const { version, slot } = signature.data;
    await ensurePiccoliAmiciStorage();
    const [saved] = sqlRows<{ signedAt: string }>(await db.execute(sql`
      WITH current_report AS (
        UPDATE piccoli_amici_match_reports SET has_signatures = true
        WHERE match_id = ${matchId} AND version = ${version} AND model = ${model}
        RETURNING match_id, version, fields
      )
      INSERT INTO piccoli_amici_match_signatures
        (match_id, version, slot, signature, fields_snapshot, recorded_by)
      SELECT match_id, version, ${slot}, ${JSON.stringify(signature.data)}::jsonb, fields, ${userId}
        FROM current_report
      ON CONFLICT (match_id, version, slot) DO NOTHING
      RETURNING signed_at AS "signedAt"
    `));
    if (!saved) {
      res.status(409).json({ error: "Il referto è cambiato o questa firma è già presente. Riapri la scheda prima di firmare." }); return;
    }
    res.status(201).json({ ...signature.data, signedAt: saved.signedAt }); return;
  }

  if (req.method === "PUT") {
    const fields = (template ? customRefertoFieldsSchema : matchRefertoFieldsSchema(model)).safeParse(req.body?.fields);
    const version = req.body?.version;
    const replaceSigned = req.body?.replaceSigned === true;
    if ((req.body?.templateId ?? null) !== (template?.id ?? null)) {
      res.status(409).json({ error: "Il modello è cambiato. Riapri il referto prima di salvare." }); return;
    }
    const region = fields.data?.Regione;
    if (!fields.success || (region && (typeof region !== "string" || !Object.hasOwn(refertoProvinces, region))) || !Number.isSafeInteger(version) || version < 0 || version >= 2147483647) {
      res.status(400).json({ error: "Controlla i campi del referto." }); return;
    }
    await ensurePiccoliAmiciStorage();
    const name = fields.data["Società responsabile"];
    const remembered = !legacy && req.body?.rememberResponsibleClub === true && typeof name === "string" ? name.trim() : "";
    const [saved] = sqlRows<{ version: number }>(await db.execute(sql`
      WITH saved AS (
      INSERT INTO piccoli_amici_match_reports (match_id, fields, version, model, template_id)
      SELECT ${matchId}, ${JSON.stringify(fields.data)}::jsonb, 1, ${model}, ${template?.id ?? null}
      WHERE ${version} = 0 OR EXISTS (SELECT 1 FROM piccoli_amici_match_reports WHERE match_id = ${matchId})
      ON CONFLICT (match_id) DO UPDATE SET fields = excluded.fields,
        version = piccoli_amici_match_reports.version + 1, updated_at = now(), has_signatures = false
      WHERE piccoli_amici_match_reports.version = ${version} AND piccoli_amici_match_reports.model = ${model}
        AND (${replaceSigned} OR NOT piccoli_amici_match_reports.has_signatures)
      RETURNING version
      ), remembered_name AS (
        INSERT INTO match_referto_club_names (club_id, search_name, name)
        SELECT ${clubId}, lower(${remembered}), ${remembered} FROM saved WHERE ${remembered} <> ''
        ON CONFLICT (club_id, search_name) DO UPDATE SET name = excluded.name, updated_at = now()
      )
      SELECT version FROM saved
    `));
    if (!saved) {
      res.status(409).json({ error: "Il referto è stato aggiornato da un altro utente. Riaprilo per vedere la versione salvata." }); return;
    }
    res.json(saved); return;
  }

  await ensurePiccoliAmiciStorage();
  const [saved] = sqlRows<{ fields: PiccoliAmiciFields; version: number; signatures: PiccoliAmiciSignature[]; model: MatchRefertoModel }>(await db.execute(sql`
    SELECT report.fields, report.version, report.model, coalesce((
      SELECT jsonb_agg(signature || jsonb_build_object('signedAt', signed_at) ORDER BY slot)
      FROM piccoli_amici_match_signatures
      WHERE match_id = report.match_id AND version = report.version
    ), '[]'::jsonb) AS signatures
    FROM piccoli_amici_match_reports report WHERE report.match_id = ${matchId}
  `));
  const { match, clubName } = entry;
  const home = match.homeAway === "home";
  const referenceClub = entry.officialName?.trim() || clubName;
  const place = refertoProvince(entry.operationalProvince) ?? refertoProvince(entry.legalProvince);
  const viewer = role === "team_manager" ? {
    name: [membership.firstName, membership.lastName].filter(Boolean).join(" "),
    registration: membership.registration ?? "",
    club: referenceClub,
    slot: home ? 1 : 2,
  } : null;
  const clubNames = legacy ? [] : sqlRows<{ name: string }>(await db.execute(sql`
    SELECT name FROM match_referto_club_names WHERE club_id = ${clubId} ORDER BY updated_at DESC LIMIT 50
  `)).map(row => row.name);
  const details = legacy ? {} : { template, away: !home, referenceClub, hostClub: home ? referenceClub : match.opponent,
    clubNames, viewer, defaultRegion: home ? place?.region : undefined };
  if (saved) {
    if (saved.model !== model) { res.status(409).json({ error: "La categoria della squadra è cambiata dopo il salvataggio del referto." }); return; }
    res.json({ fields: saved.fields, version: saved.version, signatures: saved.signatures, ...details }); return;
  }
  const fields: PiccoliAmiciFields = {
    Luogo: match.location ?? "",
    "Società 1": home ? clubName : match.opponent,
    "Società 2": home ? match.opponent : clubName,
  };
  if (legacy && home && model !== "esordienti") fields["Società responsabile"] = clubName;
  if (!legacy) {
    fields["Società responsabile"] = home ? referenceClub : match.opponent;
    if (home && place) Object.assign(fields, { Regione: place.region, Delegazione: place.province });
    if (home && viewer && model !== "esordienti") Object.assign(fields, {
      "Dirigente responsabile": viewer.name, "Numero tessera": viewer.registration,
    });
  }
  if (!legacy && template) Object.assign(fields, { Regione: template.region, Delegazione: template.delegation });
  if (model === "pulcini" || model === "esordienti") {
    const competition = (match.competition ?? "").toLowerCase();
    if (competition.startsWith("torneo")) fields.Torneo = true;
    if (competition.startsWith("amichevole")) fields.Amichevole = true;
    const year = entry.team.name.match(/\b([12])\s*[°º^]?\s*anno\b/i)?.[1];
    if (year) fields[`${year}° anno`] = true;
  }
  const kickoff = matchKickoff(match);
  if (kickoff) {
    const [year, month, day] = trainingLocalDate(kickoff).split("-");
    Object.assign(fields, {
      Anno: year, Mese: month, Giorno: day,
      "Ora inizio": new Intl.DateTimeFormat("it-IT", {
        timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit",
      }).format(kickoff),
    });
  }
  const report = matchReportSchema.safeParse(normalizeMatchPlan(match.matchPlan ?? splitPublicNotesAndPlan(match.notes).plan)?.postMatchReport);
  if (model === "piccoli-amici" && report.success && report.data.periods.length) {
    fields["Numero tempi"] = String(report.data.periods.length);
    const first = report.data.periods[0].minutes;
    if (report.data.periods.every(period => period.minutes === first)) fields["Minuti per tempo"] = String(first);
  }
  res.json({ fields, version: 0, signatures: [], ...details });
};

router.get("/matches/:id/piccoli-amici-referto", requireAuth, schoolMatchReferto);
router.put("/matches/:id/piccoli-amici-referto", requireAuth, schoolMatchReferto);
router.post("/matches/:id/piccoli-amici-referto/signature", requireAuth, schoolMatchReferto);
router.get("/matches/:id/match-referto", requireAuth, schoolMatchReferto);
router.put("/matches/:id/match-referto", requireAuth, schoolMatchReferto);
router.post("/matches/:id/match-referto/signature", requireAuth, schoolMatchReferto);
router.get("/matches/:id/match-referto/template", requireAuth, schoolMatchReferto);

router.post("/matches/:id/callups", requireAuth, async (req, res): Promise<void> => {
  const matchId = parseRouteIdParam(req.params.id);
  if (isNaN(matchId)) { res.status(400).json({ error: "Invalid id" }); return; }
  const { playerId, status } = req.body;
  if (!playerId) { res.status(400).json({ error: "playerId required" }); return; }
  const [match] = await db.select().from(matchesTable).where(and(eq(matchesTable.id, matchId), eq(matchesTable.clubId, req.session.clubId!)));
  if (!match) { res.status(404).json({ error: "Match not found" }); return; }
  const canManage = await userCanManageAssignedTeamMatch(req.session.userId!, req.session.clubId!, req.session.role ?? "", match.teamId ?? null);
  if (!canManage) { res.status(403).json({ error: "Non autorizzato a modificare le convocazioni" }); return; }
  if (tournamentGamePlan(match).tournamentDay) { res.status(409).json({error:"Usa la convocazione unica della giornata del torneo."});return; }
  const [player] = await db.select({ id: playersTable.id, status: playersTable.status,isTest:playersTable.isTest }).from(playersTable).where(and(eq(playersTable.id, Number(playerId)), eq(playersTable.clubId, req.session.clubId!)));
  if (!player) { res.status(400).json({ error: "Giocatore non valido per questa societa" }); return; }
  if (isArchivedPlayer(player)||player.isTest) { res.status(409).json({ error: "Il giocatore è ritirato." }); return; }
  const scopeFailure = await trainingOnlyCallupFailure(match, [Number(playerId)]);
  if (scopeFailure) { res.status(409).json({ error: scopeFailure }); return; }
  const ruleFailure = callupRuleFailure(await activeMatchEligibility(match), [Number(playerId)]);
  if (ruleFailure) { res.status(409).json({ error: ruleFailure }); return; }
  if (await parentUnavailableForMatch(matchId, [Number(playerId)])) {
    res.status(409).json({ error: "Il genitore ha indicato il giocatore come non disponibile per questa partita" });
    return;
  }
  const suspendedPlayers = await suspendedPlayerIdsForMatch(req.session.clubId!, match, [Number(playerId)]);
  if (suspendedPlayers.has(Number(playerId))) {
    res.status(409).json({ error: "Giocatore squalificato per questa partita" });
    return;
  }
  const [existing] = await db.select({ id: callUpsTable.id }).from(callUpsTable).where(and(eq(callUpsTable.matchId, matchId), eq(callUpsTable.playerId, Number(playerId))));
  if (existing) {
    res.status(200).json({ id: existing.id, matchId, playerId: Number(playerId), status: status ?? "pending" });
    return;
  }
  const [cu] = await db.insert(callUpsTable).values({ matchId, playerId: Number(playerId), status: status ?? "pending" }).returning();
  res.status(201).json(cu);
});

router.patch("/callups/:id", requireAuth, async (req, res): Promise<void> => {
  const id = parseRouteIdParam(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const { status } = req.body;
  const [existing] = await db.select().from(callUpsTable).where(eq(callUpsTable.id, id));
  if (!existing) { res.status(404).json({ error: "Call-up not found" }); return; }
  const [match] = await db.select().from(matchesTable).where(and(eq(matchesTable.id, existing.matchId), eq(matchesTable.clubId, req.session.clubId!)));
  if (!match) { res.status(404).json({ error: "Match not found" }); return; }
  const canManage = await userCanManageAssignedTeamMatch(req.session.userId!, req.session.clubId!, req.session.role ?? "", match.teamId ?? null);
  if (!canManage) { res.status(403).json({ error: "Non autorizzato a modificare le convocazioni" }); return; }
  if (tournamentGamePlan(match).tournamentDay) { res.status(409).json({error:"Usa la convocazione unica della giornata del torneo."});return; }
  if (!["available", "unavailable", "availability", "absent", "declined", "not_called"].includes(String(status ?? "").toLowerCase())) {
    const failure = await trainingOnlyCallupFailure(match, [existing.playerId]);
    if (failure) { res.status(409).json({ error: failure }); return; }
  }
  if (!["available", "unavailable", "availability", "absent", "declined", "not_called"].includes(String(status ?? "").toLowerCase()) && await parentUnavailableForMatch(existing.matchId, [existing.playerId])) {
    res.status(409).json({ error: "Il genitore ha indicato il giocatore come non disponibile per questa partita" });
    return;
  }
  const [cu] = await db.update(callUpsTable).set({ status }).where(eq(callUpsTable.id, id)).returning();
  if (!cu) { res.status(404).json({ error: "Call-up not found" }); return; }
  res.json(cu);
});

router.delete("/callups/:id", requireAuth, async (req, res): Promise<void> => {
  const id = parseRouteIdParam(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const [existing] = await db.select().from(callUpsTable).where(eq(callUpsTable.id, id));
  if (!existing) { res.status(404).json({ error: "Call-up not found" }); return; }
  const [match] = await db.select().from(matchesTable).where(and(eq(matchesTable.id, existing.matchId), eq(matchesTable.clubId, req.session.clubId!)));
  if (!match) { res.status(404).json({ error: "Match not found" }); return; }
  const canManage = await userCanManageAssignedTeamMatch(req.session.userId!, req.session.clubId!, req.session.role ?? "", match.teamId ?? null);
  if (!canManage) { res.status(403).json({ error: "Non autorizzato a modificare le convocazioni" }); return; }
  if (tournamentGamePlan(match).tournamentDay) { res.status(409).json({error:"Usa la convocazione unica della giornata del torneo."});return; }
  const [cu] = await db.delete(callUpsTable).where(eq(callUpsTable.id, id)).returning();
  if (!cu) { res.status(404).json({ error: "Call-up not found" }); return; }
  res.sendStatus(204);
});

router.patch("/matches/:id/meeting", requireAuth, async (req, res): Promise<void> => {
  const id = parseRouteIdParam(req.params.id);
  const { clubId, userId, role } = req.session;
  if (!id) { res.status(400).json({ error: "Partita non valida." }); return; }
  if (!clubId || !userId) { res.sendStatus(403); return; }
  const [match] = await db.select().from(matchesTable)
    .where(and(eq(matchesTable.id, id), eq(matchesTable.clubId, clubId)));
  if (!match) { res.status(404).json({ error: "Partita non trovata." }); return; }
  if (!await userCanManageAssignedTeamMatch(userId, clubId, role ?? "", match.teamId)) {
    res.status(403).json({ error: "Non autorizzato a modificare il ritrovo di questa squadra." }); return;
  }

  if (tournamentGamePlan(match).tournamentDay) { res.status(409).json({error:"Usa la convocazione unica della giornata del torneo."});return; }
  const { convocationAt, convocationPlace: place } = req.body ?? {};
  const convocationPlace = typeof place === "string" ? place.trim() : "";
  if (typeof convocationAt !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(convocationAt) || !Number.isFinite(Date.parse(convocationAt))) {
    res.status(400).json({ error: "Controlla la data e l’orario del ritrovo. L’anno deve avere quattro cifre." }); return;
  }
  if (!convocationPlace) { res.status(400).json({ error: "Indica il luogo del ritrovo." }); return; }

  const legacy = splitPublicNotesAndPlan(match.notes);
  const plan = normalizeMatchPlan(match.matchPlan) ?? normalizeMatchPlan(legacy.plan);
  const [updated] = await db.update(matchesTable).set({
    matchPlan: { ...plan, convocationAt: new Date(convocationAt).toISOString(), convocationPlace },
    ...(legacy.plan && !match.matchPlan ? { notes: legacy.publicNotes } : {}),
  }).where(and(eq(matchesTable.id, id), eq(matchesTable.clubId, clubId),
    sql`${matchesTable.teamId} IS NOT DISTINCT FROM ${match.teamId}`,
    sql`${matchesTable.matchPlan} IS NOT DISTINCT FROM ${match.matchPlan ? JSON.stringify(match.matchPlan) : null}::jsonb`,
    sql`${matchesTable.notes} IS NOT DISTINCT FROM ${match.notes}`))
    .returning({ id: matchesTable.id });
  if (!updated) {
    res.status(409).json({ error: "La scheda partita è cambiata. Riprova a salvare il ritrovo." }); return;
  }
  res.sendStatus(204);
});

router.put("/matches/:id/plan", requireAuth, async (req, res): Promise<void> => {
  const matchId = parseRouteIdParam(req.params.id);
  if (isNaN(matchId)) { res.status(400).json({ error: "Invalid id" }); return; }

  const role = req.session.role ?? "";
  const userId = req.session.userId!;
  const clubId = req.session.clubId!;
  const desiredPlayerIds = uniqueNumericIds(req.body?.playerIds);
  const matchPlan = normalizeMatchPlan(req.body?.matchPlan);

  if (!matchPlan) {
    res.status(400).json({ error: "matchPlan obbligatorio" });
    return;
  }

  const [existingMatch] = await db
    .select()
    .from(matchesTable)
    .where(and(eq(matchesTable.id, matchId), eq(matchesTable.clubId, clubId)));
  if (!existingMatch) { res.status(404).json({ error: "Match not found" }); return; }

  const canManage = await userCanManageAssignedTeamMatch(userId, clubId, role, existingMatch.teamId ?? null);
  if (!canManage) {
    res.status(403).json({ error: "Non autorizzato a modificare convocazioni/schieramenti di questa squadra" });
    return;
  }

  if (tournamentGamePlan(existingMatch).tournamentDay) { res.status(409).json({error:"Usa la convocazione unica della giornata del torneo."});return; }
  preserveMatchReport(matchPlan, existingMatch.matchPlan ?? splitPublicNotesAndPlan(existingMatch.notes ?? null).plan, existingMatch.matchPlan?.postMatchConfirmation, true);
  const historical = matchReportSchema.safeParse(normalizeMatchPlan(existingMatch.matchPlan ?? splitPublicNotesAndPlan(existingMatch.notes).plan)?.postMatchReport);
  const reportError = validateMatchReport(matchPlan, [...desiredPlayerIds, ...matchReportPlayerIds(historical.data)]);
  if (reportError) { res.status(400).json({ error: reportError }); return; }

  const scopeFailure = await trainingOnlyCallupFailure(existingMatch, desiredPlayerIds);
  if (scopeFailure) { res.status(409).json({ error: scopeFailure }); return; }
  const ruleFailure = callupRuleFailure(await activeMatchEligibility(existingMatch), desiredPlayerIds);
  if (ruleFailure) { res.status(409).json({ error: ruleFailure }); return; }
  if (await parentUnavailableForMatch(matchId, desiredPlayerIds)) {
    res.status(409).json({ error: "Uno o piu giocatori risultano non disponibili per questa partita secondo la risposta del genitore. Aggiorna la convocazione." });
    return;
  }

  if (desiredPlayerIds.length > 0) {
    const validPlayers = await db
      .select({ id: playersTable.id, status: playersTable.status,isTest:playersTable.isTest })
      .from(playersTable)
      .where(and(eq(playersTable.clubId, clubId), inArray(playersTable.id, desiredPlayerIds)));
    if (validPlayers.length !== desiredPlayerIds.length) {
      res.status(400).json({ error: "Uno o piu giocatori non appartengono a questa societa" });
      return;
    }
    if (validPlayers.some(player => isArchivedPlayer(player)||player.isTest)) {
      res.status(409).json({ error: "Rimuovi dalla convocazione i giocatori ritirati." }); return;
    }
    const suspendedPlayers = await suspendedPlayerIdsForMatch(clubId, existingMatch, desiredPlayerIds);
    if (suspendedPlayers.size > 0) {
      res.status(409).json({ error: "Uno o piu giocatori sono squalificati per questa partita" });
      return;
    }
  }

  await ensureParentAvailabilityColumns();
  const saved = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('match-callups'), ${matchId})`);
    const parsed = splitPublicNotesAndPlan(existingMatch.notes ?? null);
    const report = matchReportSchema.safeParse(matchPlan.postMatchReport);
    const total = report.success ? matchReportScore(report.data) : null;
    const [updated] = await tx.update(matchesTable).set({ notes: parsed.publicNotes, matchPlan,
      ...(total ? {result: existingMatch.homeAway === "home" ? `${total.goalsFor}-${total.goalsAgainst}` : `${total.goalsAgainst}-${total.goalsFor}`} : {}) })
      .where(and(eq(matchesTable.id, matchId), eq(matchesTable.clubId, clubId),
        sql`${matchesTable.matchPlan} IS NOT DISTINCT FROM ${existingMatch.matchPlan ? JSON.stringify(existingMatch.matchPlan) : null}::jsonb`))
      .returning({ id: matchesTable.id });
    if (!updated) return false;
    // Deselecting a called player must retain the parent's separate reply.
    await tx.execute(sql`
      UPDATE call_ups SET status = 'availability'
      WHERE match_id = ${matchId} AND parent_availability_status IS NOT NULL
        ${desiredPlayerIds.length ? sql`AND player_id NOT IN (${sql.join(desiredPlayerIds.map(id => sql`${id}`), sql`, `)})` : sql``}
    `);
    if (desiredPlayerIds.length === 0) {
      await tx
        .delete(callUpsTable)
        .where(and(
          eq(callUpsTable.matchId, matchId),
          sql`lower(${callUpsTable.status}) NOT IN ('unavailable', 'availability')`,
        ));
      return true;
    }

    await tx
      .delete(callUpsTable)
      .where(and(
        eq(callUpsTable.matchId, matchId),
        notInArray(callUpsTable.playerId, desiredPlayerIds),
        sql`lower(${callUpsTable.status}) NOT IN ('unavailable', 'availability')`,
      ));

    const existingCallups = await tx
      .select({ id: callUpsTable.id, playerId: callUpsTable.playerId, status: callUpsTable.status })
      .from(callUpsTable)
      .where(eq(callUpsTable.matchId, matchId));
    const availabilityOnlyRows = existingCallups.filter((callup) =>
      desiredPlayerIds.includes(callup.playerId) &&
      ["available", "unavailable", "availability"].includes(String(callup.status ?? "").toLowerCase()),
    );
    for (const row of availabilityOnlyRows) {
      await tx.update(callUpsTable).set({ status: "called" }).where(eq(callUpsTable.id, row.id));
    }
    // Availability rows above have just been promoted: they already represent a callup.
    const existingPlayerIds = new Set(existingCallups.map((callup) => callup.playerId));
    const toInsert = desiredPlayerIds
      .filter((playerId) => !existingPlayerIds.has(playerId))
      .map((playerId) => ({ matchId, playerId, status: "called" }));

    if (toInsert.length > 0) {
      await tx.insert(callUpsTable).values(toInsert);
    }
    return true;
  });
  if (!saved) { res.status(409).json({ error: "Il piano è cambiato. Ricarica la partita prima di salvare." }); return; }

  const [updatedMatch] = await db
    .select()
    .from(matchesTable)
    .where(and(eq(matchesTable.id, matchId), eq(matchesTable.clubId, clubId)));
  if (!updatedMatch) { res.status(404).json({ error: "Match not found" }); return; }
  const callups = await db.select().from(callUpsTable).where(eq(callUpsTable.matchId, matchId));
  res.json({
    match: await enrichMatch(updatedMatch),
    callups,
  });
});

type TournamentDay = NonNullable<Awaited<ReturnType<typeof resolveTournamentDay>>>;
type DayRecord = { playerIds:number[]; meetingAt:Date|string; meetingPlace:string; snapshot:Record<string,{type:string;title:string;message:string}>; publishedAt:Date|string|null; updatedAt:Date|string };

async function tournamentDayRecord(day:TournamentDay, reader:Pick<typeof db,"execute">=db) {
  return sqlRows<DayRecord>(await reader.execute(sql`
    SELECT player_ids AS "playerIds", meeting_at AS "meetingAt", meeting_place AS "meetingPlace",
      snapshot,published_at AS "publishedAt", updated_at AS "updatedAt" FROM tournament_day_callups
    WHERE club_id=${day.clubId} AND team_id=${day.teamId} AND tournament_key=${day.key} AND day=${day.day}::date
  `))[0] ?? null;
}

function dayRevision(games:(typeof matchesTable.$inferSelect)[], record:DayRecord|null) {
  return createHash("sha256").update(JSON.stringify([games.map(game=>[game.id,game.date,game.rescheduleDate,game.isPostponed,game.result,game.matchPlan,game.notes]),record?.updatedAt??null])).digest("hex");
}

async function dayRoster(day:TournamentDay) {
  const players=rosterMembers(await db.select().from(playersTable).where(eq(playersTable.clubId,day.clubId)),[day.teamId])
    .filter(player=>player.status!=="training_trial");
  return players.sort((a,b)=>a.lastName.localeCompare(b.lastName,"it")||a.firstName.localeCompare(b.firstName,"it"));
}

router.get("/matches/:id/tournament-day", requireAuth, async(req,res)=>{
  const {clubId,userId,role}=req.session;
  const id=parseRouteIdParam(req.params.id);
  if(!clubId||!userId||!id){res.sendStatus(400);return;}
  const [anchor]=await db.select().from(matchesTable).where(and(eq(matchesTable.id,id),eq(matchesTable.clubId,clubId)));
  if(!anchor||!await userCanViewMatchPlan(userId,clubId,role??"",anchor.teamId)){res.sendStatus(403);return;}
  const day=await resolveTournamentDay(anchor);
  if(!day){res.status(404).json({error:"Giornata di torneo non disponibile."});return;}
  const [team]=await db.select().from(teamsTable).where(and(eq(teamsTable.id,day.teamId),eq(teamsTable.clubId,clubId)));
  const capacity=defaultRotationCapacity(team?.name,team?.category,team?.clubSection);
  const record=await tournamentDayRecord(day);
  const calls=await db.select().from(callUpsTable).where(inArray(callUpsTable.matchId,day.games.map(game=>game.id)));
  const editableGames=day.games.filter(game=>!tournamentGameLocked(game));
  const selected=record?.playerIds??[...new Set(uniqueCoachCallups(calls.filter(row=>
    !editableGames.length || editableGames.some(game=>game.id===row.matchId))).map(row=>row.playerId))];
  const roster=await dayRoster(day);
  const historicalIds=[...new Set(calls.filter(call=>day.games.some(game=>game.id===call.matchId&&tournamentGameLocked(game))).map(call=>call.playerId))].filter(id=>!roster.some(player=>player.id===id));
  if(historicalIds.length)roster.push(...await db.select().from(playersTable).where(and(eq(playersTable.clubId,clubId),inArray(playersTable.id,historicalIds))));
  const conflicts=await sameDayCallupConflicts(clubId,anchor,roster.map(player=>player.id));
  const eligibility=await Promise.all(editableGames.map(activeMatchEligibility));
  const loanBlocks=await matchLoanBlocks(clubId,day.teamId,day.day);
  const unavailable=editableGames.length?sqlRows<{playerId:number}>(await db.execute(sql`
    SELECT DISTINCT player_id AS "playerId" FROM call_ups WHERE match_id IN (${sql.join(editableGames.map(game=>sql`${game.id}`),sql`,`)})
      AND coalesce(parent_availability_status,CASE WHEN lower(status) IN ('available','unavailable') THEN lower(status) END)='unavailable'
  `)):[];
  res.json({key:day.key,date:day.day,teamId:day.teamId,name:anchor.competition??"Torneo",capacity,
    editable:editableGames.length>0&&await userCanManageAssignedTeamMatch(userId,clubId,role??"",day.teamId),
    revision:dayRevision(day.games,record),playerIds:selected,publishedAt:record?.publishedAt??null,
    meetingAt:record?.meetingAt??tournamentGamePlan(day.games[0]).convocationAt??null,
    meetingPlace:record?.meetingPlace??tournamentGamePlan(day.games[0]).convocationPlace??day.games[0].location??"",
    roster:roster.map(player=>{
      const rule=eligibility.flatMap(item=>item?.rows.filter(row=>row.id===player.id)??[]);
      const loan=loanBlocks.find(block=>block.playerId===player.id);
      const reasons=[...(player.available===false?["Non disponibile"]:[]),...(loan?["Richiesta approvata per "+loan.team]:[]),
        ...(unavailable.some(row=>row.playerId===player.id)?["Genitore: non disponibile"]:[]),
        ...rule.filter(row=>row.state!=="eligible").flatMap(row=>row.reasons)];
      return {id:player.id,firstName:player.firstName,lastName:player.lastName,jerseyNumber:player.jerseyNumber,
        historicalOnly:historicalIds.includes(player.id),blocked:reasons.length>0,reason:[...new Set(reasons)].join(" · "),
        conflict:compactOtherCallupLabels(conflicts.filter(row=>row.playerId===player.id)).join(" · ")};
    }),
    games:day.games.map(game=>({id:game.id,date:matchKickoff(game),opponent:game.opponent,location:game.location,homeAway:game.homeAway,
      locked:tournamentGameLocked(game),plan:tournamentGamePlan(game),draft:readTournamentGameDraft(game,capacity),
      calledIds:uniqueCoachCallups(calls.filter(row=>row.matchId===game.id)).map(row=>row.playerId)}))});
});

router.put("/matches/:id/tournament-day",requireAuth,async(req,res)=>{
  const {clubId,userId,role}=req.session;
  const id=parseRouteIdParam(req.params.id);
  if(!clubId||!userId||!id){res.sendStatus(400);return;}
  const [anchor]=await db.select().from(matchesTable).where(and(eq(matchesTable.id,id),eq(matchesTable.clubId,clubId)));
  if(!anchor||!await userCanManageAssignedTeamMatch(userId,clubId,role??"",anchor.teamId)){res.sendStatus(403);return;}
  const day=await resolveTournamentDay(anchor);
  if(!day){res.status(404).json({error:"Giornata di torneo non disponibile."});return;}
  const [team]=await db.select().from(teamsTable).where(and(eq(teamsTable.id,day.teamId),eq(teamsTable.clubId,clubId)));
  const capacity=defaultRotationCapacity(team?.name,team?.category,team?.clubSection);
  const ids=uniqueNumericIds(req.body?.playerIds);
  const games:unknown[]=Array.isArray(req.body?.games)?req.body.games:[];
  const at=typeof req.body?.meetingAt==="string"?req.body.meetingAt:"";
  const place=typeof req.body?.meetingPlace==="string"?req.body.meetingPlace.trim():"";
  const publish=req.body?.publish===true;
  if(!Array.isArray(req.body?.playerIds)||ids.length!==req.body.playerIds.length||!Number.isFinite(Date.parse(at))||!place||place.length>500||
      (publish&&!ids.length)||Date.parse(at)>matchKickoff(day.games[0])!.getTime()){
    res.status(400).json({error:"Controlla convocati, luogo e orario del ritrovo (prima della prima gara)."});return;
  }
  const editableGames=day.games.filter(game=>!tournamentGameLocked(game));
  if(!editableGames.length){res.status(409).json({error:"Tutti gli schieramenti della giornata sono chiusi."});return;}
  if(games.length!==editableGames.length||!games.every(game=>validTournamentGameDraft(game,ids,capacity))||
      new Set(games.map(game=>(game as TournamentGameDraft).matchId)).size!==games.length||
      !editableGames.every(game=>games.some(value=>(value as TournamentGameDraft).matchId===game.id))){
    res.status(400).json({error:"Controlla durata, frazioni e schieramenti di tutte le gare modificabili."});return;
  }
  const roster=await dayRoster(day);
  if(ids.some(playerId=>!roster.some(player=>player.id===playerId&&player.available!==false))){
    res.status(409).json({error:"Uno o più convocati non sono disponibili nella rosa."});return;
  }
  for(const game of editableGames){
    const failure=await trainingOnlyCallupFailure(game,ids)??callupRuleFailure(await activeMatchEligibility(game),ids);
    if(failure){res.status(409).json({error:failure});return;}
    if(await parentUnavailableForMatch(game.id,ids)){res.status(409).json({error:"Un genitore ha indicato indisponibilità per questa giornata."});return;}
    if((await suspendedPlayerIdsForMatch(clubId,game,ids)).size){
      res.status(409).json({error:"Un convocato è squalificato."});return;
    }
  }
  const result=await db.transaction(async tx=>{
    if(publish){
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"callup-publication:"+clubId+":"+day.day}))`);
      if((await sameDayCallupConflicts(clubId,anchor,ids,true,tx)).length)return {error:"Un giocatore ha già una convocazione pubblicata per un’altra squadra nello stesso giorno."};
    }
    for(const gameId of day.games.map(game=>game.id).sort((a,b)=>a-b)) await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('match-callups'),${gameId})`);
    const current=await tx.select().from(matchesTable).where(and(eq(matchesTable.clubId,clubId),inArray(matchesTable.id,day.games.map(game=>game.id)))).for("update");
    current.sort((a,b)=>day.games.findIndex(game=>game.id===a.id)-day.games.findIndex(game=>game.id===b.id));
    const record=await tournamentDayRecord(day,tx);
    if(dayRevision(current,record)!==req.body?.revision)return {error:"La giornata è cambiata. Ricarica prima di salvare."};
    const callups=await tx.select().from(callUpsTable).where(inArray(callUpsTable.matchId,current.map(game=>game.id)));
    if(current.some(game=>tournamentGameLocked(game)&&games.some(value=>(value as TournamentGameDraft).matchId===game.id)))
      return {error:"Uno schieramento è stato chiuso. Ricarica per aggiornare le gare ancora modificabili."};
    const cleared=current.filter(game=>{
      const draft=(games as TournamentGameDraft[]).find(value=>value.matchId===game.id);
      return draft&&tournamentLineupCleared(readTournamentGameDraft(game,capacity),draft);
    });
    if(cleared.length&&req.body?.confirmClearLineups!==true)return {error:"Uno o più schieramenti salvati verrebbero svuotati. Riapri gli schieramenti e conferma esplicitamente la modifica."};
    for(const game of current){
      if(tournamentGameLocked(game))continue;
      const draft=(games as TournamentGameDraft[]).find(value=>value.matchId===game.id);
      if(!draft)continue;
      const meeting={at,place,key:day.key,day:day.day};
      const plan=buildTournamentGamePlan(game,draft,ids,capacity,meeting);
      const oldPlan=tournamentGamePlan(game);
      if(!isDeepStrictEqual(oldPlan,plan)){
        // Save both the previous state (including legacy plans) and the committed version.
        for(const version of [oldPlan,plan].filter(value=>value.periods?.length))await tx.execute(sql`
          INSERT INTO tournament_lineup_revisions(club_id,team_id,match_id,plan,changed_by)
          SELECT ${clubId},${day.teamId},${game.id},${JSON.stringify(version)}::jsonb,${userId}
          WHERE NOT EXISTS (SELECT 1 FROM tournament_lineup_revisions WHERE club_id=${clubId} AND match_id=${game.id} AND plan=${JSON.stringify(version)}::jsonb)`);
      }
      await tx.update(matchesTable).set({matchPlan:plan,notes:splitPublicNotesAndPlan(game.notes).publicNotes}).where(and(eq(matchesTable.id,game.id),eq(matchesTable.clubId,clubId)));
      const prior=callups.filter(row=>row.matchId===game.id);
      await tx.execute(sql`UPDATE call_ups SET status='availability' WHERE match_id=${game.id} AND parent_availability_status IS NOT NULL
        ${ids.length?sql`AND player_id NOT IN (${sql.join(ids.map(id=>sql`${id}`),sql`,`)})`:sql``}`);
      await tx.delete(callUpsTable).where(and(eq(callUpsTable.matchId,game.id),
        ids.length?notInArray(callUpsTable.playerId,ids):sql`true`,sql`lower(${callUpsTable.status}) NOT IN ('unavailable','availability')`));
      for(const row of prior.filter(row=>ids.includes(row.playerId)&&["available","unavailable","availability","not_called","absent","declined"].includes(String(row.status).toLowerCase())))
        await tx.update(callUpsTable).set({status:"called"}).where(eq(callUpsTable.id,row.id));
      const missing=ids.filter(playerId=>!prior.some(row=>row.playerId===playerId));
      if(missing.length)await tx.insert(callUpsTable).values(missing.map(playerId=>({matchId:game.id,playerId,status:"called"})));
    }
    const snapshot:DayRecord["snapshot"]={...(record?.snapshot??{})};
    const deliveries:{parentUserId:number;playerId:number;title:string;message:string}[]=[];
    if(publish){
      const allIds=[...new Set([...Object.keys(snapshot).map(Number),...ids])];
      for(const playerId of allIds){
        const player=roster.find(item=>item.id===playerId);
        const name=player?player.firstName+" "+player.lastName:"Giocatore";
        const title=ids.includes(playerId)?"Convocazione giornata torneo":"Aggiornamento convocazione torneo";
        const description=`${team?.name??"Squadra"} · ${anchor.competition??"Torneo"} · ${day.day.split("-").reverse().join("/")}`;
        const remaining=current.filter(game=>!tournamentGameLocked(game));
        const partial=remaining.length!==current.length;
        const message=ids.includes(playerId)?`${name}: ${description}. Ritrovo ${new Date(at).toLocaleString("it-IT",{timeZone:"Europe/Rome"})} presso ${place}. ${partial?"Gare rimanenti":"Gare"}: ${remaining.map(game=>game.opponent).join(", ")}.`:`${name}: non convocato${partial?" per le gare rimanenti":""}. ${description}.`;
        const decision={type:ids.includes(playerId)?"match_callup":"match_callup_status",title,message};
        if(isDeepStrictEqual(snapshot[playerId],decision))continue;
        snapshot[playerId]=decision;
        const parents=await notifyChild(tx,{clubId,playerId,...decision});
        deliveries.push(...parents.map(parentUserId=>({parentUserId,playerId,title,message})));
      }
    }
    await tx.execute(sql`INSERT INTO tournament_day_callups (club_id,team_id,tournament_key,day,player_ids,meeting_at,meeting_place,snapshot,published_at)
      VALUES (${clubId},${day.teamId},${day.key},${day.day}::date,${JSON.stringify(ids)}::jsonb,${at}::timestamptz,${place},${JSON.stringify(snapshot)}::jsonb,${publish?sql`now()`:sql`NULL`})
      ON CONFLICT(club_id,team_id,tournament_key,day) DO UPDATE SET player_ids=EXCLUDED.player_ids,meeting_at=EXCLUDED.meeting_at,meeting_place=EXCLUDED.meeting_place,
      snapshot=EXCLUDED.snapshot,published_at=coalesce(EXCLUDED.published_at,tournament_day_callups.published_at),updated_at=now()`);
    return {deliveries};
  });
  if("error" in result){res.status(409).json(result);return;}
  const delivered=new Set<number>();
  await Promise.allSettled(result.deliveries.filter(item=>{if(delivered.has(item.playerId))return false;delivered.add(item.playerId);return true;}).map(item=>sendParentNotificationEmail({...item,clubId})));
  res.json({ok:true,notifications:result.deliveries.length});
});

router.post("/matches/:id/callups/publish", requireAuth, async (req, res): Promise<void> => {
  const matchId = parseRouteIdParam(req.params.id);
  if (isNaN(matchId)) { res.status(400).json({ error: "Invalid id" }); return; }
  const [match] = await db.select().from(matchesTable).where(and(eq(matchesTable.id, matchId), eq(matchesTable.clubId, req.session.clubId!)));
  if (!match) { res.status(404).json({ error: "Match not found" }); return; }
  const canManage = await userCanManageAssignedTeamMatch(req.session.userId!, req.session.clubId!, req.session.role ?? "", match.teamId ?? null);
  if (!canManage) { res.status(403).json({ error: "Non autorizzato a pubblicare convocazioni" }); return; }
  if ((/^torneo\b/i.test(match.competition ?? "") || match.notes?.includes("[FTB_SHARED_TOURNAMENT:") || tournamentGamePlan(match).tournamentDay) && await resolveTournamentDay(match)) { res.status(409).json({error:"Usa la convocazione unica della giornata del torneo."});return; }

  const convocationAtRaw = typeof req.body?.convocationAt === "string" ? req.body.convocationAt : "";
  const convocationPlace = typeof req.body?.convocationPlace === "string" ? req.body.convocationPlace.trim() : "";
  if (!convocationAtRaw || !convocationPlace) {
    res.status(400).json({ error: "Orario e luogo convocazione obbligatori" }); return;
  }
  const convocationDate = new Date(convocationAtRaw);
  if (Number.isNaN(convocationDate.getTime())) {
    res.status(400).json({ error: "Orario convocazione non valido" }); return;
  }

  const [team] = match.teamId ? await db.select({ name: teamsTable.name }).from(teamsTable).where(and(eq(teamsTable.id, match.teamId), eq(teamsTable.clubId, req.session.clubId!))) : [null];
  const callups = uniqueCoachCallups(await db.select().from(callUpsTable).where(eq(callUpsTable.matchId, matchId)));
  const playerIds = callups.map(row => row.playerId);
  if (!playerIds.length) {
    res.status(400).json({ error: "Nessun convocato selezionato" }); return;
  }
  const scopeFailure = await trainingOnlyCallupFailure(match, playerIds);
  if (scopeFailure) { res.status(409).json({ error: scopeFailure }); return; }
  const eligibility = await activeMatchEligibility(match);
  const failure = callupRuleFailure(eligibility, playerIds);
  if (failure) { res.status(409).json({ error: failure }); return; }
  await ensureTournamentDayStorage();
  const clubId = req.session.clubId!;
  const title = `Convocazione partita ${team?.name ?? ""}`.trim();
  const opponent = `Partita vs ${match.opponent}${team?.name ? ` (${team.name})` : ""}.`;
  const result = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"callup-publication:"+clubId+":"+trainingLocalDate(matchKickoff(match)??match.date)}))`);
    if((await sameDayCallupConflicts(clubId,match,playerIds,true,tx)).length)return null;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('match-callups'), ${matchId})`);
    const current = uniqueCoachCallups(await tx.select().from(callUpsTable).where(eq(callUpsTable.matchId, matchId)));
    if (current.length !== playerIds.length || current.some(row => !playerIds.includes(row.playerId))) return null;
    const past = sqlRows<{ snapshot: Record<string, { type: string; title: string; message: string }> }>(await tx.execute(sql`
      SELECT snapshot FROM match_callup_publications WHERE match_id = ${matchId}`))[0]?.snapshot ?? {};
    const blocked = eligibility?.rows.filter(row => row.state === "blocked") ?? [];
    const ids = [...new Set([...Object.keys(past).map(Number), ...playerIds, ...blocked.map(row => row.id)])];
    const players = await tx.select({ id: playersTable.id, firstName: playersTable.firstName, lastName: playersTable.lastName, status: playersTable.status,isTest:playersTable.isTest })
      .from(playersTable).where(and(eq(playersTable.clubId, clubId), inArray(playersTable.id, ids)));
    if (players.some(player => playerIds.includes(player.id) && (isArchivedPlayer(player)||player.isTest))) return null;
    const snapshot: typeof past = {};
    const deliveries: { parentUserId: number; playerId: number; title: string; message: string }[] = [];
    for (const player of players) {
      const playerId = player.id;
      const name = player.firstName + " " + player.lastName;
      const ineligible = blocked.find(row => row.id === playerId);
      const selected = playerIds.includes(playerId);
      const decision = selected
        ? { type: "match_callup", title, message: `Convocazione ${name}: ${convocationDate.toLocaleString("it-IT", { timeZone: "Europe/Rome" })} presso ${convocationPlace}. ${opponent}` }
        : ineligible ? { type: "match_callup_status", title: "Esito convocazione", message: `${name}: non convocabile. ${opponent} Motivo: ${ineligible.reasons[0]}.` }
        : past[playerId] ? { type: "match_callup_status", title: "Aggiornamento convocazione", message: `${name}: non convocato. ${opponent}` }
        : null;
      if (!decision) continue;
      snapshot[playerId] = decision;
      if (isDeepStrictEqual(past[playerId], decision)) continue;
      const parents = await notifyChild(tx, { clubId, playerId, ...decision });
      deliveries.push(...parents.map(parentUserId => ({ parentUserId, playerId, title: decision.title, message: decision.message })));
    }
    await tx.execute(sql`INSERT INTO match_callup_publications (match_id, snapshot)
      VALUES (${matchId}, ${JSON.stringify(snapshot)}::jsonb)
      ON CONFLICT (match_id) DO UPDATE SET snapshot = EXCLUDED.snapshot`);
    return { deliveries, names: new Map(players.map(player => [player.id, player.firstName + " " + player.lastName])) };
  });
  if (!result) { res.status(409).json({ error: "La lista dei convocati è cambiata o contiene un giocatore già convocato per un’altra squadra nello stesso giorno. Verifica e ripubblica." }); return; }
  const deliveredPlayers = new Set<number>();
  await Promise.allSettled(result.deliveries.filter(item => {
    if (deliveredPlayers.has(item.playerId)) return false;
    deliveredPlayers.add(item.playerId);
    return true;
  }).map(item => sendParentNotificationEmail({ ...item, clubId })));
  const playerNameMap = result.names;
  const notifications = result.deliveries.length;

  const clipboardText = [
    `CONVOCAZIONE PARTITA - ${team?.name ?? "Squadra"}`,
    `Avversario: ${match.opponent}`,
    `Data partita: ${new Date(match.date).toLocaleString("it-IT")}`,
    `Convocazione: ${convocationDate.toLocaleString("it-IT")}`,
    `Luogo convocazione: ${convocationPlace}`,
    "",
    "Convocati:",
    ...playerIds.map((id, i) => `${i + 1}. ${playerNameMap.get(id) ?? `Giocatore #${id}`}`),
  ].join("\n");

  res.json({ notifications, clipboardText, parentsImpacted: new Set(result.deliveries.map(item => item.parentUserId)).size });
});

export default router;

function secretaryMatchDocuments(req: import("express").Request, res: import("express").Response) {
  const clubId = req.session.clubId;
  if (!clubId || !["secretary", "admin", "presidente", "sporting_director"].includes(normalizeSessionRole(req.session.role))) {
    res.status(403).json({ error: "Accesso riservato alla Segreteria." });
    return null;
  }
  return clubId;
}

async function sendMatchTemplatePdf(res: import("express").Response, clubId: number, templateId: number) {
  const [file] = sqlRows<{ pdf: string }>(await db.execute(sql`
    SELECT encode(pdf, 'base64') AS pdf FROM match_referto_templates WHERE id = ${templateId} AND club_id = ${clubId}
  `));
  if (!file) { res.status(404).json({ error: "Modello non trovato." }); return; }
  res.set({ "Cache-Control": "private, no-store", "Content-Type": "application/pdf", "Content-Disposition": "attachment" });
  res.end(Buffer.from(file.pdf, "base64"));
}

router.get("/secretary/match-documents", requireAuth, async (req, res) => {
  const clubId = secretaryMatchDocuments(req, res);
  if (!clubId) return;
  await ensurePiccoliAmiciStorage();
  const [teams, templates, reports, lineups, seasons] = await Promise.all([
    db.select({ id: teamsTable.id, name: teamsTable.name, category: teamsTable.category }).from(teamsTable)
      .where(and(eq(teamsTable.clubId, clubId), eq(teamsTable.clubSection, "scuola_calcio"))).orderBy(asc(teamsTable.name)),
    db.execute(sql`SELECT t.id, t.name, t.season, t.region, t.delegation,
        coalesce((SELECT jsonb_agg(a.team_id) FROM match_referto_template_teams a WHERE a.template_id = t.id), '[]'::jsonb) AS "teamIds"
      FROM match_referto_templates t WHERE t.club_id = ${clubId} ORDER BY id DESC`),
    db.execute(sql`SELECT m.id, m.opponent, m.date, team.name AS "teamName", r.model, r.fields, r.version,
        CASE WHEN t.id IS NOT NULL THEN jsonb_build_object('id', t.id, 'name', t.name, 'marks', t.marks, 'pageCount', t.page_count) END AS template,
        coalesce((SELECT jsonb_agg(s.signature || jsonb_build_object('signedAt', s.signed_at) ORDER BY s.slot)
          FROM piccoli_amici_match_signatures s WHERE s.match_id = m.id AND s.version = r.version), '[]'::jsonb) AS signatures
      FROM piccoli_amici_match_reports r JOIN matches m ON m.id = r.match_id
      LEFT JOIN teams team ON team.id = m.team_id LEFT JOIN match_referto_templates t ON t.id = r.template_id
      WHERE m.club_id = ${clubId} ORDER BY m.date DESC, m.id DESC`),
    db.execute(sql`SELECT d.id, d.filename, d.created_at AS "createdAt", m.opponent, m.date, team.name AS "teamName"
      FROM match_lineup_documents d JOIN matches m ON m.id = d.match_id LEFT JOIN teams team ON team.id = m.team_id
      WHERE m.club_id = ${clubId} ORDER BY m.date DESC, d.id DESC`),
    db.execute(sql`SELECT DISTINCT name FROM seasons WHERE club_id = ${clubId} ORDER BY name DESC`),
  ]);
  res.setHeader("Cache-Control", "private, no-store");
  res.json({ teams: teams.filter(team => matchRefertoModel(team.name, team.category)),
    templates: sqlRows(templates), reports: sqlRows(reports), lineups: sqlRows(lineups), seasons: sqlRows(seasons) });
});

router.get("/secretary/match-documents/templates/:id/pdf", requireAuth, async (req, res) => {
  const clubId = secretaryMatchDocuments(req, res);
  if (!clubId) return;
  const id = parseRouteIdParam(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) { res.status(400).json({ error: "Modello non valido." }); return; }
  await ensureMatchDocumentsStorage();
  await sendMatchTemplatePdf(res, clubId, id);
});

router.get("/secretary/match-documents/lineups/:id/pdf", requireAuth, async (req, res) => {
  const clubId = secretaryMatchDocuments(req, res);
  if (!clubId) return;
  const id = parseRouteIdParam(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) { res.status(400).json({ error: "Distinta non valida." }); return; }
  await ensureMatchDocumentsStorage();
  const [file] = sqlRows<{ pdf: string; filename: string }>(await db.execute(sql`
    SELECT encode(d.pdf, 'base64') AS pdf, d.filename FROM match_lineup_documents d
    JOIN matches m ON m.id = d.match_id WHERE d.id = ${id} AND m.club_id = ${clubId}
  `));
  if (!file) { res.status(404).json({ error: "Distinta non trovata." }); return; }
  res.set({ "Cache-Control": "private, no-store", "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="${file.filename}"` });
  res.end(Buffer.from(file.pdf, "base64"));
});

router.post("/secretary/match-documents/templates", requireAuth, async (req, res) => {
  const clubId = secretaryMatchDocuments(req, res);
  if (!clubId) return;
  const { season, region, pageCount, pdf, teamIds } = req.body ?? {};
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const delegation = typeof req.body?.delegation === "string" ? req.body.delegation.trim() : "";
  const rawMarks: unknown = req.body?.marks;
  if (!name || name.length > 150 || typeof season !== "string" || !/^\d{4}\/\d{4}$/.test(season) ||
    typeof region !== "string" || !Object.hasOwn(refertoProvinces, region) || !delegation || delegation.length > 100 ||
    !Number.isInteger(pageCount) || pageCount < 1 || pageCount > 20 ||
    typeof pdf !== "string" || pdf.length > 7_000_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(pdf) ||
    !Array.isArray(teamIds) || !teamIds.length || teamIds.length > 100 || !teamIds.every(id => Number.isSafeInteger(id) && id > 0) ||
    !Array.isArray(rawMarks) || !rawMarks.length || rawMarks.length > 280 ||
    Buffer.from(pdf.slice(0, 12), "base64").subarray(0, 5).toString() !== "%PDF-") {
    res.status(400).json({ error: "Controlla il PDF, la stagione, le annate e la mappatura." }); return;
  }
  const marks = refertoTemplateMarkSchema.array().safeParse(rawMarks);
  if (!marks.success || marks.data.some(mark => mark.page >= pageCount ||
    (!refertoTemplateFields.includes(mark.field) && !/^dirigente_[1-9]$/.test(mark.field))) ||
    !marks.data.some(mark => /^dirigente_[1-9]$/.test(mark.field)) || !marks.data.some(mark => !/^dirigente_/.test(mark.field))) {
    res.status(400).json({ error: "Mappa almeno un campo e un riquadro di firma del modello." }); return;
  }
  const ids = [...new Set<number>(teamIds)];
  const teams = await db.select({ name: teamsTable.name, category: teamsTable.category }).from(teamsTable)
    .where(and(eq(teamsTable.clubId, clubId), eq(teamsTable.clubSection, "scuola_calcio"), inArray(teamsTable.id, ids)));
  if (teams.length !== ids.length || teams.some(team => !matchRefertoModel(team.name, team.category))) {
    res.status(400).json({ error: "Una delle annate non è disponibile per questo club." }); return;
  }
  await ensureMatchDocumentsStorage();
  const [saved] = sqlRows<{ id: number }>(await db.execute(sql`
    WITH template AS (
      INSERT INTO match_referto_templates (club_id, name, season, region, delegation, page_count, marks, pdf)
      VALUES (${clubId}, ${name}, ${season}, ${region}, ${delegation}, ${pageCount}, ${JSON.stringify(marks.data)}::jsonb, decode(${pdf}, 'base64'))
      RETURNING id
    ), assignments AS (
      INSERT INTO match_referto_template_teams (team_id, season, template_id)
      SELECT unnest(ARRAY[${sql.join(ids.map(id => sql`${id}::integer`), sql`, `)}]), ${season}, id FROM template
      ON CONFLICT (team_id, season) DO UPDATE SET template_id = excluded.template_id
    ) SELECT id FROM template
  `));
  res.status(201).json(saved);
});

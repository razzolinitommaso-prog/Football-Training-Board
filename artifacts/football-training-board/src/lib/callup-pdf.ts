import { withApi } from "@/lib/api-base";
import { getAuthToken, authHeadersFor } from "@/lib/auth-token";
import { prepareExportDownload, releaseExport, type DownloadArtifact } from "@/lib/export-download";

const APP_TIME_ZONE = "Europe/Rome";

export type CallupPdfMatch = {
  clubName: string;
  teamName?: string | null;
  opponent?: string | null;
  homeAway?: string | null;
  date?: string | null;
  competition?: string | null;
  location?: string | null;
  notes?: string | null;
  preMatchNotes?: string | null;
  convocationAt?: string | null;
  convocationPlace?: string | null;
};

export type CallupPdfPlayer = {
  firstName?: string | null;
  lastName?: string | null;
  playerName?: string | null;
  jerseyNumber?: number | null;
  position?: string | null;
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

function formatDateTime(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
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

function playerLabel(player: CallupPdfPlayer): string {
  const name = player.playerName?.trim() || `${player.lastName ?? ""} ${player.firstName ?? ""}`.trim();
  const number = player.jerseyNumber ? `${player.jerseyNumber}. ` : "";
  return `${number}${name || "Giocatore"}`;
}

function wrapText(text: string, maxChars: number): string[] {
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

type PdfLine = { text: string; size?: number; bold?: boolean; gap?: number; x?: number; y?: number };
type PdfPage = PdfLine[];

function buildContentStream(lines: PdfLine[]): string {
  let y = 790;
  const out = ["BT"];
  for (const line of lines) {
    if (line.y == null) y -= line.gap ?? 18;
    const drawY = line.y ?? y;
    const drawX = line.x ?? 50;
    out.push(`/${line.bold ? "F2" : "F1"} ${line.size ?? 11} Tf`);
    out.push(`1 0 0 1 ${drawX} ${drawY} Tm (${pdfEscape(line.text)}) Tj`);
  }
  out.push("ET");
  return out.join("\n");
}

function addFlowLine(state: { pages: PdfPage[]; page: PdfPage; y: number }, line: PdfLine) {
  const gap = line.gap ?? 16;
  const nextY = state.y - gap;
  if (state.page.length > 0 && nextY < 58) {
    state.pages.push(state.page);
    state.page = [];
    state.y = 790;
  }
  state.y -= gap;
  state.page.push({ ...line, x: line.x ?? 50, y: state.y });
}

function buildCallupPages(match: CallupPdfMatch, players: CallupPdfPlayer[]): PdfPage[] {
  const state = { pages: [] as PdfPage[], page: [] as PdfPage, y: 790 };
  const homeLabel = match.homeAway === "away" ? match.opponent || "Avversario" : match.clubName;
  const awayLabel = match.homeAway === "away" ? match.clubName : match.opponent || "Avversario";

  addFlowLine(state, { text: "CONVOCAZIONE", size: 20, bold: true, gap: 0 });
  addFlowLine(state, { text: match.clubName, size: 14, bold: true, gap: 24 });
  addFlowLine(state, { text: `Squadra: ${match.teamName || "-"}`, bold: true, gap: 28 });
  addFlowLine(state, { text: `Partita: ${homeLabel} vs ${awayLabel}` });
  addFlowLine(state, { text: `Competizione: ${match.competition || "-"}` });
  addFlowLine(state, { text: `Data e ora gara: ${formatDateTime(match.date) || "-"}` });
  addFlowLine(state, { text: `Luogo gara: ${match.location || "-"}` });
  addFlowLine(state, { text: `Orario convocazione: ${formatDateTime(match.convocationAt) || "-"}` });
  addFlowLine(state, { text: `Luogo convocazione: ${match.convocationPlace || "-"}` });

  const notes = [match.preMatchNotes, match.notes].map((v) => v?.trim()).filter(Boolean).join(" - ");
  if (notes) {
    addFlowLine(state, { text: "Note", bold: true, gap: 26 });
    wrapText(notes, 86).slice(0, 5).forEach((text) => addFlowLine(state, { text, size: 10, gap: 14 }));
  }

  addFlowLine(state, { text: `Convocati (${players.length})`, size: 13, bold: true, gap: 30 });
  if (players.length === 0) {
    addFlowLine(state, { text: "Nessun convocato", size: 10, gap: 18 });
  } else {
    players.forEach((player, index) => {
      wrapText(`${index + 1}. ${playerLabel(player)}`, 88).forEach((text, lineIndex) => {
        addFlowLine(state, { text, size: 10, gap: lineIndex === 0 ? 18 : 12 });
      });
    });
  }

  state.page.push({ text: "Documento generato da Football Training Board", size: 9, x: 50, y: 34 });
  state.pages.push(state.page);
  return state.pages;
}

function isLikelyMobileBrowser() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
}

function shouldTryAutomaticOpen() {
  if (typeof window === "undefined") return false;
  return !isLikelyMobileBrowser();
}

function blobToPdfUrl(blob: Blob): Promise<string> {
  if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
    return Promise.resolve(URL.createObjectURL(blob));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("Impossibile preparare il PDF"));
    reader.readAsDataURL(blob);
  });
}

export function buildCallupPdfBlob(input: {
  match: CallupPdfMatch;
  players: CallupPdfPlayer[];
}): Blob {
  const { match } = input;
  const players = [...input.players].sort((a, b) => playerLabel(a).localeCompare(playerLabel(b), "it"));
  return buildPdfPagesBlob(buildCallupPages(match, players));
}

type PdfPitchMap = { width: number; height: number; pitches: readonly { x: number; y: number; width: number; height: number; name: string; rotated: boolean }[] };
type PdfTextSection = { heading: string; lines: string[] };
type PdfTournamentContent = {
  schedule: { date: string; time: string; field: string; home: string; away: string; stage?: string }[];
  roster: PdfTextSection[];
  information: PdfTextSection[];
  logo?: string;
  clubName?: string;
};

export async function tournamentPdfLogo(url?: string | null) {
  if (!url) return undefined;
  const logo = new Image();
  logo.crossOrigin = "anonymous";
  logo.src = url;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([logo.decode(), new Promise<never>((_, reject) => { timeout = setTimeout(reject, 3000); })]);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 144;
    const context = canvas.getContext("2d");
    if (!context || !logo.naturalWidth || !logo.naturalHeight) return undefined;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, 144, 144);
    const scale = 132 / Math.max(logo.naturalWidth, logo.naturalHeight);
    const w = logo.naturalWidth * scale, h = logo.naturalHeight * scale;
    context.drawImage(logo, (144 - w) / 2, (144 - h) / 2, w, h);
    return Array.from(atob(canvas.toDataURL("image/jpeg", 0.9).split(",")[1]), byte => byte.charCodeAt(0).toString(16).padStart(2, "0")).join("");
  } catch { return undefined; }
  finally { clearTimeout(timeout); }
}

function wrapTournamentText(text: string, limit: number) {
  const words = text.trim().split(/\s+/).flatMap(word => word.match(new RegExp(`.{1,${limit}}`, "gu")) ?? []);
  const lines: string[] = [];
  for (const word of words) {
    const last = lines.at(-1);
    if (last && last.length + 1 + word.length <= limit) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

export function buildTextPdfBlob(sections: PdfTextSection[], pitchMap?: PdfPitchMap, tournament?: PdfTournamentContent): Blob {
  const state = { pages: [] as PdfPage[], page: [] as PdfPage, y: 790 };
  const graphics = new Map<number, string>();
  const draw = (command: string) => {
    const index = state.pages.length;
    graphics.set(index, `${graphics.get(index) ?? ""}\n${command}`);
  };
  function appendSections(items: PdfTextSection[]) {
    const wrap = tournament ? wrapTournamentText : wrapText;
    for (const section of items) {
      for (const text of wrap(section.heading, tournament ? 55 : 70)) {
        addFlowLine(state, { text, size: 13, bold: true, gap: 22 });
        if (tournament) draw(`q 0.88 0.94 0.91 rg 43 ${state.y - 5} 509 18 re f Q`);
      }
      for (const line of section.lines) {
        for (const text of wrap(line.replaceAll("€", "EUR"), 86)) addFlowLine(state, { text, size: 10, gap: 14 });
      }
    }
  }
  if (tournament) {
    draw(`q 0.04 0.27 0.21 rg 43 775 509 43 re f 1 1 1 rg BT /F2 12 Tf 1 0 0 1 55 793 Tm (${pdfEscape((tournament.clubName || "Football Training Board").slice(0, 60))}) Tj ET Q`);
    if (tournament.logo) draw("q 39 0 0 39 510 777 cm /ClubLogo Do Q");
    state.y = 764;
  }
  appendSections(sections);
  if (tournament) {
    const columns = [50, 105, 220, 383];
    const columnLimits = [6, 12, 17, 18];
    const tableHeader = () => {
      addFlowLine(state, { text: "Ora", x: columns[0], size: 10, bold: true, gap: 18 });
      draw(`q 0.91 0.94 0.92 rg 43 ${state.y - 4} 509 15 re f Q`);
      ["Campo", "Squadra 1", "Squadra 2"].forEach((text, index) => state.page.push({ text, x: columns[index + 1], y: state.y, size: 10, bold: true }));
    };
    let activeDate = "";
    appendSections([{ heading: "Programma gare", lines: tournament.schedule.length ? [] : ["Gare da programmare"] }]);
    for (const row of tournament.schedule) {
      const cells = [row.time, row.field, row.home, row.away].map((cell, index) => wrapTournamentText(cell, columnLimits[index]));
      const stage = row.stage ? wrapTournamentText(row.stage, 53) : [];
      const cellHeight = Math.max(...cells.map(cell => cell.length)) * 11;
      const height = cellHeight + stage.length * 11 + 6;
      if (state.y - height - (row.date !== activeDate ? 38 : 0) < 58) {
        state.pages.push(state.page);
        state.page = [];
        state.y = 790;
        activeDate = "";
      }
      if (row.date !== activeDate) {
        activeDate = row.date;
        addFlowLine(state, { text: row.date, size: 11, bold: true, gap: 20 });
        tableHeader();
      }
      cells.forEach((cell, index) => cell.forEach((text, line) => state.page.push({ text, x: columns[index], y: state.y - 15 - line * 11, size: 9 })));
      stage.forEach((text, line) => state.page.push({ text, x: columns[1], y: state.y - cellHeight - 15 - line * 11, size: 8 }));
      state.y -= height;
      draw(`q 0.82 0.87 0.84 RG 0.4 w 43 ${state.y - 2} m 552 ${state.y - 2} l S Q`);
    }
    appendSections(tournament.roster);
  }
  if (state.page.length) state.pages.push(state.page);
  if (!state.pages.length) state.pages.push([]);
  if (pitchMap?.pitches.length) {
    const scale = Math.min(479 / pitchMap.width, 620 / pitchMap.height);
    const { width, height } = pitchMap;
    const rect = (x: number, y: number, w: number, h: number) => [58 + x * scale, 726 - (y + h) * scale, w * scale, h * scale].map(n => n.toFixed(2)).join(" ");
    const circle = (x: number, y: number, radius: number) => {
      const c = radius * 0.5522848;
      return `${x + radius} ${y} m ${x + radius} ${y + c} ${x + c} ${y + radius} ${x} ${y + radius} c ${x - c} ${y + radius} ${x - radius} ${y + c} ${x - radius} ${y} c ${x - radius} ${y - c} ${x - c} ${y - radius} ${x} ${y - radius} c ${x + c} ${y - radius} ${x + radius} ${y - c} ${x + radius} ${y} c S`;
    };
    const gutter = 8 / scale;
    const commands = [
      `q 0.11 0.17 0.19 rg ${rect(-gutter, -gutter, width + gutter * 2, height + gutter * 2)} re f`,
      `0.19 0.43 0.30 rg ${rect(0, 0, width, height)} re f`,
      "0.23 0.50 0.35 rg",
    ];
    for (let stripe = 0; stripe < 12; stripe += 2) commands.push(`${rect(width * stripe / 12, 0, width / 12, height)} re f`);
    const middle = 58 + width / 2 * scale;
    commands.push("0.60 0.76 0.65 RG 0.65 w",
      `${rect(width * 0.03, height * 0.03, width * 0.94, height * 0.94)} re S`,
      `${middle} ${726 - height * .03 * scale} m ${middle} ${726 - height * .97 * scale} l S`,
      circle(middle, 726 - height / 2 * scale, Math.min(width, height) * 0.1 * scale),
      `${rect(width * 0.03, height * 0.24, width * 0.14, height * 0.52)} re S`,
      `${rect(width * 0.83, height * 0.24, width * 0.14, height * 0.52)} re S`,
      "0.08 0.52 0.31 rg 1 1 1 RG 0.8 w");
    const mapPage: PdfPage = [{ text: "Lavagna campi", bold: true, size: 14, x: 50, y: 780 }, { text: `${pitchMap.width} x ${pitchMap.height} m  |  ${pitchMap.pitches.length} ${pitchMap.pitches.length === 1 ? "campo" : "campi"}`, x: 50, y: 754 }];
    for (const pitch of pitchMap.pitches) {
      commands.push(`${rect(pitch.x, pitch.y, pitch.width, pitch.height)} re B`);
      commands.push("q 0.22 0.59 0.40 rg");
      for (let stripe = 0; stripe < 8; stripe += 2) commands.push(pitch.rotated
        ? `${rect(pitch.x, pitch.y + pitch.height * stripe / 8, pitch.width, pitch.height / 8)} re f`
        : `${rect(pitch.x + pitch.width * stripe / 8, pitch.y, pitch.width / 8, pitch.height)} re f`);
      commands.push("Q", `${rect(pitch.x, pitch.y, pitch.width, pitch.height)} re S`);
      const x = 58 + (pitch.x + pitch.width / 2) * scale;
      const y = 726 - (pitch.y + pitch.height / 2) * scale;
      const half = scale * (pitch.rotated ? pitch.width : pitch.height) / 2;
      commands.push(pitch.rotated ? `${x - half} ${y} m ${x + half} ${y} l S` : `${x} ${y - half} m ${x} ${y + half} l S`);
      const radius = Math.min(pitch.width, pitch.height) * scale * 0.14;
      commands.push(circle(x, y, radius));
      for (const far of [false, true]) commands.push(pitch.rotated
        ? `${rect(pitch.x + pitch.width / 4, pitch.y + (far ? pitch.height * 0.84 : 0), pitch.width / 2, pitch.height * 0.16)} re S`
        : `${rect(pitch.x + (far ? pitch.width * 0.84 : 0), pitch.y + pitch.height / 4, pitch.width * 0.16, pitch.height / 2)} re S`);
      for (const far of [false, true]) commands.push(pitch.rotated
        ? `q 0.05 0.30 0.20 rg ${rect(pitch.x + pitch.width * 0.4, pitch.y + (far ? pitch.height * 0.95 : 0), pitch.width * 0.2, pitch.height * 0.05)} re B Q`
        : `q 0.05 0.30 0.20 rg ${rect(pitch.x + (far ? pitch.width * 0.95 : 0), pitch.y + pitch.height * 0.4, pitch.width * 0.05, pitch.height * 0.2)} re B Q`);
      const number = pdfEscape(pitch.name.replace("Campo ", ""));
      const badgeWidth = Math.min(20, pitch.width * scale * 0.8);
      const badgeHeight = Math.min(14, pitch.height * scale * 0.8);
      const fontSize = Math.min(9, badgeHeight * 0.7, badgeWidth / number.length);
      commands.push(`q 0.04 0.27 0.21 rg ${x - badgeWidth / 2} ${y - badgeHeight / 2} ${badgeWidth} ${badgeHeight} re f 1 1 1 rg BT /F2 ${fontSize} Tf 1 0 0 1 ${x - number.length * fontSize * 0.28} ${y - fontSize * 0.33} Tm (${number}) Tj ET Q`);
    }
    graphics.set(state.pages.length, `${commands.join("\n")}\nQ`);
    state.pages.push(mapPage);
  }
  if (tournament?.information.length) {
    state.page = [];
    state.y = 790;
    appendSections([{ heading: "Regolamento e informazioni pratiche", lines: [] }, ...tournament.information]);
    if (state.page.length) state.pages.push(state.page);
  }
  state.pages.forEach((page, index) => page.push({ text: "Pagina " + (index + 1) + " / " + state.pages.length, size: 9, x: 50, y: 30 }));
  return buildPdfPagesBlob(state.pages, graphics, tournament?.logo);
}

function buildPdfPagesBlob(pages: PdfPage[], graphics = new Map<number, string>(), logo?: string): Blob {
  const pageObjectNumbers = pages.map((_, index) => 3 + index);
  const font1Object = 3 + pages.length;
  const font2Object = 4 + pages.length;
  const contentStartObject = 5 + pages.length;
  const pageObjects = pages.map((page, index) => {
    const contentObject = contentStartObject + index;
    const imageResource = logo && index === 0 ? `/XObject << /ClubLogo ${contentStartObject + pages.length} 0 R >>` : "";
    return `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font1Object} 0 R /F2 ${font2Object} 0 R >> ${imageResource} >> /Contents ${contentObject} 0 R >>`;
  });
  const contentObjects = pages.map((page, index) => {
    const drawing = graphics.get(index);
    const content = drawing ? `${drawing}\n${buildContentStream(page)}` : buildContentStream(page);
    return `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  });
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pageObjectNumbers.map((n) => `${n} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    ...pageObjects,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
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
  return new Blob([pdf], { type: "application/pdf" });
}

export async function downloadOrShareCallupPdf(input: {
  match: CallupPdfMatch;
  players: CallupPdfPlayer[];
  preferShare?: boolean;
}): Promise<{ filename: string; url?: string }> {
  const blob = buildCallupPdfBlob(input);
  const date = input.match.date ? new Date(input.match.date) : null;
  const datePart = date && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : "data";
  const filename = `${fileSafe(input.match.teamName || "squadra")}-${datePart}-convocazione.pdf`;
  const pdfUrl = await blobToPdfUrl(blob);

  if (input.preferShare && typeof File !== "undefined" && navigator.share) {
    try {
      const file = new File([blob], filename, { type: "application/pdf" });
      const shareApi = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
      if (shareApi.canShare && !shareApi.canShare({ files: [file] })) throw new Error("File sharing not supported");
      await navigator.share({
        title: "Convocazione",
        text: "Convocazione partita",
        files: [file],
      });
      return { filename, url: pdfUrl };
    } catch (error) {
      if ((error as DOMException | undefined)?.name === "AbortError") {
        return { filename, url: pdfUrl };
      }
    }
  }

  const link = document.createElement("a");
  link.href = pdfUrl;
  link.download = filename;
  link.target = "_blank";
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  if (shouldTryAutomaticOpen()) {
    try {
      window.open(pdfUrl, "_blank", "noopener");
    } catch {
      // The visible link returned to the UI remains available if automatic opening is blocked.
    }
  }
  return { filename, url: pdfUrl };
}

export function openGeneratedPdf(url: string) {
  if (typeof window === "undefined") return;
  const opened = window.open(url, "_blank", "noopener");
  if (!opened) {
    window.location.href = url;
  }
}

export function downloadGeneratedPdf(url: string, filename: string) {
  if (typeof document === "undefined") return;
  if (isLikelyMobileBrowser()) {
    window.location.href = url;
    return;
  }
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.target = "_blank";
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export function serverCallupPdfUrls(matchId: number, cacheKey = Date.now()) {
  const base = `/api/matches/${matchId}/callups/pdf`;
  const cacheParam = `v=${encodeURIComponent(String(cacheKey))}`;
  return {
    inlineUrl: withApi(`${base}?disposition=inline&${cacheParam}`),
    downloadUrl: withApi(`${base}?disposition=attachment&${cacheParam}`),
  };
}

/** Fetch through app authentication before publishing links usable by browser navigation. */
export async function prepareServerCallupPdf(matchId:number,filename:string):Promise<DownloadArtifact> {
  const token=getAuthToken(),url=serverCallupPdfUrls(matchId).downloadUrl;
  const response=await fetch(url,{credentials:"include",headers:authHeadersFor(url,{headers:{Accept:"application/pdf"}}) ?? {Accept:"application/pdf"}});
  if(!response.ok){
    const data=await response.json().catch(()=>null);
    if(response.status===401)throw Error("Sessione scaduta: accedi nuovamente e ripeti l’esportazione.");
    throw Error(data?.error ?? "Impossibile preparare la convocazione PDF.");
  }
  const blob=await response.blob();
  if(!blob.size || !response.headers.get("content-type")?.toLowerCase().includes("application/pdf") || await blob.slice(0,5).text()!=="%PDF-")
    throw Error("Il server non ha restituito una convocazione PDF valida. Riprova.");
  if(token!==getAuthToken())throw Error("Il profilo è cambiato durante la generazione. Ripeti l’esportazione.");
  const artifact=await prepareExportDownload(blob,filename);
  if(token!==getAuthToken()){releaseExport(artifact);throw Error("Il profilo è cambiato durante la generazione. Ripeti l’esportazione.");}
  return artifact;
}

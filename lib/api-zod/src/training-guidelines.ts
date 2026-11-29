import { z } from "zod/v4";
import { customTrainingPrinciple, trainingPrinciple } from "./training-principles";

// Timeless guidance uses the existing station library, separately from calendar slots.
export const GUIDELINE_MARKER = "[FTB_GUIDELINE_V1]";
export const guidelineSchema = z.object({
  section: z.enum(["scuola_calcio", "settore_giovanile", "prima_squadra"]),
  principle: z.string().min(1).max(500),
  objective: z.string().trim().min(1).max(8000),
  method: z.string().trim().max(8000).default(""),
  observe: z.string().trim().max(8000).default(""),
  sourceGuideId: z.number().int().positive().optional(),
}).superRefine((value, ctx) => {
  const principle = trainingPrinciple(customTrainingPrinciple(value.principle)?.parent ?? value.principle);
  if (!principle || principle.section !== value.section) ctx.addIssue({ code: "custom", message: "Scegli un principio del settore della linea guida", path: ["principle"] });
});
export type TrainingGuideline = z.infer<typeof guidelineSchema>;
export function readGuideline(notes?: string | null): TrainingGuideline | null {
  const line = notes?.split("\n").find(line => line.startsWith(GUIDELINE_MARKER));
  if (!line) return null;
  try { const result = guidelineSchema.safeParse(JSON.parse(line.slice(GUIDELINE_MARKER.length))); return result.success ? result.data : null; } catch { return null; }
}
export function writeGuideline(value: TrainingGuideline): string { return GUIDELINE_MARKER + JSON.stringify(guidelineSchema.parse(value)); }

export const DIRECTIVE_TYPES = [
  ["general", "Generale"], ["principle", "Lavoro su principio"], ["tactical", "Lavoro tattico"],
  ["technical", "Lavoro tecnico"], ["motor", "Lavoro motorio e coordinativo"],
  ["conditioning", "Preparazione atletica"], ["training", "Allenamento"],
  ["test", "Test / Valutazione"], ["organization", "Organizzazione e metodo"], ["other", "Altro"],
] as const;
export function directiveTypeLabel(value: string): string { return DIRECTIVE_TYPES.find(([id]) => id === value)?.[1] ?? value; }
export const directiveDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const date = new Date(value + "T12:00:00Z"); return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Data non valida");
export const directivePeriodSchema = z.object({ from: directiveDate, until: directiveDate, guideSessionId: z.number().int().positive().optional() }).refine(value => value.until >= value.from, "La fine del periodo non può precedere l’inizio");
// scheduledFor historically holds a single date; retain it intact on older directives.
export function readDirectivePeriod(raw?: string | null): { from: string; until: string } | null {
  if (!raw) return null;
  if (directiveDate.safeParse(raw).success) return { from: raw, until: raw };
  try { const result = directivePeriodSchema.safeParse(JSON.parse(raw)); return result.success ? result.data : null; } catch { return null; }
}
export function directivePeriodLabel(raw?: string | null): string {
  const period = readDirectivePeriod(raw); if (!period) return raw ? "Periodo storico" : "Periodo non indicato";
  const date = (value: string) => value.split("-").reverse().join("/");
  return period.from === period.until ? date(period.from) : `Dal ${date(period.from)} al ${date(period.until)}`;
}
export function directiveGuideId(raw?: string | null): number | undefined {
  try { const result=directivePeriodSchema.safeParse(JSON.parse(raw??"")); return result.success?result.data.guideSessionId:undefined; } catch { return undefined; }
}

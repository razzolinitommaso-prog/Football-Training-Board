import { z } from "zod/v4";
export { misplacedTournamentPitches, tournamentFieldSizes, tournamentPitchGrid, toMixedFields, addMixedField, canManageFieldLayouts } from "./tournament-field-layout";
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const d = new Date(v + "T12:00:00Z");
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  });
export const SharedTournamentPhaseSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string().trim().min(1).max(100),
    startDate: date,
    endDate: date,
  })
  .strict()
  .refine(
    (p) => p.endDate >= p.startDate,
    "La fine della fase precede l’inizio",
  );
export type SharedTournamentPhase = z.infer<typeof SharedTournamentPhaseSchema>;
export const tournamentAccessLabels = {
  changingRooms: "Accesso spogliatoi",
  stands: "Accesso tribune",
  restaurant: "Accesso ristorante",
  bar: "Accesso bar",
} as const;
const tournamentAccess = z.object({
  directions: z.string().trim().max(2000).optional(),
  address: z.string().trim().max(500).optional(),
}).strict();
export const TournamentInformationSchema = z.object({
  address: z.string().trim().max(500).optional(),
  rules: z.string().trim().max(10000).optional(),
  notes: z.string().trim().max(5000).optional(),
  changingRooms: tournamentAccess.optional(),
  stands: tournamentAccess.optional(),
  restaurant: tournamentAccess.optional(),
  bar: tournamentAccess.optional(),
}).strict();
export type TournamentInformation = z.infer<typeof TournamentInformationSchema>;
export const FieldFormatSchema = z.enum(["3", "4", "5", "7", "9", "11", "custom"]);
export const MixedFieldSchema = z.object({
  format: FieldFormatSchema, fieldLength: z.number().min(1).max(150), fieldWidth: z.number().min(1).max(150),
  x: z.number().min(0).max(300), y: z.number().min(0).max(300), rotated: z.boolean(),
}).strict();
export type MixedField = z.infer<typeof MixedFieldSchema>;
export const TournamentFieldLayoutSchema = z.object({
  length: z.number().min(1).max(300),
  width: z.number().min(1).max(300),
  format: FieldFormatSchema,
  fieldLength: z.number().min(1).max(150),
  fieldWidth: z.number().min(1).max(150),
  margin: z.number().min(0).max(30),
  gap: z.number().min(0).max(30),
  count: z.number().int().min(0).max(50),
  mixedFields: z.array(MixedFieldSchema).min(1).max(50).optional(),
  placements: z.array(z.object({
    fieldNumber: z.number().int().min(1).max(50),
    x: z.number().min(0).max(300),
    y: z.number().min(0).max(300),
    rotated: z.boolean(),
  }).strict()).max(50).optional(),
}).strict().refine(layout => !layout.placements || new Set(layout.placements.map(pitch => pitch.fieldNumber)).size === layout.placements.length,
  "Posizioni dei campi duplicate");
export const TournamentPlanningSchema = z.object({
  invitedTeams: z.array(z.string().trim().min(1).max(120)).max(100),
  namedFields: z.array(z.string().trim().min(1).max(100)).max(50),
  layout: TournamentFieldLayoutSchema.nullable(),
}).strict();
export type TournamentPlanning = z.infer<typeof TournamentPlanningSchema>;
export type TournamentFieldLayout = z.infer<typeof TournamentFieldLayoutSchema>;
export const FieldPlanningDateSchema = date;
const fieldTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const FieldSpacePlanSchema = z.object({
  id: z.number().int().positive().optional(), revision: z.number().int().nonnegative().optional(),
  date, facility: z.string().trim().min(1).max(150), startTime: fieldTime, endTime: fieldTime,
  layout: TournamentFieldLayoutSchema,
  assignments: z.array(z.object({ activityKey: z.string().min(1).max(120), fieldNumbers: z.array(z.number().int().min(1).max(50)).min(1).max(50), lockerRoom: z.string().trim().max(100).optional() })).max(200),
}).refine(plan => plan.endTime > plan.startTime && new Set(plan.assignments.map(a => a.activityKey)).size === plan.assignments.length && plan.assignments.every(a => new Set(a.fieldNumbers).size === a.fieldNumbers.length), "Controlla orari e assegnazioni");
export type FieldSpacePlan = z.infer<typeof FieldSpacePlanSchema>;
export type FieldSpaceActivity = { key: string; title: string; teamIds: number[]; section: string; startTime: string; endTime: string | null; location: string | null; lockerRoom?: string | null; kind: "training" | "match" };
export type FieldSpaceActivityInfo = { location: string | null; lockerRoom: string | null; plans: { facility: string; startTime: string; endTime: string; layout: TournamentFieldLayout; fieldNumbers: number[]; lockerRoom?: string }[] };
export const SharedTournamentBody = z
  .object({
    expectedRevision: z.number().int().nonnegative().optional(),
    name: z.string().trim().min(1).max(180),
    location: z.string().trim().max(500).default(""),
    information: TournamentInformationSchema.optional(),
    startDate: date,
    endDate: date.nullable().default(null),
    phases: z.array(SharedTournamentPhaseSchema).min(1).max(20).optional(),
    teamIds: z.array(z.number().int().positive()).min(1).max(50),
  })
  .strict()
  .refine(
    (v) => !v.endDate || v.endDate >= v.startDate,
    "La fine precede l’inizio",
  )
  .refine(
    (v) =>
      !v.phases ||
      (new Set(v.phases.map((p) => p.id)).size === v.phases.length &&
        new Set(v.phases.map((p) => p.name.toLocaleLowerCase())).size ===
          v.phases.length &&
        v.phases.every(
          (p) =>
            p.startDate >= v.startDate &&
            p.endDate <= (v.endDate ?? v.startDate),
        )),
    "Controlla date, nomi e identificativi delle fasi",
  );
export const SharedTournamentProgramBody = z
  .object({
    teamId: z.number().int().positive(),
    expectedRevision: z.number().int().nonnegative(),
    planning: TournamentPlanningSchema.optional(),
    program: z
      .array(
        z
          .object({
            id: z.string().min(1).max(100),
            date: z.string().datetime({ offset: true }),
            homeTeam: z.string().trim().min(1).max(250),
            awayTeam: z.string().trim().min(1).max(250),
            tournamentPhaseId: z.string().uuid().optional(),
            finalsPolicy: z.literal("program-only").optional(),
            phase: z.string().trim().max(100).default("Gironi"),
            group: z.string().trim().max(100).default(""),
            field: z.string().trim().max(100).optional(),
            ownSide: z.enum(["none", "home", "away"]),
          })
          .strict(),
      )
      .max(250),
  })
  .strict()
  .refine(
    (value) =>
      new Set(value.program.map((entry) => entry.id)).size ===
      value.program.length,
    "Identificativi gara duplicati",
  );

import { z } from "zod/v4";

export function isPiccoliAmici(name?: string | null, category?: string | null) {
  return /\bpiccoli[\s_-]+amici\b|\bu\s*6\s*\/\s*u?\s*7\b/i.test(`${name ?? ""} ${category ?? ""}`);
}

export const piccoliAmiciMatchFields = [
  "Delegazione", "Dirigente responsabile", "Numero tessera", "Società responsabile",
  "Giorno", "Mese", "Anno", "Luogo", "Ora inizio", "Ora fine",
  "Autoarbitraggio", "Modalità 3c3", "Modalità 2c2", "Minuti per tempo", "Numero tempi", "Squadre per società",
];
export const piccoliAmiciLevels = ["NC", "1°LV", "2°LV", "3°LV", "4°LV", "A"];
export const piccoliAmiciCounts = ["Calciatori", "Calciatrici", "Gruppi squadra"];
export const piccoliAmiciNotes = Array.from({ length: 6 }, (_, index) => `nota_${index + 1}`);
export const piccoliAmiciSignatories = Array.from({ length: 7 }, (_, index) => `dirigente_${index + 1}`);

const checks = new Set(["Autoarbitraggio", "Modalità 3c3", "Modalità 2c2", "terzo_tempo_fair_play"]);
const teams = [1, 2, 3, 4].flatMap(index => {
  const name = `Società ${index}`;
  for (const level of piccoliAmiciLevels) checks.add(`${name} - ${level}`);
  return [name, ...[...piccoliAmiciLevels, ...piccoliAmiciCounts].map(field => `${name} - ${field}`)];
});
export const isPiccoliAmiciCheck = (field: string) => checks.has(field);
export const piccoliAmiciFields = [
  ...piccoliAmiciMatchFields, ...teams, "terzo_tempo_fair_play", ...piccoliAmiciNotes, ...piccoliAmiciSignatories,
];
export type PiccoliAmiciFields = Record<string, string | boolean>;
export const piccoliAmiciFieldsSchema = z.strictObject(Object.fromEntries([...piccoliAmiciFields, "Regione"].map(field => [
  field, (checks.has(field) ? z.boolean() : z.string().max(250)).optional(),
])));

const signaturePoint = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]);
export const piccoliAmiciSignatureSchema = z.strictObject({
  version: z.number().int().min(1).max(2147483647),
  slot: z.number().int().min(1).max(9),
  name: z.string().trim().min(2).max(90),
  registration: z.string().trim().min(1).max(35),
  club: z.string().trim().max(100),
  approved: z.literal(true),
  strokes: z.array(z.array(signaturePoint).min(1).max(480)).min(1).max(32),
}).refine(value => value.slot === 7 || value.club.length > 0, {
  message: "Indica la società rappresentata.",
}).refine(({ strokes }) => {
  let distance = 0;
  let points = 0;
  for (const stroke of strokes) {
    points += stroke.length;
    for (let i = 1; i < stroke.length; i++) {
      distance += Math.hypot(stroke[i][0] - stroke[i - 1][0], stroke[i][1] - stroke[i - 1][1]);
    }
  }
  return points <= 1500 && distance >= 0.045;
}, { message: "Traccia una firma nel riquadro." });

export type PiccoliAmiciSignatureInput = z.infer<typeof piccoliAmiciSignatureSchema>;
export type PiccoliAmiciSignature = PiccoliAmiciSignatureInput & { signedAt: string };
export function piccoliAmiciSignerRole(slot: number) {
  return slot === 7 ? "Dirigente arbitro" : slot >= 8 ? "Tecnico" : "Dirigente accompagnatore";
}

export const matchRefertoLabels = {
  "piccoli-amici": "Piccoli Amici",
  "primi-calci": "Primi Calci",
  pulcini: "Pulcini",
  esordienti: "Esordienti",
};
export type MatchRefertoModel = keyof typeof matchRefertoLabels;

export function matchRefertoModel(name?: string | null, category?: string | null): MatchRefertoModel | null {
  const values = [category, name];
  for (const value of values) {
    if (!value) continue;
    if (isPiccoliAmici(value)) return "piccoli-amici";
    if (/\bprimi[\s_-]+calci\b|\bu\s*[89]\b/i.test(value)) return "primi-calci";
    if (/\bpulcini\b|\bu\s*1[01]\b/i.test(value)) return "pulcini";
    if (/\besordienti\b|\bu\s*1[23]\b/i.test(value)) return "esordienti";
  }
  return null;
}

export const hasRefertoEvaluations = (model: MatchRefertoModel) => model === "pulcini" || model === "esordienti";
export const refertoTeamCount = (model: MatchRefertoModel) => model === "piccoli-amici" ? 4 : model === "primi-calci" ? 3 : 2;
export const refertoSignerSlots = (model: MatchRefertoModel) => hasRefertoEvaluations(model) ? [1, 2, 7, 8, 9] : [1, 2, 3, 4, 5, 6, 7];
export const refertoBehaviour = ["Calciatori", "Tecnici e dirigenti", "Pubblico"];
export const refertoVariants = ["Misti", "1° anno", "2° anno"];
export const refertoCompetitionTypes = ["Amichevole", "Torneo"];
export const refertoExtraActivities = ["Proposte pre-gara", "Multipartite", "4° tempo di gioco"];

export function refertoGameModes(model: MatchRefertoModel) {
  switch (model) {
    case "piccoli-amici": return ["3c3", "2c2"];
    case "primi-calci": return ["5c5", "4c4", "5c5 futsal"];
    case "pulcini": return ["7c7", "5c5 futsal"];
    case "esordienti": return ["9c9", "5c5 futsal"];
  }
}

export function matchRefertoGroups(model: Exclude<MatchRefertoModel, "piccoli-amici">) {
  const evaluations = hasRefertoEvaluations(model);
  return [
    { label: "Dati della gara", fields: [
      ...piccoliAmiciMatchFields.slice(0, model === "esordienti" ? 10 : 11),
      ...(evaluations ? [...refertoVariants, ...refertoCompetitionTypes, "Girone"] : []),
      ...refertoGameModes(model).map(mode => "Modalità " + mode),
    ] },
    { label: "Attività", fields: [...refertoExtraActivities, evaluations ? "Tipo di gioco futsal" : "Descrizione pre-gara"] },
    ...Array.from({ length: refertoTeamCount(model) }, (_, index) => {
      const prefix = `Società ${index + 1}`;
      return { label: prefix, fields: [prefix, ...piccoliAmiciLevels.map(level => prefix + " - " + level),
        ...(evaluations ? ["Time out", "Giovani calciatrici", "Calciatrici", ...refertoBehaviour.map(value => "Comportamento " + value)]
          : ["Calciatori", "Calciatrici"]).map(value => prefix + " - " + value)] };
    }),
    { label: evaluations ? "Fair Play, Green Card e note disciplinari" : "Fair Play e note disciplinari",
      fields: ["terzo_tempo_fair_play", ...piccoliAmiciNotes] },
  ];
}

export function matchRefertoInputKind(field: string) {
  if (field.includes(" - Comportamento ")) return "rating";
  if (isPiccoliAmiciCheck(field) || field.startsWith("Modalità ") || field.endsWith(" - Time out") ||
    field.endsWith(" - Giovani calciatrici") || [...refertoVariants, ...refertoCompetitionTypes, ...refertoExtraActivities].includes(field)) return "check";
  return "text";
}

export function matchRefertoFieldsSchema(model: MatchRefertoModel) {
  if (model === "piccoli-amici") return piccoliAmiciFieldsSchema;
  const fields = ["Regione", ...matchRefertoGroups(model).flatMap(group => group.fields)];
  return z.strictObject(Object.fromEntries(fields.map(field => {
    const kind = matchRefertoInputKind(field);
    return [field, (kind === "check" ? z.boolean() : kind === "rating" ? z.enum(["", "1", "2", "3", "4"]) : z.string().max(250)).optional()];
  })));
}

export const refertoTemplateMarkSchema = z.object({
  field: z.string().min(1).max(150),
  page: z.number().int().min(0).max(19),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().positive().max(1),
  height: z.number().positive().max(1),
  choice: z.enum(["1", "2", "3", "4"]).optional(),
}).refine(mark => mark.x + mark.width <= 1.00001 && mark.y + mark.height <= 1.00001);

export type RefertoTemplateMark = z.infer<typeof refertoTemplateMarkSchema>;
export type RefertoTemplate = { id: number; name: string; marks: RefertoTemplateMark[]; pageCount: number };

export const refertoTemplateFields = [...new Set([
  ...piccoliAmiciFields,
  ...(["primi-calci", "pulcini", "esordienti"] as const).flatMap(model => matchRefertoGroups(model).flatMap(group => group.fields)),
])].filter(field => !/^dirigente_/.test(field));

export const customRefertoFieldsSchema = z.strictObject(Object.fromEntries(
  ["Regione", ...refertoTemplateFields].map(field => {
    const kind = matchRefertoInputKind(field);
    return [field, (kind === "check" ? z.boolean() : kind === "rating" ? z.enum(["", "1", "2", "3", "4"]) : z.string().max(250)).optional()];
  }),
));

export function customRefertoSlots(template: RefertoTemplate) {
  return [...new Set(template.marks.filter(mark => /^dirigente_[1-9]$/.test(mark.field))
    .map(mark => Number(mark.field.slice(-1))))].sort((a, b) => a - b);
}

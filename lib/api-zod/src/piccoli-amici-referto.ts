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
export const piccoliAmiciFieldsSchema = z.strictObject(Object.fromEntries(piccoliAmiciFields.map(field => [
  field, (checks.has(field) ? z.boolean() : z.string().max(250)).optional(),
])));

const signaturePoint = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]);
export const piccoliAmiciSignatureSchema = z.strictObject({
  version: z.number().int().min(1).max(2147483647),
  slot: z.number().int().min(1).max(7),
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
  return slot === 7 ? "Dirigente arbitro" : "Dirigente accompagnatore";
}

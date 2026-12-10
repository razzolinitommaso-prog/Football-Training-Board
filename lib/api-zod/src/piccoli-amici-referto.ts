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

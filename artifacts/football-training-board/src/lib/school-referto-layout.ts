import { piccoliAmiciLevels, piccoliAmiciNotes, refertoBehaviour, refertoCompetitionTypes,
  refertoExtraActivities, refertoGameModes, refertoVariants, type MatchRefertoModel } from "@workspace/api-zod";
import primiCalciUrl from "./referto-primi-calci.pdf?url";
import pulciniUrl from "./referto-pulcini.pdf?url";
import esordientiUrl from "./referto-esordienti.pdf?url";

type Model = Exclude<MatchRefertoModel, "piccoli-amici">;
type Point = [number, number];
type Line = [number, number, number];
export type RefertoMark = { name: string; page: number; line: Line } |
  { name: string; page: number; choices: Point[] };
const templateUrls = { "primi-calci": primiCalciUrl, pulcini: pulciniUrl, esordienti: esordientiUrl };
export const schoolRefertoTemplate = (model: Model) => templateUrls[model];

// Coordinates use a 704 × 995 reference render of each original two-page PDF.
export function schoolRefertoLayout(model: Model) {
  const marks: RefertoMark[] = [];
  const text = (name: string, line: Line, page = 0) => marks.push({ name, page, line });
  const check = (name: string, point: Point, page = 0) => marks.push({ name, page, choices: [point] });
  const checkRow = (names: string[], xs: number[], y: number) => names.forEach((name, i) => check(name, [xs[i], y]));
  const primi = model === "primi-calci";
  const pulcini = model === "pulcini";
  if (primi) {
    text("Delegazione", [293, 88, 518]);
    text("Dirigente responsabile", [158, 183, 307]);
    text("Numero tessera", [365, 183, 436]);
    text("Società responsabile", [494, 183, 643]);
    text("Luogo", [344, 211, 640]);
    text("Ora inizio", [114, 240, 228]); text("Ora fine", [303, 240, 416]);
    check("Autoarbitraggio", [625, 233]);
    checkRow(refertoGameModes(model).map(value => "Modalità " + value), [200, 254, 409], 288);
    [[215, 358], [216, 389], [216, 423]].forEach(([x, y], i) => check(refertoExtraActivities[i], [x, y]));
    text("Descrizione pre-gara", [274, 364, 649]);
    const teams = [
      { name: [117, 533, 322] as Line, checks: [66, 115, 170, 221, 276, 315], y: 550, counts: [[182, 583, 217], [231, 611, 266]] as Line[] },
      { name: [433, 533, 637] as Line, checks: [380, 429, 481, 536, 593, 634], y: 550, counts: [[494, 583, 529], [543, 611, 577]] as Line[] },
      { name: [283, 652, 488] as Line, checks: [172, 221, 274, 326, 381, 420], y: 667, counts: [[288, 701, 323], [337, 730, 372]] as Line[] },
    ];
    teams.forEach(({name, checks, y, counts}, index) => {
      const prefix = `Società ${index + 1}`;
      text(prefix, name);
      checkRow(piccoliAmiciLevels.map(level => prefix + " - " + level), checks, y);
      ["Calciatori", "Calciatrici"].forEach((value, i) => text(prefix + " - " + value, counts[i]));
    });
  } else {
    text("Delegazione", [290, pulcini ? 93 : 85, 515]);
    text("Dirigente responsabile", [pulcini ? 151 : 144, pulcini ? 260 : 256, 300]);
    text("Numero tessera", [361, pulcini ? 260 : 256, 431]);
    text("Società responsabile", [491, pulcini ? 260 : 256, 639]);
    text("Luogo", [330, pulcini ? 288 : 283, 639]);
    text("Ora inizio", [108, pulcini ? 317 : 311, 221]); text("Ora fine", [296, pulcini ? 317 : 311, 410]);
    if (pulcini) check("Autoarbitraggio", [628, 316]);
    checkRow([...refertoVariants, ...refertoCompetitionTypes], pulcini ? [98, 210, 319, 459, 536] : [103, 210, 328, 459, 536], 174);
    text("Girone", [614, 178, 643]);
    checkRow(refertoGameModes(model).map(value => "Modalità " + value), pulcini ? [202, 397] : [204, 387], 201);
    (pulcini ? [[217, 576], [167, 612], [204, 641]] : [[210, 548], [168, 579], [198, 610]])
      .forEach(([x, y], i) => check(refertoExtraActivities[i], [x, y]));
    text("Tipo di gioco futsal", pulcini ? [371, 597, 654] : [361, 566, 644]);
    [0, 1].forEach(index => {
      const prefix = `Società ${index + 1}`;
      text(prefix, [208, index === 0 ? 382 : 463, 639]);
      checkRow(piccoliAmiciLevels.map(level => prefix + " - " + level), [236, 282, 337, 388, 446, 485], index === 0 ? 408 : 487);
      const x = index ? 516 : 269;
      const base = pulcini ? 790 : 841;
      check(prefix + " - Time out", [x, base]);
      check(prefix + " - Giovani calciatrici", [x, base + 21]);
      text(prefix + " - Calciatrici", [x + 36, base + 24, x + 62]);
      refertoBehaviour.forEach((value, row) => marks.push({
        name: prefix + " - Comportamento " + value, page: 0,
        choices: [0, 43, 82, 127].map(offset => [x + offset, base + (pulcini ? 44 : 45) + row * 23]),
      }));
    });
  }
  const dateY = primi ? 211 : pulcini ? 288 : 283;
  text("Giorno", [81, dateY, 116]); text("Mese", [132, dateY, 168]); text("Anno", [183, dateY, 268]);
  check("terzo_tempo_fair_play", [205, primi ? 75 : 46], 1);
  const noteLines = primi ? [197, 224, 251, 278, 307, 334] : [139, 166, 193, 220, 247, 275];
  piccoliAmiciNotes.forEach((name, index) => text(name, [41, noteLines[index], 450], 1));

  const signatures: Record<number, Line> = primi ? {
    1: [41, 734, 185], 2: [266, 734, 415], 3: [494, 734, 643],
    4: [41, 804, 185], 5: [266, 804, 415], 6: [494, 804, 643], 7: [41, 875, 185],
  } : {
    1: [41, 893, 203], 2: [250, 893, 413], 7: [459, 893, 621],
    8: [41, 357, 205], 9: [459, 357, 623],
  };
  return { marks, signatures };
}

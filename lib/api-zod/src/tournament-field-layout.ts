import type { TournamentFieldLayout } from "./shared-tournaments";

export const tournamentFieldSizes = {
  "5": { minLength: 25, maxLength: 40, minWidth: 12, maxWidth: 25 },
  "7": { minLength: 50, maxLength: 65, minWidth: 35, maxWidth: 45 },
  "9": { minLength: 60, maxLength: 75, minWidth: 40, maxWidth: 50 },
} as const;

export type TournamentPitch = { x: number; y: number; width: number; height: number; name: string; rotated: boolean };

export function tournamentPitchGrid(layout: TournamentFieldLayout) {
  const { length, width, fieldLength, fieldWidth, margin, gap } = layout;
  if ([length, width, fieldLength, fieldWidth, margin, gap].some(n => !Number.isFinite(n)) ||
      Math.min(length, width, fieldLength, fieldWidth) < 1 || Math.min(margin, gap) < 0) return { capacity: 0, pitches: [] };
  const across = length - 2 * margin;
  const down = width - 2 * margin;
  const fit = (space: number, size: number) => Math.max(0, Math.floor((space + gap + 1e-8) / (size + gap)));
  let capacity = 0;
  let pitches: TournamentPitch[] = [];
  // Compare rows and columns, including a strip of pitches turned at right angles.
  for (const transpose of [false, true]) {
    const [span, stack] = transpose ? [down, across] : [across, down];
    for (let rows = 0; rows <= fit(stack, fieldWidth); rows++) {
      const offset = rows * (fieldWidth + gap);
      const turnedRows = fit(stack - offset, fieldLength);
      const normalColumns = fit(span, fieldLength);
      const turnedColumns = fit(span, fieldWidth);
      const total = rows * normalColumns + turnedRows * turnedColumns;
      if (total <= capacity) continue;
      capacity = total;
      pitches = [];
      for (const band of [
        { rows, columns: normalColumns, offset: 0, a: fieldLength, b: fieldWidth, turned: false },
        { rows: turnedRows, columns: turnedColumns, offset, a: fieldWidth, b: fieldLength, turned: true },
      ]) {
        for (let row = 0; row < band.rows && pitches.length < 50; row++) {
          for (let column = 0; column < band.columns && pitches.length < 50; column++) {
            const x = margin + column * (band.a + gap);
            const y = margin + band.offset + row * (band.b + gap);
            pitches.push({ x: transpose ? y : x, y: transpose ? x : y,
              width: transpose ? band.b : band.a, height: transpose ? band.a : band.b,
              name: `Campo ${pitches.length + 1}`, rotated: transpose !== band.turned });
          }
        }
      }
    }
  }
  return { capacity, pitches: pitches.slice(0, layout.count || 50).map((pitch, index) => {
    const placement = layout.placements?.find(item => item.fieldNumber === index + 1);
    if (!placement) return pitch;
    return { ...pitch, x: placement.x, y: placement.y, rotated: placement.rotated,
      width: placement.rotated ? fieldWidth : fieldLength,
      height: placement.rotated ? fieldLength : fieldWidth };
  }) };
}

export function misplacedTournamentPitches(layout: TournamentFieldLayout, pitches = tournamentPitchGrid(layout).pitches) {
  const invalid = new Set<number>();
  const epsilon = 1e-7;
  for (const [index, pitch] of pitches.entries()) {
    if (pitch.x < layout.margin - epsilon || pitch.y < layout.margin - epsilon ||
        pitch.x + pitch.width > layout.length - layout.margin + epsilon ||
        pitch.y + pitch.height > layout.width - layout.margin + epsilon) invalid.add(index + 1);
    for (const [otherIndex, other] of pitches.slice(0, index).entries()) {
      if (pitch.x + pitch.width + layout.gap <= other.x + epsilon || other.x + other.width + layout.gap <= pitch.x + epsilon ||
          pitch.y + pitch.height + layout.gap <= other.y + epsilon || other.y + other.height + layout.gap <= pitch.y + epsilon) continue;
      invalid.add(index + 1);
      invalid.add(otherIndex + 1);
    }
  }
  return invalid;
}

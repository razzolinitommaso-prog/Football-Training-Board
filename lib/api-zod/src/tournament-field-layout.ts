import type { MixedField, TournamentFieldLayout } from "./shared-tournaments";

export const tournamentFieldSizes = {
  "3": { minLength: 15, maxLength: 25, minWidth: 10, maxWidth: 18 },
  "4": { minLength: 20, maxLength: 30, minWidth: 15, maxWidth: 25 },
  "5": { minLength: 25, maxLength: 40, minWidth: 12, maxWidth: 25 },
  "7": { minLength: 50, maxLength: 65, minWidth: 35, maxWidth: 45 },
  "9": { minLength: 60, maxLength: 75, minWidth: 40, maxWidth: 50 },
  "11": { minLength: 90, maxLength: 120, minWidth: 45, maxWidth: 90 },
  custom: { minLength: 1, maxLength: 150, minWidth: 1, maxWidth: 150 },
} as const;

export type TournamentPitch = { x: number; y: number; width: number; height: number; name: string; rotated: boolean };

export function tournamentPitchGrid(layout: TournamentFieldLayout) {
  const { length, width, fieldLength, fieldWidth, margin, gap } = layout;
  if ([length, width, fieldLength, fieldWidth, margin, gap].some(n => !Number.isFinite(n)) ||
      Math.min(length, width, fieldLength, fieldWidth) < 1 || Math.min(margin, gap) < 0) return { capacity: 0, pitches: [] };
  if (layout.mixedFields) return { capacity: layout.mixedFields.length, pitches: layout.mixedFields.map((field, index) => ({
    name: `Campo ${index + 1}`, x: field.x, y: field.y, rotated: field.rotated,
    width: field.rotated ? field.fieldWidth : field.fieldLength,
    height: field.rotated ? field.fieldLength : field.fieldWidth,
  })) };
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

export function canManageFieldLayouts(role: string | null | undefined) {
  return role === "director" || role === "sporting_director" || role === "technical_director";
}

export function toMixedFields(layout: TournamentFieldLayout): MixedField[] {
  return layout.mixedFields ?? tournamentPitchGrid(layout).pitches.map(pitch => ({
    format: layout.format, fieldLength: layout.fieldLength, fieldWidth: layout.fieldWidth,
    x: pitch.x, y: pitch.y, rotated: pitch.rotated,
  }));
}

export function addMixedField(layout: TournamentFieldLayout, format: MixedField["format"]): MixedField[] {
  const fields = toMixedFields(layout);
  if (fields.length >= 50) return fields;
  const sizes = tournamentFieldSizes[format];
  const field = { format, fieldLength: format === "custom" ? 20 : sizes.minLength,
    fieldWidth: format === "custom" ? 20 : sizes.minWidth, x: layout.margin, y: layout.margin, rotated: false };
  const pitches = tournamentPitchGrid({ ...layout, mixedFields: fields }).pitches;
  const xs = [layout.margin, ...pitches.map(p => p.x + p.width + layout.gap)].sort((a,b) => a-b);
  const ys = [layout.margin, ...pitches.map(p => p.y + p.height + layout.gap)].sort((a,b) => a-b);
  for (const y of ys) for (const x of xs) for (const rotated of [false, true]) {
    if (x > 300 || y > 300) continue;
    const mixedFields = [...fields, { ...field, x, y, rotated }];
    if (!misplacedTournamentPitches({ ...layout, mixedFields }).has(mixedFields.length)) return mixedFields;
  }
  return [...fields, field];
}

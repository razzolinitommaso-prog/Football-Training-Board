import type { TournamentFieldLayout } from "@workspace/api-zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { tournamentFieldSizes, tournamentPitchGrid } from "@/lib/tournament-field-layout";

const initialLayout: TournamentFieldLayout = {
  length: 105, width: 68, format: "5", fieldLength: 30, fieldWidth: 20,
  margin: 2, gap: 2, count: 0,
};

export function TournamentFieldMap({ layout }: { layout: TournamentFieldLayout }) {
  const { pitches } = tournamentPitchGrid(layout);
  if (!pitches.length) return null;
  return (
    <figure className="mx-auto w-full max-w-2xl space-y-2">
      <div className="relative mx-auto w-full overflow-hidden rounded-lg border border-emerald-800 bg-emerald-950" style={{ aspectRatio: `${layout.length} / ${layout.width}`, maxWidth: 420 * layout.length / layout.width }}>
        {pitches.map(pitch => (
          <div key={pitch.name} title={pitch.name} className="absolute overflow-hidden border border-white bg-emerald-700 text-white" style={{
            left: `${pitch.x / layout.length * 100}%`, top: `${pitch.y / layout.width * 100}%`,
            width: `${pitch.width / layout.length * 100}%`, height: `${pitch.height / layout.width * 100}%`,
          }}>
            <div className={pitch.rotated ? "absolute inset-x-0 top-1/2 border-t border-white/60" : "absolute inset-y-0 left-1/2 border-l border-white/60"} />
            <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded bg-emerald-950 px-1 text-[10px] font-semibold sm:text-xs">
              {pitch.name.replace("Campo ", "")}
            </span>
          </div>
        ))}
      </div>
      <figcaption className="text-sm text-muted-foreground">
        Impianto {layout.length} × {layout.width} m · Campi 1–{pitches.length} · {layout.fieldLength} × {layout.fieldWidth} m ciascuno
      </figcaption>
    </figure>
  );
}

export default function TournamentFieldBoard({ layout, onChange }: { layout: TournamentFieldLayout | null; onChange: (layout: TournamentFieldLayout | null) => void }) {
  if (!layout) return <Button type="button" variant="outline" onClick={() => onChange(initialLayout)}>Configura lavagna campi</Button>;
  const sizes = tournamentFieldSizes[layout.format];
  const { capacity } = tournamentPitchGrid(layout);
  const fields = [
    ["length", "Lunghezza impianto (m)", 1, 300], ["width", "Larghezza impianto (m)", 1, 300],
    ["fieldLength", "Lunghezza campo (m)", 1, 150], ["fieldWidth", "Larghezza campo (m)", 1, 150],
    ["margin", "Margine ai bordi (m)", 0, 30], ["gap", "Distanza tra campi (m)", 0, 30],
    ["count", "Campi da usare (0 = automatico)", 0, Math.min(50, capacity)],
  ] as const;
  const inRange = layout.fieldLength >= sizes.minLength && layout.fieldLength <= sizes.maxLength &&
    layout.fieldWidth >= sizes.minWidth && layout.fieldWidth <= sizes.maxWidth;
  return (
    <details open className="space-y-3 rounded-lg border p-3">
      <summary className="cursor-pointer font-medium">Lavagna campi</summary>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="space-y-1 text-sm font-medium">
          Formato
          <select className="block h-10 w-full rounded-md border bg-background px-2" value={layout.format} onChange={event => {
            const format = event.target.value as TournamentFieldLayout["format"];
            const preset = tournamentFieldSizes[format];
            onChange({ ...layout, format, fieldLength: preset.minLength, fieldWidth: preset.minWidth, count: 0 });
          }}>
            <option value="5">5 contro 5</option><option value="7">7 contro 7</option><option value="9">9 contro 9</option>
          </select>
        </label>
        {fields.map(([key, label, min, max]) => (
          <div key={key} className="space-y-1">
            <Label htmlFor={`tournament-layout-${key}`}>{label}</Label>
            <Input id={`tournament-layout-${key}`} type="number" min={min} max={max} step={key === "count" ? 1 : "any"} required value={layout[key] || (min === 0 ? 0 : "")}
              onChange={event => onChange({ ...layout, [key]: Number(event.target.value) })} />
          </div>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">
        Riferimento {layout.format} contro {layout.format}: {sizes.minLength}–{sizes.maxLength} × {sizes.minWidth}–{sizes.maxWidth} m.
        {inRange ? "" : " Le misure inserite sono fuori da questo intervallo."}
      </p>
      <p className="text-sm font-medium" role="status">{capacity ? `${capacity} campi nella disposizione calcolata` : "Nessun campo entra con le misure e le distanze inserite"}</p>
      <TournamentFieldMap layout={layout} />
      <Button type="button" variant="outline" onClick={() => onChange(null)}>Rimuovi lavagna</Button>
    </details>
  );
}

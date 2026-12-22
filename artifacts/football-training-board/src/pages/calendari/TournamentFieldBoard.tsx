import { addMixedField, toMixedFields, misplacedTournamentPitches, tournamentFieldSizes, tournamentPitchGrid, type MixedField, type TournamentFieldLayout } from "@workspace/api-zod";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const initialLayout: TournamentFieldLayout = {
  length: 105, width: 68, format: "5", fieldLength: 30, fieldWidth: 20,
  margin: 2, gap: 2, count: 0,
};
const formatLabel = (format: MixedField["format"]) => format === "custom" ? "Spazio libero" : `${format} contro ${format}`;
const formatOptions = Object.keys(tournamentFieldSizes) as MixedField["format"][];
const formatColors: Record<MixedField["format"], string> = {
  "3": "bg-[#236c80]", "4": "bg-[#2e748c]", "5": "bg-[#158554]", "7": "bg-[#205d42]", "9": "bg-[#386a37]", "11": "bg-[#356237]", custom: "bg-[#6b6251]",
};

type PitchEditor = { selected: number; select: (number: number) => void; move: (number: number, x: number, y: number) => void };

export function TournamentFieldMap({ layout, editor, highlighted }: { layout: TournamentFieldLayout; editor?: PitchEditor; highlighted?: number[] }) {
  const { pitches } = tournamentPitchGrid(layout);
  const invalid = editor ? misplacedTournamentPitches(layout, pitches) : new Set<number>();
  const drag = useRef<{ pointerId: number; x: number; y: number; clientX: number; clientY: number } | null>(null);
  if (!pitches.length) return null;
  return (
    <figure className="mx-auto w-full max-w-2xl space-y-2">
      <div className="mx-auto w-full rounded-2xl bg-slate-800 p-2 ring-1 ring-slate-600 sm:p-3" style={{ maxWidth: 420 * layout.length / layout.width + 24 }}>
      <div className="relative w-full overflow-hidden rounded-md bg-[#30754e]" style={{ aspectRatio: `${layout.length} / ${layout.width}` }}>
        <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ backgroundImage: "repeating-linear-gradient(90deg, transparent 0 8.33%, rgb(255 255 255 / .08) 8.33% 16.66%)" }}>
          <div className="absolute inset-[3%] border border-white/40">
            <div className="absolute inset-y-0 left-1/2 border-l border-white/40" />
            <div className="absolute left-1/2 top-1/2 aspect-square w-[13%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/40" />
            <div className="absolute inset-y-[22%] left-0 w-[15%] border border-l-0 border-white/40" />
            <div className="absolute inset-y-[22%] right-0 w-[15%] border border-r-0 border-white/40" />
          </div>
        </div>
        {pitches.map((pitch, index) => {
          const number = index + 1;
          const Field = editor ? "button" : "div";
          return <Field key={pitch.name} title={pitch.name}
            {...(editor ? {
              type: "button" as const, "aria-label": `Seleziona ${pitch.name}`, "aria-pressed": editor.selected === number,
              onClick: () => editor.select(number),
              onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
                if (!event.isPrimary || event.button !== 0) return;
                editor.select(number);
                drag.current = { pointerId: event.pointerId, x: pitch.x, y: pitch.y, clientX: event.clientX, clientY: event.clientY };
                event.currentTarget.setPointerCapture(event.pointerId);
              },
              onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
                const start = drag.current;
                const board = event.currentTarget.parentElement?.getBoundingClientRect();
                if (start?.pointerId !== event.pointerId || !board?.width || !board.height) return;
                editor.move(number, start.x + (event.clientX - start.clientX) * layout.length / board.width,
                  start.y + (event.clientY - start.clientY) * layout.width / board.height);
              },
              onLostPointerCapture: () => { drag.current = null; },
            } : {})}
            className={`absolute overflow-hidden rounded-[2px] border text-white shadow-[0_1px_5px_#082b20] ${editor ? "touch-none cursor-grab active:cursor-grabbing" : ""} ${invalid.has(number) ? "border-red-300 bg-red-800" : `border-white/90 ${formatColors[layout.mixedFields?.[index]?.format ?? layout.format]}`} ${editor?.selected === number || highlighted?.includes(number) ? "z-10 ring-2 ring-inset ring-amber-300" : highlighted ? "opacity-45" : ""}`} style={{
            left: `${pitch.x / layout.length * 100}%`, top: `${pitch.y / layout.width * 100}%`,
            width: `${pitch.width / layout.length * 100}%`, height: `${pitch.height / layout.width * 100}%`,
          }}>
            <div className="pointer-events-none absolute inset-0" style={{ backgroundImage: `repeating-linear-gradient(${pitch.rotated ? 0 : 90}deg, transparent 0 12.5%, rgb(255 255 255 / .09) 12.5% 25%)` }} />
            <div className={pitch.rotated ? "absolute inset-x-0 top-1/2 border-t border-white/70" : "absolute inset-y-0 left-1/2 border-l border-white/70"} />
            <div className="absolute left-1/2 top-1/2 aspect-square w-[22%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/70" />
            {[false, true].map(end => <div key={String(end)} className="absolute border border-white/70" style={pitch.rotated
              ? { left: "25%", width: "50%", height: "16%", [end ? "bottom" : "top"]: 0 }
              : { top: "25%", height: "50%", width: "16%", [end ? "right" : "left"]: 0 }} />)}
            {[false, true].map(end => <div key={String(end)} className="absolute border border-white/90 bg-emerald-950/70" style={pitch.rotated
              ? { left: "40%", width: "20%", height: "5%", [end ? "bottom" : "top"]: 0 }
              : { top: "40%", height: "20%", width: "5%", [end ? "right" : "left"]: 0 }} />)}
            <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded bg-emerald-950 px-1.5 text-[10px] font-semibold sm:text-xs">
              {pitch.name.replace("Campo ", "")}{layout.mixedFields ? ` · ${layout.mixedFields[index].format === "custom" ? "libero" : layout.mixedFields[index].format + "v" + layout.mixedFields[index].format}` : ""}
            </span>
          </Field>;
        })}
      </div>
      </div>
      <figcaption className="text-sm text-muted-foreground">
        Impianto {layout.length} × {layout.width} m · {pitches.length} campi {layout.mixedFields ? "" : `· ${layout.fieldLength} × ${layout.fieldWidth} m ciascuno`}
        {layout.mixedFields && <div className="mt-1 grid grid-cols-2 gap-1">{layout.mixedFields.map((field, index) => <span key={index}>Campo {index + 1} · {formatLabel(field.format)} · {field.fieldLength} × {field.fieldWidth} m</span>)}</div>}
      </figcaption>
    </figure>
  );
}

export default function TournamentFieldBoard({ layout, onChange }: { layout: TournamentFieldLayout | null; onChange: (layout: TournamentFieldLayout | null) => void }) {
  const [selected, setSelected] = useState(1);
  const [newFormat, setNewFormat] = useState<MixedField["format"]>("5");
  if (!layout) return <Button type="button" variant="outline" onClick={() => onChange(initialLayout)}>Configura lavagna campi</Button>;
  const sizes = tournamentFieldSizes[layout.format];
  const { capacity, pitches } = tournamentPitchGrid(layout);
  const fieldNumber = Math.min(selected, pitches.length);
  const pitch = pitches[fieldNumber - 1];
  const mixed = layout.mixedFields;
  const currentField = mixed?.[fieldNumber - 1] ?? layout;
  const changeField = (number: number, patch: Partial<MixedField>) => {
    const fields = mixed ?? toMixedFields(layout);
    onChange({ ...layout, mixedFields: fields.map((field, index) => index === number - 1 ? { ...field, ...patch } : field) });
  };
  const invalid = misplacedTournamentPitches(layout, pitches);
  const updatePitch = (number: number, x: number, y: number, rotated: boolean) => {
    const field = mixed?.[number - 1] ?? layout;
    const width = rotated ? field.fieldWidth : field.fieldLength;
    const height = rotated ? field.fieldLength : field.fieldWidth;
    const bounded = (value: number, edge: number) => Math.max(layout.margin, Math.min(edge, Math.round(value * 100) / 100));
    if (mixed) {
      changeField(number, { x: bounded(x, layout.length - layout.margin - width), y: bounded(y, layout.width - layout.margin - height), rotated });
      return;
    }
    onChange({ ...layout, placements: [
      ...(layout.placements ?? []).filter(item => item.fieldNumber !== number),
      { fieldNumber: number, x: bounded(x, layout.length - layout.margin - width),
        y: bounded(y, layout.width - layout.margin - height), rotated },
    ] });
  };
  const fields = [
    ["length", "Lunghezza impianto (m)", 1, 300], ["width", "Larghezza impianto (m)", 1, 300],
    ["fieldLength", "Lunghezza campo (m)", 1, 150], ["fieldWidth", "Larghezza campo (m)", 1, 150],
    ["margin", "Margine ai bordi (m)", 0, 30], ["gap", "Distanza tra campi (m)", 0, 30],
    ["count", "Campi da usare (0 = automatico)", 0, Math.min(50, capacity)],
  ] as const;
  const inRange = layout.fieldLength >= sizes.minLength && layout.fieldLength <= sizes.maxLength &&
    layout.fieldWidth >= sizes.minWidth && layout.fieldWidth <= sizes.maxWidth;
  return (
    <details id="tournament-field-editor" open className="scroll-mt-4 space-y-3 rounded-lg border p-3">
      <summary className="cursor-pointer font-medium">Lavagna campi</summary>
      {!mixed && <Button type="button" variant="outline" onClick={() => {
        const fields = toMixedFields(layout);
        onChange({ ...layout, mixedFields: fields.length ? fields : addMixedField({ ...layout, mixedFields: [] }, "5") });
      }}>Combina formati e misure diverse</Button>}
      {!mixed && <Button type="button" variant="outline" onClick={() => { onChange({ ...layout, mixedFields: addMixedField({ ...layout, mixedFields: [] }, layout.format) }); setSelected(1); }}>Nuova disposizione mista</Button>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {!mixed && <label className="space-y-1 text-sm font-medium">
          Formato
          <select className="block h-10 w-full rounded-md border bg-background px-2" value={layout.format} onChange={event => {
            const format = event.target.value as TournamentFieldLayout["format"];
            const preset = tournamentFieldSizes[format];
            onChange({ ...layout, format, fieldLength: preset.minLength, fieldWidth: preset.minWidth, count: 0, placements: undefined });
          }}>
            {formatOptions.map(format => <option key={format} value={format}>{formatLabel(format)}</option>)}
          </select>
        </label>}
        {fields.filter(([key]) => !mixed || ["length", "width", "margin", "gap"].includes(key)).map(([key, label, min, max]) => (
          <div key={key} className="space-y-1">
            <Label htmlFor={`tournament-layout-${key}`}>{label}</Label>
            <Input id={`tournament-layout-${key}`} type="number" min={min} max={max} step={key === "count" ? 1 : "any"} required value={layout[key] || (min === 0 ? 0 : "")}
              onFocus={event => event.currentTarget.select()} onChange={event => onChange({ ...layout, [key]: Number(event.target.value) })} />
          </div>
        ))}
      </div>
      {!mixed && layout.format !== "custom" && <p className="text-sm text-muted-foreground">
        Misure orientative {formatLabel(layout.format)}: {sizes.minLength}–{sizes.maxLength} × {sizes.minWidth}–{sizes.maxWidth} m.
        {inRange ? "" : " Le misure inserite sono fuori da questo intervallo."}
      </p>}
      <p className="text-sm font-medium" role="status">{pitches.length ? `${pitches.length} ${pitches.length === 1 ? "campo" : "campi"} nella disposizione calcolata${!mixed && capacity > pitches.length ? ` · fino a ${capacity} disponibili` : ""}` : "Nessun campo entra con le misure e le distanze inserite"}</p>
      {mixed && <div className="flex flex-wrap gap-2"><select aria-label="Formato nuovo campo" className="h-10 rounded-md border bg-background px-2" value={newFormat} onChange={event => setNewFormat(event.target.value as MixedField["format"])}>{formatOptions.map(format => <option key={format} value={format}>{formatLabel(format)}</option>)}</select><Button type="button" disabled={mixed.length >= 50} onClick={() => { const fields = addMixedField(layout, newFormat); onChange({ ...layout, mixedFields: fields }); setSelected(fields.length); }}>Aggiungi campo</Button></div>}
      <TournamentFieldMap layout={layout} editor={{ selected: fieldNumber, select: setSelected,
        move: (number, x, y) => updatePitch(number, x, y, pitches[number - 1].rotated) }} />
      {pitch && <div className="space-y-2">
        <p className="text-sm text-muted-foreground">Trascina un campo sulla lavagna oppure imposta le sue coordinate in metri.</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <label className="space-y-1 text-sm font-medium">Campo da modificare
            <select aria-label="Campo da modificare" className="block h-10 w-full rounded-md border bg-background px-2" value={fieldNumber} onChange={event => setSelected(Number(event.target.value))}>
              {pitches.map((item, index) => <option key={item.name} value={index + 1}>{item.name}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-sm font-medium">Da sinistra (m)
            <Input key={`${fieldNumber}-x-${pitch.x}`} type="number" step="any" defaultValue={pitch.x}
              onBlur={event => {
                const value = event.currentTarget.valueAsNumber;
                event.currentTarget.value = String(pitch.x);
                if (Number.isFinite(value) && value !== pitch.x) updatePitch(fieldNumber, value, pitch.y, pitch.rotated);
              }} />
          </label>
          <label className="space-y-1 text-sm font-medium">Dall’alto (m)
            <Input key={`${fieldNumber}-y-${pitch.y}`} type="number" step="any" defaultValue={pitch.y}
              onBlur={event => {
                const value = event.currentTarget.valueAsNumber;
                event.currentTarget.value = String(pitch.y);
                if (Number.isFinite(value) && value !== pitch.y) updatePitch(fieldNumber, pitch.x, value, pitch.rotated);
              }} />
          </label>
        </div>
        <p className="text-sm font-medium">Misure di {pitch.name}</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <label className="space-y-1 text-sm">Formato del campo<select className="block h-10 w-full rounded-md border bg-background px-2" value={currentField.format} onChange={event => { const format = event.target.value as MixedField["format"]; const preset = tournamentFieldSizes[format]; changeField(fieldNumber, { format, fieldLength: format === "custom" ? currentField.fieldLength : preset.minLength, fieldWidth: format === "custom" ? currentField.fieldWidth : preset.minWidth }); }}>{formatOptions.map(format => <option key={format} value={format}>{formatLabel(format)}</option>)}</select></label>
          {([ ["fieldLength", "Lunghezza (m)"], ["fieldWidth", "Larghezza (m)"] ] as const).map(([key,label]) => <label key={key} className="min-w-0 space-y-1 text-sm">{label}<Input key={`${fieldNumber}-${key}-${currentField[key]}`} type="number" min={1} max={150} step="any" defaultValue={currentField[key]} onFocus={event => event.currentTarget.select()} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } }} onBlur={event => {
            const value = event.currentTarget.valueAsNumber;
            event.currentTarget.value = String(currentField[key]);
            if (Number.isFinite(value) && value >= 1 && value <= 150 && value !== currentField[key]) changeField(fieldNumber, { [key]: value });
          }}/></label>)}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => updatePitch(fieldNumber,
            pitch.x + (pitch.width - pitch.height) / 2, pitch.y + (pitch.height - pitch.width) / 2, !pitch.rotated)}>Ruota di 90°</Button>
          {mixed && mixed.length > 1 && <Button type="button" variant="outline" onClick={() => { onChange({ ...layout, mixedFields: mixed.slice(0, -1) }); setSelected(mixed.length - 1); }}>Rimuovi ultimo campo</Button>}
          {!mixed && layout.placements?.length ? <Button type="button" variant="outline" onClick={() => onChange({ ...layout, placements: undefined })}>Ripristina disposizione automatica</Button> : null}
        </div>
      </div>}
      {invalid.size > 0 && <div role="alert" className="space-y-2 text-sm text-destructive"><p>Controlla margini e distanze per {Array.from(invalid).sort((a, b) => a - b).map(number => `Campo ${number}`).join(", ")}.</p><div className="flex flex-wrap gap-2">{Array.from(invalid).sort((a,b)=>a-b).map(number=><Button key={number} type="button" size="sm" variant="outline" onClick={()=>{setSelected(number);document.querySelector<HTMLSelectElement>("#tournament-field-editor select[aria-label='Campo da modificare']")?.focus();}}>Correggi Campo {number}</Button>)}</div></div>}
      <Button type="button" variant="outline" onClick={() => onChange(null)}>Rimuovi lavagna</Button>
    </details>
  );
}

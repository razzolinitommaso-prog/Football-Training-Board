import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

export type KitAudience = { teamIds: number[]; playerIds: number[]; memberIds: number[] };
export type KitRecipients = Record<keyof KitAudience, { id: number; name: string }[]>;
const emptyAudience: KitAudience = { teamIds: [], playerIds: [], memberIds: [] };
const labels = { teamIds: "Annate", playerIds: "Atleti", memberIds: "Membri" } as const;

export function KitAudienceEditor({ value, options, onChange }: {
  value: KitAudience | null;
  options?: KitRecipients;
  onChange: (value: KitAudience | null) => void;
}) {
  const [search, setSearch] = useState("");
  return <fieldset className="space-y-2 rounded-lg border p-3">
    <legend className="px-1 text-sm font-medium">Destinatari Kit</legend>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={value !== null}
      onChange={event => onChange(event.target.checked ? emptyAudience : null)} /> Limita a destinatari selezionati</label>
    {value && <>
      <Input type="search" aria-label="Cerca destinatari" placeholder="Cerca annata, atleta o membro" value={search}
        onChange={event => setSearch(event.target.value)} />
      {(Object.keys(labels) as (keyof KitAudience)[]).map(key => {
        const matches = (options?.[key] ?? []).filter(option => option.name.toLowerCase().includes(search.trim().toLowerCase()));
        return <details key={key} className="rounded border p-2 text-sm">
          <summary className="cursor-pointer">{labels[key]} · {value[key].length} selezionati</summary>
          <div className="mt-2 max-h-40 space-y-1 overflow-y-auto">
            {matches.map(option => <label key={option.id} className="flex items-center gap-2">
              <input type="checkbox" checked={value[key].includes(option.id)} onChange={event => onChange({
                ...value, [key]: event.target.checked ? [...value[key], option.id] : value[key].filter(id => id !== option.id),
              })} />{option.name}
            </label>)}
            {!matches.length && <p className="text-muted-foreground">{options ? "Nessun risultato" : "Destinatari in caricamento"}</p>}
          </div>
        </details>;
      })}
    </>}
  </fieldset>;
}

export function KitProductPhoto({ photo, name, className = "size-14" }: { photo?: string | null; name: string; className?: string }) {
  return photo ? <img src={photo} alt={name} loading="lazy"
    className={`${className} shrink-0 rounded-md border bg-white object-contain`} /> : null;
}

export type PhotoMatch = { name: string; photo: string; key: string };
export function ZeusPhotoPreview({ rows, options, onChange, onSave, pending }: {
  rows: PhotoMatch[];
  options: { key: string; name: string }[];
  onChange: (rows: PhotoMatch[]) => void;
  onSave: () => void;
  pending: boolean;
}) {
  const selected = rows.filter(row => row.key).map(row => row.key);
  return <div className="space-y-3">
    <p className="text-sm text-muted-foreground">Controlla gli abbinamenti. La foto viene applicata a tutte le taglie dell’articolo scelto.</p>
    {rows.map((row, index) => <div key={index} className="flex items-center gap-3 rounded-lg border p-2">
      <KitProductPhoto photo={row.photo} name={row.name} className="size-20" />
      <label className="min-w-0 flex-1 space-y-1 text-sm">
        <span className="block font-medium">{row.name}</span>
        <select className="w-full rounded-md border bg-background p-2" value={row.key} disabled={pending}
          onChange={event => onChange(rows.map((item, i) => i === index ? { ...item, key: event.target.value } : item))}>
          <option value="">Non abbinare</option>
          {options.map(option => <option key={option.key} value={option.key}
            disabled={option.key !== row.key && selected.includes(option.key)}>{option.name}</option>)}
        </select>
      </label>
    </div>)}
    <Button type="button" disabled={pending || !selected.length || new Set(selected).size !== selected.length} onClick={onSave}>
      {pending ? "Salvataggio…" : "Salva abbinamenti"}
    </Button>
  </div>;
}

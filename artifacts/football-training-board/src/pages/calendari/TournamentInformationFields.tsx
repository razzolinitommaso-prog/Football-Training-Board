import { tournamentAccessLabels, type TournamentInformation } from "@workspace/api-zod";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DisclosureSummary } from "@/components/ui/disclosure-summary";
import { useId } from "react";

const accessKeys = Object.keys(tournamentAccessLabels) as (keyof typeof tournamentAccessLabels)[];
const paragraphs = (value?: string) => value?.split(/\r?\n/).map(line => line.trim()).filter(Boolean) ?? [];

export function tournamentInformationSections(information?: TournamentInformation) {
  return [
    { heading: "Regolamento", lines: paragraphs(information?.rules) },
    { heading: "Note del torneo", lines: paragraphs(information?.notes) },
    ...accessKeys.map(key => ({ heading: tournamentAccessLabels[key], lines: [
      ...(information?.[key]?.address?.trim() ? [`Indirizzo: ${information[key]?.address}`] : []),
      ...paragraphs(information?.[key]?.directions),
    ] })),
  ].filter(section => section.lines.length);
}

export default function TournamentInformationFields({ value, onChange }: {
  value: TournamentInformation; onChange: (value: TournamentInformation) => void;
}) {
  const id = useId();
  return <fieldset className="space-y-2">
    <legend className="mb-2 text-sm font-semibold">Informazioni del torneo</legend>
    <div className="space-y-1">
      <Label htmlFor={`${id}-address`}>Indirizzo dell’impianto (facoltativo)</Label>
      <Input id={`${id}-address`} maxLength={500} value={value.address ?? ""} onChange={event => onChange({ ...value, address: event.target.value })} />
    </div>
    {([
      ["rules", "Regolamento", 10000],
      ["notes", "Note del torneo", 5000],
    ] as const).map(([key, label, maxLength]) => (
      <details key={key} className="rounded-lg border p-3">
        <DisclosureSummary className="text-sm font-medium">{label}</DisclosureSummary>
        <Textarea className="mt-2" aria-label={label} maxLength={maxLength} value={value[key] ?? ""} onChange={event => onChange({ ...value, [key]: event.target.value })} />
      </details>
    ))}
    {accessKeys.map(key => (
      <details key={key} className="rounded-lg border p-3">
        <DisclosureSummary className="text-sm font-medium">{tournamentAccessLabels[key]}</DisclosureSummary>
        <div className="mt-2 space-y-2">
          <div className="space-y-1">
            <Label htmlFor={`${id}-${key}-directions`}>Indicazioni</Label>
            <Textarea id={`${id}-${key}-directions`} maxLength={2000} value={value[key]?.directions ?? ""}
              onChange={event => onChange({ ...value, [key]: { ...value[key], directions: event.target.value } })} />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${id}-${key}-address`}>Indirizzo (facoltativo)</Label>
            <Input id={`${id}-${key}-address`} maxLength={500} value={value[key]?.address ?? ""}
              onChange={event => onChange({ ...value, [key]: { ...value[key], address: event.target.value } })} />
          </div>
        </div>
      </details>
    ))}
  </fieldset>;
}

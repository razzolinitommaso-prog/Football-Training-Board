import { useState } from "react";
import { trainingLocalDate } from "@workspace/api-zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { eventParty, euroCents, familyApi, shortDay, type EventPartyCounts } from "@/lib/family-actions";
import type { CalendarAppointment, FamilyEventReply } from "@/lib/calendar-appointments";

export function FamilyEventReplyForm({ event, onReply }: { event: CalendarAppointment; onReply: (reply:FamilyEventReply) => void }) {
  const [counts,setCounts] = useState<EventPartyCounts>(event.familyReply?.counts ?? { athlete:1 });
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState("");
  const deadline = event.familyReplyDeadline;
  if (!deadline) return null;
  const closed = trainingLocalDate() > deadline;
  const meal = event.category === "cena";
  const total = eventParty.reduce((sum,[key]) => sum + (counts[key] ?? 0),0);
  const amount = eventParty.reduce((sum,[key]) => sum + (counts[key] ?? 0) * (event.familyPrices?.[key] ?? 0),0);
  const missingPrice = eventParty.some(([key]) => (counts[key] ?? 0) > 0 && event.familyPrices?.[key] == null);
  async function save(attending: boolean) {
    setSaving(true); setError("");
    try { onReply(await familyApi<FamilyEventReply>(`/parent/calendar-extra-events/${event.id}/reply`,"PUT",{ attending, counts })); }
    catch (error) { setError(error instanceof Error ? error.message : "Risposta non salvata."); }
    finally { setSaving(false); }
  }
  return <div className="mt-3 space-y-3 border-t pt-3">
    <p className="text-sm font-semibold">Adesione entro il {shortDay(deadline)}</p>
    {event.familyReply && <p role="status" className="text-sm">{event.familyReply.attending ? "Partecipazione confermata" : "Non partecipi"}{event.familyReply.attending && meal && ` · ${Object.values(event.familyReply.counts).reduce((sum, count) => sum + count, 0)} persone`}</p>}
    {meal && <div className="grid gap-2 sm:grid-cols-2">{eventParty.map(([key,label]) => <label key={key} className="min-w-0 space-y-1 text-xs">
      <span>{label} · {event.familyPrices?.[key] == null ? "Tariffa non indicata" : euroCents(event.familyPrices[key]!)}</span>
      <Input type="number" min={0} max={100} step={1} value={counts[key] ?? 0} disabled={closed || saving}
        onChange={event => setCounts(current => ({...current,[key]:Number(event.target.value)}))} />
    </label>)}</div>}
    {meal && <p className="text-sm">{total} partecipanti · {missingPrice ? "Totale parziale " : "Totale "}{euroCents(amount)}</p>}
    {closed ? <p className="text-sm text-muted-foreground">Adesioni chiuse</p> : <div className="flex flex-wrap gap-2">
      <Button type="button" size="sm" disabled={saving || (meal && (!total || eventParty.some(([key]) => !Number.isInteger(counts[key] ?? 0) || (counts[key] ?? 0) < 0 || (counts[key] ?? 0) > 100)))} onClick={() => void save(true)}>Partecipo</Button>
      <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => void save(false)}>Non partecipo</Button>
    </div>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>;
}

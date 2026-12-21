import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { DisclosureSummary } from "@/components/ui/disclosure-summary";
import { eventParty, euroToCents, familyApi, type EventPartyCounts, type EventPartyKey } from "@/lib/family-actions";

export type EventFamilyDraft = { required:boolean; deadline:string; prices:Partial<Record<EventPartyKey,string>> };
export const emptyEventFamilyDraft: EventFamilyDraft = { required:false,deadline:"", prices:{} };
export const serializeEventFamilyDraft = (value:EventFamilyDraft) => ({
  familyReplyDeadline:value.deadline || null,
  requiresAvailability:value.required||Boolean(value.deadline),
  familyPrices:Object.fromEntries(Object.entries(value.prices).filter(([,price]) => price !== "").map(([key,price]) => [key,euroToCents(price)])),
});

export function EventFamilyFields({ value, onChange, dinner, latest, disabled }: {
  value:EventFamilyDraft; onChange:(value:EventFamilyDraft) => void; dinner:boolean; latest:string; disabled?:boolean;
}) {
  return <div className="space-y-3">
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={value.required||!!value.deadline} disabled={disabled} onChange={event=>onChange({...value,required:event.target.checked,deadline:event.target.checked?value.deadline:""})}/> Richiedi risposta obbligatoria sulla disponibilità</label>
    {(value.required||value.deadline)&&<label className="block space-y-1 text-sm"><span>Scadenza risposta (facoltativa)</span>
      <Input type="date" disabled={disabled} max={latest || undefined} value={value.deadline}
        onChange={event => onChange({...value,deadline:event.target.value})} />
    </label>}
    {dinner && <div className="grid gap-3 sm:grid-cols-2">{eventParty.map(([key,label]) => <label key={key} className="space-y-1 text-sm">
      <span>{label} (€)</span><Input type="number" disabled={disabled} min="0" max="1000" step="0.01"
        value={value.prices[key] ?? ""} onChange={event => onChange({...value, prices:{...value.prices,[key]:event.target.value}})} />
    </label>)}</div>}
  </div>;
}

export type OrganizerEvent = {
  id:number; title:string; category:string; dateFrom:string; targetAudience?:string;
  familyReplyDeadline?:string | null; familyPrices?:EventPartyCounts | null;
  requiresAvailability?:number;
  familyReplies?: { playerId:number; player:string; attending:boolean; counts:EventPartyCounts }[];
  memberReplies?: {occurrence:string;member:string;status:string;reason:string|null}[];
};

export function OrganizerEventAdhesions({ event, onSaved }: { event:OrganizerEvent; onSaved:() => void }) {
  const [draft,setDraft] = useState<EventFamilyDraft>(() => ({
    required:!!event.requiresAvailability||!!event.familyReplyDeadline,
    deadline:event.familyReplyDeadline ?? "",
    prices:Object.fromEntries(Object.entries(event.familyPrices ?? {}).map(([key,value]) => [key,(value/100).toFixed(2)])),
  }));
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const [error,setError] = useState("");
  const replies = event.familyReplies ?? [];
  const yes = replies.filter(reply => reply.attending);
  async function save() {
    setBusy(true);setError("");setMessage("");
    try {
      await familyApi(`/calendar-extra-events/${event.id}/family`,"PATCH",serializeEventFamilyDraft(draft));
      setMessage("Adesioni aggiornate.");onSaved();
    } catch (error) { setError(error instanceof Error ? error.message : "Impostazioni non salvate."); }
    finally { setBusy(false); }
  }
  return <details className="rounded-xl border bg-card">
    <DisclosureSummary className="p-3 text-sm font-medium">{event.title} · {event.dateFrom.split("-").reverse().join("/")}</DisclosureSummary>
    <div className="space-y-3 border-t p-3">
      <form className="space-y-2" onSubmit={event => {event.preventDefault();void save();}}>
        <EventFamilyFields value={draft} onChange={setDraft} dinner={event.category === "cena"} latest={event.dateFrom} disabled={busy}/>
        <Button size="sm" disabled={busy}>Salva adesioni e tariffe</Button>
      </form>
      {message && <p role="status" className="text-sm">{message}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {event.targetAudience!=="staff"&&<p className="text-sm">Famiglie · {yes.length} aderenti · {replies.length - yes.length} rinunce</p>}
      {event.category === "cena" && <ul className="flex flex-wrap gap-3 text-sm">{eventParty.map(([key,label]) => <li key={key}>{label} · {yes.reduce((sum,reply) => sum+(reply.counts[key] ?? 0),0)}</li>)}</ul>}
      {!!replies.length && <ul className="divide-y border-t text-sm">{replies.map(reply => <li key={reply.playerId} className="py-2">
        {reply.player} · {reply.attending ? Object.values(reply.counts).reduce((sum,count) => sum+count,0) + " partecipanti" : "Non partecipa"}
      </li>)}</ul>}
      {!!event.memberReplies?.length&&<div className="space-y-1 border-t pt-2 text-sm"><p className="font-medium">Risposte membri</p><ul className="divide-y">{event.memberReplies.map((reply,index)=><li className="py-2" key={`${reply.occurrence}:${index}`}>{reply.member} · {reply.status==="available"?"Disponibile":"Non disponibile"}{reply.reason?` · ${reply.reason}`:""}{reply.occurrence.split(":").length>2?` · ${reply.occurrence.split(":")[2].split("-").reverse().join("/")}`:""}</li>)}</ul></div>}
    </div>
  </details>;
}

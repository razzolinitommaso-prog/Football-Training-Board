import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { canManageFieldLayouts, FieldSpacePlanSchema, misplacedTournamentPitches, tournamentPitchGrid, trainingLocalDate, type FieldSpaceActivity, type FieldSpacePlan, type TournamentFieldLayout } from "@workspace/api-zod";
import { useAuth } from "@/hooks/use-auth";
import { withApi } from "@/lib/api-base";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import TournamentFieldBoard, { TournamentFieldMap } from "@/pages/calendari/TournamentFieldBoard";
import { ActionableAlert } from "@/components/ActionableAlert";

type Day = { activities: FieldSpaceActivity[]; plans: FieldSpacePlan[] };
type Draft = Omit<FieldSpacePlan, "layout"> & { layout: TournamentFieldLayout | null };
async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(withApi(`/api${path}`), { method, credentials: "include", ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(Error(data.error ?? "Operazione non riuscita. Riprova."), { data });
  return data;
}
const sections: Record<string,string> = { scuola_calcio: "Scuola Calcio", settore_giovanile: "Settore Giovanile", prima_squadra: "Prima Squadra" };
const newDraft = (date: string): Draft => ({ date, facility: "", startTime: "15:00", endTime: "17:00", layout: null, assignments: [] });

export default function FieldPlanning() {
  const { role, club, user } = useAuth();
  const manage = canManageFieldLayouts(role);
  const [date, setDate] = useState(() => new URLSearchParams(location.search).get("date") || trainingLocalDate());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [section, setSection] = useState("");
  const [error, setError] = useState("");
  const client = useQueryClient();
  const key = ["field-planning", club?.id, user?.id, role, date];
  const query = useQuery({ queryKey: key, queryFn: () => request<Day>(`/field-planning?date=${date}`), enabled: !!club && !!date });
  const refresh = () => { setDraft(null); setError(""); client.invalidateQueries({ queryKey: key }); client.invalidateQueries({ queryKey:["field-activity"] }); };
  const save = useMutation({ meta:{inlineActionableError:true}, mutationFn: (plan: FieldSpacePlan) => request("/field-planning", "PUT", plan), onSuccess: refresh, onError: (e: Error) => setError(e.message) });
  const remove = useMutation({ mutationFn: (plan: FieldSpacePlan) => request(`/field-planning/${plan.id}?revision=${plan.revision}`, "DELETE"), onSuccess: refresh, onError: (e: Error) => setError(e.message) });
  const events = query.data?.activities ?? [];
  const planEvents = draft ? events.filter(event => event.startTime < draft.endTime && (!event.endTime || event.endTime > draft.startTime) && (event.endTime || event.startTime >= draft.startTime)) : [];
  const pitches = draft?.layout ? tournamentPitchGrid(draft.layout).pitches : [];
  const updateAssignment = (activityKey: string, number: number) => {
    if (!draft) return;
    const assignment = draft.assignments.find(a => a.activityKey === activityKey);
    const previous = assignment?.fieldNumbers ?? [];
    const numbers = previous.includes(number) ? previous.filter(n => n !== number) : [...previous, number];
    setDraft({ ...draft, assignments: [...draft.assignments.filter(a => a.activityKey !== activityKey), ...(numbers.length ? [{ activityKey, fieldNumbers: numbers, lockerRoom: assignment?.lockerRoom }] : [])] });
  };
  return <main className="mx-auto max-w-6xl space-y-5 p-3 sm:p-6">
    <header className="space-y-1"><h1 className="text-2xl font-bold">Disposizione campi</h1><p className="text-sm text-muted-foreground">Allenamenti e partite in casa, per impianto e fascia oraria.</p></header>
    <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3">
      <label className="space-y-1 text-sm">Data<Input type="date" value={date} onChange={event => { if (event.target.value) { setDate(event.target.value); setDraft(null); setError(""); } }} /></label>
      <label className="space-y-1 text-sm">Settore<select className="block h-10 rounded-md border bg-background px-2" value={section} onChange={event => setSection(event.target.value)}><option value="">Tutti i settori</option>{Object.entries(sections).map(([id,name]) => <option key={id} value={id}>{name}</option>)}</select></label>
      {manage && <Button onClick={() => { setDraft(newDraft(date)); setError(""); }}>Nuova disposizione</Button>}
    </div>
    {query.isLoading && <p role="status">Caricamento attività…</p>}
    {query.isError && <p role="alert" className="text-destructive">{query.error.message}</p>}
    {error && (save.error?.message===error ? <ActionableAlert error={save.error} onAction={action=>{const target=action.href?.split("#")[1];if(!target)return;const scroll=()=>document.getElementById(target)?.scrollIntoView({block:"center",behavior:"smooth"});if(document.getElementById(target))scroll();else void query.refetch().then(()=>requestAnimationFrame(scroll));}}/> : <p role="alert" className="text-destructive">{error}</p>)}
    {draft && <section className="space-y-4 rounded-xl border bg-card p-3 sm:p-5">
      <h2 className="text-lg font-semibold">{draft.id ? "Modifica disposizione" : "Nuova disposizione"}</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="col-span-2 space-y-1 text-sm">Impianto<Input value={draft.facility} onChange={e => setDraft({ ...draft, facility: e.target.value })} placeholder="Nome del campo sportivo" /></label>
        <label className="space-y-1 text-sm">Dalle<Input type="time" value={draft.startTime} onChange={e => setDraft({ ...draft, startTime: e.target.value })} /></label>
        <label className="space-y-1 text-sm">Alle<Input type="time" value={draft.endTime} onChange={e => setDraft({ ...draft, endTime: e.target.value })} /></label>
      </div>
      <TournamentFieldBoard layout={draft.layout} onChange={layout => { const count = layout ? tournamentPitchGrid(layout).pitches.length : 0; setDraft({ ...draft, layout, assignments: draft.assignments.map(a => ({ ...a, fieldNumbers: a.fieldNumbers.filter(number => number <= count) })).filter(a => a.fieldNumbers.length) }); }} />
      <h3 className="font-semibold">Assegna gli spazi</h3>
      {planEvents.filter(e => !section || e.section === section).map(event => <div key={event.key} className="space-y-2 border-b pb-3">
        <div className="font-medium">{event.title}</div><p className="text-sm text-muted-foreground">{event.startTime}{event.endTime ? `–${event.endTime}` : " · termine da definire nella fascia"}{event.location ? ` · ${event.location}` : ""}</p>
        <div className="flex flex-wrap gap-2">{pitches.map((pitch,index) => {const selected = draft.assignments.some(a => a.activityKey === event.key && a.fieldNumbers.includes(index + 1)); const busy = draft.assignments.some(a => a.activityKey !== event.key && a.fieldNumbers.includes(index + 1)); return <Button key={pitch.name} type="button" size="sm" variant={selected ? "default" : "outline"} disabled={busy} aria-pressed={selected} onClick={() => updateAssignment(event.key,index+1)}>{pitch.name}</Button>;})}</div>
        {draft.assignments.some(a => a.activityKey === event.key) && <label className="block max-w-xs space-y-1 text-sm">Spogliatoio<Input value={draft.assignments.find(a => a.activityKey === event.key)?.lockerRoom ?? ""} placeholder={event.lockerRoom || "Numero o nome dello spogliatoio"} maxLength={100} onChange={e => setDraft({...draft, assignments:draft.assignments.map(a=>a.activityKey===event.key?{...a,lockerRoom:e.target.value}:a)})}/></label>}
      </div>)}
      {!planEvents.length && <p className="text-sm text-muted-foreground">Nessuna attività nella fascia scelta.</p>}
      {draft.assignments.some(a => !planEvents.some(e => e.key === a.activityKey)) && <Button variant="outline" onClick={() => setDraft({ ...draft, assignments: draft.assignments.filter(a => planEvents.some(e => e.key === a.activityKey)) })}>Rimuovi assegnazioni fuori fascia</Button>}
      <div className="flex flex-wrap gap-2"><Button disabled={save.isPending} onClick={() => {const parsed = FieldSpacePlanSchema.safeParse(draft); if (!parsed.success || !draft.layout || !pitches.length || misplacedTournamentPitches(draft.layout).size) { setError("Controlla impianto, orari e disposizione dei campi."); return; } save.mutate(parsed.data);}}>Salva disposizione</Button><Button variant="outline" onClick={() => setDraft(null)}>Annulla</Button></div>
    </section>}
    <section className="space-y-3"><h2 className="text-lg font-semibold">Disposizioni della giornata</h2>
      {query.data?.plans.map(plan => <article key={plan.id} id={`field-plan-${plan.id}`} className="space-y-3 rounded-xl border bg-card p-3 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-semibold">{plan.facility}</h3><p className="text-sm text-muted-foreground">{plan.startTime}–{plan.endTime}</p></div>{manage && <div className="flex gap-2"><Button variant="outline" size="sm" onClick={() => { setDraft(plan); setError(""); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Modifica</Button><Button variant="outline" size="sm" disabled={remove.isPending} onClick={() => { if (window.confirm("Annullare questa disposizione?")) remove.mutate(plan); }}>Annulla disposizione</Button></div>}</div>
        <TournamentFieldMap layout={plan.layout} />
        {plan.assignments.map(assignment => <div key={assignment.activityKey} className="flex flex-wrap justify-between gap-2 border-t pt-2 text-sm"><span>{events.find(event => event.key === assignment.activityKey)?.title ?? "Attività modificata o annullata"}</span><div className="text-right"><strong>{assignment.fieldNumbers.map(number => `Campo ${number}`).join(", ")}</strong>{(assignment.lockerRoom || events.find(event => event.key===assignment.activityKey)?.lockerRoom) && <p className="text-muted-foreground">Spogliatoio {assignment.lockerRoom || events.find(event=>event.key===assignment.activityKey)?.lockerRoom}</p>}</div></div>)}
      </article>)}
      {query.data && !query.data.plans.length && <p className="text-sm text-muted-foreground">Nessuna disposizione salvata.</p>}
    </section>
    <section className="space-y-2"><h2 className="text-lg font-semibold">Attività della giornata</h2>{events.filter(e => !section || e.section === section).map(event => <div key={event.key} className="rounded-lg border bg-card p-3 text-sm"><div className="font-medium">{event.startTime} · {event.title}</div><span className="text-muted-foreground">{event.location ?? "Impianto da definire"}{event.endTime ? ` · fine ${event.endTime}` : ""}</span></div>)}</section>
  </main>;
}

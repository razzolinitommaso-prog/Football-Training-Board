import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { extraTimeCatalog } from "@workspace/api-zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollableSelect } from "@/components/ui/scrollable-select";
import { familyApi, shortDay } from "@/lib/family-actions";
import type { ExtraTimeRequest } from "@/components/extra-time";

type Team = { id: number; name: string; section: string; assigned: boolean };
const sections: Record<string, string> = { scuola_calcio: "Scuola Calcio", settore_giovanile: "Settore Giovanile", prima_squadra: "Prima Squadra" };

export function ExtraTimeCoachSettings({ userId }: { userId: number }) {
  const client = useQueryClient();
  const path = `/extra-time/coaches/${userId}`;
  const key = [path];
  const teams = useQuery({ queryKey: key, queryFn: () => familyApi<Team[]>(path) });
  const [draft, setDraft] = useState<number[]>();
  const [saved, setSaved] = useState(false);
  const selected = draft ?? teams.data?.filter(team => team.assigned).map(team => team.id) ?? [];
  const save = useMutation({
    mutationFn: () => familyApi(path, "PUT", { teamIds: selected }),
    onSuccess: async () => {
      await Promise.all([client.invalidateQueries({ queryKey: key }),client.invalidateQueries({ queryKey: ["/api/extra-time/requests"] })]);
      setDraft(undefined);
      setSaved(true);
    },
  });
  return <fieldset className="space-y-2 rounded-lg border p-3">
    <legend className="px-1 text-sm font-medium">Extra Time</legend>
    {teams.isPending && <p className="text-sm">Caricamento annate…</p>}
    {teams.data && <>
      <p className="text-sm text-muted-foreground">Seleziona le annate per cui il mister può ricevere richieste.</p>
      <div className="max-h-44 space-y-1 overflow-y-auto">
        {teams.data.map(team => <label key={team.id} className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={selected.includes(team.id)} disabled={save.isPending} onChange={event => {
            setSaved(false);
            setDraft(event.target.checked ? [...selected,team.id] : selected.filter(id => id !== team.id));
          }} />
          {team.name} · {sections[team.section] ?? team.section}
        </label>)}
      </div>
      <Button type="button" size="sm" disabled={!draft || save.isPending} onClick={() => save.mutate()}>Salva abilitazione Extra Time</Button>
    </>}
    {saved && <p role="status" className="text-sm text-primary">Abilitazione salvata.</p>}
    {(teams.error || save.error) && <p role="alert" className="text-sm text-destructive">{(save.error ?? teams.error)?.message}</p>}
  </fieldset>;
}

export function ExtraTimeCoachDashboard({ scope }: { scope: string }) {
  const client = useQueryClient();
  const path = "/extra-time/coach/requests";
  const key = [path, scope];
  const inbox = useQuery({
    queryKey: key,
    queryFn: () => familyApi<{ enabled: boolean; requests: (ExtraTimeRequest & { confirmed: boolean })[] }>(path),
    refetchInterval: 30000,
  });
  const answer = useMutation({
    mutationFn: ({ id, available }: { id: number; available: boolean }) => familyApi(`${path}/${id}`, "PATCH", { available }),
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });
  if (!inbox.data?.enabled) return null;
  return <section className="space-y-2 rounded-xl border bg-card p-4">
    <h2 className="font-semibold">Extra Time</h2>
    {!inbox.data.requests.length && <p className="text-sm text-muted-foreground">Nessuna richiesta da gestire.</p>}
    {inbox.data.requests.map(row => <article key={row.id} className="space-y-1 border-t pt-2 text-sm">
      <p className="font-medium">{row.playerName} · {row.teamName}</p>
      <p>{extraTimeCatalog.find(formula => formula.id === row.formula)?.name ?? row.formula}</p>
      {row.slotDay && <p>{shortDay(row.slotDay)} · {row.slotTime} · {row.slotSpace}</p>}
      {row.availability && <p className="whitespace-pre-wrap break-words">{row.availability}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {row.confirmed ? <span className="text-primary">Disponibilità confermata</span> :
          <Button size="sm" disabled={answer.isPending} onClick={() => answer.mutate({ id:row.id,available:true })}>Conferma disponibilità</Button>}
        <Button size="sm" variant="outline" disabled={answer.isPending} onClick={() => answer.mutate({ id:row.id,available:false })}>Non disponibile</Button>
      </div>
    </article>)}
    {answer.error && <p role="alert" className="text-sm text-destructive">{answer.error.message}</p>}
  </section>;
}

export function ExtraTimeDispatch({ row, onSaved }: { row: ExtraTimeRequest; onSaved: () => void }) {
  const [target, setTarget] = useState(row.targetCoachId ? String(row.targetCoachId) : "");
  const [day, setDay] = useState(row.slotDay ?? "");
  const [time, setTime] = useState(row.slotTime ?? "");
  const [space, setSpace] = useState(row.slotSpace ?? "");
  const save = useMutation({
    mutationFn: () => familyApi(`/extra-time/requests/${row.id}/schedule`, "PATCH", {
      targetCoachId: target ? Number(target) : null, day, time, space,
    }),
    onSuccess: onSaved,
  });
  return <div className="space-y-2 rounded-lg border p-2">
    <label className="block text-sm">Invia a
      <ScrollableSelect className="mt-1 w-full" value={target} onValueChange={setTarget}>
        <option value="">Tutti i mister abilitati</option>
        {row.coaches?.map(coach => <option key={coach.id} value={coach.id} disabled={coach.declined}>
          {coach.name}{coach.declined ? " · Non disponibile" : ""}
        </option>)}
      </ScrollableSelect>
    </label>
    <div className="grid gap-2 sm:grid-cols-3">
      <label className="text-sm">Giorno <Input type="date" value={day} onChange={event => setDay(event.target.value)} /></label>
      <label className="text-sm">Orario <Input type="time" value={time} onChange={event => setTime(event.target.value)} /></label>
      <label className="text-sm">Spazio <Input maxLength={100} value={space} onChange={event => setSpace(event.target.value)} /></label>
    </div>
    <Button size="sm" type="button" onClick={() => save.mutate()} disabled={save.isPending || !row.coaches?.some(coach => !coach.declined)}>
      {row.sent ? "Aggiorna invio" : "Inoltra richiesta"}
    </Button>
    {save.isSuccess && <p role="status" className="text-sm text-primary">Invio salvato.</p>}
    {save.error && <p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
  </div>;
}

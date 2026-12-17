import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { extraTimeCatalog } from "@workspace/api-zod";
import { ExtraTimeCatalog, type ExtraTimeRequest } from "@/components/extra-time";
import { Button } from "@/components/ui/button";
import { ScrollableSelect } from "@/components/ui/scrollable-select";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { familyApi } from "@/lib/family-actions";

const path = "/parent/extra-time-requests";

export default function ParentExtraTime() {
  const { club, user } = useAuth();
  const client = useQueryClient();
  const key = [path, club?.id, user?.id];
  const [formulaId, setFormulaId] = useState("");
  const [availability, setAvailability] = useState("");
  const [preferredCoachId, setPreferredCoachId] = useState("");
  const [feedback, setFeedback] = useState("");
  const formula = extraTimeCatalog.find(item => item.id === formulaId);
  const requests = useQuery({ queryKey: key, queryFn: () => familyApi<ExtraTimeRequest[]>(path) });
  const coaches = useQuery({ queryKey: ["/parent/extra-time-coaches",club?.id,user?.id],
    queryFn: () => familyApi<{ id: number; name: string }[]>("/parent/extra-time-coaches") });
  const save = useMutation({
    mutationFn: (cancelId?: number) => cancelId === undefined
      ? familyApi(path, "POST", { formula: formulaId, availability, preferredCoachId: preferredCoachId ? Number(preferredCoachId) : null })
      : familyApi(`${path}/${cancelId}`, "DELETE"),
    onSuccess: async (_result, cancelId) => {
      setFeedback(cancelId === undefined ? "Richiesta inviata alla Segreteria." : "Richiesta ritirata.");
      setFormulaId("");
      setAvailability("");
      setPreferredCoachId("");
      await client.invalidateQueries({ queryKey: key });
    },
  });
  return <div className="mx-auto max-w-2xl space-y-5">
    <h1 className="text-2xl font-bold">Extra Time</h1>
    <ExtraTimeCatalog select={id => {
      if (save.isPending) return;
      save.reset();
      setFeedback("");
      setFormulaId(id);
      const existing = requests.data?.find(row => row.formula === id && !row.packageId);
      setAvailability(existing?.availability ?? "");
      setPreferredCoachId(existing?.preferredCoachId ? String(existing.preferredCoachId) : "");
    }} />
    {formula && <form className="space-y-3 rounded-xl border bg-card p-4" onSubmit={event => {
      event.preventDefault();
      if (!save.isPending) save.mutate(undefined);
    }}>
      <h2 className="font-semibold">{formula.name}</h2>
      <p className="text-sm text-muted-foreground">{formula.min > 1
        ? "La Segreteria ti contatterà quando ci saranno abbastanza atleti per formare un gruppo."
        : "La Segreteria confermerà giorno e orario della lezione."}</p>
      <label className="block space-y-1 text-sm">
        <span>Giorni e orari disponibili (facoltativo)</span>
        <Textarea value={availability} disabled={save.isPending} maxLength={500}
          onChange={event => setAvailability(event.target.value)} />
      </label>
      {!!coaches.data?.length && <label className="block space-y-1 text-sm">
        <span>Mister preferito (facoltativo)</span>
        <ScrollableSelect className="w-full" value={preferredCoachId} onValueChange={setPreferredCoachId} disabled={save.isPending}>
          <option value="">Nessuna preferenza</option>
          {coaches.data.map(coach => <option key={coach.id} value={coach.id}>{coach.name}</option>)}
        </ScrollableSelect>
        <span className="block text-muted-foreground">La Segreteria assegna il mister in base alle disponibilità.</span>
      </label>}
      <Button type="submit" disabled={save.isPending}>{formula.min > 1 ? "Conferma iscrizione" : "Invia richiesta"}</Button>
    </form>}
    {feedback && <p role="status" className="text-sm text-primary">{feedback}</p>}
    {(requests.error || save.error) && <p role="alert" className="text-sm text-destructive">{(save.error ?? requests.error)?.message}</p>}
    <section className="space-y-2 rounded-xl border bg-card p-4">
      <h2 className="font-semibold">Le mie richieste</h2>
      {requests.data?.length === 0 && <p className="text-sm text-muted-foreground">Nessuna richiesta inviata.</p>}
      {requests.data?.map(row => {
        const entry = extraTimeCatalog.find(item => item.id === row.formula);
        return <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
          <div>
            <p className="text-sm font-medium">{entry?.name ?? row.formula}</p>
            <p className="text-sm text-muted-foreground">{row.packageId ? "Confermata" : entry && entry.min > 1 ? "In lista d’attesa" : "In attesa di conferma"}</p>
            {row.preferredCoachName && <p className="text-sm">Mister preferito · {row.preferredCoachName}</p>}
            {row.packageId && row.slotDay && <p className="text-sm">{row.slotDay.split("-").reverse().join("/")} · {row.slotTime} · {row.slotSpace}</p>}
            {row.availability && <p className="whitespace-pre-wrap break-words text-sm">{row.availability}</p>}
          </div>
          {!row.packageId && <Button type="button" size="sm" variant="outline" disabled={save.isPending}
            onClick={() => save.mutate(row.id)}>Ritira richiesta</Button>}
        </div>;
      })}
    </section>
  </div>;
}

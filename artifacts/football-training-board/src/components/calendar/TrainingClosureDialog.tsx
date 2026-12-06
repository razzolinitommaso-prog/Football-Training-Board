import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { withApi } from "@/lib/api-base";

type Preview = {
  signature: string;
  preview: { teamId: number; date: string; start: string; end: string; teams: string[] }[];
};

export function TrainingClosureDialog({ day, teams, onClose }: {
  day: string;
  teams: { id: number; name: string }[];
  onClose: () => void;
}) {
  const [from, setFrom] = useState(day);
  const [to, setTo] = useState(day);
  const [reason, setReason] = useState("");
  const [all, setAll] = useState(true);
  const [selected, setSelected] = useState<number[]>([]);
  const [preview, setPreview] = useState<Preview>();
  const { toast } = useToast();
  const client = useQueryClient();
  const teamIds = all ? teams.map(team => team.id) : selected;
  const mutation = useMutation({
    mutationFn: async (confirmation?: string): Promise<Preview | { count: number }> => {
      const response = await fetch(withApi("/api/training-calendar-overrides/closure"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from, to, reason, teamIds, confirmation }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Impossibile aggiornare il calendario.");
      return result;
    },
    onSuccess: async result => {
      if ("preview" in result) {
        setPreview(result);
        return;
      }
      await Promise.all([
        client.invalidateQueries({ queryKey: ["/api/training-calendar-overrides"] }),
        client.invalidateQueries({ queryKey: ["/api/training-sessions"] }),
        client.invalidateQueries({ queryKey: ["/api/club/notifications"] }),
      ]);
      toast({ title: "Sospensione salvata", description: `${result.count} allenamenti annullati.` });
      onClose();
    },
  });
  const busy = mutation.isPending;

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Sospendi allenamenti</DialogTitle>
          <DialogDescription>Indica il periodo e le annate. Per un solo giorno, usa la stessa data nei due campi.</DialogDescription>
        </DialogHeader>
        <fieldset className="space-y-4" disabled={busy || !!preview}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <Label htmlFor="closure-from">Dal</Label>
              <Input id="closure-from" type="date" value={from} onChange={event => {
                setFrom(event.target.value);
                if (event.target.value > to) setTo(event.target.value);
              }} />
            </div>
            <div className="min-w-0 space-y-1">
              <Label htmlFor="closure-to">Al</Label>
              <Input id="closure-to" type="date" min={from} value={to} onChange={event => setTo(event.target.value)} />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="closure-reason">Motivo</Label>
            <Input id="closure-reason" value={reason} maxLength={240} placeholder="Es. vacanze natalizie o allerta meteo" onChange={event => setReason(event.target.value)} />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="closure-all" checked={all} onCheckedChange={checked => setAll(checked === true)} />
            <Label htmlFor="closure-all">Tutte le annate di questo calendario</Label>
          </div>
          {!all && <div className="grid gap-2 sm:grid-cols-2">
            {teams.map(team => <label key={team.id} className="flex items-center gap-2 rounded-md border p-2 text-sm">
              <Checkbox checked={selected.includes(team.id)} onCheckedChange={checked =>
                setSelected(ids => checked ? [...ids, team.id] : ids.filter(id => id !== team.id))
              } />
              {team.name}
            </label>)}
          </div>}
        </fieldset>
        {preview && <div className="space-y-2">
          <p className="font-medium">{preview.preview.length ? `${preview.preview.length} allenamenti da annullare` : "Nessun allenamento da annullare nel periodo."}</p>
          {!!preview.preview.length && <ul className="max-h-48 divide-y overflow-y-auto rounded-md border px-3 text-sm">
            {preview.preview.map(item => <li className="py-2" key={`${item.teamId}|${item.date}|${item.start}`}>
              <div>{item.date.split("-").reverse().join("/")} · {item.start}–{item.end}</div>
              <div className="text-muted-foreground">{item.teams.join(" · ")}</div>
            </li>)}
          </ul>}
        </div>}
        {mutation.error && <p role="alert" className="text-sm text-destructive">{mutation.error.message}</p>}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={() => {
            if (preview) { setPreview(undefined); mutation.reset(); } else onClose();
          }}>{preview ? "Rivedi selezione" : "Chiudi"}</Button>
          {preview ? (
            <Button type="button" variant="destructive" disabled={busy || !preview.preview.length} onClick={() => mutation.mutate(preview.signature)}>Conferma annullamento</Button>
          ) : (
            <Button type="button" disabled={busy || !from || !to || to < from || !reason.trim() || !teamIds.length} onClick={() => mutation.mutate(undefined)}>Vedi anteprima</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

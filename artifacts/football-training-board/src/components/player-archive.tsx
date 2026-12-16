import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ScrollableSelect } from "@/components/ui/scrollable-select";
import { familyApi } from "@/lib/family-actions";
import { downloadExport } from "@/lib/export-download";
import { useAuth } from "@/hooks/use-auth";

const labels: Record<string,string> = {
  documents:"Documenti", registration:"Tesseramento", attendance:"Presenze e condotta", payments:"Quote e versamenti",
  kit:"Dotazione Kit", kitDeliveries:"Consegne Kit", kitOrders:"Ordini Kit", fitness:"Valutazioni e misure",
  matches:"Convocazioni e minutaggi", motorTests:"Test motori", teams:"Annate", profileHistory:"Storico della scheda",
  extraTime:"Extra Time", firstName:"Nome", lastName:"Cognome", dateOfBirth:"Data di nascita", taxCode:"Codice fiscale",
  parentFirstName:"Nome genitore", parentLastName:"Cognome genitore", parentEmail:"Email genitore", parentPhone:"Telefono genitore",
  date:"Data", team:"Squadra", season:"Stagione", name:"Nome", status:"Stato", opponent:"Avversario", minutes:"Minuti",
  amount:"Importo", title:"Titolo", type:"Tipo", expiryDate:"Scadenza", conduct:"Condotta",
};

type Source = { club:string; exportedAt:string };
type Candidate = { id:number; firstName:string; lastName:string; dateOfBirth?:string };
type Preview = {
  profile: Record<string,unknown>;
  players: Candidate[];
  teams: { id:number; name:string; section:string }[];
  sources: { source:Source; counts:Record<string,number> }[];
};

export function ImportPlayerArchive() {
  const [open,setOpen] = useState(false);
  const [file,setFile] = useState<unknown>();
  const [preview,setPreview] = useState<Preview>();
  const [playerId,setPlayerId] = useState("");
  const [teamId,setTeamId] = useState("");
  const [message,setMessage] = useState("");
  const cache = useQueryClient();
  const inspect = useMutation({
    mutationFn: async (input: File) => {
      if (input.size > 64 * 1024 * 1024) throw Error("L’archivio supera 64 MB.");
      const parsed: unknown = JSON.parse(await input.text());
      const result = await familyApi<Preview>("/player-archive/preview", "POST", { file:parsed });
      return { parsed,result };
    },
    onSuccess: ({ parsed,result }) => {
      setFile(parsed); setPreview(result);
      setPlayerId(result.players.length === 1 ? String(result.players[0].id) : "");
    },
  });
  const save = useMutation({
    mutationFn: () => familyApi("/player-archive/import","POST",{ file, playerId:playerId ? Number(playerId) : null, teamId:teamId ? Number(teamId) : null }),
    onSuccess: () => {
      setOpen(false);
      setMessage("Archivio importato. Apri la scheda del giocatore per consultare lo storico di provenienza.");
      void cache.invalidateQueries({ queryKey:["/api/players"] });
      void cache.invalidateQueries({ queryKey:["player-archive-history"] });
    },
  });
  return <>
    <Button type="button" variant="outline" onClick={() => {
      setFile(undefined); setPreview(undefined); setPlayerId(""); setTeamId(""); setMessage("");
      inspect.reset(); save.reset(); setOpen(true);
    }}>Importa archivio FTB</Button>
    {message && <p role="status" className="text-sm">{message}</p>}
    <Dialog open={open} onOpenChange={value => { if (!inspect.isPending && !save.isPending) setOpen(value); }}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Importa archivio giocatore FTB</DialogTitle></DialogHeader>
        <Input aria-label="Archivio FTB" type="file" accept=".json,application/json" disabled={inspect.isPending || save.isPending}
          onChange={event => {
            const input = event.target.files?.[0];
            setPreview(undefined); setFile(undefined); setPlayerId(""); setTeamId(""); save.reset();
            if (input) inspect.mutate(input);
          }} />
        {inspect.isPending && <p role="status">Lettura archivio…</p>}
        {preview && <div className="space-y-3">
          <h3 className="font-semibold">{String(preview.profile.firstName)} {String(preview.profile.lastName)}</h3>
          <details className="rounded border p-2 text-sm"><summary>Dati anagrafici e recapiti</summary>
            <ArchiveRow row={preview.profile} />
          </details>
          {preview.sources.map(({ source,counts },index) => <div key={index} className="rounded border p-2 text-sm">
            <p className="font-medium">{source.club} · {source.exportedAt.slice(0,10)}</p>
            <p>{Object.entries(counts).filter(([,n]) => n > 0).map(([key,n]) => `${labels[key] ?? key} ${n}`).join(" · ")}</p>
          </div>)}
          {!!preview.players.length ? <label className="block text-sm">Scheda esistente
            <ScrollableSelect className="mt-1 w-full" value={playerId} onValueChange={setPlayerId}>
              <option value="">Scegli scheda</option>
              {preview.players.map(player => <option key={player.id} value={player.id}>{player.firstName} {player.lastName} · {player.dateOfBirth}</option>)}
            </ScrollableSelect>
            <span className="mt-1 block text-muted-foreground">L’importazione completa i campi vuoti della scheda.</span>
          </label> : <label className="block text-sm">Annata della nuova scheda
            <ScrollableSelect className="mt-1 w-full" value={teamId} onValueChange={setTeamId}>
              <option value="">Scegli annata</option>
              {preview.teams.map(team => <option key={team.id} value={team.id}>{team.name} · {team.section.replaceAll("_"," ")}</option>)}
            </ScrollableSelect>
          </label>}
          <Button type="button" disabled={save.isPending || !(preview.players.length ? playerId : teamId)}
            onClick={() => save.mutate()}>Conferma importazione</Button>
        </div>}
        {(inspect.error || save.error) && <p role="alert" className="text-sm text-destructive">{(save.error ?? inspect.error)?.message}</p>}
      </DialogContent>
    </Dialog>
  </>;
}

type ArchiveRow = Record<string,unknown>;
function ArchiveRow({ row }: { row: ArchiveRow }) {
  return <dl className="flex flex-wrap gap-x-3 gap-y-1 break-words py-1 text-xs">
    {Object.entries(row).filter(([key,value]) => key !== "fileData" && value !== null && value !== "")
      .map(([key,value]) => <div key={key} className="min-w-0 max-w-full">
        <dt className="font-medium">{labels[key] ?? key}</dt>
        <dd className="whitespace-pre-wrap break-words">{typeof value === "object" ? JSON.stringify(value) : String(value)}</dd>
      </div>)}
  </dl>;
}

export function PlayerArchiveHistory({ playerId }: { playerId:number }) {
  const { club,user,role } = useAuth();
  const [open,setOpen] = useState(false);
  const [downloadError,setDownloadError] = useState("");
  const records = useQuery({
    queryKey:["player-archive-history",club?.id,user?.id,role,playerId],
    queryFn:() => familyApi<{ source:Source; photo:string | null; history:Record<string,ArchiveRow[]> }[]>(role === "parent" ? "/parent/player-archive/history" : `/player-archive/history/${playerId}`), enabled:open,
  });
  return <details className="rounded-lg border p-3" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer text-sm font-medium">Storico di provenienza</summary>
    {open && records.isPending && <p className="text-sm">Caricamento…</p>}
    {records.isError && <p role="alert" className="text-sm text-destructive">{records.error.message}</p>}
    {downloadError && <p role="alert" className="text-sm text-destructive">{downloadError}</p>}
    {records.data?.length === 0 && <p className="text-sm text-muted-foreground">Nessun archivio importato.</p>}
    {records.data?.map(({ source,photo,history },index) => <details key={index} className="mt-2 rounded border p-2">
      <summary className="cursor-pointer text-sm">{source.club} · {source.exportedAt.slice(0,10)}</summary>
      {photo && /^data:image\/(?:png|jpeg|webp);base64,/.test(photo) && <img src={photo} alt="Foto nello storico" loading="lazy" className="mt-2 size-20 rounded border object-contain" />}
      {Object.entries(history).filter(([,rows]) => rows.length).map(([key,rows]) => <details key={key} className="mt-2 border-t pt-2">
        <summary className="cursor-pointer text-sm">{labels[key] ?? key} · {rows.length}</summary>
        <ul className="divide-y">
          {rows.map((row,i) => <li key={i} className="py-2">
            <ArchiveRow row={row} />
            {key === "documents" && typeof row.fileData === "string" && typeof row.fileName === "string" &&
              <Button type="button" size="sm" variant="outline" onClick={async () => {
                try {
                  setDownloadError("");
                  const data = String(row.fileData);
                  const name = String(row.fileName);
                  if (!/^data:(?:application\/pdf|image\/(?:png|jpeg|webp|heic|heif));base64,/i.test(data)) throw Error("Formato del documento non disponibile.");
                  await downloadExport(await (await fetch(data)).blob(),name);
                } catch (error) { setDownloadError((error as Error).message); }
              }}>Scarica originale</Button>}
          </li>)}
        </ul>
      </details>)}
    </details>)}
  </details>;
}

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ImagePlus, Images, Users } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CameraCapture } from "@/components/camera-capture";
import { familyApi } from "@/lib/family-actions";

type PhotoTeam = { teamId:number; seasonId:number|null; seasonName:string|null; photoId:number|null; canEdit:boolean };
type PhotoVersion = { id:number; seasonId:number|null; seasonName:string|null; createdAt:string; isCurrent:boolean };

async function preparePhoto(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    function resize(max: number, quality: number) {
      const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Impossibile preparare la foto.");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", quality);
    }
    return { fileName:file.name || "squadra.jpg", photo:resize(2400,.86), thumbnail:resize(800,.77) };
  } finally { URL.revokeObjectURL(url); }
}

export function TeamPhoto({teamId,name,compact=false,seasonId}: {teamId:number;name:string;compact?:boolean;seasonId?:number|null}) {
  const { profileKey, club, role } = useAuth();
  const queryClient = useQueryClient();
  const scope = ["team-photos",club?.id,profileKey,role];
  const index = useQuery({queryKey:scope,queryFn:()=>familyApi<PhotoTeam[]>("/team-photos"),enabled:!!club?.id&&!!profileKey,staleTime:60_000});
  const team = index.data?.find(row=>row.teamId===teamId);
  const [dialog,setDialog] = useState<"photo"|"edit"|"history"|null>(null);
  const [selected,setSelected] = useState<number|null>(null);
  const [draft,setDraft] = useState<Awaited<ReturnType<typeof preparePhoto>>|null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const base = `/team-photos/${teamId}`;
  const historicSeason = seasonId != null && team?.seasonId !== seasonId;
  const history=useQuery({queryKey:[...scope,teamId,"history"],queryFn:()=>familyApi<PhotoVersion[]>(`${base}/history`),enabled:!!team&&role!=="parent"&&(dialog==="history"||historicSeason)});
  const photoId = historicSeason ? history.data?.find(item=>item.seasonId===seasonId&&item.isCurrent)?.id : team?.photoId;
  const thumb=useQuery({queryKey:[...scope,teamId,photoId,"thumb"],queryFn:()=>familyApi<{dataUrl:string}>(`${base}/image/${photoId}?thumbnail=1`),enabled:!!photoId,staleTime:Infinity});
  const fullId=selected??photoId;
  const full=useQuery({queryKey:[...scope,teamId,fullId,"full"],queryFn:()=>familyApi<{dataUrl:string}>(`${base}/image/${fullId}`),enabled:!!fullId&&(dialog==="photo"||dialog==="history"),staleTime:Infinity});
  const canEdit=team?.canEdit&&!historicSeason;
  function open(mode: "photo"|"edit"|"history") {
    setError(""); setDraft(null); setSelected(null); setDialog(mode);
  }
  async function pick(file: File) {
    setBusy(true); setError("");
    try { setDraft(await preparePhoto(file)); }
    catch { setError("Impossibile leggere la foto. Prova con un JPG o PNG."); }
    finally { setBusy(false); }
  }
  async function save(remove=false) {
    if (!team || (!remove&&!draft)) return;
    setBusy(true); setError("");
    try {
      if (remove) await familyApi(`${base}?photoId=${team.photoId}`,"DELETE");
      else await familyApi(base,"PUT",{...draft,seasonId:team.seasonId});
      await queryClient.invalidateQueries({queryKey:scope});
      setDialog(null); setDraft(null);
    } catch (err) { setError(err instanceof Error?err.message:"Foto non salvata."); }
    finally { setBusy(false); }
  }
  if (!team) return null;
  return <section className={compact?"border-b bg-card":"overflow-hidden rounded-xl border bg-card shadow-sm"}>
    {!compact&&<div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"><h2 className="font-semibold">Foto di squadra</h2><span className="text-sm text-muted-foreground">{historicSeason?history.data?.find(item=>item.seasonId===seasonId)?.seasonName:team.seasonName}</span></div>}
    {thumb.data?<button type="button" className="block w-full cursor-pointer bg-muted" onClick={()=>open("photo")} aria-label={`Ingrandisci foto di ${name}`}>
      <img src={thumb.data.dataUrl} alt={`Foto di squadra – ${name}`} className={compact?"w-full aspect-video object-contain":"mx-auto w-full max-h-[440px] object-contain"}/>
    </button>:<div className={`flex flex-col items-center justify-center gap-2 bg-muted/50 text-muted-foreground ${compact?"aspect-video":"min-h-36"}`}><Users className="h-9 w-9"/><span className="text-sm">{thumb.isFetching?"Caricamento foto…":"Foto di squadra"}</span></div>}
    <div className="flex flex-wrap items-center gap-2 px-3 py-2">
      {canEdit&&<Button size="sm" variant="outline" onClick={()=>open("edit")}><ImagePlus className="mr-1 h-4 w-4"/>{photoId?"Modifica foto":"Carica foto"}</Button>}
      {role!=="parent"&&<Button size="sm" variant="ghost" onClick={()=>open("history")}><Images className="mr-1 h-4 w-4"/>Storico foto</Button>}
      {compact&&team.seasonName&&<span className="ml-auto text-xs text-muted-foreground">{team.seasonName}</span>}
    </div>
    <Dialog open={dialog!==null} onOpenChange={value=>{if(!value&&!busy)setDialog(null);}}>
      <DialogContent className="max-w-3xl max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>{dialog==="history"?"Storico foto":dialog==="edit"?"Foto di squadra":name}</DialogTitle></DialogHeader>
        {dialog==="edit"&&<>
          <p className="text-sm text-muted-foreground">{team.seasonName??"Stagione non definita"}</p>
          {draft&&<img src={draft.photo} alt="Anteprima foto" className="max-h-[45dvh] w-full rounded-lg object-contain bg-muted"/>}
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" disabled={busy}><label className="cursor-pointer">Scegli immagine<input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={event=>{const file=event.target.files?.[0];if(file)void pick(file);}}/></label></Button>
            <CameraCapture onCapture={file=>void pick(file)} disabled={busy}/>
          </div>
          <div className="flex flex-wrap gap-2"><Button disabled={!draft||busy} onClick={()=>void save()}>{busy?"Attendi…":"Salva foto"}</Button>
            {team.photoId&&<Button variant="outline" disabled={busy} onClick={()=>void save(true)}>Rimuovi dalla scheda</Button>}</div>
          <p className="text-xs text-muted-foreground">Le immagini sostituite o rimosse rimangono nello storico della stagione.</p>
        </>}
        {dialog==="history"&&<div className="space-y-2">
          {history.isLoading&&<p>Caricamento…</p>}
          {history.data?.length===0&&<p className="text-muted-foreground">Nessuna foto archiviata.</p>}
          {history.data?.map(item=><Button key={item.id} variant={selected===item.id?"default":"outline"} className="w-full h-auto justify-between gap-2 whitespace-normal text-left" onClick={()=>setSelected(item.id)}>
            <span>{item.seasonName??"Stagione non definita"} · {new Date(item.createdAt).toLocaleDateString("it-IT")}</span><span>{item.isCurrent?"Attuale":"Archivio"}</span>
          </Button>)}
        </div>}
        {(dialog==="photo"||(dialog==="history"&&selected))&&<div className="rounded-lg bg-muted">{full.data?<img src={full.data.dataUrl} alt={name} className="max-h-[65dvh] mx-auto w-full object-contain"/>:<p className="p-4">{full.isError?"Foto non disponibile":"Caricamento foto…"}</p>}</div>}
        {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
      </DialogContent>
    </Dialog>
  </section>;
}

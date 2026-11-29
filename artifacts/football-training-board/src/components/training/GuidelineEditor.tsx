import { useState } from "react";
import { TRAINING_PRINCIPLES, TRAINING_METHOD_GUIDES, guidelineSchema, readGuideline, trainingPrincipleLabel, type TrainingGuideline } from "@workspace/api-zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { withApi } from "@/lib/api-base";

type GuideSession = { id: number; title: string; notes?: string | null; objectives?: string | null; description?: string | null; durationMinutes: number | null };
const sections = { scuola_calcio: "Scuola Calcio", settore_giovanile: "Settore Giovanile", prima_squadra: "Prima Squadra" };
export function GuidelineEditor({ session, source, section, methodGuideId, inline, onClose, onSaved, onDirtyChange }: {
  session?: GuideSession; source?: GuideSession; section?: string | null; methodGuideId?: string; inline?: boolean;
  onClose: () => void; onSaved: (session: any) => void; onDirtyChange?: (dirty: boolean) => void;
}) {
  const { toast } = useToast(), { role } = useAuth();
  const saved = readGuideline(session?.notes), reference = readGuideline(source?.notes);
  const methodGuide = TRAINING_METHOD_GUIDES.find(item => item.id === methodGuideId);
  const initialSection = saved?.section ?? reference?.section ?? methodGuide?.section ?? section?.replace(/-/g,"_") ?? "scuola_calcio";
  const [guide, setGuide] = useState<TrainingGuideline>({ section: initialSection as TrainingGuideline["section"],
    principle: saved?.principle ?? reference?.principle ?? (TRAINING_PRINCIPLES.some(item=>item.value===session?.objectives)?session!.objectives!:""),
    objective: saved?.objective ?? session?.description ?? "", method: saved?.method ?? "", observe: saved?.observe ?? "",
    ...(saved?.sourceGuideId || source ? { sourceGuideId: saved?.sourceGuideId ?? source!.id } : {}),
  });
  const [title, setTitle] = useState(session?.title ?? ""), [duration, setDuration] = useState(session?.durationMinutes ?? 90), [busy, setBusy] = useState(false);
  const update = (next: Partial<TrainingGuideline>) => { setGuide(old=>({...old,...next})); onDirtyChange?.(true); };
  async function save(event: React.FormEvent) {
    event.preventDefault(); if(busy)return;
    const parsed=guidelineSchema.safeParse(guide);
    if(!parsed.success){toast({title:"Completa principio e obiettivo del settore",variant:"destructive"});return;}
    setBusy(true);
    try{
      const response=await fetch(withApi(session?`/api/training-sessions/${session.id}`:"/api/training-sessions"),{method:session?"PATCH":"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({
        title:title.trim()||`${source?"Proposta · ":""}${trainingPrincipleLabel(guide.principle)}`, durationMinutes:duration,
        sessionKind:"tipo", guideline:parsed.data, ...(methodGuideId&&!session?{methodGuideId}:{}),
      })});
      const data=await response.json();if(!response.ok)throw Error(data.error??"Salvataggio non riuscito");
      onDirtyChange?.(false);onSaved(data);onClose();toast({title:source?"Proposta salvata e condivisa con il DT":"Linea guida salvata",description:"Disponibile senza data o orario; le stazioni si preparano nella scheda."});
    }catch(error){toast({title:"Impossibile salvare",description:error instanceof Error?error.message:"Riprova",variant:"destructive"});}finally{setBusy(false);}
  }
  const content=<form onSubmit={event=>void save(event)} className="space-y-4">
    <p className="text-sm text-muted-foreground">{source?"Prepara una tua proposta coerente con la linea guida. Potrai usarla quando vorrai in una seduta del calendario.":"Una guida per principio, senza data, giorno, orario o appello. Il mister può adottare l’esempio o proporre attività proprie."}</p>
    {reference&&<section className="space-y-2 rounded-lg border bg-primary/5 p-3"><h3 className="font-medium">Linea guida del DT · {trainingPrincipleLabel(reference.principle)}</h3><p className="whitespace-pre-wrap text-sm">{reference.objective}</p>{reference.method&&<p className="whitespace-pre-wrap text-sm">{reference.method}</p>}</section>}
    <div className="grid gap-3 sm:grid-cols-2"><label className="space-y-2 text-sm">Settore<select aria-label="Settore della linea guida" className="min-h-10 w-full rounded-md border bg-background px-3 text-base" disabled={!!guide.sourceGuideId||busy} value={guide.section} onChange={e=>update({section:e.target.value as TrainingGuideline["section"],principle:""})}>{Object.entries(sections).filter(([key])=>!section||key===section||role==="technical_director").map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    <label className="space-y-2 text-sm">Principio<select aria-label="Principio della linea guida" className="min-h-10 w-full rounded-md border bg-background px-3 text-base" disabled={!!guide.sourceGuideId||busy} value={guide.principle} onChange={e=>update({principle:e.target.value})}><option value="">Scegli principio</option>{guide.principle&&!TRAINING_PRINCIPLES.some(item=>item.depth===1&&item.value===guide.principle)&&<option value={guide.principle}>{trainingPrincipleLabel(guide.principle)}</option>}{TRAINING_PRINCIPLES.filter(item=>item.depth===1&&item.section===guide.section).map(item=><option key={item.value} value={item.value}>{item.principle}</option>)}</select></label></div>
    <label className="block space-y-2 text-sm">Titolo<Input value={title} maxLength={160} placeholder="Se vuoto, useremo il nome del principio" disabled={busy} onChange={e=>{setTitle(e.target.value);onDirtyChange?.(true);}}/></label>
    <label className="block space-y-2 text-sm">{guide.sourceGuideId?"Come sviluppo l’obiettivo della linea guida":"Cosa vogliamo sviluppare e perché"}<Textarea rows={4} value={guide.objective} maxLength={8000} required disabled={busy} onChange={e=>update({objective:e.target.value})}/></label>
    <label className="block space-y-2 text-sm">Come proporlo nell’allenamento<Textarea rows={3} value={guide.method} maxLength={8000} disabled={busy} onChange={e=>update({method:e.target.value})}/></label>
    <label className="block space-y-2 text-sm">Cosa osservare nel giocatore<Textarea rows={3} value={guide.observe} maxLength={8000} disabled={busy} onChange={e=>update({observe:e.target.value})}/></label>
    <div className="space-y-2 border-t pt-4"><Label>Durata indicativa della seduta di esempio (min)</Label><Input aria-label="Durata indicativa dell’esempio" className="max-w-40" type="number" min={15} max={300} required value={duration} disabled={busy} onChange={e=>{setDuration(Number(e.target.value));onDirtyChange?.(true);}}/><p className="text-xs text-muted-foreground">Nella scheda puoi preparare stazioni, esercitazioni e lavagne. Ogni copia nella seduta del mister rimane indipendente.</p></div>
    <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="ghost" disabled={busy} onClick={onClose}>Annulla</Button><Button disabled={busy} type="submit">{busy?"Salvataggio…":source?"Salva la mia proposta":"Salva linea guida"}</Button></div>
  </form>;
  if(inline)return content;
  return <Dialog open onOpenChange={open=>{if(!open&&!busy)onClose();}}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl"><DialogHeader><DialogTitle>{source?"La mia proposta sulla linea guida":session?"Modifica linea guida":"Nuova linea guida"}</DialogTitle></DialogHeader>{content}</DialogContent></Dialog>;
}

export function GuidelineContent({ notes, description }: { notes?: string | null; description?: string | null }) {
  const guide=readGuideline(notes);
  if(!guide&&!description)return null;
  return <section className="space-y-3 rounded-lg border bg-primary/5 p-4"><h3 className="font-semibold">Obiettivo e spiegazione del principio</h3><p className="whitespace-pre-wrap text-sm">{guide?.objective??description}</p>{guide?.method&&<div><h4 className="text-sm font-medium">Come proporlo</h4><p className="whitespace-pre-wrap text-sm">{guide.method}</p></div>}{guide?.observe&&<div><h4 className="text-sm font-medium">Cosa osservare</h4><p className="whitespace-pre-wrap text-sm">{guide.observe}</p></div>}{guide?.sourceGuideId&&<p className="text-xs text-muted-foreground">Proposta autonoma collegata alla linea guida #{guide.sourceGuideId}</p>}<p className="text-xs text-muted-foreground">Seduta di esempio sotto: il mister sceglie quando applicarla.</p></section>;
}

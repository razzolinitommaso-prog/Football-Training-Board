import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { AvailabilityUnlock } from "@/components/availability-unlock";
import { useAuth } from "@/hooks/use-auth";
import { familyApi } from "@/lib/family-actions";

type WorkEvent={key:string;kind:string;title:string;starts_at:string;deadline:string;status:"available"|"unavailable"|null};
type Request={id:number;kind:string;title:string;event_key:string;subject_id:number;subject_name:string;reason:string;state:string};
type Cover={id:number;title:string;starts_at:string;duty:string|null;state:string;candidate_id:number|null;candidate_name:string|null;absent_user_id:number;absent_name:string;rejected_ids:number[]};
type Data={events:WorkEvent[];requests:Request[];cover:Cover[];closedCover?:Cover[];candidates:{id:number;name:string}[];manager:boolean};
const path="/availability-workflow";
const date=(value:string)=>new Date(value).toLocaleString("it-IT",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Rome"});
const kind:Record<string,string>={match:"Partita",tournament:"Torneo",training:"Allenamento",event:"Evento"};
const states:Record<string,string>={open:"Scoperto",pending:"In attesa di risposta",confirmed:"Confermato",closed:"Annullata"};

function EventReply({event,unlock,send}:{event:WorkEvent;unlock?:Request;send:(data:object)=>Promise<unknown>}) {
  const [reason,setReason]=useState("");
  const [editingAbsence,setEditingAbsence]=useState(false);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const started=Date.now()>=Date.parse(event.starts_at);
  const late=Date.now()>Date.parse(event.deadline);
  const writable=!started&&(!late||unlock?.state==="approved");
  const canBecomeAvailable=!started&&(writable||event.status==="unavailable");
  async function save(status:string) {
    setError("");setBusy(true);
    try{await send({key:event.key,status,reason});setReason("");setEditingAbsence(false);}
    catch(error){setError(error instanceof Error?error.message:"Risposta non salvata.");}
    finally{setBusy(false);}
  }
  return <article className="space-y-2 border-b py-4 last:border-b-0">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><h3 className="font-medium">{event.title}</h3><p className="text-sm text-muted-foreground">{kind[event.kind]} · {date(event.starts_at)}</p></div>
      <Badge variant="outline">{event.status==="available"?"Disponibile":event.status==="unavailable"?"Non disponibile":"Da indicare"}</Badge>
    </div>
    {!started&&<p className="text-sm text-muted-foreground">{unlock?.state==="approved"?"Modifica straordinaria autorizzata":late?"Scadenza superata":`Rispondi entro il ${date(event.deadline)}`}</p>}
    {(canBecomeAvailable||writable)&&<div className="flex flex-wrap gap-2">
      {canBecomeAvailable&&<Button size="sm" variant="outline" disabled={busy||event.status==="available"} onClick={()=>void save("available")}>Disponibile</Button>}
      {writable&&event.status!=="unavailable"&&<Button size="sm" variant="outline" disabled={busy} aria-expanded={editingAbsence}
        onClick={()=>{setEditingAbsence(value=>!value);setError("");}}>Non disponibile</Button>}
    </div>}
    {writable&&editingAbsence&&<form className="space-y-2" onSubmit={event=>{
      event.preventDefault();
      if(!busy&&reason.trim())void save("unavailable");
    }}>
      <label className="block space-y-1 text-sm"><span>Motivo dell’indisponibilità</span>
        <Textarea rows={2} required maxLength={1000} value={reason} disabled={busy} onChange={event=>setReason(event.target.value)}/>
      </label>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy||!reason.trim()}>Conferma indisponibilità</Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={()=>{setEditingAbsence(false);setReason("");setError("");}}>Annulla</Button>
      </div>
    </form>}
    {!started&&late&&!writable&&event.status!=="unavailable"&&<AvailabilityUnlock state={unlock?.state} submit={async value=>{await send({key:event.key,status:"unavailable",action:"unlock",reason:value});}}/>}
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  </article>;
}

function CoverCard({cover,candidates,manager,user,update}:{cover:Cover;candidates:Data["candidates"];manager:boolean;user:number;update:(body:object)=>void}) {
  const [selected,setSelected]=useState("");
  return <article className="space-y-2 border-b py-4 last:border-b-0">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-medium">{cover.title}</h3><Badge variant="outline">{states[cover.state]}</Badge></div>
    <p className="text-sm text-muted-foreground">{cover.absent_name && `${cover.absent_name} · `}{cover.duty && `${cover.duty} · `}{date(cover.starts_at)}{cover.candidate_name&&` · ${cover.candidate_name}`}</p>
    {cover.state==="pending"&&cover.candidate_id===user&&<div className="flex flex-wrap gap-2">
      <Button size="sm" onClick={()=>update({action:"accept"})}>Sono disponibile</Button>
      <Button size="sm" variant="outline" onClick={()=>update({action:"decline"})}>Non sono disponibile</Button>
    </div>}
    {cover.state==="closed"&&<p className="text-sm text-muted-foreground">{cover.absent_name} ha revocato l’indisponibilità. La sostituzione non è più necessaria.</p>}
    {manager&&(cover.state==="open"||cover.state==="pending")&&<form className="flex flex-wrap items-end gap-2" onSubmit={event=>{event.preventDefault();update({action:"assign",candidateId:Number(selected)});}}>
      <label className="min-w-0 grow space-y-1 text-sm"><span>Sostituto</span>
        <select className="block w-full rounded-md border bg-background p-2" value={selected} onChange={event=>setSelected(event.target.value)} required>
          <option value="">Scegli un membro</option>
          {candidates.filter(item=>item.id!==cover.absent_user_id&&!cover.rejected_ids.includes(item.id)).map(candidate=><option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
        </select>
      </label>
      <Button size="sm" disabled={!selected}>Invia richiesta</Button>
    </form>}
  </article>;
}

export default function AvailabilityWorkflow() {
  const {user,club,role}=useAuth();
  const client=useQueryClient();
  const queryKey=[path,club?.id,user?.id,role];
  const query=useQuery({queryKey,queryFn:()=>familyApi<Data>(path),refetchInterval:20_000});
  const save=useMutation({mutationFn:({target,body}:{target:string;body:object})=>familyApi(target,"PATCH",body),
    onSuccess:()=>client.invalidateQueries({queryKey})});
  const requests=query.data?.requests.filter(request=>request.state==="pending"&&(request.kind!=="member"||request.subject_id!==user?.id))??[];
  const myRequests=new Map(query.data?.requests.filter(request=>request.kind==="member"&&request.subject_id===user?.id).reverse().map(request=>[request.event_key,request]));
  return <div className="space-y-4">
    <h1 className="text-2xl font-bold">Disponibilità e sostituzioni</h1>
    {query.isPending&&<p role="status">Caricamento…</p>}
    {(query.error||save.error)&&<p role="alert" className="text-sm text-destructive">{(query.error??save.error)?.message}</p>}
    {!!requests.length&&<section className="rounded-xl border bg-card p-4"><h2 className="font-semibold">Richieste di sblocco</h2>
      {requests.map(request=><article key={request.id} className="space-y-2 border-b py-4 last:border-b-0">
        <h3 className="font-medium">{request.title}</h3><p className="text-sm text-muted-foreground">{request.subject_name}</p><p className="break-words text-sm">{request.reason}</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={save.isPending} onClick={()=>save.mutate({target:`${path}/request/${request.id}`,body:{decision:"approved"}})}>Autorizza</Button>
          <Button size="sm" variant="outline" disabled={save.isPending} onClick={()=>save.mutate({target:`${path}/request/${request.id}`,body:{decision:"rejected"}})}>Respingi</Button>
        </div>
      </article>)}
    </section>}
    {!!query.data?.cover.length&&<section className="rounded-xl border bg-card p-4"><h2 className="font-semibold">Sostituzioni</h2>
      {query.data.cover.map(cover=><CoverCard key={cover.id} cover={cover} candidates={query.data!.candidates} manager={query.data!.manager} user={user?.id??0}
        update={body=>{if(!save.isPending)save.mutate({target:`${path}/cover/${cover.id}`,body});}}/>)}
    </section>}
    {!!query.data?.closedCover?.length&&<section className="rounded-xl border bg-card p-4"><h2 className="font-semibold">Sostituzioni annullate</h2>
      {query.data.closedCover.map(cover=><CoverCard key={cover.id} cover={cover} candidates={[]} manager={false} user={user?.id??0} update={()=>{}}/>)}
    </section>}
    {query.data&&<section className="rounded-xl border bg-card p-4"><h2 className="font-semibold">I miei eventi</h2>
      {!query.data.events.length&&<p className="mt-2 text-sm text-muted-foreground">Nessun evento da confermare.</p>}
      {query.data.events.map(event=><EventReply key={event.key} event={event} unlock={myRequests.get(event.key)}
        send={body=>save.mutateAsync({target:`${path}/reply`,body})}/>)}
    </section>}
  </div>;
}

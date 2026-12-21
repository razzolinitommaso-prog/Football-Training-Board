import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { AvailabilityUnlock } from "@/components/availability-unlock";
import { useAuth } from "@/hooks/use-auth";
import { familyApi } from "@/lib/family-actions";
import { Link,useSearch } from "wouter";
import { availabilityNoticeKey } from "@/components/dashboard/MemberAvailabilityShortcut";
import { DisclosureSummary } from "@/components/ui/disclosure-summary";
import { cn } from "@/lib/utils";

type WorkEvent={key:string;kind:string;title:string;starts_at:string;deadline:string;status:"available"|"unavailable"|null;team_id:number|null;team_ids?:number[];section?:string|null;reply_required?:boolean};
type Request={id:number;kind:string;title:string;event_key:string;subject_id:number;subject_name:string;reason:string;state:string};
type Cover={id:number;title:string;starts_at:string;duty:string|null;state:string;candidate_id:number|null;candidate_name:string|null;absent_user_id:number;absent_name:string;rejected_ids:number[]};
type Data={events:WorkEvent[];requests:Request[];cover:Cover[];closedCover?:Cover[];candidates:{id:number;name:string}[];manager:boolean;teams?:{id:number;name:string;club_section:string}[]};
type Notice={id:number;title:string;message:string;created_at:string;read_at:string|null};
const sections:Record<string,string>={scuola_calcio:"Scuola Calcio",settore_giovanile:"Settore Giovanile",prima_squadra:"Prima Squadra"};
const selectStyle="block w-full min-w-0 rounded-md border bg-background p-2 text-sm";
const statusLabel=(event:WorkEvent)=>event.status==="unavailable"?"Non disponibile":event.status==="available"?"Disponibile":event.kind==="training"?"Disponibile (automatico)":event.reply_required?"Risposta richiesta":"Da indicare";
const statusButton=(selected:boolean,danger=false)=>cn("border bg-muted text-muted-foreground hover:bg-muted/70",selected&&(danger?"border-red-600 bg-red-600 text-white hover:bg-red-700 disabled:opacity-100":"border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-100"));
const path="/availability-workflow";
const date=(value:string)=>new Date(value).toLocaleString("it-IT",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Rome"});
const kind:Record<string,string>={match:"Partita",tournament:"Torneo",training:"Allenamento",event:"Evento"};
const states:Record<string,string>={open:"Scoperto",pending:"In attesa di risposta",confirmed:"Confermato",closed:"Annullata"};

function EventReply({event,unlock,send,focused=false}:{event:WorkEvent;unlock?:Request;send:(data:object)=>Promise<unknown>;focused?:boolean}) {
  const [reason,setReason]=useState("");
  const [editingAbsence,setEditingAbsence]=useState(focused);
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
  const available=event.status==="available"||(event.kind==="training"&&event.status===null);
  return <article className="space-y-2 py-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><h3 className="font-medium">{event.title}</h3><p className="text-sm text-muted-foreground">{kind[event.kind]} · {date(event.starts_at)}</p></div>
      <Badge variant="outline">{statusLabel(event)}</Badge>
    </div>
    {!started&&<p className="text-sm text-muted-foreground">{unlock?.state==="approved"?"Modifica straordinaria autorizzata":late?"Scadenza superata":`Rispondi entro il ${date(event.deadline)}`}</p>}
    {(canBecomeAvailable||writable)&&<div className="flex flex-wrap gap-2">
      {canBecomeAvailable&&<Button size="sm" variant="outline" className={statusButton(available)} aria-pressed={available} disabled={busy||available} onClick={()=>void save("available")}>Disponibile</Button>}
      {(writable||event.status==="unavailable")&&<Button size="sm" variant="outline" className={statusButton(event.status==="unavailable",true)} aria-pressed={event.status==="unavailable"} disabled={busy||event.status==="unavailable"} aria-expanded={editingAbsence}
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
  const focus=new URLSearchParams(useSearch()).get("event")??"";
  const [section,setSection]=useState("");
  const [team,setTeam]=useState("");
  const [day,setDay]=useState("");
  const [eventKind,setEventKind]=useState("");
  const queryKey=[path,club?.id,user?.id,role,focus];
  const query=useQuery({queryKey,queryFn:()=>familyApi<Data>(focus?`${path}?focus=${encodeURIComponent(focus)}`:path),refetchInterval:20_000});
  const noticeKey=availabilityNoticeKey(club?.id,user?.id);
  const notices=useQuery({queryKey:[...noticeKey,role,"all"],queryFn:()=>familyApi<{unread:number;notices:Notice[];pendingEvents?:WorkEvent[]}>(`${path}/notices`),refetchInterval:20_000});
  const acknowledge=useMutation({mutationFn:(id:number)=>familyApi(`${path}/notices/${id}`,"PATCH"),onSuccess:()=>client.invalidateQueries({queryKey:noticeKey})});
  const save=useMutation({mutationFn:({target,body}:{target:string;body:object})=>familyApi(target,"PATCH",body),
    onSuccess:()=>Promise.all([client.invalidateQueries({queryKey}),client.invalidateQueries({queryKey:noticeKey})])});
  const requests=query.data?.requests.filter(request=>request.state==="pending"&&(request.kind!=="member"||request.subject_id!==user?.id))??[];
  const myRequests=new Map(query.data?.requests.filter(request=>request.kind==="member"&&request.subject_id===user?.id).reverse().map(request=>[request.event_key,request]));
  const teams=query.data?.teams??[];
  const teamOptions=teams.filter(item=>!section||item.club_section===section);
  const focusedEvent=query.data?.events.find(event=>event.key===focus);
  const filteredEvents=(query.data?.events??[]).filter(event=>{
    const ids=event.team_ids??(event.team_id?[event.team_id]:[]);
    return (!section||ids.some(id=>teams.some(item=>item.id===id&&item.club_section===section))||(!ids.length&&(!event.section||event.section===section)))
      &&(!team||ids.includes(Number(team))||(!ids.length&&(!event.section||event.section===teams.find(item=>item.id===Number(team))?.club_section)))
      &&(!day||new Date(event.starts_at).toLocaleDateString("sv-SE",{timeZone:"Europe/Rome"})===day)&&(!eventKind||event.kind===eventKind);
  });
  return <div className="space-y-4">
    <h1 className="text-2xl font-bold">{role==="secretary"?"Disponibilità eventi":"Disponibilità e sostituzioni"}</h1>
    <div className="grid grid-cols-2 gap-3 rounded-xl border bg-card p-3 lg:grid-cols-4">
      <label className="space-y-1 text-sm">Settore<select className={selectStyle} value={section} onChange={event=>{setSection(event.target.value);setTeam("");}}><option value="">Tutti</option>{Object.entries(sections).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
      <label className="space-y-1 text-sm">Annata<select className={selectStyle} value={team} onChange={event=>setTeam(event.target.value)}><option value="">Tutte</option>{teamOptions.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label className="space-y-1 text-sm">Data<input type="date" className={selectStyle} value={day} onChange={event=>setDay(event.target.value)}/></label>
      <label className="space-y-1 text-sm">Tipo<select className={selectStyle} value={eventKind} onChange={event=>setEventKind(event.target.value)}><option value="">Tutti</option>{Object.entries(kind).filter(([id])=>role!=="secretary"||id==="event").map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
    </div>
    {query.isPending&&<p role="status">Caricamento…</p>}
    {(query.error||save.error)&&<p role="alert" className="text-sm text-destructive">{(query.error??save.error)?.message}</p>}
    {focus&&query.data&&<section className="rounded-xl border border-primary bg-card p-4"><h2 className="font-semibold">Impegno selezionato dal calendario</h2>
      {focusedEvent?<EventReply key={focusedEvent.key} event={focusedEvent} unlock={myRequests.get(focusedEvent.key)} focused send={body=>save.mutateAsync({target:`${path}/reply`,body})}/>:<p className="text-sm text-muted-foreground">Impegno non disponibile per questo profilo o già trascorso.</p>}
    </section>}
    {!!notices.data?.pendingEvents?.length&&<section className="rounded-xl border bg-card p-4"><h2 className="font-semibold">Risposte obbligatorie da indicare</h2>
      {notices.data.pendingEvents.map(event=><Link className="mt-2 block rounded-md border p-2 text-sm hover:border-primary" key={event.key} href={`/disponibilita?event=${encodeURIComponent(event.key)}`}><span className="font-medium">{event.title}</span><span className="block text-xs text-muted-foreground">{date(event.starts_at)}</span></Link>)}
    </section>}
    {notices.data&&notices.data.notices.length>0&&<section className="rounded-xl border bg-card p-4"><h2 className="font-semibold">Comunicazioni · {notices.data.unread} da visionare</h2>
      {notices.data.notices.map(notice=><details key={notice.id} open={!notice.read_at||undefined} className="border-b py-2 last:border-b-0" data-attention={!notice.read_at?"warning":undefined}>
        <DisclosureSummary className="text-sm font-medium">{notice.title} · {notice.read_at?"Visionata":"Da visionare"}</DisclosureSummary>
        <div className="space-y-2 py-2 text-sm"><p className="whitespace-pre-line break-words">{notice.message}</p><p className="text-xs text-muted-foreground">{date(notice.created_at)}</p>
          {!notice.read_at&&<Button size="sm" variant="outline" disabled={acknowledge.isPending} onClick={()=>acknowledge.mutate(notice.id)}>Presa visione</Button>}
        </div></details>)}
      {acknowledge.error&&<p role="alert" className="text-sm text-destructive">{acknowledge.error.message}</p>}
    </section>}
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
      {!filteredEvents.length&&<p className="mt-2 text-sm text-muted-foreground">Nessun evento per i filtri selezionati.</p>}
      {filteredEvents.map(event=><details key={event.key} className="border-b py-2 last:border-b-0"><DisclosureSummary className="text-sm"><div className="min-w-0 flex-1"><p className="font-medium break-words">{event.title}</p><p className="text-xs text-muted-foreground">{date(event.starts_at)} · {statusLabel(event)}</p></div></DisclosureSummary>
        <EventReply event={event} unlock={myRequests.get(event.key)} send={body=>save.mutateAsync({target:`${path}/reply`,body})}/></details>)}
    </section>}
  </div>;
}

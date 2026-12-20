import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { buildMatchRotationSummary, matchPeriodParts } from "@workspace/api-zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollableSelect } from "@/components/ui/scrollable-select";
import { DisclosureSummary } from "@/components/ui/disclosure-summary";
import { MatchCallupRoster, matchMinutesLabel } from "@/components/calendar/MatchRotationComparison";
import { rotateMatchPeriods, rotationUnits, type RotationPeriod } from "@/lib/match-period-rotation";
import { splitMatchLineup } from "@/lib/match-lineup";
import { withApi } from "@/lib/api-base";
import { useAuth } from "@/hooks/use-auth";

type GameDraft = { matchId:number; duration:number; fractions:number[][]; firstPartMinutes?:number; closeLineup?:boolean };
type Player = { id:number; firstName:string; lastName:string; jerseyNumber?:number|null; blocked:boolean; historicalOnly?:boolean; reason:string; conflict?:string };
type Game = { id:number; opponent:string; date:string; location:string|null; homeAway:string; locked:boolean; plan:unknown; draft:GameDraft; calledIds:number[] };
type Day = { key:string;date:string;teamId:number;name:string;capacity:number;editable:boolean;revision:string;
  playerIds:number[];publishedAt:string|null;meetingAt:string|null;meetingPlace:string;roster:Player[];games:Game[] };
const dayLabel=(date:string)=>date.split("-").reverse().join("/");
const timeLabel=(date:string)=>new Date(date).toLocaleTimeString("it-IT",{timeZone:"Europe/Rome",hour:"2-digit",minute:"2-digit"});
function localDateTime(value:string|null) {
  if(!value||!Number.isFinite(Date.parse(value)))return "";
  const date=new Date(value);
  return new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"}).format(date).replace(" ","T");
}
async function request<T>(path:string,method="GET",body?:unknown):Promise<T>{
  const response=await fetch(withApi(path),{method,credentials:"include",...(body?{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
  const value=await response.json().catch(()=>null);
  if(!response.ok)throw Error(value?.error??"Impossibile caricare o salvare la giornata.");
  return value;
}
function partMinutes(game:GameDraft){
  return matchPeriodParts({key:"t1",minutes:game.duration,fractionCount:game.fractions.length,firstPartMinutes:game.firstPartMinutes},false);
}
function plannedGame(game:GameDraft,capacity:number,roster:number[]):RotationPeriod{
  const part=(ids:number[],index:number):RotationPeriod=>({key:"game-"+game.matchId+"-"+index,label:"Gara",minutes:String(game.duration),format:capacity+"v"+capacity,
    lineupPlayerIds:[...ids,...roster.filter(id=>!ids.includes(id))],lineupStarterCount:ids.length,rotationAuto:true});
  return {...part(game.fractions[0],0),key:"game-"+game.matchId,fractionCount:game.fractions.length,firstPartMinutes:game.firstPartMinutes,
    ...(game.fractions[1]?{secondPart:part(game.fractions[1],1)}:{}),
    ...(game.fractions.length>2?{additionalParts:game.fractions.slice(2).map((ids,index)=>part(ids,index+2))}:{})};
}

export function TournamentDayCallups({matchId,initialTab="callups"}:{matchId:number;initialTab?:"callups"|"lineups"}){
  const auth=useAuth();
  const key=["tournament-day",auth.club?.id,auth.user?.id,matchId];
  const query=useQuery({queryKey:key,queryFn:()=>request<Day>("/api/matches/"+matchId+"/tournament-day"),refetchOnWindowFocus:false});
  if(query.isPending)return <p className="text-sm text-muted-foreground">Caricamento convocazione della giornata…</p>;
  if(query.isError||!query.data)return <div role="alert" className="space-y-2 text-sm text-destructive"><p>{query.error?.message??"Giornata non disponibile."}</p><Button variant="outline" onClick={()=>query.refetch()}>Riprova</Button></div>;
  const draftKey=JSON.stringify(["ftb-tournament-draft",auth.club?.id,auth.user?.id,query.data.teamId,query.data.key,query.data.date]);
  return <DayEditor key={query.data.revision} data={query.data} matchId={matchId} initialTab={initialTab} queryKey={key} draftKey={draftKey}/>;
}

type LocalDayDraft={revision:string;selected:number[];meetingAt:string;place:string;games:GameDraft[]};
function initialDayDraft(data:Day,key:string):LocalDayDraft{
  const saved={revision:data.revision,selected:data.playerIds,meetingAt:localDateTime(data.meetingAt),place:data.meetingPlace,
    games:data.games.filter(game=>!game.locked).map(game=>({...game.draft,fractions:game.draft.fractions.map(part=>part.filter(id=>data.playerIds.includes(id)))}))};
  if(data.editable)try{
    const local=JSON.parse(sessionStorage.getItem(key)??"null") as LocalDayDraft|null;
    if(local?.revision===data.revision&&Array.isArray(local.games)&&Array.isArray(local.selected))return local;
  }catch{/* The server data remains available if browser storage is disabled. */}
  return saved;
}

function DayEditor({data,matchId,initialTab,queryKey,draftKey}:{data:Day;matchId:number;initialTab:"callups"|"lineups";queryKey:unknown[];draftKey:string}){
  const qc=useQueryClient();
  const [tab,setTab]=useState(initialTab);
  useEffect(()=>setTab(initialTab),[initialTab]);
  const [initial]=useState(()=>initialDayDraft(data,draftKey));
  const [selected,setSelected]=useState(initial.selected);
  const [meetingAt,setMeetingAt]=useState(initial.meetingAt);
  const [place,setPlace]=useState(initial.place);
  const [draft,setDraft]=useState(initial.games);
  useEffect(()=>{
    if(!data.editable)return;
    try{sessionStorage.setItem(draftKey,JSON.stringify({revision:data.revision,selected,meetingAt,place,games:draft}));}catch{/* Storage is optional. */}
  },[draftKey,data.revision,data.editable,selected,meetingAt,place,draft]);
  const [notice,setNotice]=useState("");
  const save=useMutation({
    mutationFn:({publish,confirmClearLineups}:{publish:boolean;confirmClearLineups:boolean})=>request<{notifications:number}>("/api/matches/"+matchId+"/tournament-day","PUT",{
      playerIds:selected,meetingAt:meetingAt?new Date(meetingAt).toISOString():"",meetingPlace:place,games:draft,revision:data.revision,publish,confirmClearLineups,
    }),
    onSuccess:async(_,{publish})=>{
      try{sessionStorage.removeItem(draftKey);}catch{/* Storage is optional. */}
      setNotice(publish?"Convocazione pubblicata per tutta la giornata.":"Convocazione e schieramenti salvati.");
      await Promise.all([qc.invalidateQueries({queryKey}),qc.invalidateQueries({queryKey:["/api/matches"]})]);
    },
  });
  function saveDay(publish:boolean){
    const clears=draft.some(game=>{
      const previous=data.games.find(item=>item.id===game.matchId)?.draft.fractions??[];
      return previous.some(part=>part.length>0)&&(!game.fractions.some(part=>part.length>0)||
        previous.length===game.fractions.length&&previous.some((part,index)=>part.length>0&&!game.fractions[index].length));
    });
    if(clears&&!window.confirm("Stai svuotando uno o più schieramenti già salvati. Confermi questa modifica?"))return;
    if(publish&&!window.confirm(draft.some(game=>!game.fractions.some(part=>part.length>0))
      ?"Alcune gare sono ancora senza titolari. Vuoi pubblicare la convocazione della giornata?"
      :"Pubblicare una sola convocazione per tutte le gare di questa giornata?"))return;
    save.mutate({publish,confirmClearLineups:clears});
  }
  const roster=data.roster.filter(player=>selected.includes(player.id));
  const blockedSelected=roster.some(player=>player.blocked);
  const historicalIds=new Set(data.games.filter(game=>game.locked).flatMap(game=>game.calledIds));
  const totalRoster=data.roster.filter(player=>selected.includes(player.id)||historicalIds.has(player.id));
  const totals=new Map(totalRoster.map(player=>[player.id,{planned:0,actual:0,recorded:0}]));
  for(const game of data.games){
    const saved=buildMatchRotationSummary(game.plan,totalRoster,data.capacity);
    const editing=draft.find(item=>item.matchId===game.id);
    const planned=editing?buildMatchRotationSummary({periods:[plannedGame(editing,data.capacity,selected)]},roster,data.capacity):saved;
    for(const row of planned.rows){const total=totals.get(row.playerId);if(total)total.planned+=row.plannedMinutes;}
    for(const row of saved.rows){const total=totals.get(row.playerId);if(total&&row.actualMinutes!==null){total.actual+=row.actualMinutes;total.recorded++;}}
  }
  const update=(id:number,change:(game:GameDraft)=>GameDraft)=>setDraft(previous=>previous.map(game=>game.matchId===id?change(game):game));
  function changePlayer(id:number,called:boolean){
    setSelected(previous=>called?[...new Set([...previous,id])]:previous.filter(player=>player!==id));
    if(!called)setDraft(previous=>previous.map(game=>({...game,fractions:game.fractions.map(part=>part.filter(player=>player!==id))})));
  }
  function suggest(){
    if(!window.confirm("Calcolare gli schieramenti delle gare modificabili? Le scelte manuali di queste gare verranno sostituite."))return;
    const auto=rotateMatchPeriods(draft.map(game=>({
      key:"game-"+game.matchId,label:"Gara",minutes:String(game.duration),fractionCount:game.fractions.length,firstPartMinutes:game.firstPartMinutes,
      ...(game.fractions.length>1?{secondPart:{key:"second",label:"Frazione",minutes:String(game.duration),rotationAuto:true}}:{}),
      ...(game.fractions.length>2?{additionalParts:game.fractions.slice(2).map((_,i)=>({key:"part-"+i,label:"Frazione",minutes:String(game.duration),rotationAuto:true}))}:{}),
      rotationAuto:true,
    } as RotationPeriod)),new Set(selected),()=>data.capacity,new Set(),true);
    setDraft(previous=>previous.map((game,index)=>({...game,fractions:rotationUnits([auto[index]]).map(unit=>splitMatchLineup(unit.period,data.capacity,new Set(selected)).starters)})));
  }
  return <section className="space-y-3 rounded-xl border bg-card p-3 sm:p-4">
    <header className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="text-base font-semibold">Convocazione giornata</h3><p className="text-sm text-muted-foreground">{data.name} · {dayLabel(data.date)} · {data.games.length} gare</p></div>
      {data.publishedAt&&<span className="rounded-full bg-primary/10 px-2 py-1 text-xs text-primary">Pubblicata</span>}</header>
    <div className="flex flex-wrap gap-2">{(["callups","lineups"] as const).map(item=><Button key={item} type="button" size="sm" variant={tab===item?"default":"outline"} onClick={()=>setTab(item)}>{item==="callups"?"Convocazione":"Schieramenti e minutaggi"}</Button>)}</div>
    {tab==="callups"?<>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">Data e ora del ritrovo<Input type="datetime-local" value={meetingAt} disabled={!data.editable||save.isPending} onChange={event=>setMeetingAt(event.target.value)}/></label>
        <label className="text-sm">Luogo del ritrovo<Input value={place} disabled={!data.editable||save.isPending} onChange={event=>setPlace(event.target.value)} placeholder="Campo sportivo…"/></label>
      </div>
      <div className="divide-y rounded-lg border px-3">{data.games.map(game=><div key={game.id} className="flex flex-wrap items-center gap-2 py-2 text-sm"><strong className="text-primary tabular-nums">{timeLabel(game.date)}</strong><span className="min-w-0 flex-1 break-words">vs {game.opponent}</span><span className="text-xs text-muted-foreground">{game.location}</span></div>)}</div>
      <MatchCallupRoster roster={data.roster.filter(player=>data.editable?!player.historicalOnly:selected.includes(player.id)).map(player=>({id:player.id,name:player.lastName+" "+player.firstName,called:selected.includes(player.id),disabled:player.blocked,note:[player.reason,player.conflict].filter(Boolean).join(" · "),highlighted:Boolean(player.conflict),state:player.blocked?"blocked" as const:"eligible" as const}))}
        onCallup={data.editable&&!save.isPending?changePlayer:undefined}/>
    </>:<>
      {data.editable&&<div className="flex flex-wrap justify-end gap-2"><Button size="sm" variant="outline" disabled={!selected.length||save.isPending||!draft.length} onClick={suggest}>Calcola schieramenti</Button></div>}
      <div className="space-y-2">{data.games.map(game=>{
        const editing=draft.find(item=>item.matchId===game.id);
        const saved=buildMatchRotationSummary(game.plan,totalRoster,data.capacity);
        const historicalRoster=data.roster.filter(player=>game.calledIds.includes(player.id)||game.draft.fractions.some(part=>part.includes(player.id)));
        const storedPlan=game.plan as {tournamentDaySinglePeriod?:boolean;periods?:unknown[]}|null;
        const hasSavedLineup=Boolean(storedPlan?.tournamentDaySinglePeriod&&storedPlan.periods?.length)||game.draft.fractions.some(part=>part.length>0)||saved.rows.some(row=>row.plannedMinutes>0);
        return <details key={game.id} className="rounded-lg border bg-background">
          <DisclosureSummary className="px-3 py-2 text-sm"><span className="min-w-0 break-words"><strong className="text-primary">{timeLabel(game.date)}</strong> · {game.opponent}{editing&&<span className="block text-xs text-muted-foreground">{editing.duration}′ · {editing.fractions.length} {editing.fractions.length===1?"frazione":"frazioni"}</span>}</span></DisclosureSummary>
          <div className="space-y-3 border-t p-3">
            {!editing?<>
              <p className="text-sm text-muted-foreground">{hasSavedLineup?"Schieramento salvato · sola lettura":"Schieramento non registrato"}</p>
              {hasSavedLineup&&<div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-xs text-muted-foreground"><th className="py-2 text-left">Giocatore</th>{partMinutes(game.draft).map((minutes,index)=><th key={index} className="min-w-12 px-1 text-center">{game.draft.fractions.length===1?"Gara":index+1+"ª"}<br/>{matchMinutesLabel(minutes,true)}</th>)}<th className="px-1 text-right">Prev.</th><th className="px-1 text-right">Eff.</th></tr></thead>
                <tbody>{historicalRoster.map(player=>{const row=saved.rows.find(item=>item.playerId===player.id);return <tr key={player.id} className="border-b"><th scope="row" className="min-w-28 break-words py-2 text-left font-medium">{player.lastName} {player.firstName}</th>{game.draft.fractions.map((starters,index)=>{const starting=starters.includes(player.id);return <td key={index} className="px-1 text-center"><span className={"inline-flex h-8 w-9 items-center justify-center rounded border "+(starting?"bg-primary/15 text-primary":"bg-muted text-muted-foreground")} aria-label={starting?"Titolare":"Riserva"}>{starting?"T":"R"}</span></td>;})}<td className="text-right">{row?matchMinutesLabel(row.plannedMinutes,true):"—"}</td><td className="text-right">{row?.actualMinutes!=null?matchMinutesLabel(row.actualMinutes,true):"—"}</td></tr>;})}</tbody></table><p className="mt-2 text-xs text-muted-foreground">T · Titolare　R · Riserva</p></div>}
            </>:<>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs">Durata (min)<Input type="number" min={1} max={180} step={.25} value={editing.duration} disabled={!data.editable||save.isPending} onChange={event=>{const duration=Number(event.target.value);if(duration>=1&&duration<=180&&editing.fractions.length<=Math.floor(duration*4))update(game.id,old=>({...old,duration,firstPartMinutes:undefined}));}}/></label>
                <label className="text-xs">Frazioni<ScrollableSelect className="w-full" value={String(editing.fractions.length)} disabled={!data.editable||save.isPending} onValueChange={value=>update(game.id,old=>({...old,firstPartMinutes:undefined,fractions:Array.from({length:Number(value)},(_,i)=>old.fractions[i]??[])}))}>
                  {Array.from({length:Math.min(20,Math.floor(editing.duration*4))},(_,i)=><option key={i+1} value={String(i+1)}>{i+1}</option>)}
                </ScrollableSelect></label>
              </div>
              {editing.fractions.length===2&&<label className="block text-xs">Prima frazione (min)<Input type="number" min={.25} max={editing.duration-.25} step={.25} value={partMinutes(editing)[0]} disabled={!data.editable||save.isPending} onChange={event=>{const minutes=Number(event.target.value);if(minutes>=.25&&minutes<=editing.duration-.25)update(game.id,old=>({...old,firstPartMinutes:minutes}));}}/></label>}
              <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-xs text-muted-foreground"><th className="py-2 text-left">Giocatore</th>{partMinutes(editing).map((minutes,i)=><th key={i} className="min-w-12 px-1 text-center">{editing.fractions.length===1?"Gara":i+1+"ª"}<br/>{matchMinutesLabel(minutes,true)}</th>)}</tr></thead>
                <tbody>{roster.map(player=><tr key={player.id} className="border-b"><th scope="row" className="min-w-28 break-words py-2 text-left font-medium">{player.lastName} {player.firstName}</th>{editing.fractions.map((starters,i)=>{
                  const starting=starters.includes(player.id);return <td key={i} className="px-1 text-center"><Button type="button" size="sm" variant={starting?"default":"outline"} className="w-9 px-0" aria-label={player.lastName+" "+player.firstName+", frazione "+(i+1)+": "+(starting?"Titolare":"Riserva")} aria-pressed={starting} disabled={!data.editable||save.isPending||(!starting&&starters.length>=data.capacity)}
                    onClick={()=>update(game.id,old=>({...old,fractions:old.fractions.map((part,index)=>index===i?(starting?part.filter(id=>id!==player.id):[...part,player.id]):part)}))}>{starting?"T":"R"}</Button></td>;
                })}</tr>)}</tbody></table></div>
              <p className="text-xs text-muted-foreground">T · Titolare　R · Riserva</p>
              {data.editable&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editing.closeLineup===true} disabled={save.isPending} onChange={event=>update(game.id,old=>({...old,closeLineup:event.target.checked}))}/>Chiudi schieramento al salvataggio</label>}
            </>}
          </div>
        </details>;
      })}</div>
      <section className="rounded-lg border p-3"><h4 className="font-semibold">Minutaggio complessivo della giornata</h4><div className="divide-y text-sm">{totalRoster.map(player=>{const total=totals.get(player.id)!;return <div key={player.id} className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-3 py-2"><span className="break-words">{player.lastName} {player.firstName}</span><span>{matchMinutesLabel(total.planned,true)} prev.</span><span className="text-muted-foreground">{total.recorded?matchMinutesLabel(total.actual,true)+" eff.":"— eff."}</span></div>;})}</div></section>
    </>}
    {blockedSelected&&<p role="alert" className="text-sm text-destructive">Verifica i convocati con indisponibilità o regole non soddisfatte.</p>}
    {save.error&&<p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
    {notice&&<p role="status" className="text-sm text-primary">{notice}</p>}
    {data.editable&&<div className="flex flex-wrap justify-end gap-2">
      <Button type="button" variant="outline" disabled={save.isPending||!meetingAt||!place.trim()||blockedSelected} onClick={()=>saveDay(false)}>Salva giornata</Button>
      <Button type="button" disabled={save.isPending||!meetingAt||!place.trim()||!selected.length||blockedSelected} onClick={()=>saveDay(true)}>Pubblica convocazione</Button>
    </div>}
  </section>;
}

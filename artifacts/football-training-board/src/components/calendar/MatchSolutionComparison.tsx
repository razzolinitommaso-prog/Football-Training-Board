import {useState} from 'react';
import {buildMatchRotationSummary} from '@workspace/api-zod';
import {matchSolutionOptions,solutionSnapshot,type MatchSolution,type MatchSolutionId} from '@/lib/match-solutions';
import type {RotationPeriod} from '@/lib/match-period-rotation';
import {matchMinutesLabel} from './MatchRotationComparison';
type Player={id:number;firstName:string;lastName:string};
export function MatchSolutionComparison({solutions,editing,live,players,limit}:{solutions:Partial<Record<MatchSolutionId,MatchSolution<RotationPeriod>>>;editing:MatchSolutionId;live:MatchSolution<RotationPeriod>;players:Player[];limit:number}){
 const [left,setLeft]=useState<MatchSolutionId>('three'),[right,setRight]=useState<MatchSolutionId>('four');
 const slots={...solutions,[editing]:solutionSnapshot(live)},options=matchSolutionOptions.filter(o=>slots[o.id]);
 const a=slots[left],b=slots[right];
 const summaries=[a,b].map(plan=>plan?buildMatchRotationSummary(plan,players,limit):null);
 const ids=new Set(summaries.flatMap(s=>s?.rows.map(r=>r.playerId)??[]));
 const rows=players.filter(p=>ids.has(p.id)).sort((a,b)=>(a.lastName+' '+a.firstName).localeCompare(b.lastName+' '+b.firstName,'it'));
 return <section aria-label="Confronto soluzioni" className="space-y-3 border-y py-3">
  <h4 className="font-semibold">Confronto soluzioni</h4>
  <p className="text-xs text-muted-foreground">Confronto delle proposte, comprese le modifiche ancora da salvare. La soluzione attiva della partita non cambia.</p>
  {options.length<4&&<p className="text-xs text-muted-foreground">Per confrontare un’alternativa, aprila prima dagli schieramenti.</p>}
  <div className="grid grid-cols-2 gap-3">{([left,right] as const).map((value,index)=><label key={index} className="min-w-0 text-xs">Soluzione {index===0?'A':'B'}<select aria-label={'Confronto soluzione '+(index===0?'A':'B')} className="mt-1 w-full min-w-0 rounded-md border bg-background p-2" value={value} onChange={e=>(index===0?setLeft:setRight)(e.target.value as MatchSolutionId)}>{options.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</select></label>)}</div>
  {left===right&&<p role="status" className="text-xs">Stai confrontando la stessa soluzione.</p>}
  {rows.map(player=>{
   const pair=summaries.map(s=>s?.rows.find(r=>r.playerId===player.id));
   const patterns=pair.map((r,index)=>JSON.stringify([r?.cells.map(c=>[c.key,c.status])??[],summaries[index]?.units.map(u=>[u.key,u.minutes])]));
   const changed=patterns[0]!==patterns[1],delta=(pair[1]?.plannedMinutes??0)-(pair[0]?.plannedMinutes??0);
   return <div key={player.id} className={'grid grid-cols-2 gap-2 border-b py-3 md:grid-cols-[minmax(10rem,1fr)_2fr_2fr] '+(changed?'bg-amber-50/60 dark:bg-amber-950/20':'')}>
    <div className="col-span-2 text-sm md:col-span-1"><strong>{player.lastName} {player.firstName}</strong><p className="text-xs text-muted-foreground">{changed?'Schieramento diverso':'Stesso schieramento'} · B − A: {delta>0?'+':delta<0?'−':''}{matchMinutesLabel(Math.abs(delta))}</p></div>
    {pair.map((row,index)=><div key={index} className="min-w-0 text-xs"><strong>{index===0?'A':'B'} · {matchMinutesLabel(row?.plannedMinutes??0)}</strong><div className="mt-1 flex flex-wrap gap-1">{summaries[index]?.units.map(unit=>{const cell=row?.cells.find(c=>c.key===unit.key);return <span key={unit.key} className={'rounded px-1.5 py-1 '+(cell?.status==='T'?'bg-emerald-100 text-emerald-950':'bg-muted')}>{unit.label}: {cell?.status??'—'} · {matchMinutesLabel(unit.minutes)}</span>;})}</div></div>)}
   </div>;
  })}
  <p className="text-xs text-muted-foreground">T = titolare · P = panchina · — = non assegnato. Le differenze sono evidenziate.</p>
 </section>;
}

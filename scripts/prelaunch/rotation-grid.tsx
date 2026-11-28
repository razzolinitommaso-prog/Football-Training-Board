import {useState} from 'react';
import {buildMatchRotationSummary} from '@workspace/api-zod';
import {MatchRotationComparison} from '../../artifacts/football-training-board/src/components/calendar/MatchRotationComparison';
import {editManualLineupCell,seedMatchReport,type RotationPeriod} from '../../artifacts/football-training-board/src/lib/match-period-rotation';
const players=['Modi Cosimo','Mei Lorenzo','Aiello Diego','Zantonetti Dario','Omokudu Joshua Itsemiye','Omokudu Delight','Tendi Leonardo','Razzolini Edoardo Neri'].map((name,index)=>({id:101+index,firstName:'',lastName:name,jerseyNumber:index+1}));
const planKind=new URLSearchParams(location.search).get('plan');
const initial:RotationPeriod[]=Array.from({length:planKind==='three'?3:4},(_,i)=>{
 const ids=players.map((_,j)=>players[(j+i)%players.length].id),fractions=(planKind==='four'?[1,2,2,1]:[1,2,2,3])[i];
 const part=(index:number)=>({key:index===0?'t'+(i+1):index===1?'t'+(i+1)+'-second':'t'+(i+1)+'-part-'+index,label:'Frazione',minutes:String(12/fractions),lineupPlayerIds:[...ids.slice(index),...ids.slice(0,index)],lineupStarterCount:5,lineupManual:true});
 return {...part(0),label:(i+1)+'° tempo',minutes:'12',fractionCount:fractions,...(fractions>1?{secondPart:part(1)}:{}),...(fractions>2?{additionalParts:[part(2)]}:{})};
});
export function RotationGridFixture(){
 const [periods,setPeriods]=useState(initial),params=new URLSearchParams(location.search),readonly=params.has('readonly');
 const visible=params.has('single')?players.slice(0,1):players;
 const report=params.has('actual')?seedMatchReport(initial,new Set(players.map(p=>p.id)),()=>5):undefined;
 return <main className="mx-auto max-w-6xl p-3"><MatchRotationComparison summary={buildMatchRotationSummary({periods,postMatchReport:report},visible,5)} onStatus={readonly?undefined:(id,key,reserve)=>setPeriods(previous=>editManualLineupCell(previous,new Set(players.map(p=>p.id)),()=>5,key,id,reserve))} /></main>;
}

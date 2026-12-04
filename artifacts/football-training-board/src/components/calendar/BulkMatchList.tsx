import { format } from "date-fns";

type Match = {id:number;date:string;teamId?:number|null;teamName?:string|null;opponent:string;homeAway:string;competition?:string|null};
export function BulkMatchList({matches,teams,selectedIds,onToggle,onSelectAll}:{
  matches:Match[];teams:{id:number;name:string}[];selectedIds:Set<number>;
  onToggle:(id:number,checked:boolean)=>void;onSelectAll:(checked:boolean)=>void;
}) {
  const teamName=(match:Match)=>match.teamName || teams.find(team=>team.id===match.teamId)?.name || "—";
  const dateText=(match:Match)=>{const date=new Date(match.date);return Number.isNaN(date.getTime())?match.date:format(date,"dd/MM/yyyy HH:mm");};
  const checkbox=(match:Match)=><input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" aria-label={`Seleziona partita ${match.opponent}`} checked={selectedIds.has(match.id)} onChange={event=>onToggle(match.id,event.target.checked)}/>;
  return <section aria-label="Elenco partite da selezionare" className="w-full min-w-0 border-y">
    <ul className="divide-y sm:hidden" aria-label="Partite da selezionare">
      {matches.map(match=><li key={match.id}>
        <label className="flex w-full cursor-pointer items-start gap-3 py-3 [overflow-wrap:normal] [word-break:normal]">
          {checkbox(match)}
          <span className="min-w-0 flex-1 space-y-1">
            <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground"><span>{dateText(match)}</span><span>{match.homeAway==="home"?"Casa":"Trasferta"}</span></span>
            <span className="block text-sm font-semibold leading-relaxed">{match.opponent}</span>
            <span className="block text-sm leading-relaxed">{teamName(match)}</span>
            <span className="block text-xs leading-relaxed text-muted-foreground">{match.competition ?? "—"}</span>
          </span>
        </label>
      </li>)}
    </ul>
    <div className="hidden max-h-[420px] max-w-full overflow-auto sm:block">
      <table className="w-full min-w-[44rem] text-sm [overflow-wrap:normal] [word-break:normal]" aria-label="Partite da selezionare">
        <thead className="sticky top-0 border-b bg-background"><tr>
          <th className="w-10 p-2 text-left"><input type="checkbox" aria-label="Seleziona tutte le partite" checked={matches.length>0&&matches.every(match=>selectedIds.has(match.id))} onChange={event=>onSelectAll(event.target.checked)}/></th>
          <th className="whitespace-nowrap p-2 text-left">Data</th><th className="p-2 text-left">Squadra</th><th className="p-2 text-left">Avversario</th><th className="whitespace-nowrap p-2 text-left">Tipo</th><th className="p-2 text-left">Competizione</th>
        </tr></thead>
        <tbody>{matches.map(match=><tr key={match.id} className="border-b last:border-b-0">
          <td className="p-2 align-top">{checkbox(match)}</td><td className="whitespace-nowrap p-2 align-top">{dateText(match)}</td>
          <td className="p-2 align-top">{teamName(match)}</td><td className="p-2 align-top font-medium">{match.opponent}</td>
          <td className="whitespace-nowrap p-2 align-top">{match.homeAway==="home"?"Casa":"Trasferta"}</td><td className="p-2 align-top">{match.competition ?? "—"}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </section>;
}

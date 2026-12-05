import { useEffect, useRef, useState } from "react";
import type { MatchPdfImportResult } from "@/lib/match-calendar-pdf";
import { selectTournamentSociety, tournamentSocietyChoices } from "@/lib/tournament-society-choice";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

export function useTournamentSocietyChoice() {
  const [pending,setPending]=useState<{parsed:MatchPdfImportResult;competition:string}|null>(null);
  const [selected,setSelected]=useState("");
  const resolve=useRef<((result:MatchPdfImportResult|null)=>void)|null>(null);
  useEffect(()=>()=>{resolve.current?.(null);resolve.current=null;},[]);
  const finish=(result:MatchPdfImportResult|null)=>{resolve.current?.(result);resolve.current=null;setPending(null);};
  const choose=(parsed:MatchPdfImportResult,competition:string):Promise<MatchPdfImportResult|null>=>{
    if(parsed.recognized.length || !tournamentSocietyChoices(parsed).length)return Promise.resolve(parsed);
    setSelected("");setPending({parsed,competition});
    return new Promise(done=>{resolve.current=done;});
  };
  const dialog=<Dialog open={!!pending} onOpenChange={open=>{if(!open)finish(null);}}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader><DialogTitle>Quale squadra è la nostra?</DialogTitle>
        <DialogDescription>La società non è stata riconosciuta. Scegli il nome usato nel documento: verranno selezionate automaticamente tutte le sue gare. La scelta vale soltanto per questa importazione.</DialogDescription>
      </DialogHeader>
      {pending && <p className="text-sm text-muted-foreground">Programma letto: {pending.parsed.tournamentProgram?.filter(entry=>!entry.kind || entry.kind==="match").length ?? 0} gare · {tournamentSocietyChoices(pending.parsed).length} società</p>}
      {pending?.parsed.readingReview?.complete===false&&<div role="alert" className="text-sm text-amber-700">Lettura parziale o incerta: verifica il programma prima di importare.{pending.parsed.readingReview.warnings.map((warning,i)=><p key={i}>{warning}</p>)}</div>}
      <fieldset className="space-y-2"><legend className="sr-only">Società lette nel programma</legend>
        {pending && tournamentSocietyChoices(pending.parsed).map(choice=><label key={choice.name} className="flex cursor-pointer items-center gap-3 rounded-lg border p-3">
          <input type="radio" name="tournament-society" value={choice.name} checked={selected===choice.name} onChange={()=>setSelected(choice.name)}/>
          <span className="min-w-0 flex-1 break-words">{choice.name}</span><span className="shrink-0 text-xs text-muted-foreground">{choice.games} gare</span>
        </label>)}
      </fieldset>
      <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" onClick={()=>finish(null)}>Annulla</Button>
        <Button disabled={!selected} onClick={()=>{if(pending)finish(selectTournamentSociety(pending.parsed,selected,pending.competition));}}>Applica e mostra le partite</Button></div>
    </DialogContent>
  </Dialog>;
  return {choose,dialog};
}

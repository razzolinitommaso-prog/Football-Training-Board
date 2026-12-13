import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export function AvailabilityUnlock({ state, submit }: {
  state?:string|null; submit:(reason:string)=>Promise<void>;
}) {
  const [reason,setReason]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  if(state==="pending") return <p role="status" className="text-sm text-amber-700 dark:text-amber-300">Richiesta in attesa di autorizzazione.</p>;
  return <form className="space-y-2" onSubmit={async event=>{
    event.preventDefault();
    if(!reason.trim()||busy)return;
    setBusy(true);setError("");
    try{await submit(reason.trim());setReason("");}
    catch(error){setError(error instanceof Error?error.message:"Impossibile inviare la richiesta.");}
    finally{setBusy(false);}
  }}>
    {state==="rejected"&&<p className="text-sm text-muted-foreground">La richiesta precedente è stata respinta.</p>}
    <label className="block space-y-1 text-sm"><span>Motivo della modifica straordinaria</span>
      <Textarea value={reason} onChange={event=>setReason(event.target.value)} required maxLength={1000} rows={2}/>
    </label>
    <Button size="sm" variant="outline" disabled={busy||!reason.trim()}>Chiedi lo sblocco</Button>
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  </form>;
}

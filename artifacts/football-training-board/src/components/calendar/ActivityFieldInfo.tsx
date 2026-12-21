import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { withApi } from "@/lib/api-base";
import { type FieldSpaceActivityInfo } from "@workspace/api-zod";
import { MapPin, Shirt } from "lucide-react";
import { TournamentFieldMap } from "@/pages/calendari/TournamentFieldBoard";

type Props = { date?: string | Date | null; startTime?: string | null; teamId?: number | null; matchId?: number | null; location?: string | null; lockerRoom?: string | null; inactive?: boolean; showMap?: boolean };
const romeDate = new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome",year:"numeric",month:"2-digit",day:"2-digit"});
const romeTime = new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Rome",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});

export function ActivityFieldInfo({date,startTime,teamId,matchId,location,lockerRoom,inactive,showMap=true}:Props) {
  const {club,user,role,profileKey} = useAuth();
  const ref = useRef<HTMLDivElement>(null);
  const [visible,setVisible] = useState(false);
  useEffect(()=>{
    if (!ref.current || visible) return;
    if (!window.IntersectionObserver) { setVisible(true); return; }
    const observer = new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)) {setVisible(true);observer.disconnect();}}, {rootMargin:"160px"});
    observer.observe(ref.current);
    return ()=>observer.disconnect();
  },[visible,inactive]);
  const parsed = date ? new Date(date) : null;
  const valid = parsed && Number.isFinite(parsed.getTime());
  const localCalendarDate = typeof date === "string" && /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?$/.test(date) ? date : null;
  const day = valid ? (localCalendarDate ? localCalendarDate.slice(0,10) : romeDate.format(parsed)) : "";
  const start = startTime || (valid ? (localCalendarDate && localCalendarDate.length > 10 ? localCalendarDate.slice(11,16) : romeTime.format(parsed)) : "");
  const query = useQuery<FieldSpaceActivityInfo>({
    queryKey:["field-activity",club?.id,user?.id,role,profileKey,day,teamId,matchId,start],
    enabled:visible && !inactive && !!club && !!day && (!!matchId || (!!teamId && !!start)),
    staleTime:0,
    queryFn:async()=>{
      const params = new URLSearchParams({date:day,...(matchId ? {matchId:String(matchId)} : {teamId:String(teamId),startTime:start})});
      const response=await fetch(withApi(`/api/field-planning/activity?${params}`),{credentials:"include"});
      if(!response.ok) throw Error("Disposizione non disponibile");
      return response.json();
    },retry:false,
  });
  if (inactive) return null;
  const assigned = query.data?.plans ?? [];
  const place = query.data?.location || location;
  const room = query.data?.lockerRoom || lockerRoom;
  return <div ref={ref} className="min-h-px min-w-0 space-y-2">
    {assigned.length ? assigned.map((plan,index)=><div key={`${plan.facility}-${plan.startTime}-${index}`} className="rounded-lg border bg-muted/20 p-3 text-sm">
      <div className="flex items-center gap-2 font-medium"><MapPin className="h-4 w-4 shrink-0 text-primary"/><span>{plan.facility} · {plan.fieldNumbers.map(n=>`Campo ${n}`).join(", ")}</span></div>
      <p className="mt-1 text-xs text-muted-foreground">{plan.startTime}–{plan.endTime}</p>
      {(plan.lockerRoom || room) && <p className="mt-1 flex items-center gap-2"><Shirt className="h-4 w-4 shrink-0 text-primary"/>Spogliatoio {plan.lockerRoom || room}</p>}
      {showMap && <details className="mt-2"><summary className="cursor-pointer text-sm font-medium text-primary">Vedi disposizione campo</summary><div className="mt-2"><TournamentFieldMap layout={plan.layout} highlighted={plan.fieldNumbers}/></div></details>}
    </div>) : <>{place && <p className="flex items-center gap-1 text-xs text-muted-foreground"><MapPin className="h-3.5 w-3.5"/>{place}</p>}{room && <p className="flex items-center gap-1 text-xs text-muted-foreground"><Shirt className="h-3.5 w-3.5"/>Spogliatoio {room}</p>}</>}
  </div>;
}

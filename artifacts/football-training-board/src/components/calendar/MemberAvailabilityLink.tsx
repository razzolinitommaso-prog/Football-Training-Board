import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { familyApi } from "@/lib/family-actions";

export function MemberAvailabilityLink({eventKey,matchId}:{eventKey?:string;matchId?:number}) {
  const {club,user,role}=useAuth();
  const query=useQuery({queryKey:["member-availability-event",club?.id,user?.id,role,eventKey,matchId],
    queryFn:()=>familyApi<{key:string;starts_at:string}|null>(`/availability-workflow/event?${eventKey?`key=${encodeURIComponent(eventKey)}`:`matchId=${matchId}`}`),
    enabled:!!club?.id&&!!user?.id&&Boolean(eventKey||matchId)&&role!=="parent"&&role!=="superadmin"&&(role!=="secretary"||eventKey?.startsWith("event:"))});
  if(!query.data||Date.parse(query.data.starts_at)<=Date.now()) return null;
  return <Button asChild size="sm" variant="outline"><Link href={`/disponibilita?event=${encodeURIComponent(query.data.key)}`}>Segnala indisponibilità</Link></Button>;
}

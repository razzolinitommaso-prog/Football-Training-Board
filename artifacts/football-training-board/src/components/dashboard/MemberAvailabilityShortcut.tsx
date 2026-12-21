import { useQuery } from "@tanstack/react-query";
import { CalendarCheck } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { familyApi } from "@/lib/family-actions";
import { DashboardShortcut } from "./DashboardShortcut";

export const availabilityNoticeKey = (clubId?:number, userId?:number) => ["availability-notices",clubId,userId];

export function MemberAvailabilityShortcut() {
  const {club,user}=useAuth();
  const {data}=useQuery({queryKey:[...availabilityNoticeKey(club?.id,user?.id),"summary"],
    queryFn:()=>familyApi<{unread:number;pending:number}>("/availability-workflow/notices?summary=1"),refetchInterval:20_000,
    enabled:!!club?.id&&!!user?.id});
  const count=data?.unread??0;
  const pending=data?.pending??0;
  return <DashboardShortcut href="/disponibilita" icon={CalendarCheck} title="Disponibilità e sostituzioni"
    summary={[count?`${count} ${count===1?"comunicazione da visionare":"comunicazioni da visionare"}`:"",pending?`${pending} ${pending===1?"risposta obbligatoria":"risposte obbligatorie"}`:""].filter(Boolean).join(" · ")||"Impegni, richieste e sostituzioni"}
    tone={count||pending?"warning":undefined} pulse={count+pending>0}/>;
}

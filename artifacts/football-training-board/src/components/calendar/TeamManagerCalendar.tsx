import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { withApi } from "@/lib/api-base";
import { appointmentOccursOn, type CalendarAppointment } from "@/lib/calendar-appointments";
import { format, startOfMonth } from "date-fns";
import { it } from "date-fns/locale";
import { calendarMonthDays, GeneralCalendarMonth } from "@/components/calendar/GeneralCalendarMonth";
import { DisclosureSummary } from "@/components/ui/disclosure-summary";
import { MemberAvailabilityLink } from "./MemberAvailabilityLink";
import { ActivityFieldInfo } from "./ActivityFieldInfo";

import { managerTrainingEvents, type ManagerCalendarEvent, type ManagerTrainingCalendar, type ManagerTrainingSession } from "@/lib/team-manager-training-calendar";
const dateKey = (date: Date) => format(date, "yyyy-MM-dd");

export function TeamManagerCalendar({ events, training = [], trainingCalendar, teamId }: { events: ManagerCalendarEvent[]; training?: ManagerTrainingSession[]; trainingCalendar?: ManagerTrainingCalendar | null; teamId?:number|null }) {
  const { club, user } = useAuth();
  const appointments = useQuery<CalendarAppointment[]>({
    queryKey: ["/api/calendar-extra-events", club?.id, user?.id, "team-manager"],
    queryFn: async () => {
      const response = await fetch(withApi("/api/calendar-extra-events"), { credentials: "include" });
      if (!response.ok) throw new Error("Appuntamenti societari non disponibili.");
      return response.json();
    },
  });
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [selected, setSelected] = useState(() => dateKey(new Date()));
  const days = calendarMonthDays(month);
  const byDay = new Map<string, ManagerCalendarEvent[]>();
  for (const event of [...events, ...managerTrainingEvents(trainingCalendar, training, days[0], days[days.length - 1])]) {
    if (!event.date || !Number.isFinite(Date.parse(event.date))) continue;
    const key = dateKey(new Date(event.date));
    byDay.set(key, [...(byDay.get(key) ?? []), event]);
  }
  for (const day of days) {
    const key = dateKey(day);
    const dayEvents = (appointments.data ?? []).filter(event => appointmentOccursOn(event, day));
    if (!dayEvents.length) continue;
    byDay.set(key, [...(byDay.get(key) ?? []), ...dayEvents.map(event => ({
      id: "appointment-" + event.id,
      kind: "Appuntamento",
      title: event.title,
      date: key + "T" + (event.startTime || "00:00"),
      endTime: event.endTime,
      location: event.locationName ?? null,
      detail: event.notes ?? undefined,
    }))]);
  }
  const selectedEvents = byDay.get(selected) ?? [];
  return <section className="space-y-4">
    <div><h1 className="text-2xl font-bold">Calendario generale</h1><p className="mt-1 text-sm text-muted-foreground">Allenamenti, partite e appuntamenti della squadra.</p></div>
    {appointments.isError && <p role="status" className="text-sm text-muted-foreground">Appuntamenti societari non disponibili.</p>}
    <GeneralCalendarMonth month={month} selected={selected} onMonth={setMonth} onDay={setSelected}
      eventsOn={(_day, key) => {
        const items = byDay.get(key) ?? [];
        const sessions = items.filter(item => item.kind === "Allenamento");
        return {
          cancelled: sessions.some(item => item.status === "cancelled"),
          relocated: sessions.some(item => item.status === "relocated"),
          training: sessions.some(item => !["cancelled", "relocated"].includes(item.status ?? "")),
          match: items.some(item => item.kind === "Partita"),
          appointment: items.some(item => item.kind === "Appuntamento"),
        };
      }} />
    <div aria-live="polite" className="space-y-3">
      <h3 className="font-semibold capitalize">{format(new Date(`${selected}T12:00:00`), "EEEE d MMMM yyyy", { locale: it })}</h3>
      {selectedEvents.filter(event => event.kind !== "Partita").map(event => <article key={event.id} className="rounded-2xl border bg-card p-4">
        <p className="text-xs text-primary">{event.kind} · {format(new Date(event.date!), "HH:mm")}{event.endTime ? `–${event.endTime}` : ""}</p>
        <h4 className={`mt-1 break-words font-medium ${event.status === "cancelled" ? "text-red-700 dark:text-red-300" : ""}`}>{event.title}</h4>
        {event.kind === "Allenamento" ? <ActivityFieldInfo date={selected} startTime={format(new Date(event.date!),"HH:mm")} teamId={teamId} location={event.location} inactive={["cancelled","relocated"].includes(event.status??"")}/> : <p className="mt-1 break-words text-sm text-muted-foreground">{event.location || "Luogo da definire"}</p>}{event.detail && <p className="mt-2 whitespace-pre-line break-words text-sm">{event.detail}</p>}
        {event.kind==="Allenamento"&&teamId&&!['cancelled','relocated'].includes(event.status??"")&&<div className="mt-3"><MemberAvailabilityLink eventKey={`training:${teamId}-${format(new Date(event.date!),"yyyy-MM-dd-HH:mm")}`}/></div>}
        {event.kind==="Appuntamento"&&<div className="mt-3"><MemberAvailabilityLink eventKey={`event:${event.id.replace("appointment-","")}${appointments.data?.find(item=>`appointment-${item.id}`===event.id)?.dateFrom===selected?"":`:${selected}`}`}/></div>}
      </article>)}
      {selectedEvents.some(event => event.kind === "Partita") && <details className="rounded-2xl border bg-card">
        <DisclosureSummary className="p-4 font-semibold">Dettaglio partite</DisclosureSummary>
        <ul className="divide-y border-t px-4">
          {selectedEvents.filter(event => event.kind === "Partita").map(event => <li key={event.id} className="py-3 text-sm">
            <p className="font-semibold">{event.title}</p>
            <p className="text-muted-foreground">{format(new Date(event.date!), "HH:mm")} {event.location && (" · " + event.location)}</p>
            <ActivityFieldInfo date={event.date} matchId={Number(event.id.replace("match-",""))}/>
            <MemberAvailabilityLink matchId={Number(event.id.replace("match-",""))}/>
          </li>)}
        </ul>
      </details>}
      {!selectedEvents.length && <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">Nessun appuntamento per questo giorno.</p>}
    </div>
  </section>;
}

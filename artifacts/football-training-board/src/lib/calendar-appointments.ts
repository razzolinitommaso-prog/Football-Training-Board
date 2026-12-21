import { format } from "date-fns";
import type { EventPartyCounts } from "@/lib/family-actions";

export type FamilyEventReply = { eventId:number; attending:boolean; counts:EventPartyCounts };

export type CalendarAppointment = {
  id: number;
  title: string;
  category?: string;
  familyPrices?: EventPartyCounts | null;
  familyReplyDeadline?: string | null;
  requiresAvailability?: number | boolean;
  familyReply?: FamilyEventReply | null;
  dateFrom: string;
  dateTo: string;
  startTime?: string | null;
  endTime?: string | null;
  frequency?: string | null;
  weekdays?: number[] | null;
  locationName?: string | null;
  notes?: string | null;
};

export const eventReplyRequired=(event:CalendarAppointment)=>Boolean(event.requiresAvailability||event.familyReplyDeadline);
export const eventReplyOpen=(event:CalendarAppointment,today:string)=>eventReplyRequired(event)&&today<=(event.familyReplyDeadline??event.dateFrom)
  &&(!!event.familyReplyDeadline||Date.now()<Date.parse(`${event.dateFrom}T${event.startTime||"00:00"}`));

export function appointmentOccursOn(event: CalendarAppointment, day: Date): boolean {
  const key = format(day, "yyyy-MM-dd");
  return event.dateFrom <= key && key <= event.dateTo &&
    (event.frequency !== "selected_days" || Boolean(event.weekdays?.includes(day.getDay())));
}

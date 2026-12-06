import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameMonth, startOfMonth, startOfWeek } from "date-fns";
import { it } from "date-fns/locale";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const markers = [
  ["training", "Allenamento", "bg-emerald-500"],
  ["cancelled", "Allenamento annullato", "bg-red-600"],
  ["relocated", "Allenamento spostato", "bg-violet-600"],
  ["match", "Partita", "bg-amber-500"],
  ["appointment", "Appuntamento", "bg-sky-500"],
] as const;
type Marker = typeof markers[number][0];
export const calendarDayKey = (day: Date) => format(day, "yyyy-MM-dd");
export const calendarMonthDays = (month: Date) => eachDayOfInterval({
  start: startOfWeek(startOfMonth(month), { weekStartsOn: 1 }),
  end: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }),
});

export function GeneralCalendarMonth({ month, selected, onMonth, onDay, eventsOn }: {
  month: Date;
  selected: string;
  onMonth: (month: Date) => void;
  onDay: (day: string) => void;
  eventsOn: (day: Date, key: string) => Partial<Record<Marker, boolean>>;
}) {
  return <section aria-label="Calendario mensile" className="rounded-2xl border bg-card p-3 sm:p-4">
    <div className="mb-4 flex items-center justify-between gap-3">
      <Button type="button" variant="outline" size="icon" aria-label="Mese precedente" onClick={() => onMonth(addMonths(month, -1))}><ChevronLeft className="h-4 w-4" /></Button>
      <div className="text-center">
        <h2 aria-live="polite" className="text-base font-semibold capitalize">{format(month, "MMMM yyyy", { locale: it })}</h2>
        <p className="text-xs text-muted-foreground">Tocca una data per vedere gli impegni.</p>
      </div>
      <Button type="button" variant="outline" size="icon" aria-label="Mese successivo" onClick={() => onMonth(addMonths(month, 1))}><ChevronRight className="h-4 w-4" /></Button>
    </div>
    <div aria-hidden="true" className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground">
      {["L", "M", "M", "G", "V", "S", "D"].map((day, index) => <span key={index}>{day}</span>)}
    </div>
    <div className="mt-2 grid grid-cols-7 gap-1">
      {calendarMonthDays(month).map(day => {
        const key = calendarDayKey(day);
        const marks = eventsOn(day, key);
        const visible = markers.filter(([id]) => marks[id]);
        return <button key={key} type="button" aria-pressed={key === selected}
          aria-label={[format(day, "EEEE d MMMM yyyy", { locale: it }), ...visible.map(([, label]) => label)].join(", ")}
          onClick={() => { onDay(key); if (!isSameMonth(day, month)) onMonth(startOfMonth(day)); }}
          className={cn("min-h-14 rounded-xl border p-1 text-left focus-visible:ring-2 focus-visible:ring-primary",
            marks.cancelled ? "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200"
              : key === selected ? "border-primary bg-primary/10" : "border-transparent bg-muted/30 hover:border-primary/40",
            key === selected && marks.cancelled && "ring-1 ring-red-600",
            !isSameMonth(day, month) && !marks.cancelled && "opacity-50")}>
          <span className="block text-xs font-semibold">{day.getDate()}</span>
          <span aria-hidden="true" className="mt-2 flex flex-wrap gap-1">
            {visible.map(([id, , color]) => <span key={id} className={cn("h-1.5 w-1.5 rounded-full", color)} />)}
          </span>
        </button>;
      })}
    </div>
    <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-muted-foreground">
      {markers.map(([id, label, color]) => <span key={id} className="inline-flex items-center gap-1"><span className={cn("h-2 w-2 rounded-full", color)} />{label}</span>)}
    </div>
  </section>;
}

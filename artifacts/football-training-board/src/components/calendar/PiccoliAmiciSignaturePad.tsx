import { useId, useRef, useState, type PointerEvent } from "react";
import { piccoliAmiciSignatureSchema, piccoliAmiciSignerRole, type PiccoliAmiciSignatureInput } from "@workspace/api-zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Point = [number, number];
type Props = {
  slot: number;
  version: number;
  defaultName: string;
  defaultRegistration?: string;
  defaultClub: string;
  clubs: string[];
  pending: boolean;
  onCancel: () => void;
  onSign: (signature: PiccoliAmiciSignatureInput) => void;
};

export function PiccoliAmiciSignaturePad({ slot, version, defaultName, defaultRegistration, defaultClub, clubs, pending, onCancel, onSign }: Props) {
  const id = useId();
  const [name, setName] = useState(defaultName);
  const [registration, setRegistration] = useState(defaultRegistration ?? "");
  const [club, setClub] = useState(defaultClub);
  const [strokes, setStrokes] = useState<Point[][]>([]);
  const [approved, setApproved] = useState(false);
  const pointer = useRef<number | null>(null);
  const confirmTap = useRef<{ id: number; x: number; y: number } | null>(null);
  const confirmedByTouch = useRef(false);
  const role = piccoliAmiciSignerRole(slot);
  const signature = piccoliAmiciSignatureSchema.safeParse({ slot, version, name, registration, club, approved, strokes });

  function point(event: PointerEvent<SVGSVGElement>): Point {
    const box = event.currentTarget.getBoundingClientRect();
    const clamp = (n: number) => Math.round(Math.max(0, Math.min(1, n)) * 10000) / 10000;
    return [clamp((event.clientX - box.left) / box.width), clamp((event.clientY - box.top) / box.height)];
  }

  function start(event: PointerEvent<SVGSVGElement>) {
    if (pending || event.button !== 0 || pointer.current !== null || strokes.length >= 32 || strokes.flat().length >= 1500) return;
    pointer.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    const first = point(event);
    setStrokes(previous => [...previous, [first]]);
  }

  function move(event: PointerEvent<SVGSVGElement>) {
    if (pointer.current !== event.pointerId) return;
    const next = point(event);
    setStrokes(previous => {
      const stroke = previous.at(-1);
      const last = stroke?.at(-1);
      if (!stroke || !last || stroke.length >= 480 || previous.flat().length >= 1500 ||
        Math.hypot(next[0] - last[0], next[1] - last[1]) < 0.0015) return previous;
      return [...previous.slice(0, -1), [...stroke, next]];
    });
  }

  function end(event: PointerEvent<SVGSVGElement>) {
    if (pointer.current !== event.pointerId) return;
    pointer.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  return <section className="min-w-0 space-y-3" aria-labelledby={id}>
    <h4 id={id} className="font-semibold">{role} · Versione {version}</h4>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="space-y-1 text-sm"><span>Nome e cognome</span><Input value={name} maxLength={90} onChange={event => setName(event.target.value)} /></label>
      <label className="space-y-1 text-sm"><span>Numero di tessera o matricola</span><Input value={registration} maxLength={35} onChange={event => setRegistration(event.target.value)} /></label>
      <label className="space-y-1 text-sm sm:col-span-2"><span>Società rappresentata{slot === 7 ? " (se presente)" : ""}</span>
        <Input list={id + "-clubs"} value={club} maxLength={100} onChange={event => setClub(event.target.value)} />
        <datalist id={id + "-clubs"}>{clubs.map(item => <option key={item} value={item} />)}</datalist>
      </label>
    </div>
    <p className="text-sm font-medium">Firma qui con il dito o con il mouse</p>
    <svg role="img" aria-label="Riquadro firma" viewBox="0 0 500 200"
      className="block aspect-[5/2] w-full touch-none select-none rounded-lg border bg-white"
      onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
      <line x1="20" y1="167" x2="480" y2="167" stroke="#cbd5e1" />
      {strokes.map((stroke, index) => <polyline key={index}
        points={stroke.map(([x, y]) => `${x * 500},${y * 200}`).join(" ")}
        fill="none" stroke="#0f213d" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />)}
    </svg>
    <Button type="button" size="sm" variant="outline" disabled={!strokes.length || pending} onClick={() => setStrokes([])}>Cancella firma</Button>
    <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1"
      checked={approved} onChange={event => setApproved(event.target.checked)} />
      <span>Ho letto entrambe le pagine e approvo il referto per la versione indicata.</span>
    </label>
    <div className="flex flex-wrap gap-2">
      <Button type="button" className="touch-manipulation" disabled={!signature.success || pending}
        onPointerDown={event => {
          confirmedByTouch.current = false;
          if (event.pointerType === "touch") confirmTap.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
        }}
        onPointerCancel={() => { confirmTap.current = null; }}
        onPointerUp={event => {
          const tap = confirmTap.current;
          confirmTap.current = null;
          if (event.pointerType !== "touch" || tap?.id !== event.pointerId ||
            Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > 12 || !signature.success || pending) return;
          confirmedByTouch.current = true;
          onSign(signature.data);
        }}
        onClick={event => {
          if (event.detail !== 0 && confirmedByTouch.current) return;
          if (signature.success && !pending) onSign(signature.data);
        }}>Conferma e firma</Button>
      <Button type="button" variant="ghost" disabled={pending} onClick={onCancel}>Annulla</Button>
    </div>
  </section>;
}

import { useEffect, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export function CameraCapture({ onCapture, disabled, label = "Scatta foto", size = "sm", className, editPortrait = false }: {
  onCapture: (file: File) => void;
  disabled?: boolean;
  label?: string;
  size?: "sm" | "default";
  className?: string;
  editPortrait?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [shot, setShot] = useState<{ file: File; url: string } | null>(null);
  const confirmed = useRef<File | null>(null);
  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url); }, [shot]);
  const [capturing, setCapturing] = useState(false);
  const [element, setElement] = useState<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (!open || !element || shot) return;
    let active = true;
    let stream: MediaStream | undefined;
    async function start() {
      try {
        if (!element || !navigator.mediaDevices?.getUserMedia) throw new Error();
        const camera = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1600 }, height: { ideal: 1200 } } });
        if (!active) {
          camera.getTracks().forEach(track => track.stop());
          return;
        }
        stream = camera;
        element.srcObject = camera;
        await element.play();
        if (active) setReady(true);
      } catch {
        stream?.getTracks().forEach(track => track.stop());
        if (active) setError("Fotocamera non disponibile. Controlla il permesso oppure carica la foto dal dispositivo.");
      }
    }
    void start();
    return () => {
      active = false;
      stream?.getTracks().forEach(track => track.stop());
      if (element) element.srcObject = null;
    };
  }, [open, element, shot]);

  async function capture() {
    if (!element?.videoWidth || !element.videoHeight) return;
    setCapturing(true);
    try {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1800 / Math.max(element.videoWidth, element.videoHeight));
      canvas.width = Math.max(1, Math.round(element.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(element.videoHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error();
      context.drawImage(element, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", .9));
      if (!blob) throw new Error();
      setShot({ file: new File([blob], "foto-" + Date.now() + ".jpg", { type: blob.type }), url: URL.createObjectURL(blob) });
    } catch {
      setError("Impossibile acquisire la foto. Riprova oppure caricala dal dispositivo.");
    } finally {
      setCapturing(false);
    }
  }

  return <>
    <Button type="button" variant="outline" size={size} className={className} disabled={disabled} onClick={() => {
      setReady(false);
      setShot(null);
      setError("");
      setOpen(true);
    }}><Camera className="mr-1.5 h-4 w-4" aria-hidden="true" />{label}</Button>
    <Dialog open={open} onOpenChange={value => { if (!capturing) setOpen(value); }}>
      <DialogContent onCloseAutoFocus={event => {
        const file = confirmed.current;
        if (!file) return;
        event.preventDefault();
        confirmed.current = null;
        onCapture(file);
      }}>
        <DialogHeader>
          <DialogTitle>Fotocamera</DialogTitle>
          <DialogDescription>{shot ? (editPortrait ? "Continua al ritaglio per centrare il volto o rimuovere lo sfondo." : "Controlla lo scatto e conferma per usarlo nella scheda.") : "Inquadra il soggetto e tocca Scatta."}</DialogDescription>
        </DialogHeader>
        {shot ? <img src={shot.url} alt="Foto scattata" className="max-h-[55dvh] w-full rounded-lg object-contain" /> : <video ref={setElement} muted autoPlay playsInline aria-label="Anteprima fotocamera" className="aspect-[4/3] max-h-[50dvh] w-full rounded-lg bg-black object-contain" />}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : !ready && !shot && <p role="status" className="text-sm">Apertura fotocamera…</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" disabled={capturing} onClick={() => setOpen(false)}>Annulla</Button>
          {shot ? <>
            <Button type="button" variant="outline" onClick={() => { setReady(false); setShot(null); }}>Ripeti scatto</Button>
            <Button type="button" onClick={() => { confirmed.current = shot.file; setShot(null); setOpen(false); }}>{editPortrait ? "Continua al ritaglio" : "Usa scatto"}</Button>
          </> : <Button type="button" disabled={!ready || capturing} onClick={() => void capture()}>{capturing ? "Acquisizione…" : "Scatta"}</Button>}
        </div>
      </DialogContent>
    </Dialog>
  </>;
}

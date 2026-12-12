import { useRef } from "react";
import { Upload } from "lucide-react";
import { CameraCapture } from "@/components/camera-capture";
import { Button } from "@/components/ui/button";
import { DOCUMENT_ACCEPT } from "@/lib/document-files";

export function DocumentFilePicker({ file, onChange, disabled }: {
  file: File | null;
  onChange: (file: File) => void;
  disabled?: boolean;
}) {
  const device = useRef<HTMLInputElement>(null);
  const select = (input: HTMLInputElement) => {
    const picked = input.files?.[0];
    if (picked) onChange(picked);
    input.value = "";
  };
  return <div className="space-y-2">
    <input ref={device} type="file" accept={DOCUMENT_ACCEPT} className="hidden" aria-label="Carica documento da dispositivo" disabled={disabled}
      onChange={event => select(event.currentTarget)} />
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => device.current?.click()}>
        <Upload className="mr-1.5 h-4 w-4" /> Carica da dispositivo
      </Button>
      <CameraCapture disabled={disabled} onCapture={onChange} />
    </div>
    {file && <p role="status" className="break-words text-xs text-muted-foreground">File selezionato: {file.name}</p>}
  </div>;
}

import { User } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export function PlayerPortrait({ imageUrl, name, compact = false }: {
  imageUrl?: string | null;
  name: string;
  compact?: boolean;
}) {
  if (!imageUrl) return <div role="img" aria-label="Foto non disponibile" className={compact
    ? "flex size-[72px] shrink-0 items-center justify-center rounded-lg border bg-muted/30 text-muted-foreground"
    : "flex size-24 shrink-0 items-center justify-center rounded-lg border bg-muted/30 text-muted-foreground"}>
    <User className="size-6" aria-hidden="true" />
  </div>;

  return <Dialog>
    <DialogTrigger asChild>
      <button type="button" aria-label={`Ingrandisci foto di ${name}`} className={compact
        ? "size-[72px] shrink-0 cursor-zoom-in"
        : "block w-full shrink-0 cursor-zoom-in sm:max-w-[25rem]"}>
        <img src={imageUrl} alt={name} loading={compact ? "lazy" : undefined} className={compact
          ? "size-full rounded-lg border bg-background object-contain"
          : "mx-auto block max-h-[68dvh] w-full rounded-lg bg-background object-contain sm:max-h-[25rem]"} />
      </button>
    </DialogTrigger>
    <DialogContent className="flex h-[95dvh] w-[calc(100vw-0.5rem)] max-w-[95vw] flex-col overflow-hidden p-2 sm:p-4">
      <DialogTitle className="pr-10">{name}</DialogTitle>
      <img src={imageUrl} alt={`Foto ingrandita di ${name}`} className="min-h-0 w-full flex-1 object-contain" />
    </DialogContent>
  </Dialog>;
}

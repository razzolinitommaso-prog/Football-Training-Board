import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { withApi } from "@/lib/api-base";
import { authHeadersFor, getAuthToken } from "@/lib/auth-token";
import { downloadExport, showDownloadError } from "@/lib/export-download";
import { tournamentPdfLogo } from "@/lib/callup-pdf";
import { useGetMyClub } from "@workspace/api-client-react";

export default function LineupSheetDownload({ matchId }: { matchId: number }) {
  const [pending, setPending] = useState(false);
  const { data: club } = useGetMyClub();

  async function download() {
    setPending(true);
    try {
      const token = getAuthToken();
      const url = withApi(`/api/matches/${matchId}/lineup-sheet/pdf`);
      const logo = await tournamentPdfLogo(club?.logoUrl);
      if (token !== getAuthToken()) throw Error("Il profilo è cambiato durante la generazione. Ripeti l’esportazione.");
      const headers = { Accept: "application/pdf", ...(logo ? { "Content-Type": "application/json" } : {}) };
      const response = await fetch(url, {
        ...(logo ? { method: "POST", body: JSON.stringify({ logo }) } : {}),
        credentials: "include",
        headers: authHeadersFor(url, { headers }) ?? headers,
      });
      if (!response.ok) {
        const error = await response.json().catch(() => null);
        throw Error(error?.error ?? "Impossibile preparare la distinta PDF.");
      }
      const pdf = await response.blob();
      if (await pdf.slice(0, 5).text() !== "%PDF-") throw Error("Il file restituito non è un PDF valido.");
      if (token !== getAuthToken()) throw Error("Il profilo è cambiato durante la generazione. Ripeti l’esportazione.");
      const filename = response.headers.get("Content-Disposition")?.match(/filename="([a-z0-9-]+\.pdf)"/i)?.[1];
      await downloadExport(pdf, filename ?? `partita-${matchId}-distinta.pdf`);
    } catch (error) {
      showDownloadError(error);
    } finally {
      setPending(false);
    }
  }

  return <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => void download()}>
    <Download className="mr-1 h-4 w-4" />{pending ? "Preparo la distinta…" : "Scarica distinta PDF"}
  </Button>;
}

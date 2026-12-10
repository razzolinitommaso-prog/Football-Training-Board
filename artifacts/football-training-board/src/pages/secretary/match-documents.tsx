import { useEffect, useRef, useState, type PointerEvent } from "react";
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker.mjs?url";
import { FileText, Upload } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { matchRefertoInputKind, refertoProvinces, refertoTemplateFields,
  type MatchRefertoModel, type PiccoliAmiciFields, type PiccoliAmiciSignature,
  type RefertoTemplate, type RefertoTemplateMark } from "@workspace/api-zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { matchDocumentRequest } from "@/lib/match-document-request";
import { downloadExport, showDownloadError } from "@/lib/export-download";
import { useAuth } from "@/hooks/use-auth";
import { getAuthToken } from "@/lib/auth-token";

const endpoint = "/api/secretary/match-documents";
const optionsClass = "min-h-10 w-full rounded-md border bg-background px-2";
const signerFields = Array.from({ length: 9 }, (_, i) => `dirigente_${i + 1}`);
type Team = { id: number; name: string };
type Row = { id: number; date: string; opponent: string; teamName: string | null };
type Report = Row & { model: MatchRefertoModel; fields: PiccoliAmiciFields; version: number; template: RefertoTemplate | null; signatures: PiccoliAmiciSignature[] };
type Lineup = Row & { filename: string; createdAt: string };
type Data = {
  teams: Team[];
  seasons: { name: string }[];
  templates: { id: number; name: string; region: string; delegation: string; season: string; teamIds: number[] }[];
  reports: Report[];
  lineups: Lineup[];
};
type Point = { x: number; y: number };

function fieldLabel(field: string) {
  const slot = Number(field.split("_")[1]);
  if (field.startsWith("dirigente_")) {
    if (slot === 7) return "Firma dirigente arbitro";
    return slot >= 8 ? `Firma tecnico squadra ${slot - 7}` : `Firma dirigente società ${slot}`;
  }
  if (field.startsWith("nota_")) return `Nota ${slot}`;
  return field === "terzo_tempo_fair_play" ? "Terzo tempo Fair Play" : field;
}

function TemplateEditor({ teams, seasons, onSaved }: { teams: Team[]; seasons: Data["seasons"]; onSaved: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [name, setName] = useState("");
  const [season, setSeason] = useState(seasons[0]?.name ?? "");
  const [region, setRegion] = useState("");
  const [delegation, setDelegation] = useState("");
  const [teamIds, setTeamIds] = useState<number[]>([]);
  const [page, setPage] = useState(0);
  const [readyPage, setReadyPage] = useState(-1);
  const [field, setField] = useState("Delegazione");
  const [choice, setChoice] = useState<RefertoTemplateMark["choice"]>("1");
  const [marks, setMarks] = useState<RefertoTemplateMark[]>([]);
  const [rectangle, setRectangle] = useState<Omit<RefertoTemplateMark, "field" | "page"> | null>(null);
  const [problem, setProblem] = useState("");
  const [detecting, setDetecting] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [suggestion, setSuggestion] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const start = useRef<Point | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!file) return;
    let active = true;
    GlobalWorkerOptions.workerSrc = pdfWorker;
    let load: ReturnType<typeof getDocument> | undefined;
    void file.arrayBuffer().then(bytes => {
      if (!active) return;
      load = getDocument({ data: bytes });
      return load.promise;
    }).then(document => {
      if (!active || !document) return;
      if (document.numPages > 20) throw new Error("Il modello deve avere al massimo 20 pagine.");
      setPdf(document);
      void import("@/lib/detect-referto-template").then(({ detectRefertoTemplate }) =>
        detectRefertoTemplate(document, file, () => active),
      ).then(result => {
        if (!active) return;
        setMarks(result.marks);
        setSuggestion(result.exact ? "Modello già riconosciuto. Controlla i riquadri proposti prima di confermare." :
          result.marks.length ? "Controlla i riquadri proposti e completa gli eventuali campi mancanti." :
          "Il PDF non ha prodotto riquadri affidabili. Puoi indicare i campi sull’anteprima.");
        if (result.scanFailed) setSuggestion(previous => previous + " La lettura della scansione non è riuscita su tutte le pagine.");
      }).catch(() => { if (active) setSuggestion("Riconoscimento non disponibile. Puoi indicare i campi sull’anteprima."); })
        .finally(() => { if (active) setDetecting(false); });
    }).catch(error => { if (active) { setProblem(error instanceof Error ? error.message : "PDF illeggibile."); setDetecting(false); } });
    return () => { active = false; void load?.destroy().catch(() => undefined); };
  }, [file]);

  useEffect(() => {
    if (!pdf) return;
    let active = true;
    let render: ReturnType<Awaited<ReturnType<PDFDocumentProxy["getPage"]>>["render"]> | undefined;
    void pdf.getPage(page + 1).then(source => {
      if (!active || !canvas.current) return;
      if (source.rotate % 360 !== 0 || source.view[0] !== 0 || source.view[1] !== 0) {
        throw new Error("Salva il PDF con pagine dritte e senza ritaglio prima di mappare questa pagina.");
      }
      const viewport = source.getViewport({ scale: 800 / source.getViewport({ scale: 1 }).width });
      canvas.current.width = viewport.width;
      canvas.current.height = viewport.height;
      render = source.render({ canvas: canvas.current, viewport });
      return render.promise;
    }).then(() => { if (active) setReadyPage(page); })
      .catch(error => { if (active) { setReadyPage(-1); setProblem(error instanceof Error ? error.message : "Anteprima non disponibile."); } });
    return () => { active = false; render?.cancel(); };
  }, [pdf, page]);

  const save = useMutation({
    mutationFn: async () => {
      if (!file || !pdf) return;
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = reject;
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.readAsDataURL(file);
      });
      await matchDocumentRequest(endpoint + "/templates", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, season, region, delegation, teamIds, marks, pageCount: pdf.numPages, pdf: base64 }),
      });
    },
    onSuccess: onSaved,
  });

  function position(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const clamp = (value: number) => Math.min(1, Math.max(0, value));
    return { x: clamp((event.clientX - bounds.left) / bounds.width), y: clamp((event.clientY - bounds.top) / bounds.height) };
  }

  function box(a: Point, b: Point) {
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
  }

  function overlay(mark: Omit<RefertoTemplateMark, "page" | "field">, key: number | string, label?: string) {
    return <span key={key} className="pointer-events-none absolute overflow-hidden border border-blue-600 bg-blue-500/25 text-[9px] text-slate-950"
      style={{ left: `${mark.x * 100}%`, top: `${mark.y * 100}%`, width: `${mark.width * 100}%`, height: `${mark.height * 100}%` }}>{label}</span>;
  }

  return <section className="space-y-4 rounded-lg border bg-card p-3 text-card-foreground sm:p-5" aria-label="Carica modello per annata">
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="space-y-1 text-sm">PDF vuoto
        <Input type="file" accept="application/pdf,.pdf" onChange={event => {
          const selected = event.target.files?.[0];
          if (!selected) return;
          setProblem("");
          if (selected.size > 5_000_000) { setProblem("Il PDF deve essere al massimo di 5 MB."); return; }
          setPdf(null); setReadyPage(-1); setPage(0); setMarks([]);
          setDetecting(true); setReviewed(false); setSuggestion(""); setEditing(null);
          setName(selected.name.replace(/\.pdf$/i, "").slice(0, 150));
          setFile(selected);
        }} />
      </label>
      <label className="space-y-1 text-sm">Titolo del modello<Input value={name} onChange={event => setName(event.target.value)} maxLength={150} /></label>
      <label className="space-y-1 text-sm">Stagione<Input value={season} onChange={event => setSeason(event.target.value)} placeholder="2026/2027" list="referto-seasons" />
        <datalist id="referto-seasons">{seasons.map(item => <option key={item.name} value={item.name} />)}</datalist>
      </label>
      <label className="space-y-1 text-sm">Regione<select className={optionsClass} value={region} onChange={event => { setRegion(event.target.value); setDelegation(""); }}>
        <option value="">Scegli regione</option>{Object.keys(refertoProvinces).map(item => <option key={item}>{item}</option>)}
      </select></label>
      <label className="space-y-1 text-sm">Delegazione<Input value={delegation} onChange={event => setDelegation(event.target.value)} maxLength={100} list="referto-delegations" />
        <datalist id="referto-delegations">{Object.values(refertoProvinces[region] ?? {}).map(item => <option key={item} value={item} />)}</datalist>
      </label>
    </div>
    <fieldset className="grid gap-2 sm:grid-cols-2">
      <legend className="mb-2 font-medium">Annate a cui assegnare il PDF</legend>
      {teams.map(team => <label key={team.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={teamIds.includes(team.id)}
        onChange={event => setTeamIds(previous => event.target.checked ? [...previous, team.id] : previous.filter(id => id !== team.id))} />{team.name}</label>)}
    </fieldset>
    {detecting && <p role="status" className="text-sm">Riconoscimento di campi e riquadri firma…</p>}
    {pdf && <div className="space-y-3">
      {suggestion && <p role="status" className="text-sm">{suggestion} {marks.length > 0 && `${marks.length} riquadri.`}</p>}
      <p className="text-sm">Per correggere un riquadro, seleziona Modifica. Per aggiungerne uno, scegli il campo e trascina sull’anteprima.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="space-y-1 text-sm">Campo<select className={optionsClass} value={field} onChange={event => setField(event.target.value)}>
          {[...refertoTemplateFields, ...signerFields].map(item => <option key={item} value={item}>{fieldLabel(item)}</option>)}
        </select></label>
        {matchRefertoInputKind(field) === "rating" && <label className="space-y-1 text-sm">Valore della casella<select className={optionsClass} value={choice}
          onChange={event => setChoice(event.target.value as RefertoTemplateMark["choice"])}>{["1", "2", "3", "4"].map(item => <option key={item}>{item}</option>)}</select></label>}
      </div>
      <div className="flex items-center gap-3">
        <Button type="button" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Indietro</Button>
        <span className="text-sm">Pagina {page + 1} di {pdf.numPages}</span>
        <Button type="button" variant="outline" disabled={page + 1 === pdf.numPages} onClick={() => setPage(page + 1)}>Avanti</Button>
      </div>
      <div className="relative w-full max-w-3xl touch-none border bg-white"
        onPointerDown={event => {
          if (detecting || readyPage !== page || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          start.current = position(event);
        }}
        onPointerMove={event => { if (start.current) setRectangle(box(start.current, position(event))); }}
        onPointerUp={event => {
          if (!start.current) return;
          const area = box(start.current, position(event));
          start.current = null; setRectangle(null);
          if (area.width < .005 || area.height < .005) return;
          const rating = matchRefertoInputKind(field) === "rating" ? choice : undefined;
          setMarks(previous => [...previous.filter((mark, index) => index !== editing && (mark.field !== field || mark.choice !== rating)), { field, page, choice: rating, ...area }]);
          setReviewed(false); setEditing(null);
        }}
        onPointerCancel={() => { start.current = null; setRectangle(null); }}>
        <canvas aria-label="Anteprima del PDF da mappare" ref={canvas} className="block h-auto w-full" />
        {readyPage === page && marks.filter(mark => mark.page === page).map((mark, index) => overlay(mark, index, fieldLabel(mark.field)))}
        {rectangle && overlay(rectangle, "draft")}
      </div>
      {!!marks.length && <ul className="divide-y border-y">{marks.map((mark, index) =>
        <li key={index} className="flex items-center justify-between gap-2 py-1 text-sm">
          <span>{fieldLabel(mark.field)}{mark.choice && ` · ${mark.choice}`} · pag. {mark.page + 1}</span>
          <div className="flex flex-wrap gap-1">
            <Button type="button" size="sm" variant="outline" aria-pressed={editing === index} onClick={() => {
              setEditing(index); setField(mark.field); setChoice(mark.choice ?? "1"); setPage(mark.page);
              canvas.current?.scrollIntoView({ block: "nearest" });
            }}>Modifica</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => {
              setEditing(null); setReviewed(false); setMarks(previous => previous.filter((_, i) => i !== index));
            }}>Rimuovi</Button>
          </div>
        </li>)}</ul>}
      {marks.length > 0 && <label className="flex items-start gap-2 text-sm font-medium">
        <input type="checkbox" className="mt-1" checked={reviewed} onChange={event => setReviewed(event.target.checked)} />
        Confermo i campi e i riquadri firma del modello
      </label>}
    </div>}
    {(problem || save.error) && <p role="alert" className="text-sm text-destructive">{problem || save.error?.message}</p>}
    <Button type="button" disabled={save.isPending || detecting || !reviewed || !pdf || !name.trim() || !/^\d{4}\/\d{4}$/.test(season) || !region ||
      !delegation.trim() || !teamIds.length || !marks.some(mark => signerFields.includes(mark.field)) ||
      !marks.some(mark => !signerFields.includes(mark.field))} onClick={() => save.mutate()}>Attiva modello</Button>
  </section>;
}

export default function MatchDocumentsPage() {
  const { club, user } = useAuth();
  const key = [endpoint, club?.id, user?.id];
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery<Data>({
    queryKey: key, queryFn: async () => (await matchDocumentRequest(endpoint)).json(),
  });
  const [view, setView] = useState<"reports" | "lineups" | "templates">("reports");
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  async function download(row: Report | Lineup) {
    setBusy(true);
    const token = getAuthToken();
    try {
      let blob: Blob;
      let name: string;
      if ("filename" in row) {
        blob = await (await matchDocumentRequest(`${endpoint}/lineups/${row.id}/pdf`)).blob();
        name = row.filename;
      } else {
        const { buildSchoolRefertoPdf } = await import("@/lib/signed-piccoli-amici-pdf");
        const custom = row.template ? { template: row.template,
          bytes: await (await matchDocumentRequest(`${endpoint}/templates/${row.template.id}/pdf`)).arrayBuffer() } : undefined;
        blob = await buildSchoolRefertoPdf(row.model, row.id, row.version, row.fields, row.signatures, custom);
        name = `referto-${row.id}.pdf`;
      }
      if (token !== getAuthToken()) throw new Error("Il profilo è cambiato. Riapri il documento.");
      await downloadExport(blob, name);
    } catch (cause) { showDownloadError(cause); }
    finally { setBusy(false); }
  }
  const list = view === "reports" ? data?.reports : data?.lineups;
  return <main className="mx-auto max-w-5xl space-y-4 rounded-xl bg-background p-3 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="flex items-center gap-2 text-xl font-semibold"><FileText className="size-5" />Distinte e referti</h1>
      <Button type="button" onClick={() => { setView("templates"); setUploading(true); }}><Upload className="mr-1 size-4" />Carica modello per annata</Button>
    </div>
    <nav aria-label="Documenti gara" className="flex flex-wrap gap-2">
      {([{ id: "reports", name: "Referti gara" }, { id: "lineups", name: "Distinte gara" }, { id: "templates", name: "Modelli referto" }] as const).map(item =>
        <Button type="button" key={item.id} variant={view === item.id ? "default" : "outline"} onClick={() => setView(item.id)}>{item.name}</Button>)}
    </nav>
    {isLoading && <p role="status">Caricamento…</p>}
    {error && <p role="alert" className="text-destructive">{error.message}</p>}
    {data && view === "templates" && <>
      {uploading && <TemplateEditor key={club?.id} teams={data.teams} seasons={data.seasons}
        onSaved={() => { setUploading(false); void queryClient.invalidateQueries({ queryKey: key }); }} />}
      {!uploading && !data.templates.length && <p className="text-sm text-muted-foreground">Nessun modello caricato.</p>}
      <ul className="divide-y border-y">{data.templates.map(template => <li key={template.id} className="py-2">
        <p className="font-medium">{template.name}</p><p className="text-sm text-muted-foreground">{template.season} · {template.region} · {template.delegation}</p>
        <p className="text-sm">{template.teamIds.map(id => data.teams.find(team => team.id === id)?.name).filter(Boolean).join(" · ") || "Versione precedente"}</p>
      </li>)}</ul>
    </>}
    {data && view !== "templates" && <>
      {!list?.length && <p className="text-sm text-muted-foreground">{view === "reports" ? "Nessun referto salvato." : "Nessuna distinta generata."}</p>}
      <ul className="divide-y border-y">{list?.map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
        <div>
          <p className="font-medium">{row.teamName} · {row.opponent}</p>
          <p className="text-sm text-muted-foreground">{new Date(row.date).toLocaleDateString("it-IT", { timeZone: "Europe/Rome" })}
            {"signatures" in row ? ` · Versione ${row.version} · ${row.signatures.length} firme`
              : ` · Generata il ${new Date(row.createdAt).toLocaleString("it-IT", { timeZone: "Europe/Rome" })}`}</p>
        </div>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void download(row)}>Scarica PDF</Button>
      </li>)}</ul>
    </>}
  </main>;
}

import { PiccoliAmiciSignaturePad } from "./PiccoliAmiciSignaturePad";
import { useId, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  matchRefertoInputKind, matchRefertoGroups, matchRefertoLabels, refertoSignerSlots, refertoTeamCount,
  piccoliAmiciCounts, piccoliAmiciLevels, piccoliAmiciMatchFields,
  piccoliAmiciNotes, type MatchRefertoModel, type PiccoliAmiciFields,
  type PiccoliAmiciSignature, type PiccoliAmiciSignatureInput,
} from "@workspace/api-zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DisclosureSummary } from "@/components/ui/disclosure-summary";
import { withApi } from "@/lib/api-base";
import { authHeadersFor, getAuthToken } from "@/lib/auth-token";
import { downloadExport, showDownloadError } from "@/lib/export-download";

type Referto = { fields: PiccoliAmiciFields; version: number; signatures: PiccoliAmiciSignature[] };
const labels: Record<string, string> = {
  "terzo_tempo_fair_play": "Terzo tempo Fair Play",
  NC: "Club non classificato", A: "Qualifica non nota",
};

async function requestReferto<T>(matchId: number, method: "GET" | "PUT" | "POST" = "GET", data?: object): Promise<T> {
  const url = withApi(`/api/matches/${matchId}/match-referto${method === "POST" ? "/signature" : ""}`);
  const headers = data ? { "Content-Type": "application/json" } : undefined;
  const response = await fetch(url, {
    method,
    credentials: "include",
    headers: authHeadersFor(url, { headers }) ?? headers,
    body: data ? JSON.stringify(data) : undefined,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error ?? "Impossibile accedere al referto.");
  return result;
}

export function SchoolMatchReferto({ matchId, model }: { matchId: number; model: MatchRefertoModel }) {
  const id = useId();
  const [draft, setDraft] = useState<Referto | null>(null);
  const [signatureSlot, setSignatureSlot] = useState<number | null>(null);
  const signatureTrigger = useRef<HTMLButtonElement | null>(null);
  const [pending, setPending] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function run(action: "open" | "save" | "download") {
    setPending(true);
    setError("");
    setMessage("");
    const token = getAuthToken();
    try {
      if (action === "open") {
        const report = await requestReferto<Referto>(matchId);
        if (token !== getAuthToken()) throw new Error("Il profilo è cambiato. Riapri il referto.");
        setDraft(report);
      } else if (draft) {
        if (action === "save") {
          if (draft.signatures.length && !window.confirm("Salvare una nuova versione? Le firme attuali resteranno nello storico e dovranno essere raccolte di nuovo.")) return;
          const saved = await requestReferto<{ version: number }>(matchId, "PUT", { version: draft.version, fields: draft.fields, replaceSigned: draft.signatures.length > 0 });
          setDraft({ ...draft, version: saved.version, signatures: [] });
          setSignatureSlot(null);
          setDirty(false);
          setMessage("Referto salvato.");
        } else {
          let report = draft;
          if (draft.version > 0) {
            const latest = await requestReferto<Referto>(matchId);
            if (token !== getAuthToken()) throw new Error("Il profilo è cambiato. Riapri il referto.");
            if (latest.version !== draft.version) throw new Error("Il referto è cambiato. Riapri la scheda prima di scaricarlo.");
            if (dirty && latest.signatures.length) throw new Error("Salva la nuova versione prima di esportare il referto modificato.");
            if (!dirty) {
              setDraft(latest);
              report = latest;
            }
          }
          let pdf: Blob;
          if (model !== "piccoli-amici" || (report.signatures.length && !dirty)) {
            const { buildSchoolRefertoPdf } = await import("@/lib/signed-piccoli-amici-pdf");
            pdf = await buildSchoolRefertoPdf(model, matchId, report.version, report.fields, dirty ? [] : report.signatures);
          } else {
            const { buildPiccoliAmiciPdf } = await import("@/lib/piccoli-amici-pdf");
            pdf = await buildPiccoliAmiciPdf(report.fields);
          }
          if (token !== getAuthToken()) throw new Error("Il profilo è cambiato. Riapri il referto.");
          await downloadExport(pdf, `referto-${model}-${matchId}.pdf`);
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossibile completare l’operazione.");
      if (action === "download") showDownloadError(cause);
    } finally {
      setPending(false);
    }
  }

  async function sign(signature: PiccoliAmiciSignatureInput) {
    if (!draft || dirty || pending) return;
    setPending(true);
    setError("");
    setMessage("");
    const token = getAuthToken();
    try {
      const signed = await requestReferto<PiccoliAmiciSignature>(matchId, "POST", signature);
      if (token !== getAuthToken()) throw new Error("Il profilo è cambiato. Riapri il referto.");
      setDraft({ ...draft, signatures: [...draft.signatures, signed] });
      setSignatureSlot(null);
      setMessage("Firma e approvazione registrate.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossibile registrare la firma.");
    } finally {
      setPending(false);
    }
  }

  function field(name: string, label = labels[name] ?? name) {
    const value = draft?.fields[name];
    const inputId = id + "-" + name.replace(/\s+/g, "-");
    function change(next: string | boolean) {
      setDraft(current => current && ({ ...current, fields: { ...current.fields, [name]: next } }));
      setDirty(true);
      setSignatureSlot(null);
      setMessage("");
    }
    const kind = matchRefertoInputKind(name);
    if (kind === "rating") return <label key={name} className="block min-w-0 space-y-1 text-sm">
      <span>{label}</span>
      <select className="h-9 w-full rounded-md border bg-background px-2" value={typeof value === "string" ? value : ""}
        onChange={event => change(event.target.value)}>
        <option value="">Scegli una valutazione</option>
        {["Non sufficiente", "Sufficiente", "Buono", "Ottimo"].map((rating, index) => <option key={rating} value={index + 1}>{index + 1} · {rating}</option>)}
      </select>
    </label>;
    return kind === "check"
      ? <label key={name} className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox"
          checked={value === true} onChange={event => change(event.target.checked)} />{label}</label>
      : <label key={name} htmlFor={inputId} className="block min-w-0 space-y-1 text-sm">
          <span>{label}</span>
          <Input id={inputId} maxLength={250} value={typeof value === "string" ? value : ""}
            onChange={event => change(event.target.value)} />
        </label>;
  }

  const signingClubs = draft ? [...new Set(Array.from({ length: refertoTeamCount(model) }, (_, index) =>
    String(draft.fields[`Società ${index + 1}`] ?? "").trim()).filter(Boolean))] : [];

  return <section className="min-w-0 space-y-3" aria-labelledby={id}>
    <h3 id={id} className="font-semibold">Referto gara · {matchRefertoLabels[model]}</h3>
    <details className="space-y-2 border-b pb-2 text-sm">
      <DisclosureSummary className="font-medium">Come firmare da mobile</DisclosureSummary>
      <ol className="list-decimal space-y-1 pl-5">
        <li>Salva il referto e fai leggere al firmatario entrambe le pagine.</li>
        <li>Apri <strong>Firme e approvazioni</strong> e consegna il dispositivo al firmatario per inserire i dati e tracciare la firma.</li>
        <li>Il firmatario spunta la conferma di lettura e tocca <strong>Conferma e firma</strong>. Nel PDF compaiono il tratto e il registro delle approvazioni.</li>
      </ol>
      <p className="text-muted-foreground">Una modifica salvata crea una nuova versione da firmare. Per la consegna, usa le modalità di firma richieste dalla Delegazione.</p>
    </details>
    {!draft && <Button type="button" size="sm" variant="outline" disabled={pending}
      onClick={() => void run("open")}>Apri referto</Button>}
    {draft && <>
      <fieldset disabled={pending} className="min-w-0 space-y-3">
        {model === "piccoli-amici" ? <>
        <details open className="border-b pb-3">
          <DisclosureSummary className="text-sm font-medium">Dati della gara</DisclosureSummary>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{piccoliAmiciMatchFields.map(name => field(name))}</div>
        </details>
        {[1, 2, 3, 4].map(number => {
          const name = `Società ${number}`;
          return <details key={name} className="border-b pb-3">
            <DisclosureSummary className="text-sm font-medium">{name}{draft.fields[name] ? ` · ${draft.fields[name]}` : ""}</DisclosureSummary>
            <div className="mt-2 space-y-2">
              {field(name)}
              <div className="grid gap-x-3 sm:grid-cols-3">{piccoliAmiciCounts.map(count => field(`${name} - ${count}`, count))}</div>
              <div className="flex flex-wrap gap-x-4">{piccoliAmiciLevels.map(level => field(`${name} - ${level}`, labels[level] ?? level))}</div>
            </div>
          </details>;
        })}
        <details className="border-b pb-3">
          <DisclosureSummary className="text-sm font-medium">Fair Play e note disciplinari</DisclosureSummary>
          <div className="mt-2 space-y-2">{field("terzo_tempo_fair_play")}
            {piccoliAmiciNotes.map((name, index) => field(name, `Nota ${index + 1}`))}
          </div>
        </details>
        </> : matchRefertoGroups(model).map((group, index) => <details key={group.label} open={index === 0} className="border-b pb-3">
          <DisclosureSummary className="text-sm font-medium">{group.label}</DisclosureSummary>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {group.fields.map(name => field(name,
              name.startsWith("nota_") ? `Nota ${name.slice(5)}` :
                model === "esordienti" && name === "Dirigente responsabile" ? "Tecnico o dirigente arbitro" :
                model === "primi-calci" && name === "Società 3" ? "Società 3 (solo futsal)" :
                undefined))}
          </div>
        </details>)}
        <details className="border-b pb-3">
          <DisclosureSummary className="text-sm font-medium">Firme e approvazioni · {draft.signatures.length} registrate</DisclosureSummary>
          <div className="mt-2 divide-y">
            {(dirty || draft.version === 0) && <p className="text-sm text-muted-foreground">Salva il referto prima di raccogliere le firme.</p>}
            {refertoSignerSlots(model).map(slot => {
              const name = `dirigente_${slot}`;
              const signed = draft.signatures.find(item => item.slot === slot);
              const label = slot === 7 ? "Dirigente arbitro" : slot >= 8 ? `Tecnico squadra ${slot - 7} · solo Green Card` : `Dirigente società ${slot}`;
              return <div key={name} className="py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm">
                    <p className="font-medium">{label}</p>
                    {signed ? <>
                      <p className="font-medium text-primary">Firmato e approvato · {signed.name}</p>
                      <p className="text-muted-foreground">{signed.registration}{signed.club && ` · ${signed.club}`} · {new Date(signed.signedAt).toLocaleString("it-IT", { timeZone: "Europe/Rome" })}</p>
                    </> : draft.fields[name] && <p>{draft.fields[name]}</p>}
                  </div>
                  {!signed && <Button type="button" size="sm" variant="outline"
                    disabled={dirty || draft.version === 0 || signatureSlot !== null}
                    onClick={event => {
                      signatureTrigger.current = event.currentTarget;
                      setError("");
                      setSignatureSlot(slot);
                    }}>Firma referto</Button>}
                </div>

              </div>;
            })}
          </div>
        </details>
      </fieldset>
      <Dialog open={signatureSlot !== null} onOpenChange={open => { if (!open && !pending) setSignatureSlot(null); }}>
        {signatureSlot !== null && <DialogContent
          className="block p-3 max-sm:inset-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0 sm:max-w-3xl"
          onOpenAutoFocus={event => {
            event.preventDefault();
            if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
          }}
          onCloseAutoFocus={event => {
            if (!signatureTrigger.current || !signatureTrigger.current.isConnected) return;
            event.preventDefault();
            signatureTrigger.current.focus();
          }}>
          <DialogTitle className="pr-10">Firma referto</DialogTitle>
          <DialogDescription className="mt-1 mb-4">{matchRefertoLabels[model]}</DialogDescription>
          <PiccoliAmiciSignaturePad key={signatureSlot} slot={signatureSlot} version={draft.version}
            defaultName={String(draft.fields[`dirigente_${signatureSlot}`] ?? "")}
            defaultClub={String(draft.fields[`Società ${signatureSlot >= 8 ? signatureSlot - 7 : signatureSlot}`] ?? "")}
            clubs={signingClubs} pending={pending} onSign={value => void sign(value)} onCancel={() => setSignatureSlot(null)} />
          {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
        </DialogContent>}
      </Dialog>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={pending || signatureSlot !== null || (!dirty && draft.version > 0)} onClick={() => void run("save")}>Salva referto</Button>
        <Button type="button" size="sm" variant="outline" disabled={pending || (dirty && draft.signatures.length > 0)} onClick={() => void run("download")}>Scarica referto PDF</Button>
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => {
          if (dirty && !window.confirm("Chiudere il referto senza salvare le modifiche?")) return;
          setDraft(null);
          setSignatureSlot(null);
          setDirty(false);
          setError("");
          setMessage("");
        }}>Chiudi</Button>
      </div>
    </>}
    {error && signatureSlot === null && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </section>;
}

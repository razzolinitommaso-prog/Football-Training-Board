import { useId, useState } from "react";
import {
  isPiccoliAmiciCheck, piccoliAmiciCounts, piccoliAmiciLevels, piccoliAmiciMatchFields,
  piccoliAmiciNotes, piccoliAmiciSignatories, type PiccoliAmiciFields,
} from "@workspace/api-zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DisclosureSummary } from "@/components/ui/disclosure-summary";
import { withApi } from "@/lib/api-base";
import { authHeadersFor, getAuthToken } from "@/lib/auth-token";
import { downloadExport, showDownloadError } from "@/lib/export-download";

type Referto = { fields: PiccoliAmiciFields; version: number };
const labels: Record<string, string> = {
  "terzo_tempo_fair_play": "Terzo tempo Fair Play",
  NC: "Club non classificato", A: "Qualifica non nota",
};

async function requestReferto(matchId: number, draft?: Referto) {
  const url = withApi(`/api/matches/${matchId}/piccoli-amici-referto`);
  const headers = draft ? { "Content-Type": "application/json" } : undefined;
  const response = await fetch(url, {
    method: draft ? "PUT" : "GET",
    credentials: "include",
    headers: authHeadersFor(url, { headers }) ?? headers,
    body: draft ? JSON.stringify(draft) : undefined,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error ?? "Impossibile accedere al referto.");
  return result;
}

export function PiccoliAmiciReferto({ matchId }: { matchId: number }) {
  const id = useId();
  const [draft, setDraft] = useState<Referto | null>(null);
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
        const report = await requestReferto(matchId);
        if (token !== getAuthToken()) throw new Error("Il profilo è cambiato. Riapri il referto.");
        setDraft(report);
      } else if (draft) {
        if (action === "save") {
          const saved = await requestReferto(matchId, draft);
          setDraft({ ...draft, version: saved.version });
          setDirty(false);
          setMessage("Referto salvato.");
        } else {
          const { buildPiccoliAmiciPdf } = await import("@/lib/piccoli-amici-pdf");
          const pdf = await buildPiccoliAmiciPdf(draft.fields);
          if (token !== getAuthToken()) throw new Error("Il profilo è cambiato. Riapri il referto.");
          await downloadExport(pdf, `referto-piccoli-amici-${matchId}.pdf`);
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossibile completare l’operazione.");
      if (action === "download") showDownloadError(cause);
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
      setMessage("");
    }
    return isPiccoliAmiciCheck(name)
      ? <label key={name} className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox"
          checked={value === true} onChange={event => change(event.target.checked)} />{label}</label>
      : <label key={name} htmlFor={inputId} className="block min-w-0 space-y-1 text-sm">
          <span>{label}</span>
          <Input id={inputId} maxLength={250} value={typeof value === "string" ? value : ""}
            onChange={event => change(event.target.value)} />
        </label>;
  }

  return <section className="my-3 min-w-0 space-y-3 rounded-lg border bg-card p-3" aria-labelledby={id}>
    <h3 id={id} className="font-semibold">Referto gara · Piccoli Amici</h3>
    <aside className="space-y-2 rounded-md border bg-muted/30 p-3 text-sm" aria-labelledby={id + "-approvazione"}>
      <h4 id={id + "-approvazione"} className="font-semibold">Come funzionerebbe l’approvazione da mobile</h4>
      <p className="text-muted-foreground">Funzione proposta, in attesa di attivazione. Per la consegna, usa le modalità di firma richieste dalla Delegazione.</p>
      <ol className="list-decimal space-y-1 pl-5">
        <li>Chi compila salva il referto, indica gli accompagnatori e il dirigente arbitro, poi invia la richiesta.</li>
        <li>Ogni incaricato riceve una notifica nell’app oppure, se è di un’altra società, un invito personale da aprire nel browser.</li>
        <li>L’incaricato legge entrambe le pagine e sceglie <strong>Approva referto</strong> o <strong>Chiedi correzione</strong>, indicando il motivo.</li>
        <li>Chi ha inviato il referto vede chi ha risposto e chi manca. Dopo tutte le approvazioni può scaricare il PDF definitivo. Ogni modifica richiede l’approvazione della nuova versione.</li>
      </ol>
      <p><strong>Traccia dell’approvazione.</strong> Il registro associa a ogni risposta l’identità verificata, il ruolo, la data e l’ora, l’esito e la versione esatta del PDF. Le risposte alle versioni precedenti restano nello storico.</p>
    </aside>
    {!draft && <Button type="button" size="sm" variant="outline" disabled={pending}
      onClick={() => void run("open")}>Apri referto</Button>}
    {draft && <>
      <fieldset disabled={pending} className="min-w-0 space-y-3">
        <details open className="rounded-md border p-2">
          <DisclosureSummary className="text-sm font-medium">Dati della gara</DisclosureSummary>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{piccoliAmiciMatchFields.map(name => field(name))}</div>
        </details>
        {[1, 2, 3, 4].map(number => {
          const name = `Società ${number}`;
          return <details key={name} className="rounded-md border p-2">
            <DisclosureSummary className="text-sm font-medium">{name}{draft.fields[name] ? ` · ${draft.fields[name]}` : ""}</DisclosureSummary>
            <div className="mt-2 space-y-2">
              {field(name)}
              <div className="grid gap-x-3 sm:grid-cols-3">{piccoliAmiciCounts.map(count => field(`${name} - ${count}`, count))}</div>
              <div className="flex flex-wrap gap-x-4">{piccoliAmiciLevels.map(level => field(`${name} - ${level}`, labels[level] ?? level))}</div>
            </div>
          </details>;
        })}
        <details className="rounded-md border p-2">
          <DisclosureSummary className="text-sm font-medium">Fair Play e note disciplinari</DisclosureSummary>
          <div className="mt-2 space-y-2">{field("terzo_tempo_fair_play")}
            {piccoliAmiciNotes.map((name, index) => field(name, `Nota ${index + 1}`))}
          </div>
        </details>
        <details className="rounded-md border p-2">
          <DisclosureSummary className="text-sm font-medium">Accompagnatori e dirigente arbitro</DisclosureSummary>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">{piccoliAmiciSignatories.map((name, index) =>
            field(name, index === 6 ? "Dirigente arbitro" : `Dirigente società ${index + 1}`))}</div>
        </details>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={pending} onClick={() => void run("save")}>Salva referto</Button>
        <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => void run("download")}>Scarica referto PDF</Button>
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => {
          if (dirty && !window.confirm("Chiudere il referto senza salvare le modifiche?")) return;
          setDraft(null);
          setDirty(false);
          setError("");
          setMessage("");
        }}>Chiudi</Button>
      </div>
    </>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </section>;
}

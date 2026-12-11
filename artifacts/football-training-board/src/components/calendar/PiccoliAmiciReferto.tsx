import { matchDocumentRequest } from "@/lib/match-document-request";
import { PiccoliAmiciSignaturePad } from "./PiccoliAmiciSignaturePad";
import { useId, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  refertoProvince,
  refertoProvinces,
  matchRefertoInputKind,
  matchRefertoGroups,
  matchRefertoLabels,
  refertoSignerSlots,
  customRefertoSlots,
  type RefertoTemplate,
  refertoTeamCount,
  piccoliAmiciCounts,
  piccoliAmiciLevels,
  piccoliAmiciMatchFields,
  piccoliAmiciNotes,
  type MatchRefertoModel,
  type PiccoliAmiciFields,
  type PiccoliAmiciSignature,
  type PiccoliAmiciSignatureInput,
} from "@workspace/api-zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DisclosureSummary } from "@/components/ui/disclosure-summary";
import { withApi } from "@/lib/api-base";
import { authHeadersFor, getAuthToken } from "@/lib/auth-token";
import { downloadExport, showDownloadError } from "@/lib/export-download";

type Referto = {
  fields: PiccoliAmiciFields;
  version: number;
  signatures: PiccoliAmiciSignature[];
  template?: RefertoTemplate | null;
  away?: boolean;
  referenceClub?: string;
  hostClub?: string;
  clubNames?: string[];
  defaultRegion?: string;
  viewer?: { name: string; registration: string; club: string; slot: number } | null;
};
const labels: Record<string, string> = {
  terzo_tempo_fair_play: "Terzo tempo Fair Play",
  NC: "Club non classificato",
  A: "Qualifica non nota",
};

const scheduleFields = new Set(["Giorno", "Mese", "Anno", "Luogo", "Ora inizio", "Ora fine", "Delegazione", "Società responsabile"]);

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

export function SchoolMatchReferto({
  matchId,
  model,
  matchTitle,
  compact = false,
}: {
  matchId: number;
  model: MatchRefertoModel;
  matchTitle?: string;
  compact?: boolean;
}) {
  const id = useId();
  const [draft, setDraft] = useState<Referto | null>(null);
  const [addingClub, setAddingClub] = useState(false);
  const [rememberClub, setRememberClub] = useState(true);
  const [tab, setTab] = useState<"gara" | "squadre" | "firme">("gara");
  const openTrigger = useRef<HTMLButtonElement>(null);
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
        setTab("gara");
        setAddingClub(false);
        setRememberClub(true);
        setDraft(report);
      } else if (draft) {
        if (action === "save") {
          if (
            draft.signatures.length &&
            !window.confirm(
              "Salvare una nuova versione? Le firme attuali resteranno nello storico e dovranno essere raccolte di nuovo.",
            )
          )
            return;
          const saved = await requestReferto<{ version: number }>(matchId, "PUT", {
            version: draft.version,
            fields: draft.fields,
            replaceSigned: draft.signatures.length > 0,
            templateId: draft.template?.id ?? null,
            rememberResponsibleClub: addingClub && rememberClub,
          });
          const remembered = addingClub && rememberClub ? String(draft.fields["Società responsabile"] ?? "").trim() : "";
          setDraft({ ...draft, version: saved.version, signatures: [],
            clubNames: remembered ? [...new Set([...(draft.clubNames ?? []), remembered])] : draft.clubNames });
          if (remembered) setAddingClub(false);
          setSignatureSlot(null);
          setDirty(false);
          setMessage("Referto salvato.");
        } else {
          let report = draft;
          if (draft.version > 0) {
            const latest = await requestReferto<Referto>(matchId);
            if (token !== getAuthToken()) throw new Error("Il profilo è cambiato. Riapri il referto.");
            if (latest.version !== draft.version || latest.template?.id !== draft.template?.id)
              throw new Error("Il referto è cambiato. Riapri la scheda prima di scaricarlo.");
            if (dirty && latest.signatures.length)
              throw new Error("Salva la nuova versione prima di esportare il referto modificato.");
            if (!dirty) {
              setDraft(latest);
              report = latest;
            }
          }
          let pdf: Blob;
          if (report.template || model !== "piccoli-amici" || (report.signatures.length && !dirty)) {
            const { buildSchoolRefertoPdf } = await import("@/lib/signed-piccoli-amici-pdf");
            pdf = await buildSchoolRefertoPdf(
              model,
              matchId,
              report.version,
              report.fields,
              dirty ? [] : report.signatures,
              report.template ? {
                template: report.template,
                bytes: await (await matchDocumentRequest(`/api/matches/${matchId}/match-referto/template?id=${report.template.id}`)).arrayBuffer(),
              } : undefined,
            );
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

  function changeFields(fields: PiccoliAmiciFields) {
    setDraft((current) => current && { ...current, fields: { ...current.fields, ...fields } });
    setDirty(true);
    setMessage("");
  }

  function closeReport() {
    if (
      pending ||
      signatureSlot !== null ||
      (dirty && !window.confirm("Chiudere il referto senza salvare le modifiche?"))
    )
      return;
    setDraft(null);
    setDirty(false);
    setError("");
    setMessage("");
  }

  function field(name: string, label = labels[name] ?? name, type: "text" | "time" = "text") {
    if (draft?.template && !draft.template.marks.some(mark => mark.field === name)) return null;
    const value = draft?.fields[name];
    const inputId = id + "-" + name.replace(/\s+/g, "-");
    const change = (next: string | boolean) => changeFields({ [name]: next });
    const kind = matchRefertoInputKind(name);
    if (kind === "rating")
      return (
        <label key={name} className="block min-w-0 space-y-1 text-sm">
          <span>{label}</span>
          <select
            className="h-9 w-full rounded-md border bg-background px-2"
            value={typeof value === "string" ? value : ""}
            onChange={(event) => change(event.target.value)}
          >
            <option value="">Scegli una valutazione</option>
            {["Non sufficiente", "Sufficiente", "Buono", "Ottimo"].map((rating, index) => (
              <option key={rating} value={index + 1}>
                {index + 1} · {rating}
              </option>
            ))}
          </select>
        </label>
      );
    return kind === "check" ? (
      <label key={name} className="flex min-h-9 items-center gap-2 text-sm">
        <input type="checkbox" checked={value === true} onChange={(event) => change(event.target.checked)} />
        {label}
      </label>
    ) : (
      <label key={name} htmlFor={inputId} className="block min-w-0 space-y-1 text-sm">
        <span>{label}</span>
        <Input
          id={inputId}
          type={type}
          className="min-w-0 text-base sm:text-sm"
          maxLength={250}
          value={
            typeof value === "string" && type === "time" && /^\d:\d{2}$/.test(value)
              ? `0${value}`
              : typeof value === "string"
                ? value
                : ""
          }
          onChange={(event) => change(event.target.value)}
        />
      </label>
    );
  }

  const signingClubs = draft
    ? [
        ...new Set(
          Array.from({ length: refertoTeamCount(model) }, (_, index) =>
            String(draft.fields[`Società ${index + 1}`] ?? "").trim(),
          ).filter(Boolean),
        ),
      ]
    : [];

  const [year, month, day] = ["Anno", "Mese", "Giorno"].map((name) => String(draft?.fields[name] ?? "").trim());
  const date =
    /^\d{4}$/.test(year) && /^\d{1,2}$/.test(month) && /^\d{1,2}$/.test(day)
      ? `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`
      : "";
  const details = model === "piccoli-amici" ? piccoliAmiciMatchFields : matchRefertoGroups(model)[0].fields;
  const customFields = draft?.template ? [...new Set(draft.template.marks.map(mark => mark.field))]
    .filter(name => !/^dirigente_/.test(name) && !scheduleFields.has(name) && !details.includes(name)) : [];
  const delegation = String(draft?.fields.Delegazione ?? "");
  const region = String(draft?.fields.Regione ?? (refertoProvince(delegation)?.region ?? draft?.defaultRegion ?? ""));
  const provinces = Object.values(refertoProvinces[region] ?? {});
  const responsible = String(draft?.fields["Società responsabile"] ?? "");
  const clubOptions = [...new Set([draft?.hostClub, draft?.referenceClub, ...(draft?.clubNames ?? []), addingClub ? "" : responsible].filter(Boolean))] as string[];
  const viewerSigner = draft?.viewer && draft.viewer.slot === signatureSlot ? draft.viewer : null;
  const catalogSelect = "min-h-10 w-full min-w-0 rounded-md border bg-background px-2 text-base sm:text-sm";
  const tabs = [
    { id: "gara", title: "Gara" },
    { id: "squadre", title: "Squadre e note" },
    { id: "firme", title: "Firme" },
  ] as const;

  return (
    <section className="min-w-0 space-y-2" aria-label="Referto gara">
      {!compact && <h3 className="font-semibold">Referto gara · {matchRefertoLabels[model]}</h3>}
      <Button
        ref={openTrigger}
        type="button"
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() => void run("open")}
      >
        Apri referto
      </Button>
      {!draft && error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Dialog
        open={draft !== null}
        onOpenChange={(open) => {
          if (!open) closeReport();
        }}
      >
        {draft && (
          <DialogContent
            className="flex flex-col gap-0 overflow-hidden p-0 max-sm:inset-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0 sm:max-w-3xl"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              openTrigger.current?.focus();
            }}
          >
            <header className="sticky top-0 z-10 shrink-0 border-b bg-background px-3 pt-3 sm:px-5">
              <DialogTitle className="pr-10">Referto gara · {matchRefertoLabels[model]}</DialogTitle>
              <DialogDescription className="mt-1 mb-2 break-words pr-8">
                {matchTitle || "Compilazione, firme e PDF"}{draft.template && ` · ${draft.template.name}`}
              </DialogDescription>
              <nav aria-label="Sezioni del referto" className="grid grid-cols-3">
                {tabs.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={tab === item.id}
                    onClick={() => setTab(item.id)}
                    className={`min-h-11 border-b-2 px-1 text-sm font-medium ${tab === item.id ? "border-primary text-primary" : "border-transparent text-muted-foreground"}`}
                  >
                    {item.title}
                  </button>
                ))}
              </nav>
            </header>
            <fieldset disabled={pending} className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-5">
              <div hidden={tab !== "gara"} className="space-y-4">
                <label htmlFor={id + "-date"} className="block min-w-0 space-y-1 text-sm font-medium">
                  <span>Data della gara</span>
                  <Input
                    id={id + "-date"}
                    type="date"
                    className="min-w-0 text-base sm:max-w-64 sm:text-sm"
                    value={date}
                    onChange={(event) => {
                      const [nextYear = "", nextMonth = "", nextDay = ""] = event.target.value.split("-");
                      changeFields({
                        Anno: nextYear,
                        Mese: nextMonth,
                        Giorno: nextDay,
                      });
                    }}
                  />
                </label>
                <div className="grid grid-cols-2 gap-3" data-fixed-grid>
                  {field("Ora inizio", "Inizio", "time")}
                  {field("Ora fine", "Fine", "time")}
                </div>
                {field("Luogo")}
                {draft.away && <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
                  In trasferta il referto è a cura della società ospitante. Puoi comunque compilare questa scheda.
                </p>}
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block min-w-0 space-y-1 text-sm font-medium">
                    <span>Regione</span>
                    <select className={catalogSelect} value={region}
                      onChange={event => changeFields({ Regione: event.target.value, Delegazione: "" })}>
                      <option value="">Scegli regione</option>
                      {Object.keys(refertoProvinces).map(name => <option key={name}>{name}</option>)}
                    </select>
                  </label>
                  <label className="block min-w-0 space-y-1 text-sm font-medium">
                    <span>Delegazione</span>
                    <select className={catalogSelect} value={delegation} disabled={!region && !delegation}
                      onChange={event => changeFields({ Regione: region, Delegazione: event.target.value })}>
                      <option value="">Scegli delegazione</option>
                      {delegation && !provinces.includes(delegation) && <option>{delegation}</option>}
                      {provinces.map(name => <option key={name}>{name}</option>)}
                    </select>
                  </label>
                </div>
                {region && region !== "Toscana" && <p className="text-sm text-muted-foreground">
                  La delegazione segue la regione scelta. Il modello PDF disponibile è quello SGS Toscana.
                </p>}
                <div className="space-y-2">
                  <label className="block min-w-0 space-y-1 text-sm font-medium">
                    <span>Società responsabile</span>
                    <select className={catalogSelect} value={addingClub ? "__add__" : responsible}
                      onChange={event => {
                        const value = event.target.value;
                        setAddingClub(value === "__add__");
                        setRememberClub(true);
                        changeFields({ "Società responsabile": value === "__add__" ? "" : value });
                      }}>
                      <option value="">Scegli società</option>
                      {clubOptions.map(name => <option key={name}>{name}</option>)}
                      <option value="__add__">Aggiungi società</option>
                    </select>
                  </label>
                  {addingClub && <>
                    {field("Società responsabile", "Nome della società")}
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={rememberClub} onChange={event => setRememberClub(event.target.checked)} />
                      Ricorda per i prossimi referti
                    </label>
                  </>}
                </div>
                <details className="border-y py-2">
                  <DisclosureSummary className="text-sm font-medium">
                    Dati federali e modalità di gioco
                  </DisclosureSummary>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    {draft.viewer && model === "esordienti" && <div className="sm:col-span-2">
                      <Button type="button" size="sm" variant="outline" onClick={() => changeFields({
                        "Dirigente responsabile": draft.viewer!.name,
                        "Numero tessera": draft.viewer!.registration,
                      })}>Usa i miei dati se arbitro la gara</Button>
                    </div>}
                    {details
                      .filter((name) => !scheduleFields.has(name))
                      .map((name) =>
                        field(
                          name,
                          model === "esordienti" && name === "Dirigente responsabile"
                            ? "Tecnico o dirigente arbitro"
                            : undefined,
                        ),
                      )}
                  </div>
                </details>
              </div>
              <div hidden={tab !== "squadre"} className="space-y-3">
                {draft.template ? (
                  <div className="grid gap-3 sm:grid-cols-2">{customFields.map(name => field(name, /^nota_/.test(name) ? `Nota ${name.slice(5)}` : undefined))}</div>
                ) : model === "piccoli-amici" ? (
                  <>
                    {[1, 2, 3, 4].map((number) => {
                      const name = `Società ${number}`;
                      return (
                        <details key={name} className="border-b pb-3">
                          <DisclosureSummary className="text-sm font-medium">
                            {name}
                            {draft.fields[name] ? ` · ${draft.fields[name]}` : ""}
                          </DisclosureSummary>
                          <div className="mt-2 space-y-2">
                            {field(name)}
                            <div className="grid gap-x-3 sm:grid-cols-3">
                              {piccoliAmiciCounts.map((count) => field(`${name} - ${count}`, count))}
                            </div>
                            <div className="flex flex-wrap gap-x-4">
                              {piccoliAmiciLevels.map((level) => field(`${name} - ${level}`, labels[level] ?? level))}
                            </div>
                          </div>
                        </details>
                      );
                    })}
                    <details className="border-b pb-3">
                      <DisclosureSummary className="text-sm font-medium">
                        Fair Play e note disciplinari
                      </DisclosureSummary>
                      <div className="mt-2 space-y-2">
                        {field("terzo_tempo_fair_play")}
                        {piccoliAmiciNotes.map((name, index) => field(name, `Nota ${index + 1}`))}
                      </div>
                    </details>
                  </>
                ) : (
                  matchRefertoGroups(model)
                    .slice(1)
                    .map((group) => (
                      <details key={group.label} className="border-b pb-3">
                        <DisclosureSummary className="text-sm font-medium">{group.label}</DisclosureSummary>
                        <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                          {group.fields.map((name) =>
                            field(
                              name,
                              name.startsWith("nota_")
                                ? `Nota ${name.slice(5)}`
                                : model === "esordienti" && name === "Dirigente responsabile"
                                  ? "Tecnico o dirigente arbitro"
                                  : model === "primi-calci" && name === "Società 3"
                                    ? "Società 3 (solo futsal)"
                                    : undefined,
                            ),
                          )}
                        </div>
                      </details>
                    ))
                )}
              </div>
              <section hidden={tab !== "firme"} aria-label="Firme e approvazioni">
                <h4 className="font-semibold">Firme e approvazioni · {draft.signatures.length} registrate</h4>
                <details className="mt-2 space-y-2 border-b pb-2 text-sm">
                  <DisclosureSummary className="font-medium">Come firmare da mobile</DisclosureSummary>
                  <ol className="list-decimal space-y-1 pl-5">
                    <li>Salva il referto e fai leggere al firmatario entrambe le pagine.</li>
                    <li>
                      Apri <strong>Firme</strong> e consegna il dispositivo al firmatario per inserire i dati e
                      tracciare la firma.
                    </li>
                    <li>
                      Il firmatario spunta la conferma di lettura e tocca <strong>Conferma e firma</strong>. Nel PDF
                      compaiono il tratto e il registro delle approvazioni.
                    </li>
                  </ol>
                  <p className="text-muted-foreground">
                    Una modifica salvata crea una nuova versione da firmare. Per la consegna, usa le modalità di firma
                    richieste dalla Delegazione.
                  </p>
                </details>
                <div className="mt-2 divide-y">
                  {(dirty || draft.version === 0) && (
                    <p className="text-sm text-muted-foreground">Salva il referto prima di raccogliere le firme.</p>
                  )}
                  {(draft.template ? customRefertoSlots(draft.template) : refertoSignerSlots(model)).map((slot) => {
                    const name = `dirigente_${slot}`;
                    const signed = draft.signatures.find((item) => item.slot === slot);
                    const label =
                      slot === 7
                        ? "Dirigente arbitro"
                        : slot >= 8
                          ? `Tecnico squadra ${slot - 7} · solo Green Card`
                          : `Dirigente società ${slot}`;
                    return (
                      <div key={name} className="py-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-sm">
                            <p className="font-medium">{label}</p>
                            {signed ? (
                              <>
                                <p className="font-medium text-primary">Firmato e approvato · {signed.name}</p>
                                <p className="text-muted-foreground">
                                  {signed.registration}
                                  {signed.club && ` · ${signed.club}`} ·{" "}
                                  {new Date(signed.signedAt).toLocaleString("it-IT", { timeZone: "Europe/Rome" })}
                                </p>
                              </>
                            ) : (
                              draft.fields[name] && <p>{draft.fields[name]}</p>
                            )}
                          </div>
                          {!signed && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={dirty || draft.version === 0 || signatureSlot !== null}
                              onClick={(event) => {
                                signatureTrigger.current = event.currentTarget;
                                setError("");
                                setSignatureSlot(slot);
                              }}
                            >
                              Firma referto
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </fieldset>
            <Dialog
              open={signatureSlot !== null}
              onOpenChange={(open) => {
                if (!open && !pending) setSignatureSlot(null);
              }}
            >
              {signatureSlot !== null && (
                <DialogContent
                  className="block p-3 max-sm:inset-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0 sm:max-w-3xl"
                  onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
                  }}
                  onCloseAutoFocus={(event) => {
                    if (!signatureTrigger.current || !signatureTrigger.current.isConnected) return;
                    event.preventDefault();
                    signatureTrigger.current.focus();
                  }}
                >
                  <DialogTitle className="pr-10">Firma referto</DialogTitle>
                  <DialogDescription className="mt-1 mb-4">{matchRefertoLabels[model]}</DialogDescription>
                  <PiccoliAmiciSignaturePad
                    key={signatureSlot}
                    slot={signatureSlot}
                    version={draft.version}
                    defaultName={String(draft.fields[`dirigente_${signatureSlot}`] || viewerSigner?.name || "")}
                    defaultRegistration={viewerSigner?.registration}
                    defaultClub={String(
                      (viewerSigner && !draft.away ? responsible : "") || viewerSigner?.club ||
                      draft.fields[`Società ${signatureSlot >= 8 ? signatureSlot - 7 : signatureSlot}`] || "",
                    )}
                    clubs={signingClubs}
                    pending={pending}
                    onSign={(value) => void sign(value)}
                    onCancel={() => setSignatureSlot(null)}
                  />
                  {error && (
                    <p role="alert" className="mt-3 text-sm text-destructive">
                      {error}
                    </p>
                  )}
                </DialogContent>
              )}
            </Dialog>
            <div data-export-download-dock className="z-20 min-w-0 shrink-0 empty:hidden" />
            <footer className="z-10 shrink-0 border-t bg-background px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-5">
              {error && signatureSlot === null && (
                <p role="alert" className="mb-2 text-sm text-destructive">
                  {error}
                </p>
              )}
              {message && (
                <p role="status" className="mb-2 text-sm">
                  {message}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={pending || signatureSlot !== null || (!dirty && draft.version > 0)}
                  onClick={() => void run("save")}
                >
                  Salva referto
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pending || (dirty && draft.signatures.length > 0)}
                  onClick={() => void run("download")}
                >
                  Scarica referto PDF
                </Button>
                <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={closeReport}>
                  Chiudi
                </Button>
              </div>
            </footer>
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}

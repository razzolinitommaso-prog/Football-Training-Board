import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { withApi } from "@/lib/api-base";
import { LndSyncDialog } from "@/pages/championships/SectionChampionshipsPage";
type Source = {
  id: number;
  title: string;
  teamId?: number | null;
  sourceProvider?: string | null;
  sourceUrl?: string | null;
  updatedAt?: string | null;
  sourceParams?: { lastSync?: {
    at: string;
    groupId: number;
    created: number;
    updated: number;
    kickoffsUpdated: number;
    kickoffReview: number;
    resultsUpdated: number;
    resultReview: number;
  } } | null;
  groups?: { id: number; name: string; fixtures: { date?: string | null }[] }[];
};
export function SchoolLndActions({
  teams,
}: {
  teams: { id: number; name: string }[];
}) {
  const { club, user, role } = useAuth(),
    [open, setOpen] = useState(false),
    [teamOverride, setTeam] = useState<string>(),
    [source, setSource] = useState("");
  const canManage = [
    "admin",
    "presidente",
    "director",
    "secretary",
    "sporting_director",
    "technical_director",
    "coach",
    "fitness_coach",
    "athletic_director",
  ].includes(role ?? "");
  const query = useQuery({
    queryKey: [
      "/api/championships",
      "scuola_calcio",
      "page",
      club?.id,
      user?.id,
      role,
    ],
    queryFn: async () => {
      const r = await fetch(
        withApi("/api/championships?section=scuola_calcio"),
        { credentials: "include" },
      );
      if (!r.ok) throw Error("Collegamenti LND non disponibili");
      return r.json() as Promise<Source[]>;
    },
    enabled: canManage,
  });
  const team = teamOverride ?? (teams.length === 1 ? String(teams[0].id) : "");
  const sources = (query.data ?? []).filter(
    (s) =>
      s.sourceProvider === "lnd" &&
      (!team || s.teamId == null || s.teamId === Number(team)),
  );
  const selected = sources.find((s) => String(s.id) === source);
  const summary = selected ?? sources
    .slice()
    .sort((a, b) => Number(b.teamId === Number(team)) - Number(a.teamId === Number(team)) ||
      (b.sourceParams?.lastSync?.at ?? b.updatedAt ?? "").localeCompare(a.sourceParams?.lastSync?.at ?? a.updatedAt ?? ""))[0];
  const lastSync = summary?.sourceParams?.lastSync;
  const lastUpdate = new Date(lastSync?.at ?? summary?.updatedAt ?? "");
  const group = summary?.groups?.find((item) => item.id === lastSync?.groupId) ?? summary?.groups?.[0];
  const summaryTeam = teams.find((item) => item.id === summary?.teamId);
  const fixtureDates = (group?.fixtures ?? []).flatMap((fixture) => fixture.date ? [fixture.date] : []).sort();
  const calendarDate = fixtureDates.find((date) => date >= new Date().toISOString()) ?? fixtureDates.at(-1);
  const calendarMonth = calendarDate
    ? Number(new Intl.DateTimeFormat("en-US", { month: "numeric", timeZone: "Europe/Rome" }).format(new Date(calendarDate)))
    : 7;
  const calendarPhase = calendarMonth >= 7 ? "autunnale" : "primaverile";
  const url =
    selected?.sourceUrl &&
    /^https:\/\/gare\.lnd\.it\//i.test(selected.sourceUrl)
      ? selected.sourceUrl
      : null;
  return (
    <section
      aria-label="Collegamento LND Scuola Calcio"
      className="mt-4 space-y-3 border-y py-4 sm:rounded-xl sm:border sm:bg-card sm:p-4"
    >
      <h2 className="font-semibold">Collegamento Gare LND · Scuola Calcio</h2>
      <p className="text-sm text-muted-foreground">
        Collega il programma disponibile su LND. Calendari, fasi e tornei delle
        annate restano accessibili qui sotto; i dati non pubblicati dalla fonte
        non vengono inventati.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        {canManage && (
          <>
            <label className="w-full min-w-0 text-sm sm:w-auto sm:flex-1">
              Annata
              <select
                className="block w-full border rounded p-2 bg-background"
                value={team}
                onChange={(e) => {
                  setTeam(e.target.value);
                  setSource("");
                }}
              >
                <option value="">Collegamento di settore</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="w-full min-w-0 text-sm sm:w-auto sm:flex-1">
              Fonte salvata
              <select
                className="block w-full border rounded p-2 bg-background"
                value={source}
                onChange={(e) => setSource(e.target.value)}
              >
                <option value="">Nuovo collegamento</option>
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </label>
            {url && (
              <Button variant="outline" asChild>
                <a href={url} target="_blank" rel="noopener noreferrer">
                  Apri fonte LND
                </a>
              </Button>
            )}
            <Button
              onClick={() => setOpen(true)}
              disabled={query.isPending || query.isError}
            >
              Sincronizza LND
            </Button>
            {query.isError && (
              <span role="alert">
                Elenco fonti non disponibile.{" "}
                <Button variant="outline" onClick={() => void query.refetch()}>
                  Riprova fonti LND
                </Button>
              </span>
            )}
          </>
        )}
        {role !== "secretary" && (
          <Button variant="outline" asChild>
            <Link
              href={`/scuola-calcio/campionati${team ? `?teamId=${team}` : ""}`}
            >
              Risultati e gironi LND
            </Link>
          </Button>
        )}
      </div>
      {canManage && summary && <div aria-label="Riepilogo sincronizzazione LND" className="space-y-2 rounded-xl border border-primary/25 bg-primary/5 p-3 sm:p-4">
        <h3 className="text-sm font-semibold">Girone LND collegato</h3>
        <p className="text-sm font-medium">{summary.title}</p>
        <p className="text-sm text-muted-foreground">{summaryTeam?.name ?? (summary.teamId == null ? "Collegamento di settore" : "Annata collegata")}</p>
        {Number.isFinite(lastUpdate.getTime()) && <p className="text-sm font-medium">Ultimo aggiornamento LND · <time dateTime={lastUpdate.toISOString()}>{new Intl.DateTimeFormat("it-IT", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Rome" }).format(lastUpdate)}</time></p>}
        {lastSync ? <>
          <p className="text-sm">{lastSync.created} gare LND aggiunte · {lastSync.updated} aggiornate · {lastSync.kickoffsUpdated} orari aggiornati nel calendario · {lastSync.resultsUpdated} risultati acquisiti</p>
          {(lastSync.kickoffReview > 0 || lastSync.resultReview > 0) && <p className="text-sm font-medium text-amber-800 dark:text-amber-300">
            Da verificare · {lastSync.kickoffReview} orari · {lastSync.resultReview} risultati
          </p>}
        </> : <p className="text-sm text-muted-foreground">Il dettaglio dell’esito sarà disponibile dopo la prossima sincronizzazione.</p>}
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline"><Link
            href={`/scuola-calcio/campionati?view=classifiche&championshipId=${summary.id}${group ? `&groupId=${group.id}` : ""}&teamId=${summary.teamId ?? "all"}`}
          >Apri girone e classifica</Link></Button>
          {summaryTeam && <Button asChild size="sm" variant="outline"><Link
            href={`/scuola-calcio/calendari/${summaryTeam.id}?phase=${calendarPhase}`}
          >Apri calendario dell’annata</Link></Button>}
        </div>
      </div>}
      {canManage && (
        <LndSyncDialog
          key={`${source}:${team}`}
          section="scuola_calcio"
          open={open}
          onOpenChange={setOpen}
          initialUrl={url}
          teamId={selected ? (selected.teamId ?? null) : (Number(team) || null)}
        />
      )}
    </section>
  );
}

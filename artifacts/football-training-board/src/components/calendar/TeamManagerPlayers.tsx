import { PlayerPortrait } from "@/components/player-portrait";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { managerPlayerStatus, type ManagerPlayer } from "@/lib/team-manager-player-status";
const filterField = "min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm";
const searchKey = (value: string) => value.toLocaleLowerCase("it").normalize("NFD").replace(/\p{M}/gu, "");
const grid="sm:grid sm:grid-cols-[minmax(0,1.25fr)_minmax(0,.9fr)_minmax(0,.85fr)_minmax(0,1.2fr)] sm:gap-3";
const tones:Record<string,string>={green:"bg-emerald-50 text-emerald-800",amber:"bg-amber-50 text-amber-800",red:"bg-red-50 text-red-800",muted:"bg-muted text-muted-foreground"};
export function TeamManagerPlayers({players}:{players:(ManagerPlayer & { teamName?: string })[]}) {
  const [reviewOnly,setReviewOnly]=useState(false);
  const [search, setSearch] = useState("");
  const [team, setTeam] = useState("");
  const [registrationFilter, setRegistrationFilter] = useState("");
  const [certificateFilter, setCertificateFilter] = useState("");
  const rows=players.map(player=>({player,...managerPlayerStatus(player)}));
  const teams = [...new Set(players.flatMap(player => player.teamName ? [player.teamName] : []))];
  const searchTerms = searchKey(search).split(/\s+/).filter(Boolean);
  const hasFilters = searchTerms.length > 0 || !!team || !!registrationFilter || !!certificateFilter;
  const visible = rows.filter(({ player, number, registration, certificate, needsReview }) => {
    const searchable = searchKey([player.lastName, player.firstName, number, player.jerseyNumber].join(" "));
    return searchTerms.every(term => searchable.includes(term))
      && (!team || player.teamName === team)
      && (!registrationFilter || registration === registrationFilter)
      && (!certificateFilter || certificate.label === certificateFilter)
      && (!reviewOnly || needsReview);
  });
  return <div className="space-y-3">
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm sm:col-span-2">Cerca giocatore
        <Input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Nome, cognome, matricola o maglia" className="h-11" />
      </label>
      {teams.length > 1 && <label className="grid gap-1 text-sm">Annata
        <select className={filterField} value={team} onChange={event => setTeam(event.target.value)}>
          <option value="">Tutte le annate</option>
          {teams.map(name => <option key={name}>{name}</option>)}
        </select>
      </label>}
      <label className="grid gap-1 text-sm">Tesseramento
        <select className={filterField} value={registrationFilter} onChange={event => setRegistrationFilter(event.target.value)}>
          <option value="">Tutti gli stati</option>
          {["Tesserato", "Da completare", "Da verificare"].map(label => <option key={label}>{label}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-sm">Certificato medico
        <select className={filterField} value={certificateFilter} onChange={event => setCertificateFilter(event.target.value)}>
          <option value="">Tutti gli stati</option>
          {["Valido", "In scadenza", "Scaduto", "Scadenza non registrata", "Scadenza da verificare"].map(label => <option key={label}>{label}</option>)}
        </select>
      </label>
    </div>
    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={reviewOnly} onChange={event=>setReviewOnly(event.target.checked)} className="h-4 w-4 accent-primary"/>Solo situazioni da verificare</label>
    <p className="text-xs text-muted-foreground" aria-live="polite">{visible.length} di {players.length} giocatori · Sola consultazione</p>
    <div className="overflow-hidden rounded-2xl border bg-card px-3 sm:px-4">
      <div className={`hidden border-b py-3 text-xs font-medium text-muted-foreground ${grid}`}><span>Giocatore</span><span>Tesseramento</span><span>Matricola</span><span>Certificato medico</span></div>
      <ul className="divide-y">{visible.map(({player,certificate,registration,number})=><li key={player.id} className={`space-y-2 py-3 text-sm sm:space-y-0 ${grid}`}>
        <div className="flex min-w-0 flex-wrap items-center gap-2"><PlayerPortrait compact imageUrl={player.imageUrl} name={`${player.lastName} ${player.firstName}`} /><div className="min-w-0"><p className="break-words font-medium">{player.lastName} {player.firstName}</p><p className="mt-0.5 text-xs text-muted-foreground">{player.jerseyNumber!=null?`n. ${player.jerseyNumber}`:""}{player.jerseyNumber!=null&&player.position?" · ":""}{player.position??""}{player.teamName && (player.jerseyNumber != null || player.position ? " · " : "") + player.teamName}</p></div></div>
        <div className="grid grid-cols-2 gap-2 sm:contents">
          <div className="min-w-0"><p className="mb-1 text-[11px] text-muted-foreground sm:sr-only">Tesseramento</p><span className={`inline-block rounded-md px-2 py-1 text-xs ${player.registered===true?tones.green:tones.amber}`}>{registration}</span></div>
          <div className="min-w-0"><p className="mb-1 text-[11px] text-muted-foreground sm:sr-only">Matricola</p><p className={`break-words text-xs ${number?"font-medium":"text-muted-foreground"}`}>{number??"Non inserita"}</p></div>
          <div className="col-span-2 min-w-0 sm:col-span-1"><p className="mb-1 text-[11px] text-muted-foreground sm:sr-only">Certificato medico</p><div className="flex flex-wrap items-center gap-x-2 gap-y-1 sm:block"><span className={`inline-block rounded-md px-2 py-1 text-xs ${tones[certificate.tone]}`}>{certificate.label}</span>{certificate.expiry&&<p className="text-xs text-muted-foreground sm:mt-1">Scadenza {certificate.expiry}</p>}</div></div>
        </div>
      </li>)}</ul>
      {!visible.length&&<p className="py-4 text-sm text-muted-foreground">{hasFilters ? "Nessun giocatore corrisponde ai filtri." : reviewOnly ? "Nessuna situazione da verificare." : "Nessun giocatore nella rosa."}</p>}
    </div>
  </div>;
}

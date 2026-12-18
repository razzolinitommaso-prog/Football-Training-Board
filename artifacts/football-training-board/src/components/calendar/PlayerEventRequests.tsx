import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DisclosureSummary } from "@/components/ui/disclosure-summary";
import { ScrollableSelect } from "@/components/ui/scrollable-select";
import { useAuth } from "@/hooks/use-auth";
import { authHeadersFor } from "@/lib/auth-token";
import { withApi } from "@/lib/api-base";
import { cn } from "@/lib/utils";

type RequestState = "pending" | "approved" | "rejected" | "revoked" | "expired";
type Entry = {
  id: number;
  kind: "training" | "match";
  eventId: number;
  playerId: number;
  primaryTeamId: number;
  supplementalTeamId: number;
  primaryTeam: string;
  supplementalTeam: string;
  player: string;
  day: string;
  deadline: string;
  state: RequestState;
};

async function requestApi<T>(path: string, method = "GET", data?: object): Promise<T> {
  const url = withApi(path);
  const init: RequestInit = { method, credentials: "include",
    headers: data ? { "Content-Type": "application/json" } : undefined,
    body: data ? JSON.stringify(data) : undefined,
  };
  const response = await fetch(url, { ...init, headers: authHeadersFor(url, init) ?? init.headers });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.error ?? "Impossibile aggiornare le richieste.");
  return result;
}

export function useMatchPlayerEventContext(matchId: number, enabled: boolean) {
  const { club, user, role } = useAuth();
  return useQuery({
    queryKey: ["player-event-requests", club?.id, user?.id, role, "context", matchId],
    queryFn: () => requestApi<{ playerId: number; blocked: boolean; notes: string[] }[]>(`/api/matches/${matchId}/player-event-context`),
    enabled,
    refetchOnWindowFocus: true,
    refetchInterval: enabled ? 30_000 : false,
  });
}

export function PlayerEventRequests({ kind, eventId, teamId, candidates = [] }: {
  kind?: "training" | "match";
  eventId?: number;
  teamId?: number | null;
  candidates?: { id: number; name: string }[];
}) {
  const { role, user, club } = useAuth();
  const canDecide = role === "sporting_director" || role === "technical_director";
  const canRequest = role === "coach" && Boolean(eventId && kind);
  const canRead = canDecide || role === "coach";
  const [playerId, setPlayerId] = useState("");
  const client = useQueryClient();
  const lookup = useQuery({
    queryKey: ["player-event-requests", club?.id, user?.id, role, kind, eventId],
    queryFn: () => requestApi<Entry[]>(`/api/player-event-requests${kind === "training" && eventId ? `?kind=training&eventId=${eventId}` : ""}`),
    enabled: canRead,
    refetchInterval: canRead ? 30_000 : false,
  });
  const mutation = useMutation({
    mutationFn: (decision?: { id: number; state: "approved" | "rejected" | "revoked" }) => decision
      ? requestApi(`/api/player-event-requests/${decision.id}`, "PATCH", { state: decision.state })
      : requestApi("/api/player-event-requests", "POST", { kind, eventId, playerId: Number(playerId) }),
    onSuccess: async () => {
      setPlayerId("");
      await Promise.all([
        client.invalidateQueries({ queryKey: ["player-event-requests"] }),
        client.invalidateQueries({ queryKey: ["/api/attendance"] }),
        client.invalidateQueries({ queryKey: ["/api/club/notifications"] }),
        client.invalidateQueries({ queryKey: ["/api/matches"] }),
        client.invalidateQueries({ queryKey: ["/api/players"] }),
        client.invalidateQueries({ queryKey: ["/api/training-sessions"] }),
      ]);
    },
  });
  if (!canRead) return null;
  const rows = (Array.isArray(lookup.data) ? lookup.data : []).filter(row => !kind || (
    row.kind === kind && (kind === "training" || row.eventId === eventId || row.primaryTeamId === teamId)
  ));
  const options = candidates.filter(item => !rows.some(row => row.eventId === eventId && row.playerId === item.id && row.state !== "revoked"));
  const pending = rows.filter(row => row.state === "pending").length;

  return (
    <details data-attention={pending ? "warning" : undefined} className="rounded-xl border bg-card">
      <DisclosureSummary className="px-3 py-2 text-sm font-medium">
        Richieste giocatori{pending ? ` · ${pending} in attesa` : ""}
      </DisclosureSummary>
      <div className="space-y-3 border-t p-3">
        {canRequest && options.length > 0 && <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <label htmlFor={`request-player-${kind}-${eventId}`} className="text-xs font-medium">Giocatore supplementare</label>
            <ScrollableSelect id={`request-player-${kind}-${eventId}`} className="w-full" value={playerId} onValueChange={setPlayerId}>
              <option value="">Scegli giocatore</option>
              {options.map(player => <option key={player.id} value={player.id}>{player.name}</option>)}
            </ScrollableSelect>
          </div>
          <Button type="button" size="sm" disabled={!playerId || mutation.isPending} onClick={() => mutation.mutate(undefined)}>Richiedi al DS o DT</Button>
        </div>}
        {lookup.isError && <p role="alert" className="text-sm text-destructive">Impossibile caricare le richieste.</p>}
        {mutation.error && <p role="alert" className="text-sm text-destructive">{mutation.error.message}</p>}
        {!rows.length && !lookup.isPending && !lookup.isError && <p className="text-sm text-muted-foreground">Nessuna richiesta.</p>}
        {!!rows.length && <ul className="divide-y">
          {rows.map(row => {
            const receiving = teamId === row.primaryTeamId;
            const label = row.state === "pending" ? "In attesa" : row.state === "approved" ? "Approvata" : row.state === "rejected" ? "Non approvata" : row.state === "revoked" ? "Revocata" : "Scaduta";
            const tone = row.state === "pending" ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200"
              : row.state === "approved" ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
              : row.state === "rejected" && !receiving ? "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200"
              : "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200";
            return <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0 break-words">
                <p className="text-sm font-semibold">{row.player}</p>
                <p className="text-xs text-muted-foreground">{row.primaryTeam} → {row.supplementalTeam} · {row.kind === "match" ? "Partita" : "Allenamento"} · {row.day.split("-").reverse().join("/")}</p>
                {row.state === "pending" && <p className="text-xs text-muted-foreground">
                  Entro {new Date(row.deadline).toLocaleString("it-IT", { timeZone: "Europe/Rome" })}
                </p>}
              </div>
              <Badge className={cn("border-transparent", tone)} variant="outline">{label}</Badge>
              {canDecide && row.state === "pending" && <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" disabled={mutation.isPending} onClick={() => mutation.mutate({ id:row.id,state:"rejected" })}>Non approvare</Button>
                <Button type="button" size="sm" disabled={mutation.isPending} onClick={() => mutation.mutate({ id:row.id,state:"approved" })}>Approva</Button>
              </div>}
              {canDecide && row.state === "approved" && <Button type="button" size="sm" variant="outline" className="text-destructive" disabled={mutation.isPending}
                onClick={() => { if (window.confirm("Revocare l’approvazione? Il giocatore torna disponibile per la sua annata, salvo gli altri vincoli di disponibilità.")) mutation.mutate({ id:row.id,state:"revoked" }); }}>
                Revoca approvazione
              </Button>}
            </li>;
          })}
        </ul>}
      </div>
    </details>
  );
}

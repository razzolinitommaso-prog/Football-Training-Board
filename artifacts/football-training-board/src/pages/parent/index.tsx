import {ExportFileLink} from "@/components/export-file-link";
import { useState, useEffect } from "react";
import { Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { Users, Trophy, CalendarDays, Bell, ChevronRight, Banknote, MessageSquare, FileText, Package, User, UserCheck, type LucideIcon } from "lucide-react";
import { withApi } from "@/lib/api-base";
import { cn } from "@/lib/utils";

async function apiFetch(path: string) {
  const res = await fetch(withApi(`/api${path}`), { credentials: "include" });
  if (!res.ok) throw new Error(`API error: ${res.status}`);
  return res.json();
}

function ParentShortcut({ href, icon: Icon, title, summary, iconColor = "text-primary", tone }: {
  href: string;
  icon: LucideIcon;
  title: string;
  summary: string;
  iconColor?: string;
  tone?: "danger" | "warning";
}) {
  return (
    <Link href={href} className={cn(
      "flex min-w-0 cursor-pointer flex-col gap-2 rounded-xl border bg-card p-3 transition-colors hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:p-4",
      tone === "danger" && "border-red-500/30 bg-red-500/5",
      tone === "warning" && "border-amber-500/30 bg-amber-500/5",
    )}>
      <div className="flex items-center justify-between gap-2">
        <Icon className={cn("h-5 w-5 shrink-0", iconColor)} aria-hidden="true" />
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </div>
      <span className="text-sm font-semibold leading-tight [overflow-wrap:anywhere]">{title}</span>
      <span className="text-xs leading-snug text-muted-foreground [overflow-wrap:anywhere]">{summary}</span>
    </Link>
  );
}

export default function ParentDashboard() {
  const { club } = useAuth();
  const [teams, setTeams] = useState<any[]>([]);
  const [training, setTraining] = useState<any[]>([]);
  const [matches, setMatches] = useState<any[]>([]);
  const [extraEvents, setExtraEvents] = useState<any[]>([]);
  const [callups, setCallups] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [documents, setDocuments] = useState<any[]>([]);
  const [kit, setKit] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      apiFetch("/parent/children"),
      apiFetch("/parent/training"),
      apiFetch("/parent/matches"),
      apiFetch("/parent/calendar-extra-events"),
      apiFetch("/parent/callups"),
      apiFetch("/parent/payments"),
      apiFetch("/parent/documents"),
      apiFetch("/parent/kit"),
      apiFetch("/parent/notifications"),
    ]).then(([t, tr, m, e, c, p, d, k, n]) => {
      setTeams(t);
      setTraining(tr);
      setMatches(m);
      setExtraEvents(e);
      setCallups(c);
      setPayments(p);
      setDocuments(Array.isArray(d) ? d : [...(d.clubDocs ?? []), ...(d.uploads ?? [])]);
      setKit(k);
      setNotifications(n);
    }).catch((error) => {
      if (import.meta.env.DEV) console.error(error);
    }).finally(() => setLoading(false));
  }, []);

  const totalPlayers = teams.reduce((sum, t) => sum + (t.players?.length ?? 0), 0);
  const pendingPayments = payments.filter(p => p.status === "pending");
  const linkedPlayers = teams.flatMap((team) => team.players ?? []);
  const ownPlayers = linkedPlayers.filter((player) => player.isOwnChild);
  const primaryChild = ownPlayers[0] ?? linkedPlayers[0];
  const unavailablePlayers = ownPlayers.filter((player) => player.available === false);
  const pendingCallups = callups.filter((item) => item.status === "pending");
  const kitRows = kit.flatMap((item) => {
    try {
      const parsed = JSON.parse(item.trainingKit || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }).filter((row) => row.listItemId || row.price || row.quantity);
  const now = new Date();
  const unreadNotifications = notifications.filter((n) => !n.isRead);
  const childStatus = (() => {
    if (!primaryChild) return { label: "-", tone: "muted" };
    if (primaryChild.available === false) return { label: "Non disponibile", tone: "danger" };
    const status = String(primaryChild.status ?? "").toLowerCase();
    if (status === "injured" || status === "infortunato") return { label: "Infortunato", tone: "danger" };
    if (status === "inactive" || status === "inattivo") return { label: "Inattivo", tone: "danger" };
    return { label: "Disponibile", tone: "ok" };
  })();
  const childName = primaryChild
    ? `${primaryChild.firstName ?? ""} ${primaryChild.lastName ?? ""}`.trim()
    : "";
  const upcomingTraining = training.filter(t => t.status !== "cancelled" && new Date(t.scheduledAt) >= now).slice(0, 1)[0];
  const upcomingMatch = matches.filter(m => new Date(m.date) >= now).slice(0, 1)[0];
  const upcomingExtraEvent = extraEvents
    .map((event) => ({ ...event, at: new Date(`${event.dateFrom}T${event.startTime || "00:00"}:00`) }))
    .filter((event) => event.at >= now)
    .sort((a, b) => a.at.getTime() - b.at.getTime())[0];

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
    </div>
  );

  return (
    <div className="space-y-6 max-w-2xl mx-auto">
      <div>
        <h1 className="text-2xl font-bold">Area Genitori</h1>
        <p className="text-muted-foreground text-sm mt-1">{club?.name ?? "La tua società"} — tutte le informazioni sulle squadre</p>
      </div>

      <nav aria-label="Scorciatoie area genitori" className="grid auto-rows-fr grid-cols-2 gap-3">
        <ParentShortcut href="/parent/children" icon={Users} title={teams.length === 1 ? "Squadra" : "Squadre"}
          summary={`${teams.length} · ${totalPlayers} atleti`} />
        <ParentShortcut href="/parent/player-card" icon={User} title="Stato figlio"
          summary={[childStatus.label, childName].filter(Boolean).join(" · ")}
          tone={childStatus.tone === "danger" ? "danger" : undefined}
          iconColor={childStatus.tone === "danger" ? "text-red-600 dark:text-red-400" : undefined} />
        <ParentShortcut href="/parent/callups" icon={UserCheck} title="Convocazioni"
          summary={`${callups.length} totali`}
          tone={pendingCallups.length ? "warning" : undefined} />
        <ParentShortcut href="/parent/presenze" icon={UserCheck} title="Presenze" summary="Riepilogo e totali della stagione" />
        <ParentShortcut href="/parent/attendance" icon={CalendarDays} title="Calendario generale" summary="Allenamenti, partite e presenze" />
        <ParentShortcut href="/parent/communications" icon={MessageSquare} title="Comunicazioni" summary="Messaggi della società"
          iconColor="text-blue-600 dark:text-blue-400" />
        <ParentShortcut href="/parent/payments" icon={Banknote} title="Pagamenti" summary={`${pendingPayments.length} in sospeso`}
          tone={pendingPayments.length ? "danger" : undefined}
          iconColor={pendingPayments.length ? "text-red-600 dark:text-red-400" : undefined} />
        <ParentShortcut href="/parent/documents" icon={FileText} title="Documenti" summary={`${documents.length} disponibili`}
          iconColor="text-blue-600 dark:text-blue-400" />
        <ParentShortcut href="/parent/kit" icon={Package} title="Kit" summary={`${kitRows.length} ${kitRows.length === 1 ? "voce" : "voci"}`}
          iconColor="text-purple-600 dark:text-purple-400" />
        <ParentShortcut href="/parent/matches" icon={Trophy} title="Partite" summary="Calendario e disponibilità"
          iconColor="text-amber-700 dark:text-amber-400" />
      </nav>

      {unreadNotifications.length > 0 && (
        <Link href="/parent/notifications" className="block">
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 hover:border-amber-400 transition-all cursor-pointer">
            <div className="flex items-center gap-2 mb-1">
              <Bell className="w-4 h-4 text-amber-500" />
              <span className="text-sm font-semibold">Nuove convocazioni/comunicazioni</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Hai {unreadNotifications.length} notifica{unreadNotifications.length === 1 ? "" : "he"} non letta{unreadNotifications.length === 1 ? "" : "e"}.
            </p>
          </div>
        </Link>
      )}

      {upcomingTraining && (
        <Link href="/parent/attendance" className="block">
        <div className="bg-card border rounded-xl p-4 hover:border-primary/50 transition-all cursor-pointer">
          <div className="flex items-center gap-2 mb-3">
            <CalendarDays className="w-4 h-4 text-primary" />
            <span className="font-semibold text-sm">Prossimo Allenamento</span>
          </div>
          <p className="font-medium">{upcomingTraining.title}</p>
          {upcomingTraining.teamName && <p className="text-sm text-muted-foreground">{upcomingTraining.teamName}</p>}
          <p className="text-sm text-primary mt-1">
            {new Date(upcomingTraining.scheduledAt).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}
          </p>
          <p className="text-xs text-muted-foreground mt-2">Apri il calendario generale della squadra.</p>
        </div>
        </Link>
      )}

      {upcomingMatch && (
        <div className="bg-card border rounded-xl p-4">
          <div className="flex items-center gap-2 mb-3">
            <Trophy className="w-4 h-4 text-amber-500" />
            <span className="font-semibold text-sm">Prossima Partita</span>
          </div>
          <div className="flex items-center justify-between">
            <div>
              <p className="font-medium">vs {upcomingMatch.opponent}</p>
              {upcomingMatch.teamName && <p className="text-sm text-muted-foreground">{upcomingMatch.teamName}</p>}
              <p className="text-sm text-amber-500 mt-1">
                {new Date(upcomingMatch.date).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}
              </p>
            </div>
          </div>
        </div>
      )}

      {upcomingExtraEvent && (
        <div className="bg-card border rounded-xl p-4">
          <div className="flex items-center gap-2 mb-3">
            <CalendarDays className="w-4 h-4 text-sky-500" />
            <span className="font-semibold text-sm">Evento calendario</span>
          </div>
          <p className="font-medium">{upcomingExtraEvent.title}</p>
          <p className="text-sm text-muted-foreground capitalize">{String(upcomingExtraEvent.category ?? "evento").replace(/_/g, " ")}</p>
          <p className="text-sm text-sky-600 mt-1">
            {upcomingExtraEvent.at.toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}
          </p>
          {upcomingExtraEvent.notes && <p className="text-sm text-muted-foreground mt-2">{upcomingExtraEvent.notes}</p>}
          {upcomingExtraEvent.attachmentData && (
            <ExportFileLink
              href={upcomingExtraEvent.attachmentData}
              download={upcomingExtraEvent.attachmentName || "allegato-evento"}
              target="_blank"
              rel="noreferrer"
              className="mt-3 inline-flex items-center rounded-md border px-3 py-2 text-xs font-medium hover:bg-muted"
            >
              {upcomingExtraEvent.attachmentName || "Apri allegato"}
            </ExportFileLink>
          )}
        </div>
      )}

      {teams.length === 0 && (
        <div className="text-center py-12 text-muted-foreground">
          <Users className="w-12 h-12 mx-auto mb-3 opacity-30" />
          <p className="font-medium">Nessuna squadra ancora</p>
          <p className="text-sm mt-1">Le squadre create dall'amministratore appariranno qui.</p>
        </div>
      )}
    </div>
  );
}

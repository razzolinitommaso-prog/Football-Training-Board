import { useFamilyKitOrders } from "@/components/FamilyKitOrders";
import { DashboardNextEvent } from "@/components/dashboard/DashboardNextEvent";
import { ActivityFieldInfo } from "@/components/calendar/ActivityFieldInfo";
import { DashboardShortcut } from "@/components/dashboard/DashboardShortcut";
import {ExportFileLink} from "@/components/export-file-link";
import { useState, useEffect } from "react";
import { Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { Timer, Users, Trophy, CalendarDays, Bell, ChevronRight, Banknote, MessageSquare, FileText, Package, User, UserCheck } from "lucide-react";
import { parentPaymentStatus } from "@/lib/payment-summary";
import { parentEventLink, shortDay } from "@/lib/family-actions";
import { trainingLocalDate } from "@workspace/api-zod";
import { withApi } from "@/lib/api-base";
import { eventReplyOpen } from "@/lib/calendar-appointments";
import { TeamPhoto } from "@/components/team-photo";

async function apiFetch(path: string) {
  const res = await fetch(withApi(`/api${path}`), { credentials: "include" });
  if (!res.ok) throw new Error(`API error: ${res.status}`);
  return res.json();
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

  useEffect(()=>{
    let active=true;
    const timer=window.setInterval(()=>{void apiFetch("/parent/calendar-extra-events").then(events=>{if(active)setExtraEvents(events);}).catch(()=>{});},30_000);
    return ()=>{active=false;window.clearInterval(timer);};
  },[]);

  const totalPlayers = teams.reduce((sum, t) => sum + (t.players?.length ?? 0), 0);
  const today = trainingLocalDate();
  const paymentStates = payments.map(payment => parentPaymentStatus(payment, today));
  const overduePayments = paymentStates.filter(state => state === "overdue").length;
  const upcomingPayments = paymentStates.filter(state => state === "upcoming").length;
  const pendingPayments = paymentStates.filter(state => state === "pending").length;
  const paymentTone = overduePayments ? "danger" : upcomingPayments || pendingPayments ? "warning" : undefined;
  const paymentSummary = [
    overduePayments ? `${overduePayments} scadut${overduePayments === 1 ? "o" : "i"}` : "",
    upcomingPayments ? `${upcomingPayments} in scadenza` : "",
    pendingPayments ? `${pendingPayments} in sospeso` : "",
  ].filter(Boolean).join(" · ") || "Nessun pagamento da fare";
  const linkedPlayers = teams.flatMap((team) => team.players ?? []);
  const ownPlayers = linkedPlayers.filter((player) => player.isOwnChild);
  const primaryChild = ownPlayers[0] ?? linkedPlayers[0];
  const unavailablePlayers = ownPlayers.filter((player) => player.available === false);
  const pendingCallups = callups.filter((item) => item.status === "pending");
  const kitOrders = useFamilyKitOrders(true, Boolean(club?.id));
  const readyKitOrders = kitOrders.data?.filter(order => order.state === "ready").length ?? 0;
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
  const certificateExpiry = String(ownPlayers[0]?.medicalCertificateExpiry ?? "").slice(0, 10);
  const daysUntilExpiry = /^\d{4}-\d{2}-\d{2}$/.test(certificateExpiry)
    ? (Date.parse(certificateExpiry) - Date.parse(today)) / 86400000 : Infinity;
  const certificateNotice = daysUntilExpiry < 0 ? "Certificato scaduto"
    : daysUntilExpiry <= 30 ? `Certificato in scadenza il ${shortDay(certificateExpiry)}` : "";
  const renewalReminder = ownPlayers.length > 0 && ["04", "05", "06"].includes(today.slice(5, 7))
    ? "Periodo riconferme e firme cartellini" : "";
  const childTone = childStatus.tone === "danger" || daysUntilExpiry < 0 ? "danger"
    : certificateNotice || renewalReminder ? "warning" : undefined;
  const upcomingTraining = training.filter(t => !["cancelled", "relocated"].includes(t.status) && new Date(t.scheduledAt) >= now).slice(0, 1)[0];
  const upcomingMatch = matches.filter(m => new Date(m.date) >= now).slice(0, 1)[0];
  const pendingEvents = extraEvents.filter(event => eventReplyOpen(event,trainingLocalDate())&&!event.familyReply);
  const pendingEventReplies = pendingEvents.length;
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

      {teams.filter(team=>team.id>0&&team.players?.some((player:any)=>player.isOwnChild)).map(team=><TeamPhoto key={team.id} teamId={team.id} name={team.name} cover onlyWhenPhoto titleHref="/parent/children"/>)}

      <nav aria-label="Scorciatoie area genitori" className="grid auto-rows-fr grid-cols-2 gap-3">
        <DashboardShortcut href="/parent/children" icon={Users} title={teams.length === 1 ? "Squadra" : "Squadre"}
          summary={`${teams.length} · ${totalPlayers} atleti`} />
        <DashboardShortcut href="/parent/player-card" icon={User} title="Stato figlio"
          summary={[childStatus.label, childName, certificateNotice, renewalReminder].filter(Boolean).join(" · ")}
          tone={childTone} pulse={Boolean(childTone)}
          iconColor={childTone === "danger" ? "text-red-600 dark:text-red-400" : childTone === "warning" ? "text-amber-700 dark:text-amber-400" : undefined} />
        <DashboardShortcut href="/parent/callups" icon={UserCheck} title="Convocazioni"
          summary={`${new Set(callups.map(item=>item.match?.tournamentDay?.key??"match:"+item.match?.id)).size} totali`}
          tone={pendingCallups.length ? "warning" : undefined} />
        <DashboardShortcut href="/parent/presenze" icon={UserCheck} title="Presenze" summary="Riepilogo e totali della stagione" />
        <DashboardShortcut href="/parent/attendance" icon={CalendarDays} title="Calendario generale" summary="Allenamenti, partite e presenze" />
        <DashboardShortcut href="/parent/communications" icon={MessageSquare} title="Comunicazioni" summary="Messaggi della società"
          iconColor="text-blue-600 dark:text-blue-400" />
        <DashboardShortcut href="/parent/payments" icon={Banknote} title="Pagamenti" summary={paymentSummary}
          tone={paymentTone} pulse={Boolean(paymentTone)}
          iconColor={paymentTone === "danger" ? "text-red-600 dark:text-red-400" : paymentTone === "warning" ? "text-amber-700 dark:text-amber-400" : undefined} />
        <DashboardShortcut href="/parent/documents" icon={FileText} title="Documenti" summary={`${documents.length} disponibili`}
          iconColor="text-blue-600 dark:text-blue-400" />
        <DashboardShortcut href="/parent/kit" icon={Package} title="Kit" summary={readyKitOrders ? (readyKitOrders === 1 ? "1 ordine pronto per il ritiro" : `${readyKitOrders} ordini pronti per il ritiro`) : `${kitRows.length} ${kitRows.length === 1 ? "voce" : "voci"}`}
          tone={readyKitOrders ? "danger" : undefined} pulse={readyKitOrders > 0}
          iconColor={readyKitOrders ? "text-red-600 dark:text-red-400" : "text-purple-600 dark:text-purple-400"} />
        <DashboardShortcut href="/parent/extra-time" icon={Timer} title="Extra Time" summary="Listino, prenotazioni e lista d’attesa" />
        <DashboardShortcut href="/parent/matches" icon={Trophy} title="Partite" summary="Calendario e disponibilità"
          iconColor="text-amber-700 dark:text-amber-400" />
        <DashboardShortcut href={pendingEvents.length===1?parentEventLink(pendingEvents[0]):"/parent/notifications"} icon={CalendarDays} title="Disponibilità eventi"
          summary={pendingEventReplies?`${pendingEventReplies} risposte obbligatorie da indicare`:"Adesioni e impegni"} tone={pendingEventReplies?"warning":undefined} pulse={pendingEventReplies>0}/>
      </nav>

      {(unreadNotifications.length > 0 || pendingEventReplies > 0) && (
        <Link href="/parent/notifications" className="block">
          <div data-attention="warning" className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 hover:border-amber-400 transition-all cursor-pointer">
            <div className="flex items-center gap-2 mb-1">
              <Bell className="w-4 h-4 text-amber-500" />
              <span className="text-sm font-semibold">Notifiche e promemoria</span>
            </div>
            {pendingEventReplies > 0 && <p className="text-xs text-muted-foreground">{pendingEventReplies} adesioni da indicare</p>}
            {unreadNotifications.length > 0 && <p className="text-xs text-muted-foreground">
              Hai {unreadNotifications.length} notifica{unreadNotifications.length === 1 ? "" : "he"} non letta{unreadNotifications.length === 1 ? "" : "e"}.
            </p>}
          </div>
        </Link>
      )}

      {upcomingTraining && <DashboardNextEvent kind="training" title={upcomingTraining.title} team={upcomingTraining.teamName}
        date={upcomingTraining.scheduledAt} href={`/parent/attendance?date=${trainingLocalDate(new Date(upcomingTraining.scheduledAt))}`}><ActivityFieldInfo date={upcomingTraining.date || upcomingTraining.scheduledAt} startTime={upcomingTraining.startTime} teamId={upcomingTraining.teamId} location={upcomingTraining.campo} lockerRoom={upcomingTraining.lockerRoom} showMap={false}/></DashboardNextEvent>}
      {upcomingMatch && <DashboardNextEvent kind="match" title={`vs ${upcomingMatch.opponent}`} team={upcomingMatch.teamName}
        date={upcomingMatch.date} href={`/parent/attendance?date=${trainingLocalDate(new Date(upcomingMatch.date))}&match=${upcomingMatch.id}#minutaggio`}><ActivityFieldInfo date={upcomingMatch.date} matchId={upcomingMatch.homeAway === "home" ? upcomingMatch.id : undefined} location={upcomingMatch.location} showMap={false}/></DashboardNextEvent>}

      {upcomingExtraEvent && (
        <div className="bg-card border rounded-xl p-4">
          <Link href={parentEventLink(upcomingExtraEvent)} className="block rounded-lg focus-visible:ring-2 focus-visible:ring-primary">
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
          </Link>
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

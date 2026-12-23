import { lazy, Suspense } from "react";
import { FamilyKitOrders } from "@/components/FamilyKitOrders";
import { FITNESS_RESULTS_ROLES } from "@workspace/api-zod";
import { AttendanceRegister } from "@/components/training/AttendanceRegister";
import { Link, Redirect, Switch, Route, useLocation } from "wouter";
import NotFound from "@/pages/not-found";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { AppLayout } from "@/components/layout/app-layout";

import LandingPage from "@/pages/landing/index";
import LoginClubPage from "@/pages/login-club/index";
import { CoachLoginPage, SecretaryLoginPage, SportingDirectorLoginPage, TechnicalLoginPage, DirectorLoginPage, AdminLoginPage, PresidenteLoginPage, ParentLoginPage, MemberLoginPage, FitnessLoginPage, TeamManagerLoginPage } from "@/pages/area-login/index";
import { ActivateAccess, DirectParentLogin } from "@/pages/area-login/direct-access";
import {ExportDownloadReady} from "@/components/export-download-ready";
import { unifiedStaffRoles } from "@/components/technical-scope";
import { ExtraTime } from "@/components/extra-time";
import { feeListRoles } from "@/lib/fee-list";
import { paymentViewRoles } from "@/lib/payment-summary";
import { useAuth } from "@/hooks/use-auth";

const ParentExtraTime = lazy(() => import("@/pages/parent/extra-time"));
const AvailabilityWorkflow = lazy(() => import("@/pages/availability-workflow"));
const MatchDocumentsPage = lazy(() => import("@/pages/secretary/match-documents"));
const TeamManagerArea = lazy(() => import("@/pages/team-manager"));
const Register = lazy(() => import("@/pages/register"));
const PlatformLoginPage = lazy(() => import("@/pages/platform-login/index"));
const PlatformAdminPage = lazy(() => import("@/pages/platform-admin/index"));
const WorkspacePage = lazy(() => import("@/pages/workspace/index"));
const WorkspaceSectionAreasPage = lazy(() => import("@/pages/workspace/section-areas"));
const AccountProfile = lazy(() => import("@/pages/account-profile"));
const ParentDashboard = lazy(() => import("@/pages/parent/index"));
const ParentChildren = lazy(() => import("@/pages/parent/children"));
const ParentTeamInfo = lazy(() => import("@/pages/parent/team"));
const ParentCommunications = lazy(() => import("@/pages/parent/communications"));
const ParentCallups = lazy(() => import("@/pages/parent/callups"));
const ParentAttendance = lazy(() => import("@/pages/parent/attendance"));
const ParentMatches = lazy(() => import("@/pages/parent/matches"));
const ParentDocuments = lazy(() => import("@/pages/parent/documents"));
const ParentPayments = lazy(() => import("@/pages/parent/payments"));
const ParentKit = lazy(() => import("@/pages/parent/kit"));
const ParentPlayerCard = lazy(() => import("@/pages/parent/player-card"));
const ParentNotifications = lazy(() => import("@/pages/parent/notifications"));
const ParentAccess = lazy(() => import("@/pages/parent/access"));
const ParentAdminManagement = lazy(() => import("@/pages/parent/admin-management"));
const Dashboard = lazy(() => import("@/pages/dashboard"));
const TechnicalDashboard = lazy(() => import("@/pages/technical-dashboard"));
const TeamsList = lazy(() => import("@/pages/teams/index"));
const TeamDetail = lazy(() => import("@/pages/teams/detail"));
const PlayersList = lazy(() => import("@/pages/players/index"));
const TrainingList = lazy(() => import("@/pages/training/index"));
const TrainingOperationsPage = lazy(() => import("@/pages/training/operations"));
const TrainingCallupsPage = lazy(() => import("@/pages/training/callups"));
const ClubSettings = lazy(() => import("@/pages/club/index"));
const MembersList = lazy(() => import("@/pages/members/index"));
const TacticalBoard = lazy(() => import("@/pages/tactical-board/index"));
const FitnessDashboard = lazy(() => import("@/pages/fitness-dashboard/index"));
const FitnessPrograms = lazy(() => import("@/pages/fitness-programs/index"));
const PlayerPerformance = lazy(() => import("@/pages/player-performance/index"));
const SeasonsPage = lazy(() => import("@/pages/seasons/index"));
const MatchesPage = lazy(() => import("@/pages/matches/index"));
const AttendancePage = lazy(() => import("@/pages/attendance/index"));
const ExercisesPage = lazy(() => import("@/pages/exercises/index"));
const RegistrationsPage = lazy(() => import("@/pages/secretary/registrations"));
const PaymentsPage = lazy(() => import("@/pages/secretary/payments"));
const ShuttlePage = lazy(() => import("@/pages/secretary/shuttle"));
const DocumentsPage = lazy(() => import("@/pages/secretary/documents"));
const EquipmentPage = lazy(() => import("@/pages/secretary/equipment"));
const WarehousePage = lazy(() => import("@/pages/secretary/warehouse"));
const FeeListPage = lazy(() => import("@/pages/secretary/fee-list"));
const SecretaryParentApp = lazy(() => import("@/pages/secretary/parent-app"));
const BillingPage = lazy(() => import("@/pages/billing/index"));
const CredentialsPage = lazy(() => import("@/pages/club/credentials"));
const PlatformNotificationsPage = lazy(() => import("@/pages/club/platform-notifications"));
const SettoreGiovanilePage = lazy(() => import("@/pages/settore-giovanile/index"));
const PrimaSquadraPage = lazy(() => import("@/pages/prima-squadra/index"));
const SectionCalendar = lazy(() => import("@/pages/calendar/SectionCalendar"));
const FieldPlanning = lazy(() => import("@/pages/calendar/FieldPlanning"));
const SeasonTransitionPage = lazy(() => import("@/pages/season-transition/index"));
const TeamCalendar = lazy(() => import("@/pages/calendari/TeamCalendar"));
const TechnicalChampionshipsPage = lazy(() => import("@/pages/championships/TechnicalChampionshipsPage"));

function PageLoading() {
  return <div role="status" className="p-6 text-sm text-muted-foreground">Caricamento…</div>;
}

const teamManagerPaths = ["/dirigenti", "/dirigenti/calendario", "/dirigenti/convocazioni", "/dirigenti/squadra",
  "/dirigenti/presenze", "/dirigenti/referti", "/dirigenti/distinte"];
const coachingRoles = ["admin", "coach", "technical_director", "director", "fitness_coach", "athletic_director"];
const secretaryRoles = ["admin", "secretary", "sporting_director"];
const shuttleRoles = ["admin", "presidente", "director", "secretary", "sporting_director"];
const fitnessRoles = ["admin", "director", "technical_director", "fitness_coach", "athletic_director"];
const sectionAttendanceRoles = ["admin", "presidente", "director", "secretary", "sporting_director", "technical_director", "coach", "fitness_coach", "athletic_director"];
const trainingEditRoles = ["admin", "presidente", "director", "technical_director", "coach", "fitness_coach", "athletic_director"];
const trainingCalendarRoles = ["admin", "presidente", "director", "secretary", "sporting_director", "technical_director", "coach", "fitness_coach", "athletic_director"];

function DashboardRedirect() {
  const {role}=useAuth();
  return <Redirect to={role==='parent'?'/parent-dashboard':role==='team_manager'?'/dirigenti':'/dashboard'}/>;
}

function ProtectedAppRoutes() {
  const {role,isLoading}=useAuth();
  const [location]=useLocation();
  if (!isLoading && role === "admin" && /^\/(?:(?:scuola-calcio|settore-giovanile|prima-squadra)\/)?(?:training|attendance|exercises|tactical-board|campionati|programmazione-gare|partite|matches|calendari)(?:\/|$)/i.test(location)) return <AppLayout><div className="p-6 space-y-3"><h1 className="text-2xl font-semibold">Accesso non disponibile</h1><p>Questa funzione è riservata ai profili tecnici autorizzati.</p><Link className="text-sm font-medium text-primary underline" href="/dashboard">Torna al cruscotto</Link></div></AppLayout>;
  if(["warehouse_keeper","maintenance","groundskeeper","driver","physiotherapist","doctor","communications","event_manager","administrative_manager","other","collaborator"].includes(role??"")&&location!=="/profilo"&&!(role==="warehouse_keeper"&&location==="/magazzino-ordini")) return <AppLayout><div className="p-6 space-y-3"><h1 className="text-2xl font-semibold">Area incarico societario</h1>{role === "warehouse_keeper" && <Link className="text-sm font-medium text-primary underline" href="/magazzino-ordini">Apri ordini Kit dalle famiglie</Link>}<p>Il tuo incarico è registrato nella società. Per lavorare in altre aree esci ed effettua un nuovo accesso con un profilo abilitato.</p></div></AppLayout>;
  if (!isLoading && role === "team_manager" && location !== "/profilo" && location !== "/disponibilita" && !teamManagerPaths.includes(location)) return <Redirect to="/dirigenti" />;
  return (
    <AppLayout>
      <Suspense fallback={<PageLoading />}>
      <Switch>
        <Route path="/technical/dashboard"><ProtectedRoute allowedRoles={["technical_director"]}><Dashboard /></ProtectedRoute></Route>
        <Route path="/technical/matches"><ProtectedRoute allowedRoles={["technical_director"]}><TechnicalDashboard matches /></ProtectedRoute></Route>
        <Route path="/technical/championships"><ProtectedRoute allowedRoles={["technical_director"]}><TechnicalChampionshipsPage /></ProtectedRoute></Route>
        <Route path="/partite"><ProtectedRoute allowedRoles={unifiedStaffRoles}><TechnicalChampionshipsPage programming /></ProtectedRoute></Route>
        <Route path="/secretary/match-documents"><ProtectedRoute allowedRoles={["secretary", "admin", "presidente", "sporting_director"]}><MatchDocumentsPage /></ProtectedRoute></Route>
        <Route path="/programmazione-gare"><ProtectedRoute allowedRoles={["admin","director","secretary","sporting_director","technical_director"]}><TechnicalChampionshipsPage programming /></ProtectedRoute></Route>
        <Route path="/campionati"><ProtectedRoute allowedRoles={unifiedStaffRoles}><TechnicalChampionshipsPage /></ProtectedRoute></Route>
        {teamManagerPaths.map(path=><Route key={path} path={path}><ProtectedRoute allowedRoles={["team_manager"]}><TeamManagerArea/></ProtectedRoute></Route>)}
        <Route path="/scuola-calcio/dashboard">
          <ProtectedRoute allowedRoles={unifiedStaffRoles}><Dashboard sectionOverride="scuola_calcio" /></ProtectedRoute>
        </Route>
        <Route path="/settore-giovanile/dashboard">
          <ProtectedRoute allowedRoles={unifiedStaffRoles}><Dashboard sectionOverride="settore_giovanile" /></ProtectedRoute>
        </Route>
        <Route path="/prima-squadra/dashboard">
          <ProtectedRoute allowedRoles={unifiedStaffRoles}><Dashboard sectionOverride="prima_squadra" /></ProtectedRoute>
        </Route>
        <Route path="/disponibilita">
          <ProtectedRoute>{role === "parent" ? <Redirect to="/parent/attendance" replace /> : <AvailabilityWorkflow />}</ProtectedRoute>
        </Route>
        <Route path="/disposizione-campi"><ProtectedRoute allowedRoles={["director", "technical_director", "sporting_director", "presidente", "admin", "coach", "fitness_coach", "athletic_director", "team_manager", "secretary"]}><FieldPlanning /></ProtectedRoute></Route>
        <Route path="/dashboard">
          <ProtectedRoute>{role === "parent" ? <Redirect to="/parent-dashboard"/> : <Dashboard />}</ProtectedRoute>
        </Route>
        <Route path="/teams">
          <ProtectedRoute><TeamsList /></ProtectedRoute>
        </Route>
        <Route path="/teams/:id">
          <ProtectedRoute><TeamDetail /></ProtectedRoute>
        </Route>
        <Route path="/players">
          <ProtectedRoute><PlayersList /></ProtectedRoute>
        </Route>
        <Route path="/training/convocazioni">
          <ProtectedRoute allowedRoles={trainingEditRoles}><TrainingCallupsPage /></ProtectedRoute>
        </Route>
        <Route path="/training/presenze">
          <ProtectedRoute allowedRoles={[...trainingEditRoles, "secretary", "sporting_director"]}><TrainingOperationsPage kind="attendance" /></ProtectedRoute>
        </Route>
        <Route path="/training/calendario-operativo">
          <ProtectedRoute allowedRoles={trainingCalendarRoles}><TrainingOperationsPage kind="calendar" /></ProtectedRoute>
        </Route>
        <Route path="/training">
          <ProtectedRoute><TrainingList /></ProtectedRoute>
        </Route>
        <Route path="/club">
          <ProtectedRoute allowedRoles={["admin", "presidente"]}><ClubSettings /></ProtectedRoute>
        </Route>
        <Route path="/members">
          <ProtectedRoute allowedRoles={["admin", "presidente", "secretary", "sporting_director", "director", "technical_director", "coach", "fitness_coach", "athletic_director"]}><MembersList /></ProtectedRoute>
        </Route>
        <Route path="/tactical-board">
          <ProtectedRoute allowedRoles={["admin", "director", "technical_director", "coach", "fitness_coach", "athletic_director"]}>
            <TacticalBoard />
          </ProtectedRoute>
        </Route>
  
        <Route path="/fitness-dashboard">
          <ProtectedRoute allowedRoles={fitnessRoles}><FitnessDashboard /></ProtectedRoute>
        </Route>
        <Route path="/fitness-programs">
          <ProtectedRoute allowedRoles={fitnessRoles}><FitnessPrograms /></ProtectedRoute>
        </Route>
        <Route path="/player-performance">
          <ProtectedRoute allowedRoles={FITNESS_RESULTS_ROLES}><PlayerPerformance /></ProtectedRoute>
        </Route>
        <Route path="/seasons">
          <ProtectedRoute allowedRoles={["admin", "presidente", "director", "secretary", "sporting_director", "technical_director"]}><SeasonsPage /></ProtectedRoute>
        </Route>
        <Route path="/scuola-calcio/seasons">
          <ProtectedRoute allowedRoles={["admin", "presidente", "director", "secretary", "sporting_director", "technical_director"]}><SeasonsPage /></ProtectedRoute>
        </Route>
        <Route path="/settore-giovanile/seasons">
          <ProtectedRoute allowedRoles={["admin", "presidente", "director", "secretary", "sporting_director", "technical_director"]}><SeasonsPage /></ProtectedRoute>
        </Route>
        <Route path="/prima-squadra/seasons">
          <ProtectedRoute allowedRoles={["admin", "presidente", "director", "secretary", "sporting_director", "technical_director"]}><SeasonsPage /></ProtectedRoute>
        </Route>
        <Route path="/matches">
          <ProtectedRoute allowedRoles={coachingRoles}><MatchesPage /></ProtectedRoute>
        </Route>
        <Route path="/attendance">
          <ProtectedRoute allowedRoles={sectionAttendanceRoles}><AttendancePage /></ProtectedRoute>
        </Route>
        <Route path="/exercises">
          <ProtectedRoute allowedRoles={coachingRoles}><ExercisesPage /></ProtectedRoute>
        </Route>
        <Route path="/secretary/registrations">
          <ProtectedRoute allowedRoles={secretaryRoles}><RegistrationsPage /></ProtectedRoute>
        </Route>
        <Route path="/secretary/payments">
          <ProtectedRoute allowedRoles={paymentViewRoles}><PaymentsPage /></ProtectedRoute>
        </Route>
        <Route path="/secretary/extra-time">
          <ProtectedRoute allowedRoles={paymentViewRoles}><div className="mx-auto max-w-6xl p-4 sm:p-6"><ExtraTime /></div></ProtectedRoute>
        </Route>
        <Route path="/secretary/shuttle">
          <ProtectedRoute allowedRoles={shuttleRoles}><ShuttlePage /></ProtectedRoute>
        </Route>
        <Route path="/secretary/documents">
          <ProtectedRoute allowedRoles={secretaryRoles}><DocumentsPage /></ProtectedRoute>
        </Route>
        <Route path="/secretary/equipment">
          <ProtectedRoute allowedRoles={secretaryRoles}><EquipmentPage /></ProtectedRoute>
        </Route>
        <Route path="/secretary/fee-list">
          <ProtectedRoute allowedRoles={feeListRoles}><FeeListPage /></ProtectedRoute>
        </Route>
        <Route path="/magazzino-ordini">
          <ProtectedRoute allowedRoles={["warehouse_keeper"]}><div className="mx-auto max-w-3xl space-y-4"><h1 className="text-2xl font-bold">Magazzino</h1><FamilyKitOrders view="warehouse" /></div></ProtectedRoute>
        </Route>
        <Route path="/secretary/warehouse">
          <ProtectedRoute allowedRoles={["admin", "presidente", "secretary", "sporting_director"]}><WarehousePage /></ProtectedRoute>
        </Route>
        <Route path="/secretary/parent-app">
          <ProtectedRoute allowedRoles={["admin", "secretary", "sporting_director"]}><SecretaryParentApp /></ProtectedRoute>
        </Route>
        <Route path="/billing">
          <ProtectedRoute allowedRoles={["admin"]}><BillingPage /></ProtectedRoute>
        </Route>
        <Route path="/calendari/:teamId">
          <ProtectedRoute allowedRoles={["admin", "director", "secretary", "sporting_director", "coach", "fitness_coach", "athletic_director", "technical_director"]}><TeamCalendar /></ProtectedRoute>
        </Route>
        <Route path="/scuola-calcio/calendari/:teamId">
          <ProtectedRoute allowedRoles={["admin", "director", "secretary", "sporting_director", "coach", "fitness_coach", "athletic_director", "technical_director"]}><TeamCalendar /></ProtectedRoute>
        </Route>
        <Route path="/settore-giovanile/calendari/:teamId">
          <ProtectedRoute allowedRoles={["admin", "director", "secretary", "sporting_director", "coach", "fitness_coach", "athletic_director", "technical_director"]}><TeamCalendar /></ProtectedRoute>
        </Route>
        <Route path="/prima-squadra/calendari/:teamId">
          <ProtectedRoute allowedRoles={["admin", "director", "secretary", "sporting_director", "coach", "fitness_coach", "athletic_director", "technical_director"]}><TeamCalendar /></ProtectedRoute>
        </Route>
        <Route path="/club/credentials">
          <ProtectedRoute allowedRoles={["admin", "secretary", "sporting_director", "director"]}><CredentialsPage /></ProtectedRoute>
        </Route>
        <Route path="/club/platform-notifications">
          <ProtectedRoute allowedRoles={["admin", "secretary", "sporting_director", "director", "technical_director", "coach", "fitness_coach", "athletic_director"]}><PlatformNotificationsPage /></ProtectedRoute>
        </Route>
        <Route path="/profilo"><ProtectedRoute><AccountProfile /></ProtectedRoute></Route>
        <Route path="/parent-dashboard">
          <ProtectedRoute allowedRoles={["parent"]}><ParentDashboard /></ProtectedRoute>
        </Route>
        <Route path="/parent/children">
          <ProtectedRoute allowedRoles={["parent"]}><ParentChildren /></ProtectedRoute>
        </Route>
        <Route path="/parent/player-card">
          <ProtectedRoute allowedRoles={["parent"]}><ParentPlayerCard /></ProtectedRoute>
        </Route>
        <Route path="/parent/team/:teamId">
          <ProtectedRoute allowedRoles={["parent"]}><ParentTeamInfo /></ProtectedRoute>
        </Route>
        <Route path="/parent/communications">
          <ProtectedRoute allowedRoles={["parent"]}><ParentCommunications /></ProtectedRoute>
        </Route>
        <Route path="/parent/callups">
          <ProtectedRoute allowedRoles={["parent"]}><ParentCallups /></ProtectedRoute>
        </Route>
        <Route path="/parent/presenze"><ProtectedRoute allowedRoles={["parent"]}><AttendanceRegister family /></ProtectedRoute></Route>
        <Route path="/parent/attendance">
          <ProtectedRoute allowedRoles={["parent"]}><ParentAttendance /></ProtectedRoute>
        </Route>
        <Route path="/parent/activity">
          <ProtectedRoute allowedRoles={["parent"]}><Redirect to={`/parent/attendance${window.location.hash}`} replace /></ProtectedRoute>
        </Route>
        <Route path="/parent/matches">
          <ProtectedRoute allowedRoles={["parent"]}><ParentMatches /></ProtectedRoute>
        </Route>
        <Route path="/parent/documents">
          <ProtectedRoute allowedRoles={["parent"]}><ParentDocuments /></ProtectedRoute>
        </Route>
        <Route path="/parent/payments">
          <ProtectedRoute allowedRoles={["parent"]}><ParentPayments /></ProtectedRoute>
        </Route>
        <Route path="/parent/extra-time">
          <ProtectedRoute allowedRoles={["parent"]}><ParentExtraTime /></ProtectedRoute>
        </Route>
        <Route path="/parent/kit">
          <ProtectedRoute allowedRoles={["parent"]}><ParentKit /></ProtectedRoute>
        </Route>
        <Route path="/parent/notifications">
          <ProtectedRoute allowedRoles={["parent"]}><ParentNotifications /></ProtectedRoute>
        </Route>
        <Route path="/parent/access">
          <ProtectedRoute allowedRoles={["parent"]}><ParentAccess /></ProtectedRoute>
        </Route>
        <Route path="/admin/parents">
          <ProtectedRoute allowedRoles={["admin"]}><ParentAdminManagement /></ProtectedRoute>
        </Route>
        <Route path="/scuola-calcio/calendar">
          <ProtectedRoute allowedRoles={["admin", "presidente", "secretary", "sporting_director", "director", "technical_director", "coach", "fitness_coach", "athletic_director"]}>
            <SectionCalendar section="scuola_calcio" />
          </ProtectedRoute>
        </Route>
        <Route path="/scuola-calcio/teams">
          <ProtectedRoute><TeamsList key="scuola_calcio" section="scuola_calcio" /></ProtectedRoute>
        </Route>
        <Route path="/scuola-calcio/teams/:id">
          <ProtectedRoute><TeamDetail /></ProtectedRoute>
        </Route>
        <Route path="/scuola-calcio/players">
          <ProtectedRoute><PlayersList section="scuola_calcio" /></ProtectedRoute>
        </Route>
        <Route path="/scuola-calcio/training">
          <ProtectedRoute><TrainingList section="scuola_calcio" /></ProtectedRoute>
        </Route>
        <Route path="/scuola-calcio/training/convocazioni">
          <ProtectedRoute allowedRoles={trainingEditRoles}><TrainingCallupsPage section="scuola_calcio" /></ProtectedRoute>
        </Route>
        <Route path="/scuola-calcio/training/presenze">
          <ProtectedRoute allowedRoles={[...trainingEditRoles, "secretary", "sporting_director"]}><TrainingOperationsPage kind="attendance" section="scuola_calcio" /></ProtectedRoute>
        </Route>
        <Route path="/scuola-calcio/training/calendario-operativo">
          <ProtectedRoute allowedRoles={trainingCalendarRoles}><TrainingOperationsPage kind="calendar" section="scuola_calcio" /></ProtectedRoute>
        </Route>
        <Route path="/scuola-calcio/exercises">
          <ProtectedRoute allowedRoles={coachingRoles}><ExercisesPage /></ProtectedRoute>
        </Route>
        <Route path="/scuola-calcio/matches">
          <ProtectedRoute allowedRoles={["admin", "director", "secretary", "sporting_director", "coach", "fitness_coach", "athletic_director", "technical_director"]}>
            <TechnicalChampionshipsPage programming />
          </ProtectedRoute>
        </Route>
        <Route path="/scuola-calcio/campionati"><ProtectedRoute allowedRoles={unifiedStaffRoles}><TechnicalChampionshipsPage /></ProtectedRoute></Route>
        <Route path="/scuola-calcio/programmazione-gare"><ProtectedRoute allowedRoles={["admin","director","secretary","sporting_director","technical_director"]}><TechnicalChampionshipsPage programming /></ProtectedRoute></Route>
        <Route path="/settore-giovanile/programmazione-gare"><ProtectedRoute allowedRoles={["admin","director","secretary","sporting_director","technical_director"]}><TechnicalChampionshipsPage programming /></ProtectedRoute></Route>
        <Route path="/prima-squadra/programmazione-gare"><ProtectedRoute allowedRoles={["admin","director","secretary","sporting_director","technical_director"]}><TechnicalChampionshipsPage programming /></ProtectedRoute></Route>
        <Route path="/scuola-calcio/attendance">
          <ProtectedRoute allowedRoles={sectionAttendanceRoles}><AttendancePage section="scuola_calcio" /></ProtectedRoute>
        </Route>
        <Route path="/settore-giovanile/calendar">
          <ProtectedRoute allowedRoles={["admin", "presidente", "secretary", "sporting_director", "director", "technical_director", "coach", "fitness_coach", "athletic_director"]}>
            <SectionCalendar section="settore_giovanile" />
          </ProtectedRoute>
        </Route>
        <Route path="/settore-giovanile/teams">
          <ProtectedRoute><TeamsList key="settore_giovanile" section="settore_giovanile" /></ProtectedRoute>
        </Route>
        <Route path="/settore-giovanile/teams/:id">
          <ProtectedRoute><TeamDetail /></ProtectedRoute>
        </Route>
        <Route path="/settore-giovanile/players">
        <ProtectedRoute><PlayersList section="settore_giovanile" /></ProtectedRoute>
        </Route>
        <Route path="/settore-giovanile/training">
        <ProtectedRoute><TrainingList section="settore_giovanile" /></ProtectedRoute>
        </Route>
        <Route path="/settore-giovanile/training/convocazioni">
          <ProtectedRoute allowedRoles={trainingEditRoles}><TrainingCallupsPage section="settore_giovanile" /></ProtectedRoute>
        </Route>
        <Route path="/settore-giovanile/training/presenze">
          <ProtectedRoute allowedRoles={[...trainingEditRoles, "secretary", "sporting_director"]}><TrainingOperationsPage kind="attendance" section="settore_giovanile" /></ProtectedRoute>
        </Route>
        <Route path="/settore-giovanile/training/calendario-operativo">
          <ProtectedRoute allowedRoles={trainingCalendarRoles}><TrainingOperationsPage kind="calendar" section="settore_giovanile" /></ProtectedRoute>
        </Route>
        <Route path="/settore-giovanile/exercises">
          <ProtectedRoute allowedRoles={coachingRoles}><ExercisesPage /></ProtectedRoute>
        </Route>
        <Route path="/settore-giovanile/matches">
          <ProtectedRoute allowedRoles={["admin", "director", "secretary", "sporting_director", "coach", "fitness_coach", "athletic_director", "technical_director"]}>
            <Redirect to={`/settore-giovanile/campionati?${new URLSearchParams(Object.fromEntries([...new URLSearchParams(window.location.search)].filter(([key]) => key !== "manage")))}${window.location.hash}`} />
          </ProtectedRoute>
        </Route>
        <Route path="/settore-giovanile/campionati">
          <ProtectedRoute allowedRoles={["admin", "director", "secretary", "sporting_director", "coach", "fitness_coach", "athletic_director", "technical_director"]}>
            <TechnicalChampionshipsPage />
          </ProtectedRoute>
        </Route>
        <Route path="/settore-giovanile/attendance">
          <ProtectedRoute allowedRoles={sectionAttendanceRoles}><AttendancePage section="settore_giovanile" /></ProtectedRoute>
        </Route>
        <Route path="/settore-giovanile">
          <ProtectedRoute allowedRoles={["admin"]}><SettoreGiovanilePage /></ProtectedRoute>
        </Route>
        <Route path="/prima-squadra/calendar">
          <ProtectedRoute allowedRoles={["admin", "presidente", "secretary", "sporting_director", "director", "technical_director", "coach", "fitness_coach", "athletic_director"]}>
            <SectionCalendar section="prima_squadra" />
          </ProtectedRoute>
        </Route>
        <Route path="/prima-squadra/teams">
          <ProtectedRoute><TeamsList key="prima_squadra" section="prima_squadra" /></ProtectedRoute>
        </Route>
        <Route path="/prima-squadra/teams/:id">
          <ProtectedRoute><TeamDetail /></ProtectedRoute>
        </Route>
        <Route path="/prima-squadra/players">
        <ProtectedRoute><PlayersList section="prima_squadra" /></ProtectedRoute>
        </Route>
        <Route path="/prima-squadra/training">
        <ProtectedRoute><TrainingList section="prima_squadra" /></ProtectedRoute>
        </Route>
        <Route path="/prima-squadra/training/convocazioni">
          <ProtectedRoute allowedRoles={trainingEditRoles}><TrainingCallupsPage section="prima_squadra" /></ProtectedRoute>
        </Route>
        <Route path="/prima-squadra/training/presenze">
          <ProtectedRoute allowedRoles={[...trainingEditRoles, "secretary", "sporting_director"]}><TrainingOperationsPage kind="attendance" section="prima_squadra" /></ProtectedRoute>
        </Route>
        <Route path="/prima-squadra/training/calendario-operativo">
          <ProtectedRoute allowedRoles={trainingCalendarRoles}><TrainingOperationsPage kind="calendar" section="prima_squadra" /></ProtectedRoute>
        </Route>
        <Route path="/prima-squadra/exercises">
          <ProtectedRoute allowedRoles={coachingRoles}><ExercisesPage /></ProtectedRoute>
        </Route>
        <Route path="/prima-squadra/matches">
          <ProtectedRoute allowedRoles={["admin", "director", "secretary", "sporting_director", "coach", "fitness_coach", "athletic_director", "technical_director"]}>
            <TechnicalChampionshipsPage programming />
          </ProtectedRoute>
        </Route>
        <Route path="/prima-squadra/campionati">
          <ProtectedRoute allowedRoles={["admin", "director", "secretary", "sporting_director", "coach", "fitness_coach", "athletic_director", "technical_director"]}>
            <TechnicalChampionshipsPage />
          </ProtectedRoute>
        </Route>
        <Route path="/prima-squadra/attendance">
          <ProtectedRoute allowedRoles={sectionAttendanceRoles}><AttendancePage section="prima_squadra" /></ProtectedRoute>
        </Route>
        <Route path="/prima-squadra">
          <ProtectedRoute allowedRoles={["admin"]}><PrimaSquadraPage /></ProtectedRoute>
        </Route>
        <Route path="/season-transition">
          <ProtectedRoute allowedRoles={["admin", "presidente", "secretary", "sporting_director", "director", "technical_director"]}>
            <SeasonTransitionPage />
          </ProtectedRoute>
        </Route>
        <Route path="/">
          <ProtectedRoute><DashboardRedirect /></ProtectedRoute>
        </Route>
        <Route component={NotFound} />
      </Switch>
      </Suspense>
    </AppLayout>
  );
}

const isPlatformApp = import.meta.env.VITE_APP_MODE === "platform";

function PlatformRouter() {
  return (
    <Switch>
      <Route path="/" component={PlatformLoginPage} />
      <Route path="/platform-login" component={PlatformLoginPage} />
      <Route path="/platform-admin" component={PlatformAdminPage} />
      <Route component={PlatformLoginPage} />
    </Switch>
  );
}

function Router() {
  if (isPlatformApp) {
    return <PlatformRouter />;
  }

  return (
    <Switch>
      <Route path="/" component={LandingPage} />
      <Route path="/login" component={LoginClubPage} />
      <Route path="/register" component={Register} />
      <Route path="/login-club" component={LoginClubPage} />
      <Route path="/workspace/:clubSlug/:section" component={WorkspaceSectionAreasPage} />
      <Route path="/workspace/:clubSlug" component={WorkspacePage} />
      <Route path="/coach/login" component={CoachLoginPage} />
      <Route path="/secretary/login" component={SecretaryLoginPage} />
      <Route path="/sporting-director/login" component={SportingDirectorLoginPage} />
      <Route path="/technical/login" component={TechnicalLoginPage} />
      <Route path="/director/login" component={DirectorLoginPage} />
      <Route path="/admin/login" component={AdminLoginPage} />
      <Route path="/presidente/login" component={PresidenteLoginPage} />
      <Route path="/fitness/login" component={FitnessLoginPage} />
      <Route path="/dirigenti/login" component={TeamManagerLoginPage} />
      <Route path="/parent/login" component={ParentLoginPage} />
      <Route path="/accesso-genitori" component={DirectParentLogin} />
      <Route path="/accesso-membri" component={MemberLoginPage} />
      <Route path="/attiva-accesso" component={ActivateAccess} />
      <Route path="/platform-login" component={PlatformLoginPage} />
      <Route path="/platform-admin" component={PlatformAdminPage} />
      <Route path="/*" component={ProtectedAppRoutes} />
    </Switch>
  );
}

function App() {
  return <><Suspense fallback={<PageLoading />}><Router /></Suspense><ExportDownloadReady /></>;
}

export default App;

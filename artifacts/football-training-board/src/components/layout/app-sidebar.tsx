import { FITNESS_RESULTS_ROLES } from "@workspace/api-zod";
import { Link, useLocation, useSearch } from "wouter";
import { useEffect, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { feeListRoles } from "@/lib/fee-list";
import { paymentViewRoles } from "@/lib/payment-summary";
import { getListTeamsQueryKey, useGetMyClub, useListTeams } from "@workspace/api-client-react";
import {
  LayoutDashboard,
  User,
  Users,
  UsersRound,
  CalendarDays,
  Building2,
  ShieldCheck,
  Crosshair,
  Dumbbell,
  Activity,
  BarChart3,
  Trophy,
  BookOpen,
  CalendarCheck,
  FileText,
  CreditCard,
  Package,
  ClipboardList,
  ClipboardCheck,
  Banknote,
  Layers,
  Heart,
  MessageSquare,
  Bell,
  KeyRound,
  GraduationCap,
  Star,
  School,
  ChevronRight,
  RefreshCw,
  Bus,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubItem,
  SidebarMenuSubButton,
  SidebarFooter,
  useSidebar,
} from "@/components/ui/sidebar";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useLanguage } from "@/lib/i18n";
import { LanguageToggle } from "@/components/language-toggle";
import { useTechnicalScope } from "@/components/technical-scope";
import { staffNavigation } from "@/lib/staff-navigation";

type SubItem = { label: string; url: string; icon: any; roles: string[] };

// Sub-items per sezione — roles confermati dalla matrice
const SEZIONE_SUB_ITEMS: SubItem[] = [
  { label: "Squadre",              url: "teams",      icon: UsersRound,    roles: ["admin", "presidente", "director", "secretary", "sporting_director", "technical_director", "coach", "fitness_coach", "athletic_director"] },
  { label: "Giocatori",            url: "players",    icon: Users,         roles: ["admin", "presidente", "director", "secretary", "sporting_director", "technical_director", "coach", "fitness_coach", "athletic_director"] },
  { label: "Sedute Allenamento", url: "training",   icon: CalendarDays,  roles: ["admin", "presidente", "director", "secretary", "technical_director", "coach", "fitness_coach", "athletic_director"] },
  { label: "Convocazioni",          url: "training/convocazioni", icon: UsersRound, roles: ["admin", "presidente", "director", "technical_director", "coach", "fitness_coach", "athletic_director"] },
  { label: "Stazioni",          url: "exercises",  icon: BookOpen,      roles: ["admin", "presidente", "director", "technical_director", "coach", "fitness_coach", "athletic_director"] },
  { label: "Partite",              url: "matches",    icon: Trophy,        roles: ["admin", "presidente", "director", "secretary", "sporting_director", "technical_director", "coach", "fitness_coach", "athletic_director"] },
  { label: "Stagioni",             url: "seasons",    icon: Layers,        roles: ["admin", "presidente", "director", "secretary", "sporting_director", "technical_director"] },
  { label: "Presenze",             url: "attendance", icon: CalendarCheck, roles: ["admin", "presidente", "director", "secretary", "sporting_director", "technical_director", "coach", "fitness_coach", "athletic_director"] },
];

const CHAMPIONSHIP_SUB_ITEM: SubItem = {
  label: "Campionati e classifiche",
  url: "campionati",
  icon: BarChart3,
  roles: ["admin", "presidente", "director", "secretary", "sporting_director", "technical_director", "coach", "fitness_coach", "athletic_director"],
};

// Tutte e 3 le sezioni — la visibilità viene filtrata per section utente in CollapsibleSection
const SEZIONI = [
  { key: "scuola-calcio",     label: "Scuola Calcio",     icon: School },
  { key: "settore-giovanile", label: "Settore Giovanile", icon: GraduationCap },
  { key: "prima-squadra",     label: "Prima Squadra",     icon: Star },
] as const;

type WorkspaceSectionKey = typeof SEZIONI[number]["key"];

const WORKSPACE_SECTION_KEYS = new Set<WorkspaceSectionKey>(SEZIONI.map((section) => section.key));

function isWorkspaceSectionKey(value: string): value is WorkspaceSectionKey {
  return WORKSPACE_SECTION_KEYS.has(value as WorkspaceSectionKey);
}

// Ruoli che hanno accesso ad almeno una sezione (il direttore tecnico usa il menu “area tecnica” unificato, senza albero a 3 sezioni)
const SEZIONE_ROLES = ["admin", "presidente", "director", "secretary", "sporting_director", "coach", "fitness_coach", "athletic_director"];

// Ruoli gestionali: se hanno assegnazioni esplicite vedono solo quelle sezioni.
const SECTION_MANAGEMENT_ROLES = ["admin", "presidente", "director", "secretary", "sporting_director"];
const SECTION_OPERATION_URLS = new Set([
  "/training",
  "/training/convocazioni",
  "/training/presenze",
  "/training/calendario-operativo",
  "/exercises",
]);

/** Voci aggiuntive per il direttore tecnico: metodologia, coordinamento staff, lettura attività (non segreteria, non gestione fitness). */
const TECHNICAL_DIRECTOR_EXTRA: { label: string; url: string; icon: typeof UsersRound }[] = [

  { label: "Squadre", url: "/teams", icon: UsersRound },
  { label: "Giocatori", url: "/players", icon: Users },
  { label: "Partite", url: "/technical/matches", icon: Trophy },
  { label: "Campionati e classifiche", url: "/technical/championships", icon: BarChart3 },
  { label: "Presenze", url: "/attendance", icon: CalendarCheck },
  { label: "Stagioni", url: "/seasons", icon: Layers },
];

export function AppSidebar({ rolePreview, onRolePreviewChange, roleLabels }: {
  rolePreview: boolean;
  onRolePreviewChange: (open: boolean) => void;
  roleLabels: Record<string, string>;
}) {
  const [previewRole, setPreviewRole] = useState("team_manager");
  const [previewTeamId, setPreviewTeamId] = useState("");
  const { data: previewTeams = [] } = useListTeams({ query: { queryKey: getListTeamsQueryKey(), enabled: rolePreview } });
  const workScope = useTechnicalScope();
  const [location] = useLocation();
  const search = useSearch();
  const { role, section, sections, club } = useAuth();
  const { data: liveClub } = useGetMyClub();
  const activeClub = liveClub ?? club;
  const { t } = useLanguage();
  const { isMobile, setOpenMobile } = useSidebar();

  useEffect(() => {
    if (isMobile) {
      setOpenMobile(false);
    }
  }, [location, search, isMobile, setOpenMobile]);

  type NavItem = { titleKey?: keyof typeof t; label?: string; url: string; icon: any; roles: string[]; group: string };

  const navigation: NavItem[] = [
    // Main

    { titleKey: "dashboard",       url: "/dashboard",    icon: LayoutDashboard, roles: ["admin", "presidente", "coach", "secretary", "sporting_director", "technical_director", "fitness_coach", "director", "athletic_director"], group: "main" },
    { titleKey: "tacticalBoard",   url: "/tactical-board", icon: Crosshair,     roles: ["coach", "fitness_coach"], group: "main" },
    { label: "Le mie sedute",    url: "/training",     icon: CalendarDays,    roles: ["technical_director", "coach", "fitness_coach"], group: "main" },
    { label: "Linee guida sedute", url: "/training?view=guidelines", icon: BookOpen, roles: ["technical_director"], group: "main" },
    { label: "Convocazioni",       url: "/training/convocazioni", icon: UsersRound, roles: ["technical_director", "coach", "fitness_coach", "athletic_director"], group: "main" },
    { label: "Stazioni",      url: "/exercises",    icon: BookOpen,        roles: ["coach", "fitness_coach", "athletic_director", "director", "technical_director"], group: "main" },
    { titleKey: "clubSettings",    url: "/club",         icon: Building2,       roles: ["admin", "presidente"], group: "main" },
    { titleKey: "members",         url: "/members",      icon: ShieldCheck,     roles: ["admin", "presidente", "director", "secretary", "sporting_director", "technical_director", "coach", "fitness_coach", "athletic_director"], group: "main" },
    { label: "Notifiche Piattaforma", url: "/club/platform-notifications", icon: Bell, roles: ["admin", "presidente", "secretary", "sporting_director"], group: "main" },
    // Segreteria
    { titleKey: "registrations",   url: "/secretary/registrations", icon: ClipboardList, roles: ["admin", "presidente", "secretary", "sporting_director"], group: "secretary" },
    { label: "Pulmino",            url: "/secretary/shuttle",       icon: Bus,           roles: ["admin", "presidente", "director", "secretary", "sporting_director"], group: "secretary" },
    { titleKey: "payments",        url: "/secretary/payments",      icon: Banknote,      roles: paymentViewRoles, group: "secretary" },
    { label: "Extra Time", url: "/secretary/extra-time", icon: Banknote, roles: paymentViewRoles, group: "secretary" },
    { titleKey: "documents",       url: "/secretary/documents",     icon: FileText,      roles: ["admin", "presidente", "secretary", "sporting_director"], group: "secretary" },
    { label: "Distinte e referti", url: "/secretary/match-documents", icon: FileText, roles: ["admin", "presidente", "secretary", "sporting_director"], group: "secretary" },
    { label: "Listino quote", url: "/secretary/fee-list", icon: Banknote, roles: feeListRoles, group: "secretary" },
    { label: "Magazzino",          url: "/secretary/warehouse",     icon: Package,       roles: ["admin", "presidente", "secretary", "sporting_director"], group: "secretary" },
    { label: "App Genitori",          url: "/secretary/parent-app",    icon: Heart,      roles: ["admin", "presidente", "secretary", "sporting_director"], group: "secretary" },
    { label: "Transizione Stagionale", url: "/season-transition",      icon: RefreshCw,  roles: ["admin", "presidente", "secretary", "sporting_director", "director", "technical_director"], group: "secretary" },
    { label: "Credenziali & Accessi", url: "/club/credentials",        icon: KeyRound,   roles: ["admin", "presidente", "secretary", "sporting_director", "director"], group: "secretary" },
    // Fitness (DT: solo lettura a livello funzionale se esposto altrove; non gestisce programmi fitness dalla sidebar)
    { titleKey: "fitnessDashboard",  url: "/fitness-dashboard",  icon: Activity,  roles: ["fitness_coach", "athletic_director", "director"], group: "fitness" },
    { titleKey: "fitnessPrograms",   url: "/fitness-programs",   icon: Dumbbell,  roles: ["fitness_coach", "athletic_director", "director"], group: "fitness" },
    { label: "Test e crescita", url: "/player-performance", icon: BarChart3, roles: FITNESS_RESULTS_ROLES, group: "fitness" },
    // Admin
    { titleKey: "billing",       url: "/billing",       icon: CreditCard, roles: ["admin", "presidente"], group: "admin" },
    { label: "Accesso Genitori", url: "/admin/parents", icon: Heart,      roles: ["admin", "presidente"], group: "admin" },
    { label: "Presenze", url: "/dirigenti/presenze", icon: ClipboardCheck, roles: ["team_manager"], group: "parent" },
    { label: "Calendario", url: "/dirigenti/calendario", icon: CalendarDays, roles: ["team_manager"], group: "parent" },
    { label: "Convocazioni", url: "/dirigenti/convocazioni", icon: ClipboardCheck, roles: ["team_manager"], group: "parent" },
    { label: "Squadra", url: "/dirigenti/squadra", icon: Users, roles: ["team_manager"], group: "parent" },
    // Genitori
    { label: "Dashboard",          url: "/parent-dashboard",      icon: LayoutDashboard, roles: ["parent"], group: "parent" },
    { label: "Squadre & Atleti",   url: "/parent/children",       icon: Users,           roles: ["parent"], group: "parent" },
    { label: "Scheda figlio",      url: "/parent/player-card",    icon: User,            roles: ["parent"], group: "parent" },
    { label: "Comunicazioni",      url: "/parent/communications", icon: MessageSquare,   roles: ["parent"], group: "parent" },
    { label: "Convocazioni",       url: "/parent/callups",        icon: UsersRound,      roles: ["parent"], group: "parent" },
    { label: "Presenze", url: "/parent/presenze", icon: ClipboardCheck, roles: ["parent"], group: "parent" },
    { label: "Calendario generale", url: "/parent/attendance",    icon: CalendarDays,    roles: ["parent"], group: "parent" },
    { label: "Partite",            url: "/parent/matches",        icon: Trophy,          roles: ["parent"], group: "parent" },
    { label: "Documenti",          url: "/parent/documents",      icon: FileText,        roles: ["parent"], group: "parent" },
    { label: "Pagamenti",          url: "/parent/payments",       icon: Banknote,        roles: ["parent"], group: "parent" },
    { label: "Kit",                url: "/parent/kit",            icon: Package,         roles: ["parent"], group: "parent" },
    { label: "Notifiche",          url: "/parent/notifications",  icon: Bell,            roles: ["parent"], group: "parent" },
    { label: "Il mio profilo",     url: "/profilo",         icon: KeyRound,        roles: ["parent"], group: "parent" },
  ];

  const visibleNav    = navigation.filter(item => item.roles.includes(role || ""));
  const mainNav       = visibleNav.filter(item => item.group === "main");
  const secretaryNav  = visibleNav.filter(item => item.group === "secretary");
  const fitnessNav    = visibleNav.filter(item => item.group === "fitness");
  const adminNav      = visibleNav.filter(item => item.group === "admin");
  const parentNav     = visibleNav.filter(item => item.group === "parent");

  // Normalizza section (underscore -> hyphen) per confronto con SEZIONI key.
  const userSectionKeys = Array.from(
    new Set(
      [
        ...(Array.isArray(sections) ? sections : []),
        section,
      ]
        .filter(Boolean)
        .map((value) => String(value).replace(/_/g, "-"))
        .filter(isWorkspaceSectionKey)
    )
  );
  const isSectionManagementRole = SECTION_MANAGEMENT_ROLES.includes(role || "");
  const hasExplicitSectionAssignments = userSectionKeys.length > 0;

  function shouldShowSection(sectionKey: WorkspaceSectionKey): boolean {
    if (!SEZIONE_ROLES.includes(role || "")) return false;
    if (isSectionManagementRole && !hasExplicitSectionAssignments) return true;
    return userSectionKeys.includes(sectionKey);
  }

  function canOpenSection(sectionKey: WorkspaceSectionKey): boolean {
    if (!SEZIONE_ROLES.includes(role || "")) return false;
    if (isSectionManagementRole && !hasExplicitSectionAssignments) return true;
    return userSectionKeys.includes(sectionKey);
  }

  function CollapsibleSection({ sectionKey, label, Icon }: { sectionKey: WorkspaceSectionKey; label: string; Icon: any }) {
    if (!shouldShowSection(sectionKey)) return null;

    const basePath = `/${sectionKey}`;
    const disabled = !canOpenSection(sectionKey);
    const subItems = [
      { label: "Cruscotto", url: `${basePath}/dashboard`, icon: LayoutDashboard },
      ...SEZIONE_SUB_ITEMS
      .filter(s => s.roles.includes(role || "") && s.url !== "matches"
        && !(role === "admin" && ["training", "training/convocazioni", "exercises", "attendance"].includes(s.url))
        && !(role === "presidente" && ["training", "exercises"].includes(s.url))
        && !(role === "secretary" && ["teams", "matches", "attendance"].includes(s.url)))
      .map(s => ({ ...s, url: `${basePath}/${s.url}` })),
      ...(role !== "admin" && CHAMPIONSHIP_SUB_ITEM.roles.includes(role || "")
        ? [{ ...CHAMPIONSHIP_SUB_ITEM, url: `${basePath}/${CHAMPIONSHIP_SUB_ITEM.url}` }]
        : []),
    ];

    if (subItems.length === 0) return null;

    const subActive = subItems.some(s => location.startsWith(s.url));
    const isActive  = subActive || location === basePath;

    if (disabled) {
      return (
        <SidebarMenuItem>
          <SidebarMenuButton
            disabled
            tooltip={`${label} non assegnata`}
            className="font-medium w-full cursor-not-allowed opacity-45 grayscale"
          >
            <Icon className="w-5 h-5 text-sidebar-foreground/40" />
            <span>{label}</span>
            <ChevronRight className="ml-auto w-4 h-4 text-sidebar-foreground/30" />
          </SidebarMenuButton>
        </SidebarMenuItem>
      );
    }

    return (
      <Collapsible defaultOpen={isActive} className="group/collapsible">
        <SidebarMenuItem>
          <CollapsibleTrigger asChild>
            <SidebarMenuButton isActive={isActive} tooltip={label} className="font-medium w-full">
              <Icon className={`w-5 h-5 ${isActive ? "text-primary" : "text-sidebar-foreground/70"}`} />
              <span>{label}</span>
              <ChevronRight className="ml-auto w-4 h-4 text-sidebar-foreground/50 transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
            </SidebarMenuButton>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <SidebarMenuSub>
              {subItems.map((sub) => {
                const active = location.startsWith(sub.url);
                return (
                  <SidebarMenuSubItem key={sub.url}>
                    <SidebarMenuSubButton asChild isActive={active}>
                      <Link href={sub.url} className="flex items-center gap-2">
                        <sub.icon className={`w-4 h-4 ${active ? "text-primary" : "text-sidebar-foreground/60"}`} />
                        <span>{sub.label}</span>
                      </Link>
                    </SidebarMenuSubButton>
                  </SidebarMenuSubItem>
                );
              })}
            </SidebarMenuSub>
          </CollapsibleContent>
        </SidebarMenuItem>
      </Collapsible>
    );
  }

  function NavGroup({ items, labelKey }: { items: NavItem[]; labelKey: string }) {
    if (items.length === 0) return null;
    return (
      <SidebarGroup>
        <SidebarGroupLabel className="text-xs uppercase tracking-wider text-sidebar-foreground/50 font-semibold mb-2">
          {labelKey}
        </SidebarGroupLabel>
        <SidebarGroupContent>
          <SidebarMenu>
            {items.map((item) => {
              const teamId = role === "team_manager" ? new URLSearchParams(search).get("teamId") : null;
              const itemHref = teamId && item.url.startsWith("/dirigenti/") ? `${item.url}?teamId=${encodeURIComponent(teamId)}` : item.url;
              const isActive = item.url === "/dashboard" && role === "technical_director" ? location === "/technical/dashboard" : role === "technical_director" && item.url.startsWith("/training") && (item.url === "/training" || item.url.includes("?view=")) ? location === "/training" && (new URLSearchParams(search).get("view") === "guidelines") === item.url.includes("?view=") : location.startsWith(item.url);
              const title = item.label ?? (item.titleKey ? t[item.titleKey] as string : "");
              return (
                <SidebarMenuItem key={item.url}>
                  <SidebarMenuButton asChild isActive={isActive} tooltip={title} className="font-medium">
                    <Link href={itemHref} className="flex items-center gap-3">
                      <item.icon className={`w-5 h-5 ${isActive ? "text-primary" : "text-sidebar-foreground/70"}`} />
                      <span>{title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              );
            })}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    );
  }

  const userHasSectionMenu = role !== "technical_director" && SEZIONI.some(({ key }) => shouldShowSection(key));
  const topMainUrls = [...(role === "technical_director" ? ["/dashboard"] : []), "/tactical-board", "/training", "/training?view=guidelines", "/training/convocazioni", "/training/presenze", "/training/calendario-operativo", "/exercises"];
  const topMainItems = mainNav.filter((i) =>
    topMainUrls.includes(i.url) && !(userHasSectionMenu && SECTION_OPERATION_URLS.has(i.url)),
  );
  const bottomMainItems = mainNav.filter(i => !topMainUrls.includes(i.url) && i.url !== "/dashboard");
  const unifiedItems = [...staffNavigation(role ?? ""), ...mainNav.filter(item=>!["/dashboard","/training","/training?view=guidelines","/training/convocazioni","/exercises"].includes(item.url)).map(item=>({label:item.label??(item.titleKey?t[item.titleKey] as string:""),url:item.url,icon:item.icon}))];

  const previewTeam = previewTeams.find(team => String(team.id) === previewTeamId);
  const previewSection = previewTeam?.clubSection?.replace(/_/g, "-");
  const previewItems = Array.from(new Set([
    ...staffNavigation(previewRole).map(item => item.label),
    ...navigation.filter(item => item.roles.includes(previewRole) && !["/dashboard", "/training", "/training/convocazioni", "/exercises"].includes(item.url))
      .map(item => item.label ?? (item.titleKey ? String(t[item.titleKey]) : "")),
    ...(previewRole === "technical_director" ? TECHNICAL_DIRECTOR_EXTRA.map(item => item.label) : []),
    ...(previewSection && SEZIONE_ROLES.includes(previewRole) ? SEZIONE_SUB_ITEMS.filter(item => item.roles.includes(previewRole) &&
      !(previewSection === "settore-giovanile" && item.url === "matches") &&
      !(previewRole === "presidente" && ["training", "exercises"].includes(item.url)) &&
      !(previewRole === "secretary" && ["teams", "matches", "attendance"].includes(item.url))).map(item => item.label) : []),
  ])).filter(Boolean);
  return (<>
    {rolePreview && <Dialog open onOpenChange={onRolePreviewChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Visualizza come</DialogTitle>
          <DialogDescription>Anteprima del menu in sola lettura · {roleLabels[previewRole]}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm">Ruolo
            <select className="rounded-md border bg-background p-2" value={previewRole} onChange={event => setPreviewRole(event.target.value)}>
              {Object.entries(roleLabels).filter(([key]) => key !== "superadmin").map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm">Squadra
            <select className="rounded-md border bg-background p-2" value={previewTeamId} onChange={event => setPreviewTeamId(event.target.value)}>
              <option value="">Seleziona la squadra</option>
              {previewTeams.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
            </select>
          </label>
        </div>
        {previewTeam && <p className="text-sm text-muted-foreground">Squadra di riferimento: {previewTeam.name}</p>}
        <ul className="divide-y rounded-md border px-3">{previewItems.map(label => <li key={label} className="py-2 text-sm">{label}</li>)}</ul>
      </DialogContent>
    </Dialog>}
    <Sidebar variant="sidebar" className="border-r shadow-sm">
      <SidebarContent>
        <div className="p-5 pb-2">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {activeClub?.logoUrl ? (
                <img
                  src={activeClub.logoUrl}
                  alt={activeClub.name || "Logo societa"}
                  className="h-10 w-10 shrink-0 rounded-lg bg-white object-contain p-0.5 shadow-inner"
                />
              ) : (
                <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center text-primary-foreground shadow-inner shrink-0">
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
                </div>
              )}
              <span className="font-display font-bold text-xl tracking-tight text-sidebar-foreground truncate">
                {activeClub?.name || "FT Board"}
              </span>
            </div>

          </div>
        </div>

        <SidebarGroup>
          <SidebarGroupLabel className="text-xs uppercase tracking-wider text-sidebar-foreground/50 font-semibold mb-2">
            {t.menu}
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {workScope.enabled ? unifiedItems.map(({label,url,icon:Icon})=>{
                const base=url.split('?')[0];
                const active=base==='/dashboard' ? location.endsWith('/dashboard') : base==='/training' ? location.endsWith('/training')&&(new URLSearchParams(search).get('view')==='guidelines')===url.includes('guidelines') : location===base||location.endsWith(base);
                return <SidebarMenuItem key={url}><SidebarMenuButton asChild isActive={active} tooltip={label} className="font-medium"><Link href={url} className="flex items-center gap-3"><Icon className={`w-5 h-5 ${active?'text-primary':'text-sidebar-foreground/70'}`}/><span>{label}</span></Link></SidebarMenuButton></SidebarMenuItem>;
              }) : <>
              {role !== "technical_director" && userHasSectionMenu && (
                <SidebarMenuItem>
                  <SidebarMenuButton disabled tooltip="Cruscotto" className="font-medium w-full opacity-80">
                    <LayoutDashboard className="w-5 h-5 text-sidebar-foreground/70" />
                    <span>Cruscotto</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}

              {topMainItems.map((item) => {
                const isActive = item.url === "/dashboard" && role === "technical_director" ? location === "/technical/dashboard" : role === "technical_director" && item.url.startsWith("/training") && (item.url === "/training" || item.url.includes("?view=")) ? location === "/training" && (new URLSearchParams(search).get("view") === "guidelines") === item.url.includes("?view=") : location.startsWith(item.url);
                const title =
                  item.url === "/training" && role === "technical_director"
                    ? "Sedute del mister"
                    : (item.label ?? (item.titleKey ? t[item.titleKey] as string : ""));
                return (
                  <SidebarMenuItem key={item.url}>
                    <SidebarMenuButton asChild isActive={isActive} tooltip={title} className="font-medium">
                      <Link href={item.url} className="flex items-center gap-3">
                        <item.icon className={`w-5 h-5 ${isActive ? "text-primary" : "text-sidebar-foreground/70"}`} />
                        <span>{title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}

              {role === "technical_director" &&
                TECHNICAL_DIRECTOR_EXTRA.map(({ label, url, icon: Icon }) => {
                  const isActive = location.startsWith(url) || url === "/technical/championships" && /^\/(settore-giovanile|prima-squadra)\/campionati/.test(location);
                  return (
                    <SidebarMenuItem key={url}>
                      <SidebarMenuButton asChild isActive={isActive} tooltip={label} className="font-medium">
                        <Link href={url} className="flex items-center gap-3">
                          <Icon className={`w-5 h-5 ${isActive ? "text-primary" : "text-sidebar-foreground/70"}`} />
                          <span>{label}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}

              {role !== "technical_director" &&
                SEZIONI.map(({ key, label, icon: Icon }) => (
                  <CollapsibleSection key={key} sectionKey={key} label={label} Icon={Icon} />
                ))}

              {bottomMainItems.map((item) => {
                const isActive = item.url === "/dashboard" && role === "technical_director" ? location === "/technical/dashboard" : role === "technical_director" && item.url.startsWith("/training") && (item.url === "/training" || item.url.includes("?view=")) ? location === "/training" && (new URLSearchParams(search).get("view") === "guidelines") === item.url.includes("?view=") : location.startsWith(item.url);
                const title = item.label ?? (item.titleKey ? t[item.titleKey] as string : "");
                return (
                  <SidebarMenuItem key={item.url}>
                    <SidebarMenuButton asChild isActive={isActive} tooltip={title} className="font-medium">
                      <Link href={item.url} className="flex items-center gap-3">
                        <item.icon className={`w-5 h-5 ${isActive ? "text-primary" : "text-sidebar-foreground/70"}`} />
                        <span>{title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </>}
              {["director", "technical_director", "sporting_director", "coach", "fitness_coach", "athletic_director", "team_manager"].includes(role ?? "") && <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={location.startsWith("/disposizione-campi")} tooltip="Disposizione campi" className="font-medium">
                  <Link href="/disposizione-campi" className="flex items-center gap-3"><Layers className="w-5 h-5" /><span>Disposizione campi</span></Link>
                </SidebarMenuButton>
              </SidebarMenuItem>}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <NavGroup items={secretaryNav} labelKey={t.secretaryArea} />
        <NavGroup items={fitnessNav}   labelKey={t.fitnessSection} />
        <NavGroup items={adminNav}     labelKey={t.adminSection} />
        <NavGroup items={parentNav}    labelKey={role === "team_manager" ? "Area Dirigenti" : "Area Genitori"} />
      </SidebarContent>

      <SidebarFooter className="p-4 border-t border-sidebar-border bg-sidebar-accent/30 space-y-3">
        <div className="flex items-center gap-3 px-2">
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold truncate text-sidebar-foreground">{club?.name}</p>
            <p className="text-xs text-sidebar-foreground/60 capitalize truncate">{role === "team_manager" ? "Dirigente" : role?.replace(/_/g, " ")} {t.account}</p>
          </div>
        </div>
        <div className="px-2">
          <LanguageToggle />
        </div>
      </SidebarFooter>
    </Sidebar>
  </>);
}

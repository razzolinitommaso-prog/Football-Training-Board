import { ExtraTimeCoachSettings } from "@/components/extra-time-coaches";
import { compareTeamCategories } from "@workspace/api-zod";
import {PasswordInput} from "@/components/ui/password-input";
import { withApi } from "@/lib/api-base";
import { MemberWorkspace } from "@/components/members/member-workspace";
import { memberApi, memberViewRoles, memberExpenseRoles, type MemberIndex } from "@/lib/member-services";
import { memberRoleLabels } from "@workspace/api-zod";
import { useState } from "react";
import { useListClubMembers, useInviteClubMember, useRemoveClubMember, useUpdateClubMemberRole, useListTeams } from "@workspace/api-client-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Plus, Trash2, Mail, Pencil, FileDown, Search, Eye } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { format } from "date-fns";
import { it as itLocale } from "date-fns/locale";
import { useLanguage } from "@/lib/i18n";
import { useAuth } from "@/hooks/use-auth";
import type { ClubMember } from "@workspace/api-client-react";
import { exportToExcel, mapMembersForExcel } from "@/lib/excel-export";

const CLUB_SECTIONS = ["scuola_calcio", "settore_giovanile", "prima_squadra", "extra_time"] as const;
type ClubSection = typeof CLUB_SECTIONS[number];
const WORKSPACE_SECTIONS = CLUB_SECTIONS.filter((section) => section !== "extra_time");

const SECTION_CONFIG: Record<ClubSection, { label: string; badge: string }> = {
  scuola_calcio: {
    label: "Scuola Calcio",
    badge: "bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300",
  },
  settore_giovanile: {
    label: "Settore Giovanile",
    badge: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300",
  },
  prima_squadra: {
    label: "Prima Squadra",
    badge: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300",
  },
  extra_time: {
    label: "Extra Time",
    badge: "bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300",
  },
};

const inviteSchema = z.object({
  firstName: z.string().min(2, "Inserisci un nome di almeno 2 caratteri"),
  lastName: z.string().min(2, "Inserisci un cognome di almeno 2 caratteri"),
  email: z.string().email("Inserisci un indirizzo email valido"),
  activationChannel: z.enum(["email", "sms", "direct"]),
  password: z.string().optional(),
  confirmPassword: z.string().optional(),
  role: z.enum(["coach", "secretary", "sporting_director", "technical_director", "athletic_director", "fitness_coach", "director", "admin", "team_manager","warehouse_keeper","maintenance","groundskeeper","driver","physiotherapist","doctor","communications","event_manager","administrative_manager","other"]),
  clubSection: z.array(z.enum(CLUB_SECTIONS)).min(1, "Seleziona almeno una sezione").default(["scuola_calcio"]),
  staffRole: z.string().optional(),
  registered: z.boolean().optional(),
  registrationNumber: z.string().optional(),
  phone: z.string().optional(),
  licenseType: z.string().optional(),
  specialization: z.string().optional(),
  degreeScienzeMoto: z.boolean().optional(),
  degreeScienzeMotoType: z.string().optional(),
  teamIds: z.array(z.number()).optional(),
}).refine(data => data.activationChannel !== "sms" || /^(?:\+|00)[1-9]\d{7,14}$/.test(data.phone?.replace(/[\s().-]/g, "") ?? ""), {
  message: "Per l’SMS inserisci il numero con prefisso internazionale (es. +39).",
  path: ["phone"],
}).refine(data => data.activationChannel !== "direct" ||
  (typeof data.password === "string" && data.password.length >= 8 && new TextEncoder().encode(data.password).length <= 72), {
  message: "La password deve avere almeno 8 caratteri e al massimo 72 byte.",
  path: ["password"],
}).refine(data => data.activationChannel !== "direct" || data.password === data.confirmPassword, {
  message: "Le password non coincidono.",
  path: ["confirmPassword"],
});

const editSchema = z.object({
  firstName: z.string().min(2, "Minimo 2 caratteri"),
  lastName: z.string().min(2, "Minimo 2 caratteri"),
  email: z.string().email("Email non valida"),
  newPassword: z.string().optional().refine(value => !value || value.length >= 6, "La password deve contenere almeno 6 caratteri"),
  confirmNewPassword: z.string().optional(),
  role: z.enum(["coach", "secretary", "sporting_director", "technical_director", "athletic_director", "fitness_coach", "director", "admin", "team_manager","warehouse_keeper","maintenance","groundskeeper","driver","physiotherapist","doctor","communications","event_manager","administrative_manager","other"]),
  clubSection: z.array(z.enum(CLUB_SECTIONS)).min(1, "Seleziona almeno una sezione").default(["scuola_calcio"]),
  staffRole: z.string().optional(),
  registered: z.boolean().optional(),
  registrationNumber: z.string().optional(),
  phone: z.string().optional(),
  licenseType: z.string().optional(),
  specialization: z.string().optional(),
  degreeScienzeMoto: z.boolean().optional(),
  degreeScienzeMotoType: z.string().optional(),
  teamIds: z.array(z.number()).optional(),
}).refine(data => (data.newPassword ?? "") === (data.confirmNewPassword ?? ""), {
  message: "Le password non coincidono",
  path: ["confirmNewPassword"],
});

const MEMBER_ROLE_ORDER: Record<string, number> = {
  admin: 0,
  presidente: 0,
  director: 1,
  sporting_director: 2,
  technical_director: 3,
  secretary: 4,
  athletic_director: 4,
  coach: 5,
  fitness_coach: 5,
  team_manager: 6,
};

const STAFF_MANAGED_ROLES = ["warehouse_keeper","maintenance","groundskeeper","driver","physiotherapist","doctor","communications","event_manager","administrative_manager","other","coach", "fitness_coach", "athletic_director", "team_manager"] as const;

type StaffRoleBySection = Partial<Record<ClubSection, string>>;

function parseStaffRoleBySection(raw: string | null | undefined, sections: ClubSection[]): StaffRoleBySection {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as { bySection?: StaffRoleBySection };
    if (parsed && typeof parsed === "object" && parsed.bySection && typeof parsed.bySection === "object") {
      return parsed.bySection;
    }
  } catch {
    // Legacy value: one staff role applied to every section.
  }
  return Object.fromEntries(sections.map((section) => [section, raw])) as StaffRoleBySection;
}

function serializeStaffRoleBySection(map: StaffRoleBySection) {
  const cleaned = Object.fromEntries(
    Object.entries(map).filter(([, value]) => typeof value === "string" && value.trim().length > 0),
  ) as StaffRoleBySection;
  return Object.keys(cleaned).length > 0 ? JSON.stringify({ bySection: cleaned }) : undefined;
}

export default function MembersList() {
  const { t, language } = useLanguage();
  const { role, club, user } = useAuth();
  const [workspaceMember,setWorkspaceMember] = useState<number|null>(null);
  const [workspacePane,setWorkspacePane] = useState<"profile"|"contracts">("profile");
  const memberServices=useQuery({queryKey:["member-services",club?.id,user?.id,role,"index"],queryFn:()=>memberApi<MemberIndex>(""),enabled:memberViewRoles.includes(role??"")});
  const { data: members = [], isLoading } = useListClubMembers();
  const { data: teams = [] } = useListTeams();
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<ClubMember | null>(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [licenseFilter, setLicenseFilter] = useState("all");
  const [staffRoleFilter, setStaffRoleFilter] = useState("all");
  const [degreeFilter, setDegreeFilter] = useState("all");
  const [registeredFilter, setRegisteredFilter] = useState("all");
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const canExport = role === "admin" || role === "secretary" || role === "sporting_director" || role === "director";
  const currentRoleRank = MEMBER_ROLE_ORDER[role ?? ""] ?? 99;
  const canInviteMembers = ["admin", "presidente", "director", "sporting_director", "technical_director", "secretary"].includes(role ?? "");
  const canManageAnyMembers = ["admin", "presidente", "director", "sporting_director", "technical_director", "secretary"].includes(role ?? "");
  const roleOptions = [
    { value: "director", label: t.director },
    { value: "admin", label: t.admin },
    { value: "sporting_director", label: "Direttore Sportivo" },
    { value: "technical_director", label: t.technicalDirector },
    { value: "secretary", label: t.secretary },
    { value: "athletic_director", label: t.athleticDirector },
    { value: "fitness_coach", label: t.fitnessCoach },
    { value: "coach", label: t.coach },
    { value: "team_manager", label: "Dirigente accompagnatore" },
    ...["warehouse_keeper","maintenance","groundskeeper","driver","physiotherapist","doctor","communications","event_manager","administrative_manager","other"].map(value=>({value,label:memberRoleLabels[value as keyof typeof memberRoleLabels]})),
  ].filter((option) => {
    if (role === "admin" || role === "presidente") return true;
    if (role === "director") return option.value !== "admin" && option.value !== "presidente" && (MEMBER_ROLE_ORDER[option.value] ?? 99) > currentRoleRank;
    if (role === "technical_director" || role === "secretary" || role === "sporting_director") return (STAFF_MANAGED_ROLES as readonly string[]).includes(option.value);
    return false;
  });

  const canManageMember = (member: ClubMember | null | undefined) => {
    if (!member) return false;
    if (!["admin", "presidente", "director", "sporting_director", "technical_director", "secretary"].includes(role ?? "")) return false;
    const memberRank = MEMBER_ROLE_ORDER[member.role] ?? 99;
    if (role === "admin" || role === "presidente") return true;
    if (role === "director") return memberRank > currentRoleRank;
    if (role === "technical_director" || role === "secretary" || role === "sporting_director") return (STAFF_MANAGED_ROLES as readonly string[]).includes(member.role);
    return false;
  };

  const handleExportMembers = () => {
    if (!members?.length) return;
    exportToExcel(mapMembersForExcel(members as any[]), "Staff_FTB", "Staff");
  };

  const inviteMutation = useInviteClubMember({
    mutation: {
      onSuccess: (member) => {
        queryClient.invalidateQueries({ queryKey: ["/api/clubs/me/members"] });
        setIsInviteOpen(false);
        const sent = (member as typeof member & { activationStatus?: string }).activationStatus === "sent";
        if (inviteForm.getValues("activationChannel") === "direct") {
          toast({ title: "Membro creato", description: "Può accedere subito con email e password iniziale." });
        } else {
          toast({ title: sent ? "Invito inviato" : "Membro salvato · invio da riprovare",
            description: sent ? undefined : "Controlla il recapito e usa Reinvia invito dalla scheda del membro." });
        }
        inviteForm.reset();
      },
      onError: (err) => {
        toast({ title: "Error", description: (err as any).data?.error || "Could not invite member", variant: "destructive" });
      }
    }
  });

  const [resendingMember, setResendingMember] = useState<number | null>(null);
  async function resendMemberActivation(id: number, channel?: "email") {
    setResendingMember(id);
    try {
      const response = await fetch(withApi(`/api/clubs/me/members/${id}/resend-activation`), { method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ channel }) });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.activationStatus !== "sent") throw new Error(result?.error ?? "Invio non riuscito. Controlla recapito e configurazione.");
      toast({ title: "Invito inviato" });
    } catch (error) { toast({ title: error instanceof Error ? error.message : "Invio non riuscito", variant: "destructive" }); }
    finally {
      setResendingMember(null);
      void queryClient.invalidateQueries({ queryKey: ["/api/clubs/me/members"] });
    }
  }

  const updateMutation = useUpdateClubMemberRole({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ["/api/clubs/me/members"] });
        setEditingMember(null);
        toast({ title: t.saveChanges });
      },
      onError: (err) => {
        toast({ title: "Error", description: (err as any).data?.error || "Could not update member", variant: "destructive" });
      }
    }
  });

  const removeMutation = useRemoveClubMember({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ["/api/clubs/me/members"] });
        toast({ title: t.removeMember });
      }
    }
  });

  const [sectionFilter, setSectionFilter] = useState("all");

  const inviteForm = useForm<z.infer<typeof inviteSchema>>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { activationChannel: "email", role: "coach", clubSection: ["scuola_calcio"], staffRole: "", registered: false, teamIds: [] }
  });

  const editForm = useForm<z.infer<typeof editSchema>>({
    resolver: zodResolver(editSchema),
  });

  const watchedInviteRole = inviteForm.watch("role");
  const watchedEditRole = editForm.watch("role");
  const watchedInviteSections = inviteForm.watch("clubSection") ?? [];
  const watchedEditSections = editForm.watch("clubSection") ?? [];
  const watchedInviteStaffRole = inviteForm.watch("staffRole");
  const watchedEditStaffRoleValue = editForm.watch("staffRole");
  const watchedEditDegreeScienzeMoto = editForm.watch("degreeScienzeMoto");
  const watchedInviteDegreeScienzeMoto = inviteForm.watch("degreeScienzeMoto");

  function openEdit(member: ClubMember) {
    if (!canManageMember(member)) return;
    setEditingMember(member);
    editForm.reset({
      firstName: member.firstName,
      lastName: member.lastName,
      email: member.email,
      newPassword: "",
      confirmNewPassword: "",
      role: member.role as any,
      clubSection: (Array.isArray(member.clubSection) ? member.clubSection : [member.clubSection ?? "scuola_calcio"]) as ClubSection[],
      staffRole: member.staffRole ?? undefined,
      registered: member.registered ?? false,
      registrationNumber: member.registrationNumber ?? undefined,
      phone: member.phone ?? undefined,
      licenseType: member.licenseType ?? undefined,
      specialization: member.specialization ?? undefined,
      degreeScienzeMoto: member.degreeScienzeMoto ?? false,
      degreeScienzeMotoType: member.degreeScienzeMotoType ?? undefined,
      teamIds: member.teamAssignments?.map(a => a.teamId) ?? [],
    });
  }

  const roleLabel = (role: string) => {
    const map: Record<string, string> = {
      ...memberRoleLabels, team_manager: "Dirigente accompagnatore", presidente: "Presidente", admin: t.admin, coach: t.coach, secretary: t.secretary, sporting_director: "Direttore Sportivo",
      technical_director: t.technicalDirector, athletic_director: t.athleticDirector,
      fitness_coach: t.fitnessCoach, director: t.director,
    };
    return map[role] ?? role.replace(/_/g, " ");
  };

  const roleBadgeClass = (role: string) => {
    const map: Record<string, string> = {
      admin: "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400",
      coach: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
      secretary: "bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-400",
      sporting_director: "bg-cyan-100 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-400",
      technical_director: "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400",
      athletic_director: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
      fitness_coach: "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400",
      director: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400",
    };
    return map[role] ?? "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-400";
  };

  const staffRoleOptions = (role: string) => {
    if (role === "coach" || role === "technical_director") {
      return [
        { value: "primo_allenatore", label: t.firstCoach },
        { value: "secondo_allenatore", label: t.secondCoach },
        { value: "collaboratore", label: t.collaborator },
        { value: "stagista", label: t.intern },
      ];
    }
    if (role === "fitness_coach" || role === "athletic_director") {
      return [
        { value: "preparatore_principale", label: t.mainFitnessCoach },
        { value: "assistente_preparatore", label: t.assistantFitnessCoach },
        { value: "preparatore_supporto", label: "Preparatore di supporto" },
        { value: "collaboratore", label: t.collaborator },
        { value: "stagista", label: t.intern },
      ];
    }
    return [];
  };

  const locale = language === "it" ? itLocale : undefined;
  const showCoachInviteFields = watchedInviteRole === "coach";
  const showFitnessInviteFields = watchedInviteRole === "fitness_coach" || watchedInviteRole === "athletic_director";
  const showInviteTeams = watchedInviteRole === "team_manager" || watchedInviteRole === "coach" || watchedInviteRole === "fitness_coach" || watchedInviteRole === "athletic_director" || watchedInviteRole === "technical_director";
  const showEditStaffRole = staffRoleOptions(watchedEditRole).length > 0;
  const showEditCoachFields = watchedEditRole === "coach";
  const showEditFitnessFields = watchedEditRole === "fitness_coach" || watchedEditRole === "athletic_director";
  const showEditTeams = watchedEditRole === "team_manager" || watchedEditRole === "coach" || watchedEditRole === "fitness_coach" || watchedEditRole === "athletic_director" || watchedEditRole === "technical_director";

  function toggleTeam(teamId: number) {
    const current = editForm.getValues("teamIds") ?? [];
    if (current.includes(teamId)) {
      editForm.setValue("teamIds", current.filter(id => id !== teamId));
    } else {
      editForm.setValue("teamIds", [...current, teamId]);
    }
  }

  function toggleInviteTeam(teamId: number) {
    const current = inviteForm.getValues("teamIds") ?? [];
    if (current.includes(teamId)) {
      inviteForm.setValue("teamIds", current.filter(id => id !== teamId), { shouldDirty: true, shouldValidate: true });
    } else {
      inviteForm.setValue("teamIds", [...current, teamId], { shouldDirty: true, shouldValidate: true });
    }
  }

  function setExtraTimeSection(formApi: typeof inviteForm | typeof editForm, enabled: boolean) {
    const sectionForm = formApi as any;
    const current = (sectionForm.getValues("clubSection") ?? []) as ClubSection[];
    const next = enabled
      ? Array.from(new Set([...current, "extra_time" as ClubSection]))
      : current.filter((section: ClubSection) => section !== "extra_time");
    sectionForm.setValue("clubSection", next.length > 0 ? next : ["scuola_calcio"], { shouldDirty: true, shouldValidate: true });
  }

  function setSectionStaffRole(formApi: typeof inviteForm | typeof editForm, section: ClubSection, value: string) {
    const sectionForm = formApi as any;
    const sections = (sectionForm.getValues("clubSection") ?? []) as ClubSection[];
    const current = parseStaffRoleBySection(sectionForm.getValues("staffRole"), sections);
    const next = { ...current };
    if (value) next[section] = value;
    else delete next[section];
    sectionForm.setValue("staffRole", serializeStaffRoleBySection(next) ?? "", { shouldDirty: true, shouldValidate: true });
  }

  function staffRoleLabelsForMember(member: ClubMember, sections: ClubSection[]) {
    const bySection = parseStaffRoleBySection(member.staffRole, sections);
    const options = staffRoleOptions(member.role);
    return sections
      .map((section) => {
        const value = bySection[section];
        if (!value) return null;
        return {
          section,
          label: options.find((option) => option.value === value)?.label ?? value,
        };
      })
      .filter((item): item is { section: ClubSection; label: string } => Boolean(item));
  }

  function StaffRoleBySectionFields({
    formApi,
    roleValue,
    sections,
    staffRoleValue,
  }: {
    formApi: typeof inviteForm | typeof editForm;
    roleValue: string;
    sections: ClubSection[];
    staffRoleValue?: string;
  }) {
    const options = staffRoleOptions(roleValue);
    if (options.length === 0 || sections.length === 0) return null;
    const selected = parseStaffRoleBySection(staffRoleValue, sections);

    return (
      <div className="space-y-2">
        <Label>{t.staffRoleLabel} per sezione</Label>
        <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
          {sections.map((section) => (
            <div key={section} className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(180px,220px)] sm:items-center">
              <span className={`w-fit max-w-full truncate rounded px-2 py-0.5 text-[11px] font-semibold ${SECTION_CONFIG[section]?.badge ?? ""}`}>
                {SECTION_CONFIG[section]?.label ?? section}
              </span>
              <Select value={selected[section] ?? "_none"} onValueChange={(value) => setSectionStaffRole(formApi, section, value === "_none" ? "" : value)}>
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="Seleziona incarico" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="_none">Nessun incarico</SelectItem>
                  {options.map((option) => (
                    <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const allStaffRoleOptions = [
    { value: "primo_allenatore", label: t.firstCoach },
    { value: "secondo_allenatore", label: t.secondCoach },
    { value: "collaboratore", label: t.collaborator },
    { value: "stagista", label: t.intern },
    { value: "preparatore_principale", label: t.mainFitnessCoach },
    { value: "assistente_preparatore", label: t.assistantFitnessCoach },
    { value: "preparatore_supporto", label: "Preparatore di supporto" },
  ];

  const memberActiveFilterCount = [
    sectionFilter !== "all",
    roleFilter !== "all",
    licenseFilter !== "all",
    staffRoleFilter !== "all",
    degreeFilter !== "all",
    registeredFilter !== "all",
  ].filter(Boolean).length;

  const ROLE_ORDER: Record<string, number> = {
    presidente: 0,
    admin: 1,
    director: 2,
    sporting_director: 3,
    technical_director: 4,
    secretary: 5,
    athletic_director: 6,
    fitness_coach: 7,
    coach: 8,
  };

  const LICENSE_ORDER: Record<string, number> = {
    UEFA_Pro: 0,
    UEFA_A: 1,
    UEFA_B: 2,
    UEFA_C: 3,
    Grassroots: 4,
    "Licenza D": 5,
  };

  const filteredMembers = members?.filter(m => {
    const q = search.toLowerCase();
    if (q && !`${m.firstName} ${m.lastName} ${m.email}`.toLowerCase().includes(q)) return false;
    if (sectionFilter !== "all") {
      const memberSections: string[] = Array.isArray(m.clubSection)
        ? m.clubSection
        : [m.clubSection ?? "scuola_calcio"];
      if (!memberSections.includes(sectionFilter)) return false;
    }
    if (roleFilter !== "all" && m.role !== roleFilter && !memberServices.data?.members.find(p=>p.id===m.id)?.roles.includes(roleFilter)) return false;
    if (licenseFilter !== "all" && m.licenseType !== licenseFilter) return false;
    if (staffRoleFilter !== "all") {
      const sections = (Array.isArray(m.clubSection) && m.clubSection.length > 0
        ? m.clubSection
        : [m.clubSection ?? "scuola_calcio"]) as ClubSection[];
      const bySection = parseStaffRoleBySection(m.staffRole, sections);
      if (!Object.values(bySection).includes(staffRoleFilter)) return false;
    }
    if (degreeFilter === "yes" && !m.degreeScienzeMoto) return false;
    if (degreeFilter === "no" && m.degreeScienzeMoto) return false;
    if (registeredFilter === "yes" && !m.registered) return false;
    if (registeredFilter === "no" && m.registered) return false;
    return true;
  })?.sort((a, b) => {
    const roleA = ROLE_ORDER[a.role] ?? 99;
    const roleB = ROLE_ORDER[b.role] ?? 99;
    if (roleA !== roleB) return roleA - roleB;
    const licA = LICENSE_ORDER[a.licenseType ?? ""] ?? 99;
    const licB = LICENSE_ORDER[b.licenseType ?? ""] ?? 99;
    if (licA !== licB) return licA - licB;
    return `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, "it");
  });

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-display font-bold tracking-tight">{t.staffAndMembers}</h1>
          <p className="text-muted-foreground mt-1">{t.membersDesc}</p>
          {memberViewRoles.includes(role??"")&&<p className="mt-2 max-w-2xl text-sm text-muted-foreground">Apri la scheda del membro per certificato, incarichi e KIT.{memberExpenseRoles.includes(role??"")&&" Usa Contratti e compensi per impostare importi, mesi, annate e termini di pagamento."}</p>}
        </div>

        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
          {canExport && (
            <Button variant="outline" onClick={handleExportMembers} disabled={!members?.length} className="w-full gap-2 sm:w-auto">
              <FileDown className="w-4 h-4" />
              Esporta Excel
            </Button>
          )}
          {canInviteMembers && (
          <Dialog open={isInviteOpen} onOpenChange={setIsInviteOpen}>
          <DialogTrigger asChild>
            <Button className="w-full shadow-lg shadow-primary/20 transition-all hover:-translate-y-0.5 hover:shadow-xl sm:w-auto">
              <Plus className="w-5 h-5 mr-2" />
              {t.inviteMember}
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[calc(100svh-2rem)] w-[calc(100vw-1rem)] overflow-y-auto p-4 sm:max-w-[500px] sm:p-6">
            <DialogHeader>
              <DialogTitle>{t.inviteStaffMember}</DialogTitle>
            </DialogHeader>
            <form onSubmit={inviteForm.handleSubmit((data) => {
              if (!roleOptions.some((option) => option.value === data.role)) {
                toast({ title: "Ruolo non consentito", variant: "destructive" });
                return;
              }
              const sections = (data.clubSection ?? []) as ClubSection[];
              const staffRole = serializeStaffRoleBySection(parseStaffRoleBySection(data.staffRole, sections));
              const { confirmPassword: _confirmation, password, ...member } = data;
              inviteMutation.mutate({ data: { ...member, password: member.activationChannel === "direct" ? password ?? "" : "", staffRole } });
            }, (errors) => {
              toast({ title: "Controlla i dati del nuovo membro", description: Object.values(errors).find(error => error?.message)?.message ?? "Completa i campi obbligatori indicati nel modulo.", variant: "destructive" });
            })} className="space-y-4 pt-2 sm:pt-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>{t.firstName}</Label>
                  <Input aria-invalid={!!inviteForm.formState.errors.firstName} aria-describedby="invite-first-name-error" {...inviteForm.register("firstName")} />
                  {inviteForm.formState.errors.firstName && <p id="invite-first-name-error" role="alert" className="text-xs text-destructive">{inviteForm.formState.errors.firstName.message}</p>}
                </div>
                <div className="space-y-2">
                  <Label>{t.lastName}</Label>
                  <Input aria-invalid={!!inviteForm.formState.errors.lastName} aria-describedby="invite-last-name-error" {...inviteForm.register("lastName")} />
                  {inviteForm.formState.errors.lastName && <p id="invite-last-name-error" role="alert" className="text-xs text-destructive">{inviteForm.formState.errors.lastName.message}</p>}
                </div>
              </div>
              <div className="space-y-2">
                <Label>{t.email}</Label>
                <Input type="email" aria-invalid={!!inviteForm.formState.errors.email} aria-describedby="invite-email-error" {...inviteForm.register("email")} />
                {inviteForm.formState.errors.email && <p id="invite-email-error" role="alert" className="text-xs text-destructive">{inviteForm.formState.errors.email.message}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="invite-channel">Modalità di accesso</Label>
                <select id="invite-channel" className="h-9 w-full rounded-md border bg-background px-3 text-sm" {...inviteForm.register("activationChannel")}>
                  <option value="email">Email</option><option value="sms">SMS</option><option value="direct">Accesso diretto con password iniziale</option>
                </select>
                {inviteForm.watch("activationChannel") === "direct" ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="space-y-1 text-sm">Password iniziale
                      <PasswordInput  autoComplete="new-password" {...inviteForm.register("password")} />
                    </label>
                    <label className="space-y-1 text-sm">Conferma password
                      <PasswordInput  autoComplete="new-password" {...inviteForm.register("confirmPassword")} />
                    </label>
                    <p className="text-xs text-muted-foreground sm:col-span-2">Il membro accede subito con email e password iniziale. Usa un’email nuova.</p>
                  </div>
                ) : <p className="text-xs text-muted-foreground">Il membro riceve un link personale valido 48 ore e sceglie la password al primo accesso.</p>}
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>{t.role}</Label>
                  <Controller control={inviteForm.control} name="role" render={({ field }) => (
                    <Select onValueChange={field.onChange} value={field.value}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {roleOptions.map((option) => (
                          <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )} />
                </div>
                <div className="space-y-2 sm:col-span-2">
                  <Label>Sezioni di appartenenza</Label>
                  <Controller control={inviteForm.control} name="clubSection" render={({ field }) => (
                    <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
                      {WORKSPACE_SECTIONS.map(sec => (
                        <label key={sec} className="flex min-w-0 items-center gap-2 rounded-lg border bg-background px-3 py-2 cursor-pointer select-none">
                          <Checkbox
                            checked={field.value?.includes(sec) ?? false}
                            onCheckedChange={(checked) => {
                              const current = field.value ?? [];
                              field.onChange(checked ? [...current, sec] : current.filter(s => s !== sec));
                            }}
                          />
                          <span className={`min-w-0 truncate px-2 py-0.5 rounded text-[11px] font-semibold ${SECTION_CONFIG[sec].badge}`}>
                            {SECTION_CONFIG[sec].label}
                          </span>
                        </label>
                      ))}
                    </div>
                  )} />
                  {inviteForm.formState.errors.clubSection && (
                    <p className="text-xs text-destructive">{inviteForm.formState.errors.clubSection.message as string}</p>
                  )}
                </div>
              </div>
              <StaffRoleBySectionFields
                formApi={inviteForm}
                roleValue={watchedInviteRole}
                sections={watchedInviteSections as ClubSection[]}
                staffRoleValue={watchedInviteStaffRole}
              />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>{t.registrationNumber}</Label>
                  <Input {...inviteForm.register("registrationNumber")} />
                </div>
                <div className="space-y-2">
                  <Label>{t.phone}</Label>
                  <Input type="tel" {...inviteForm.register("phone")} />
                  {inviteForm.formState.errors.phone && <p role="alert" className="text-xs text-destructive">{inviteForm.formState.errors.phone.message}</p>}
                </div>
              </div>
              {showCoachInviteFields && (
                <div className="space-y-2">
                  <Label>{t.licenseType}</Label>
                  <Select onValueChange={(v) => inviteForm.setValue("licenseType", v)}>
                    <SelectTrigger><SelectValue placeholder="Select license" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="UEFA_A">UEFA A</SelectItem>
                      <SelectItem value="UEFA_B">UEFA B</SelectItem>
                      <SelectItem value="UEFA_C">UEFA C</SelectItem>
                      <SelectItem value="UEFA_Pro">UEFA Pro</SelectItem>
                      <SelectItem value="Grassroots">Grassroots</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
              {showFitnessInviteFields && (
                <div className="space-y-2">
                  <Label>{t.specialization}</Label>
                  <Select onValueChange={(v) => inviteForm.setValue("specialization", v)}>
                    <SelectTrigger><SelectValue placeholder="Select specialization" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="strength">Strength</SelectItem>
                      <SelectItem value="endurance">Endurance</SelectItem>
                      <SelectItem value="recovery">Recovery</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
              {(showCoachInviteFields || showFitnessInviteFields) && (
                <div className="flex items-center gap-3">
                  <Controller control={inviteForm.control} name="registered" render={({ field }) => (
                    <Checkbox id="invReg" checked={field.value ?? false} onCheckedChange={field.onChange} />
                  )} />
                  <Label htmlFor="invReg" className="cursor-pointer">{t.registered}</Label>
                </div>
              )}
              {showInviteTeams && (
                <div className="space-y-2">
                  <Label>{t.assignedTeams}</Label>
                  <div className="max-h-56 space-y-2 overflow-y-auto rounded-lg border bg-muted/30 p-3 sm:max-h-44">
                    <Controller control={inviteForm.control} name="teamIds" render={({ field }) => (
                      <>
                        {[...(teams ?? [])].sort(compareTeamCategories).map(team => (
                          <div key={team.id} className="flex min-w-0 items-center gap-2">
                            <Checkbox
                              id={`invite-team-${team.id}`}
                              checked={(field.value ?? []).includes(team.id)}
                              onCheckedChange={() => toggleInviteTeam(team.id)}
                            />
                            <Label htmlFor={`invite-team-${team.id}`} className="min-w-0 cursor-pointer font-normal text-sm">
                              {team.name}
                              {team.ageGroup && <span className="text-muted-foreground ml-1">({team.ageGroup})</span>}
                            </Label>
                          </div>
                        ))}
                      </>
                    )} />
                    <Controller control={inviteForm.control} name="clubSection" render={({ field }) => (
                      <div className="flex items-center gap-2 border-t pt-2">
                        <Checkbox
                          id="invite-extra-time"
                          checked={field.value?.includes("extra_time") ?? false}
                          onCheckedChange={(checked) => setExtraTimeSection(inviteForm, checked === true)}
                        />
                        <Label htmlFor="invite-extra-time" className="cursor-pointer font-normal text-sm">
                          Extra Time
                        </Label>
                      </div>
                    )} />
                  </div>
                </div>
              )}
              {/* Laurea in Scienze Motorie */}
              <div className="space-y-2 pt-1 border-t border-border/50">
                <div className="flex items-center gap-3">
                  <Controller control={inviteForm.control} name="degreeScienzeMoto" render={({ field }) => (
                    <Checkbox id="invDegree" checked={field.value ?? false} onCheckedChange={(v) => {
                      field.onChange(v);
                      if (!v) inviteForm.setValue("degreeScienzeMotoType", undefined);
                    }} />
                  )} />
                  <Label htmlFor="invDegree" className="cursor-pointer text-sm">Laurea in Scienze Motorie</Label>
                </div>
                {watchedInviteDegreeScienzeMoto && (
                  <div className="pl-7 space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Tipologia corso</Label>
                    <Controller control={inviteForm.control} name="degreeScienzeMotoType" render={({ field }) => (
                      <div className="flex flex-wrap gap-2">
                        {["L-22", "LM-67", "LM-68", "LM-45"].map(tipo => (
                          <button
                            key={tipo}
                            type="button"
                            onClick={() => field.onChange(field.value === tipo ? undefined : tipo)}
                            className={`px-3 py-1 text-xs rounded-full border font-medium transition-colors ${field.value === tipo ? "bg-primary text-primary-foreground border-primary" : "bg-background text-muted-foreground border-border hover:border-primary hover:text-primary"}`}
                          >
                            {tipo}
                          </button>
                        ))}
                      </div>
                    )} />
                  </div>
                )}
              </div>
              <DialogFooter className="sticky bottom-0 -mx-4 -mb-4 border-t bg-background/95 px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:mb-0 sm:border-t-0 sm:bg-transparent sm:px-0 sm:py-0 sm:pt-4">
                <Button type="submit" disabled={inviteMutation.isPending} className="w-full">
                  <Mail className="w-4 h-4 mr-2" />
                  {inviteForm.watch("activationChannel") === "direct"
                    ? (inviteMutation.isPending ? "Creazione…" : "Crea membro")
                    : (inviteMutation.isPending ? t.sendingInvite : t.sendInvite)}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
          )}
        </div>
      </div>

      {!canManageAnyMembers && (
        <div className="flex items-start gap-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900 dark:border-sky-900/40 dark:bg-sky-950/30 dark:text-sky-200">
          <Eye className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Consultazione staff</p>
            <p className="mt-0.5 text-sky-800/80 dark:text-sky-200/80">
              Puoi vedere membri, ruoli, squadre assegnate e contatti disponibili. Le modifiche restano riservate ai profili autorizzati.
            </p>
          </div>
        </div>
      )}

      {/* Edit Member Dialog */}
      <Dialog open={!!editingMember} onOpenChange={(open) => { if (!open) setEditingMember(null); }}>
        <DialogContent className="sm:max-w-[560px] max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t.editMember}</DialogTitle>
          </DialogHeader>
          <form onSubmit={editForm.handleSubmit((data) => {
            if (!editingMember) return;
            if (!canManageMember(editingMember) || !roleOptions.some((option) => option.value === data.role)) {
              toast({ title: "Modifica non consentita", variant: "destructive" });
              return;
            }
            const { confirmNewPassword, ...memberData } = data;
            const payload: any = { ...memberData };
            if (!payload.newPassword) delete payload.newPassword;
            const sections = (data.clubSection ?? []) as ClubSection[];
            payload.staffRole = serializeStaffRoleBySection(parseStaffRoleBySection(data.staffRole, sections)) ?? undefined;
            updateMutation.mutate({ userId: editingMember.id, data: payload });
          })} className="space-y-4 pt-2">

            {/* Dati anagrafici */}
            <div className="p-3 rounded-lg bg-muted/40 border space-y-3">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Dati anagrafici</p>
              <div className="responsive-form-grid gap-3">
                <div className="space-y-1.5">
                  <Label>{t.firstName}</Label>
                  <Input {...editForm.register("firstName")} />
                  {editForm.formState.errors.firstName && <p className="text-xs text-destructive">{editForm.formState.errors.firstName.message}</p>}
                </div>
                <div className="space-y-1.5">
                  <Label>{t.lastName}</Label>
                  <Input {...editForm.register("lastName")} />
                  {editForm.formState.errors.lastName && <p className="text-xs text-destructive">{editForm.formState.errors.lastName.message}</p>}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>{t.email}</Label>
                <Input type="email" {...editForm.register("email")} />
                {editForm.formState.errors.email && <p className="text-xs text-destructive">{editForm.formState.errors.email.message}</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-new-password">Nuova password</Label>
                <PasswordInput id="edit-new-password"  autoComplete="new-password" placeholder="Facoltativa" aria-invalid={!!editForm.formState.errors.newPassword} aria-describedby="edit-password-hint edit-password-error" {...editForm.register("newPassword")} />
                <p id="edit-password-hint" className="text-xs text-muted-foreground">Almeno 6 caratteri. Lascia vuoti entrambi i campi per mantenere la password attuale.</p>
                {editForm.formState.errors.newPassword && <p id="edit-password-error" role="alert" className="text-xs text-destructive">{editForm.formState.errors.newPassword.message}</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-confirm-password">Conferma nuova password</Label>
                <PasswordInput id="edit-confirm-password"  autoComplete="new-password" aria-invalid={!!editForm.formState.errors.confirmNewPassword} aria-describedby="edit-confirm-password-error" {...editForm.register("confirmNewPassword")} />
                {editForm.formState.errors.confirmNewPassword && <p id="edit-confirm-password-error" role="alert" className="text-xs text-destructive">{editForm.formState.errors.confirmNewPassword.message}</p>}
              </div>
            </div>

            {/* Ruolo e qualifiche */}
            <div className="p-3 rounded-lg bg-muted/40 border space-y-3">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Ruolo e qualifiche</p>
              <div className="responsive-form-grid gap-3">
                <div className="space-y-2">
                  <Label>{t.role}</Label>
                  <Controller control={editForm.control} name="role" render={({ field }) => (
                    <Select onValueChange={field.onChange} value={field.value}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {roleOptions.map((option) => (
                          <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )} />
                </div>
                <div className="space-y-2 col-span-2">
                  <Label>Sezioni di appartenenza</Label>
                  <Controller control={editForm.control} name="clubSection" render={({ field }) => (
                    <div className="flex flex-wrap gap-3">
                      {WORKSPACE_SECTIONS.map(sec => (
                        <label key={sec} className="flex items-center gap-2 cursor-pointer select-none">
                          <Checkbox
                            checked={field.value?.includes(sec) ?? false}
                            onCheckedChange={(checked) => {
                              const current = field.value ?? [];
                              field.onChange(checked ? [...current, sec] : current.filter(s => s !== sec));
                            }}
                          />
                          <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${SECTION_CONFIG[sec].badge}`}>
                            {SECTION_CONFIG[sec].label}
                          </span>
                        </label>
                      ))}
                    </div>
                  )} />
                  {editForm.formState.errors.clubSection && (
                    <p className="text-xs text-destructive">{editForm.formState.errors.clubSection.message as string}</p>
                  )}
                </div>
              </div>
              {role === "secretary" && editingMember?.role === "coach" && watchedEditRole === "coach" && (
                <ExtraTimeCoachSettings key={editingMember.id} userId={editingMember.id} />
              )}
              {showEditStaffRole && (
                <StaffRoleBySectionFields
                  formApi={editForm}
                  roleValue={watchedEditRole}
                  sections={watchedEditSections as ClubSection[]}
                  staffRoleValue={watchedEditStaffRoleValue}
                />
              )}
              <div className="responsive-form-grid gap-3">
                <div className="space-y-2">
                  <Label>{t.registrationNumber}</Label>
                  <Input {...editForm.register("registrationNumber")} />
                </div>
                <div className="space-y-2">
                  <Label>{t.phone}</Label>
                  <Input type="tel" {...editForm.register("phone")} />
                </div>
              </div>
              {showEditCoachFields && (
                <div className="space-y-2">
                  <Label>{t.licenseType}</Label>
                  <Controller control={editForm.control} name="licenseType" render={({ field }) => (
                    <Select onValueChange={field.onChange} value={field.value ?? ""}>
                      <SelectTrigger><SelectValue placeholder="Licenza" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="UEFA_A">UEFA A</SelectItem>
                        <SelectItem value="UEFA_B">UEFA B</SelectItem>
                        <SelectItem value="UEFA_C">UEFA C</SelectItem>
                        <SelectItem value="UEFA_Pro">UEFA Pro</SelectItem>
                        <SelectItem value="Grassroots">Grassroots</SelectItem>
                      </SelectContent>
                    </Select>
                  )} />
                </div>
              )}
              {showEditFitnessFields && (
                <div className="space-y-2">
                  <Label>{t.specialization}</Label>
                  <Controller control={editForm.control} name="specialization" render={({ field }) => (
                    <Select onValueChange={field.onChange} value={field.value ?? ""}>
                      <SelectTrigger><SelectValue placeholder="Specializzazione" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="strength">Forza</SelectItem>
                        <SelectItem value="endurance">Resistenza</SelectItem>
                        <SelectItem value="recovery">Recupero</SelectItem>
                      </SelectContent>
                    </Select>
                  )} />
                </div>
              )}
              <div className="flex items-center gap-3">
                <Controller control={editForm.control} name="registered" render={({ field }) => (
                  <Checkbox id="editReg" checked={field.value ?? false} onCheckedChange={field.onChange} />
                )} />
                <Label htmlFor="editReg" className="cursor-pointer">{t.registered}</Label>
              </div>

              {/* Laurea in Scienze Motorie */}
              <div className="space-y-2 pt-1 border-t border-border/50">
                <div className="flex items-center gap-3">
                  <Controller control={editForm.control} name="degreeScienzeMoto" render={({ field }) => (
                    <Checkbox id="editDegree" checked={field.value ?? false} onCheckedChange={(v) => {
                      field.onChange(v);
                      if (!v) editForm.setValue("degreeScienzeMotoType", undefined);
                    }} />
                  )} />
                  <Label htmlFor="editDegree" className="cursor-pointer text-sm">Laurea in Scienze Motorie</Label>
                </div>
                {watchedEditDegreeScienzeMoto && (
                  <div className="pl-7 space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Tipologia corso</Label>
                    <Controller control={editForm.control} name="degreeScienzeMotoType" render={({ field }) => (
                      <div className="flex flex-wrap gap-2">
                        {["L-22", "LM-67", "LM-68", "LM-45"].map(tipo => (
                          <button
                            key={tipo}
                            type="button"
                            onClick={() => field.onChange(field.value === tipo ? undefined : tipo)}
                            className={`px-3 py-1 text-xs rounded-full border font-medium transition-colors ${field.value === tipo ? "bg-primary text-primary-foreground border-primary" : "bg-background text-muted-foreground border-border hover:border-primary hover:text-primary"}`}
                          >
                            {tipo}
                          </button>
                        ))}
                      </div>
                    )} />
                  </div>
                )}
              </div>
            </div>

            {showEditTeams && (
              <div className="space-y-2">
                <Label>{t.assignedTeams}</Label>
                <div className="border rounded-lg p-3 space-y-2 max-h-40 overflow-y-auto bg-muted/30">
                  <Controller control={editForm.control} name="teamIds" render={({ field }) => (
                    <>
                      {[...(teams ?? [])].sort(compareTeamCategories).map(team => (
                        <div key={team.id} className="flex items-center gap-2">
                          <Checkbox
                            id={`team-${team.id}`}
                            checked={(field.value ?? []).includes(team.id)}
                            onCheckedChange={() => toggleTeam(team.id)}
                          />
                          <Label htmlFor={`team-${team.id}`} className="cursor-pointer font-normal text-sm">
                            {team.name}
                            {team.ageGroup && <span className="text-muted-foreground ml-1">({team.ageGroup})</span>}
                          </Label>
                        </div>
                      ))}
                    </>
                  )} />
                  <Controller control={editForm.control} name="clubSection" render={({ field }) => (
                    <div className="flex items-center gap-2 border-t pt-2">
                      <Checkbox
                        id="edit-extra-time"
                        checked={field.value?.includes("extra_time") ?? false}
                        onCheckedChange={(checked) => setExtraTimeSection(editForm, checked === true)}
                      />
                      <Label htmlFor="edit-extra-time" className="cursor-pointer font-normal text-sm">
                        Extra Time
                      </Label>
                    </div>
                  )} />
                </div>
              </div>
            )}

            <DialogFooter className="pt-4">
              <Button variant="outline" type="button" onClick={() => setEditingMember(null)}>
                {t.cancel ?? "Cancel"}
              </Button>
              <Button type="submit" disabled={updateMutation.isPending}>
                {updateMutation.isPending ? t.saving : t.saveChanges}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Filter bar */}
      <div className="space-y-2">
        <div className="bg-card border rounded-xl shadow-sm p-2 flex items-center gap-2 focus-within:ring-2 focus-within:ring-primary/20 transition-all">
          <Search className="w-5 h-5 text-muted-foreground ml-2 shrink-0" />
          <Input
            placeholder="Cerca per nome, cognome o email..."
            className="border-0 focus-visible:ring-0 shadow-none"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button type="button" onClick={() => setSearch("")} className="text-muted-foreground hover:text-foreground px-2 text-sm">✕</button>
          )}
        </div>

        <div className="flex flex-col gap-2">
          {/* Sezione */}
          <div className="flex flex-col gap-1 bg-card border rounded-lg px-3 py-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">Sezione</span>
            </div>
            <div className="flex flex-wrap gap-1">
              {[
                { v: "all", l: "Tutte" },
                { v: "scuola_calcio", l: "Scuola Calcio" },
                { v: "settore_giovanile", l: "Settore Giovanile" },
                { v: "prima_squadra", l: "Prima Squadra" },
              ].map(o => (
                <button key={o.v} type="button" onClick={() => setSectionFilter(o.v)}
                  className={`px-2.5 py-0.5 text-[11px] rounded font-medium transition-colors ${sectionFilter === o.v ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground"}`}>
                  {o.l}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {/* Ruolo */}
            <div className="flex flex-col gap-1 bg-card border rounded-lg px-3 py-2">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">Ruolo</span>
              <div className="flex flex-wrap gap-1">
                {[
                  { v: "all", l: "Tutti" },
                  { v: "presidente", l: "Presidente" },
                  { v: "admin", l: t.admin },
                  { v: "director", l: t.director },
                  { v: "sporting_director", l: "Dir. Sportivo" },
                  { v: "technical_director", l: "Dir. Tecnico" },
                  { v: "secretary", l: t.secretary },
                  { v: "athletic_director", l: "Resp. Atletico" },
                  { v: "fitness_coach", l: t.fitnessCoach },
                  { v: "coach", l: t.coach },
                ].map(o => (
                  <button key={o.v} type="button" onClick={() => setRoleFilter(o.v)}
                    className={`px-2.5 py-0.5 text-[11px] rounded font-medium transition-colors ${roleFilter === o.v ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground"}`}>
                    {o.l}
                  </button>
                ))}
              </div>
            </div>

            {/* Licenza */}
            <div className="flex flex-col gap-1 bg-card border rounded-lg px-3 py-2">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">Licenza Allenatore</span>
              <div className="flex flex-wrap gap-1">
                {[
                  { v: "all", l: "Tutte" },
                  { v: "UEFA_A", l: "UEFA A" },
                  { v: "UEFA_B", l: "UEFA B" },
                  { v: "UEFA_C", l: "UEFA C" },
                  { v: "UEFA_Pro", l: "UEFA Pro" },
                  { v: "Grassroots", l: "Grassroots" },
                ].map(o => (
                  <button key={o.v} type="button" onClick={() => setLicenseFilter(o.v)}
                    className={`px-2.5 py-0.5 text-[11px] rounded font-medium transition-colors ${licenseFilter === o.v ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground"}`}>
                    {o.l}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {/* Incarico */}
            <div className="flex flex-col gap-1 bg-card border rounded-lg px-3 py-2">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">Incarico</span>
              <Select value={staffRoleFilter} onValueChange={setStaffRoleFilter}>
                <SelectTrigger aria-label="Filtra membri per incarico" className="h-7 text-[11px] focus:ring-0 mt-0.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tutti</SelectItem>
                  {allStaffRoleOptions.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>

            {/* Laurea Scienze Motorie */}
            <div className="flex flex-col gap-1 bg-card border rounded-lg px-3 py-2">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">🎓 Sc. Motorie</span>
              <div className="flex flex-wrap gap-1 mt-0.5">
                {[{ v: "all", l: "Tutti" }, { v: "yes", l: "Sì" }, { v: "no", l: "No" }].map(o => (
                  <button key={o.v} type="button" onClick={() => setDegreeFilter(o.v)}
                    className={`px-2.5 py-0.5 text-[11px] rounded font-medium transition-colors ${degreeFilter === o.v ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground"}`}>
                    {o.l}
                  </button>
                ))}
              </div>
            </div>

            {/* Tesserato */}
            <div className="flex flex-col gap-1 bg-card border rounded-lg px-3 py-2">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">Tesserato</span>
              <div className="flex flex-wrap gap-1 mt-0.5">
                {[{ v: "all", l: "Tutti" }, { v: "yes", l: "Sì" }, { v: "no", l: "No" }].map(o => (
                  <button key={o.v} type="button" onClick={() => setRegisteredFilter(o.v)}
                    className={`px-2.5 py-0.5 text-[11px] rounded font-medium transition-colors ${registeredFilter === o.v ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground"}`}>
                    {o.l}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Reset */}
          {memberActiveFilterCount > 0 && (
            <button type="button" onClick={() => { setSectionFilter("all"); setRoleFilter("all"); setLicenseFilter("all"); setStaffRoleFilter("all"); setDegreeFilter("all"); setRegisteredFilter("all"); }}
              className="self-start px-2 py-1 text-[11px] text-destructive font-medium hover:underline">
              Azzera filtri ({memberActiveFilterCount})
            </button>
          )}
        </div>

        {/* Result count */}
        {!isLoading && filteredMembers !== undefined && filteredMembers.length !== members?.length && (
          <p className="text-xs text-muted-foreground px-1">
            {filteredMembers.length} di {members?.length} membro/i
          </p>
        )}
      </div>

      {/* Members list */}
      {memberServices.isError&&memberViewRoles.includes(role??"")&&<p role="alert" className="rounded-lg border border-destructive/30 p-3 text-sm text-destructive">Impossibile caricare gli incarichi membri. <Button variant="outline" size="sm" onClick={()=>void memberServices.refetch()}>Riprova</Button></p>}
      <div className="responsive-card-grid gap-4">
        {isLoading ? (
          Array(4).fill(0).map((_, i) => (
            <div key={i} className="bg-card border border-border/50 rounded-xl p-5 flex items-center gap-4 shadow-sm">
              <div className="h-14 w-14 rounded-full bg-muted animate-pulse" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-32 bg-muted animate-pulse rounded" />
                <div className="h-3 w-48 bg-muted animate-pulse rounded" />
              </div>
            </div>
          ))
        ) : filteredMembers?.length === 0 ? (
          <div className="col-span-2 text-center py-16 text-muted-foreground">
            <p className="font-medium">Nessun membro trovato</p>
            <p className="text-sm mt-1">Prova a modificare i filtri di ricerca</p>
          </div>
        ) : filteredMembers?.map(member => {
          const canManageThisMember = canManageMember(member);
          const { activationStatus: activation, activationChannel } = member as typeof member & { activationStatus?: string; activationChannel?: string };
          const memberSecs: ClubSection[] = Array.isArray(member.clubSection) && member.clubSection.length > 0
            ? (member.clubSection as ClubSection[])
            : ["scuola_calcio" as ClubSection];
          const memberStaffRoles = staffRoleLabelsForMember(member, memberSecs);
          return (
          <div key={`${member.id}:${member.role}`} data-testid="member-card" className="member-card relative flex min-w-0 flex-col rounded-xl border border-border/50 bg-card shadow-md transition-shadow hover:shadow-lg">
            <div className="flex w-full min-w-0 flex-1 items-start gap-3 p-4">
            <Avatar className="h-11 w-11 border-2 border-primary/20 shrink-0">
              <AvatarFallback className="bg-primary/5 text-primary text-lg font-bold">
                {member.firstName[0]}{member.lastName[0]}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0">
              <h3 className="text-lg font-semibold text-foreground break-words">{member.firstName} {member.lastName}</h3>
              {memberServices.data?.members.find(p=>p.id===member.id)?.duties.filter(d=>d.active).map(d=><span key={d.id} className="mr-1 mt-1 inline-block rounded-full border px-2 py-0.5 text-xs">{memberRoleLabels[d.role as keyof typeof memberRoleLabels]??d.role} · {d.title}</span>)}
              <p className="text-sm text-muted-foreground break-all">{member.email}</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t.joined} {format(new Date(member.joinedAt), "MMM yyyy", { locale })}
              </p>
              <div className="flex flex-col gap-1.5 mt-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {memberSecs.map(s => (
                    <span key={s} className="inline-flex max-w-full items-center rounded border border-border/70 bg-muted/70 px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                      {SECTION_CONFIG[s]?.label ?? s}
                    </span>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex max-w-full items-center rounded border border-border/70 bg-muted/70 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                    {roleLabel(member.role)}
                  </span>
                  {memberStaffRoles.map(({ section, label }) => (
                    <span key={`${section}-${label}`} className="inline-flex max-w-full items-center rounded border border-border/70 bg-muted/70 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                      {SECTION_CONFIG[section]?.label ?? section}: {label}
                    </span>
                  ))}
                  {member.licenseType && (
                    <span className="inline-flex max-w-full items-center gap-1 rounded border border-border/70 bg-muted/70 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                      🪪 {{"UEFA_A":"UEFA A","UEFA_B":"UEFA B","UEFA_C":"UEFA C","UEFA_Pro":"UEFA Pro","Grassroots":"Grassroots"}[member.licenseType] ?? member.licenseType}
                    </span>
                  )}
                  {member.degreeScienzeMoto && (
                    <span className="inline-flex max-w-full items-center gap-1 rounded border border-border/70 bg-muted/70 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                      🎓 Sc. Motorie{member.degreeScienzeMotoType ? ` (${member.degreeScienzeMotoType})` : ""}
                    </span>
                  )}
                  {member.registered && (
                    <span className="inline-flex max-w-full items-center rounded border border-border/70 bg-muted/70 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                      {t.registered}
                    </span>
                  )}
                </div>
              </div>
              {(member.teamAssignments && member.teamAssignments.length > 0) && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {member.teamAssignments.map(a => (
                    <span key={a.id} className="max-w-full truncate rounded bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">
                      {a.teamName}
                    </span>
                  ))}
                </div>
              )}
              {activation && <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground">{activation === "active" ? "Accesso attivato" : activation === "failed" ? "Invio da riprovare" : "Invito da accettare"}</span>
                {activation !== "active" && canManageThisMember && <Button variant="outline" size="sm" disabled={resendingMember !== null}
                  onClick={() => void resendMemberActivation(member.id)}>Reinvia invito</Button>}
                {activation === "failed" && activationChannel === "sms" && canManageThisMember && <Button variant="ghost" size="sm"
                  disabled={resendingMember !== null} onClick={() => void resendMemberActivation(member.id, "email")}>Reinvia via email</Button>}
              </div>}
              {member.phone && (
                <p className="text-xs text-muted-foreground mt-1">{member.phone}</p>
              )}
            </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-border/50 p-3">
            {memberViewRoles.includes(role??"")&&<Button type="button" variant="outline" size="sm" className="h-auto min-h-9 whitespace-normal" onClick={()=>{setWorkspacePane("profile");setWorkspaceMember(member.id);}}>Scheda membro</Button>}
            {memberExpenseRoles.includes(role??"")&&<Button type="button" size="sm" className="h-auto min-h-9 whitespace-normal" onClick={()=>{setWorkspacePane("contracts");setWorkspaceMember(member.id);}}>Contratti e compensi</Button>}
            {canManageThisMember && (
            <div className="ml-auto flex shrink-0 gap-1">
              <Button
                variant="ghost"
                size="icon"
                title="Modifica anagrafica e accesso"
                aria-label={`Modifica anagrafica e accesso di ${member.firstName} ${member.lastName}`}
                className="text-muted-foreground hover:text-primary"
                onClick={() => openEdit(member)}
              >
                <Pencil className="w-4 h-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                title="Rimuovi membro"
                aria-label={`Rimuovi ${member.firstName} ${member.lastName}`}
                className="text-muted-foreground hover:text-destructive"
                onClick={() => { if (confirm(t.removeMember)) removeMutation.mutate({ userId: member.id }) }}
              >
                <Trash2 className="w-4 h-4" />
              </Button>
            </div>
            )}
            </div>
          </div>
          );
        })}
      </div>
      <MemberWorkspace memberId={workspaceMember} initialPane={workspacePane} open={workspaceMember!==null} onOpenChange={open=>{if(!open)setWorkspaceMember(null);}}/>
    </div>
  );
}

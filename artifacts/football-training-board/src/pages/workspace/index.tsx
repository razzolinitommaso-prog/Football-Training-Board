import { useEffect, useState } from "react";
import { useParams, Link, useLocation } from "wouter";
import { Shield, ArrowLeft, ChevronRight, Users, Loader2, Heart, School, GraduationCap, Star, Settings } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { withApi } from "@/lib/api-base";

interface ClubInfo {
  id: number;
  name: string;
  logoUrl?: string | null;
  city?: string | null;
}

const normalizeClubName = (name: string) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toLowerCase();

export default function WorkspacePage() {
  const params = useParams<{ clubSlug: string }>();
  const [, setLocation] = useLocation();
  const { t, language, setLanguage } = useLanguage();
  const clubSlug = params.clubSlug ?? "";
  const clubNameFromUrl = decodeURIComponent(clubSlug);

  const [club, setClub] = useState<ClubInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [directClubId, setDirectClubId] = useState<number | null>(null);

  useEffect(() => {
    if (clubSlug) {
      localStorage.setItem("ftb-workspace-slug", clubSlug);
    }
    if (!clubNameFromUrl) return;
    const controller = new AbortController();
    setLoading(true);
    setDirectClubId(null);
    fetch(withApi(`/api/clubs/public/search?name=${encodeURIComponent(clubNameFromUrl)}`), { credentials: "include", signal: controller.signal })
      .then((r) => r.json())
      .then((data: ClubInfo[]) => {
        if (Array.isArray(data) && data.length > 0) {
          const exact = data.filter(item => normalizeClubName(item.name) === normalizeClubName(clubNameFromUrl));
          const selected = exact.length === 1 ? exact[0] : data[0];
          if (exact.length === 1) setDirectClubId(selected.id);
          setClub(selected);
          localStorage.setItem("ftb-workspace-club-id", String(selected.id));
        } else setClub({ id: 0, name: clubNameFromUrl });
      })
      .catch(() => { if (!controller.signal.aborted) setClub({ id: 0, name: clubNameFromUrl }); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [clubNameFromUrl, clubSlug]);

  const SECTIONS = [
    {
      key:"genitori",label:language==="it"?"Genitori":"Parents",
      description:language==="it"?"Presenze, disponibilità, comunicazioni e percorso di tuo figlio":"Attendance, availability, messages and your child's progress",
      icon:Heart,iconBg:"bg-emerald-500/10",iconColor:"text-emerald-400",
      border:"border-emerald-500/20 hover:border-emerald-400/40",gradient:"from-emerald-600/20 to-emerald-600/5",glow:"hover:shadow-emerald-500/10",
      href:directClubId?`/accesso-genitori?clubId=${directClubId}`:"/accesso-genitori",
    },
    {
      key: "scuola-calcio",
      label: "Scuola Calcio",
      description: language === "it" ? "Allenatori, segreteria e staff tecnico" : "Coaches, secretary and technical staff",
      icon: School,
      iconBg: "bg-sky-500/10",
      iconColor: "text-sky-400",
      border: "border-sky-500/20 hover:border-sky-400/40",
      gradient: "from-sky-600/20 to-sky-600/5",
      glow: "hover:shadow-sky-500/10",
      href: `/workspace/${clubSlug}/scuola-calcio`,
    },
    {
      key: "settore-giovanile",
      label: "Settore Giovanile",
      description: language === "it" ? "Staff, squadre e giocatori del settore giovanile" : "Staff, teams and players of the youth sector",
      icon: GraduationCap,
      iconBg: "bg-indigo-500/10",
      iconColor: "text-indigo-400",
      border: "border-indigo-500/20 hover:border-indigo-400/40",
      gradient: "from-indigo-600/20 to-indigo-600/5",
      glow: "hover:shadow-indigo-500/10",
      href: `/workspace/${clubSlug}/settore-giovanile`,
    },
    {
      key: "prima-squadra",
      label: "Prima Squadra",
      description: language === "it" ? "Staff tecnico e rosa della prima squadra" : "Technical staff and roster of the first team",
      icon: Star,
      iconBg: "bg-yellow-500/10",
      iconColor: "text-yellow-400",
      border: "border-yellow-500/20 hover:border-yellow-400/40",
      gradient: "from-yellow-600/20 to-yellow-600/5",
      glow: "hover:shadow-yellow-500/10",
      href: `/workspace/${clubSlug}/prima-squadra`,
    },
    {
      key: "admin",
      label: language === "it" ? "Amministrazione" : "Administration",
      description: language === "it" ? "Accesso completo: impostazioni, fatturazione e gestione club" : "Full access: settings, billing and club management",
      icon: Settings,
      iconBg: "bg-emerald-500/10",
      iconColor: "text-emerald-400",
      border: "border-emerald-500/20 hover:border-emerald-400/40",
      gradient: "from-emerald-600/20 to-emerald-600/5",
      glow: "hover:shadow-emerald-500/10",
      href: "/admin/login",
    },
  ];

  return (
    <div className="mobile-safe-screen relative overflow-x-clip bg-[#080d18] text-white">
      <div className="absolute inset-0 bg-gradient-to-br from-slate-900/60 via-[#080d18] to-slate-900/40 pointer-events-none" />
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[700px] h-[350px] bg-emerald-500/5 rounded-full blur-3xl pointer-events-none" />

      <header className="mobile-safe-header relative z-10 flex items-center justify-between border-b border-white/5 px-4 pb-5 sm:px-8 sm:py-6">
        <button
          onClick={() => setLocation("/login-club")}
          className="flex items-center gap-2 text-gray-400 hover:text-white transition-colors text-sm"
        >
          <ArrowLeft className="w-4 h-4" />
          {t.changeClub}
        </button>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg border border-white/10 p-1 bg-white/5">
            <button
              onClick={() => setLanguage("en")}
              className={`px-2 py-0.5 rounded text-xs font-semibold transition-all ${language === "en" ? "bg-emerald-500 text-white" : "text-gray-400 hover:text-white"}`}
            >
              🇬🇧 EN
            </button>
            <button
              onClick={() => setLanguage("it")}
              className={`px-2 py-0.5 rounded text-xs font-semibold transition-all ${language === "it" ? "bg-emerald-500 text-white" : "text-gray-400 hover:text-white"}`}
            >
              🇮🇹 IT
            </button>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-emerald-500 flex items-center justify-center">
              <Shield className="w-4 h-4 text-white" />
            </div>
            <span className="font-extrabold text-sm">FTB</span>
          </div>
        </div>
      </header>

      <div className="mobile-safe-content relative z-10 mx-auto max-w-3xl px-6 pb-10 pt-10 sm:py-16">
        {/* Club header */}
        <div className="text-center mb-14">
          {loading ? (
            <Loader2 className="w-8 h-8 animate-spin text-emerald-500 mx-auto mb-6" />
          ) : (
            <div className="mb-6">
              {club?.logoUrl ? (
                <img
                  src={club.logoUrl}
                  alt={club.name}
                  className="w-20 h-20 rounded-2xl object-cover mx-auto mb-4 border-2 border-white/10 shadow-2xl"
                />
              ) : (
                <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-emerald-500/20 to-emerald-600/10 border border-emerald-500/20 flex items-center justify-center mx-auto mb-4 shadow-2xl">
                  <Users className="w-10 h-10 text-emerald-400" />
                </div>
              )}
            </div>
          )}
          <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight mb-3">
            {loading ? <span className="text-gray-400">...</span> : (club?.name ?? clubNameFromUrl)}
          </h1>
          {club?.city && <p className="text-gray-500 text-base mb-2">{club.city}</p>}
          <p className="text-gray-400 text-lg mt-2">
            {language === "it" ? "Scegli come accedere" : "Choose how to sign in"}
          </p>
        </div>

        <div className="mb-6 grid gap-3 sm:grid-cols-2">
          {[
            { path: "/dirigenti/login", icon: Users, title: language === "it" ? "Accedi come dirigente" : "Team manager sign-in" },
          ].map(({ path, icon: Icon, title }) => (
            <Link key={path} href={directClubId ? `${path}?clubId=${directClubId}` : path}
              className="flex items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 font-medium hover:bg-emerald-500/20">
              <Icon className="h-5 w-5 text-emerald-400" />{title}<ChevronRight className="ml-auto h-4 w-4" />
            </Link>
          ))}
        </div>
        {/* Existing sector-specific entry points */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {SECTIONS.map((section) => (
            <Link key={section.key} href={section.href}>
              <div
                className={`group relative rounded-2xl border ${section.border} bg-gradient-to-br ${section.gradient} p-6 cursor-pointer transition-all duration-200 hover:scale-[1.02] hover:shadow-xl ${section.glow}`}
              >
                <div className="flex items-start gap-4">
                  <div className={`w-12 h-12 rounded-xl ${section.iconBg} flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform`}>
                    <section.icon className={`w-6 h-6 ${section.iconColor}`} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-bold text-lg mb-1 text-white">{section.label}</h3>
                    <p className="text-gray-400 text-sm leading-relaxed">{section.description}</p>
                  </div>
                  <ChevronRight className={`w-5 h-5 ${section.iconColor} mt-1 group-hover:translate-x-1 transition-transform shrink-0`} />
                </div>
              </div>
            </Link>
          ))}
        </div>

        <div className="mt-8 text-center">
          <p className="text-sm text-gray-500">{t.signInPickSectionHint}</p>
        </div>
      </div>
    </div>
  );
}

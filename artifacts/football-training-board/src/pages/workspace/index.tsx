import { useEffect, useState } from "react";
import { useParams, Link, useLocation } from "wouter";
import { Shield, ArrowLeft, ChevronRight, Users, Loader2, School, GraduationCap, Star, Settings } from "lucide-react";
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

  useEffect(() => {
    if (clubSlug) {
      localStorage.setItem("ftb-workspace-slug", clubSlug);
    }
    if (!clubNameFromUrl) return;
    const controller = new AbortController();
    setLoading(true);
    fetch(withApi(`/api/clubs/public/search?name=${encodeURIComponent(clubNameFromUrl)}`), { credentials: "include", signal: controller.signal })
      .then((r) => r.json())
      .then((data: ClubInfo[]) => {
        if (Array.isArray(data) && data.length > 0) {
          const exact = data.filter(item => normalizeClubName(item.name) === normalizeClubName(clubNameFromUrl));
          const selected = exact.length === 1 ? exact[0] : data[0];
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
      key: "scuola-calcio",
      label: "Scuola Calcio",
      description: language === "it" ? "Allenatori, segreteria e staff tecnico" : "Coaches, secretary and technical staff",
      icon: School,
      iconBg: "bg-sky-500/10",
      iconColor: "text-sky-400",
      border: "border-sky-400/35 hover:border-sky-300/75",
      gradient: "from-sky-500/20 to-sky-500/5",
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
      border: "border-indigo-400/35 hover:border-indigo-300/75",
      gradient: "from-indigo-500/20 to-indigo-500/5",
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
      border: "border-yellow-400/35 hover:border-yellow-300/75",
      gradient: "from-yellow-500/20 to-yellow-500/5",
      glow: "hover:shadow-yellow-500/10",
      href: `/workspace/${clubSlug}/prima-squadra`,
    },
    {
      key: "presidente",
      label: language === "it" ? "Area Presidente" : "President Area",
      description: language === "it" ? "Supervisione e gestione della società" : "Club oversight and management",
      icon: Shield,
      iconBg: "bg-emerald-500/10",
      iconColor: "text-emerald-400",
      border: "border-emerald-400/35 hover:border-emerald-300/75",
      gradient: "from-emerald-500/20 to-emerald-500/5",
      glow: "hover:shadow-emerald-500/10",
      href: "/presidente/login",
    },
    {
      key: "admin",
      label: language === "it" ? "Amministrazione e contabilità" : "Administration and accounting",
      description: language === "it" ? "Gestione amministrativa, contabilità e supporto alla presidenza" : "Administration, accounting and support for the president",
      icon: Settings,
      iconBg: "bg-emerald-500/10",
      iconColor: "text-emerald-400",
      border: "border-emerald-400/35 hover:border-emerald-300/75",
      gradient: "from-emerald-500/20 to-emerald-500/5",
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
          className="flex items-center gap-2 text-slate-300 hover:text-white transition-colors text-sm"
        >
          <ArrowLeft className="w-4 h-4" />
          {t.changeClub}
        </button>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg border border-white/10 p-1 bg-white/5">
            <button
              onClick={() => setLanguage("en")}
              className={`px-2 py-0.5 rounded text-xs font-semibold transition-all ${language === "en" ? "bg-emerald-700 text-white" : "text-slate-300 hover:text-white"}`}
            >
              🇬🇧 EN
            </button>
            <button
              onClick={() => setLanguage("it")}
              className={`px-2 py-0.5 rounded text-xs font-semibold transition-all ${language === "it" ? "bg-emerald-700 text-white" : "text-slate-300 hover:text-white"}`}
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
                  className="mx-auto mb-4 h-24 w-24 rounded-2xl border border-white/20 bg-white object-contain p-2 shadow-lg sm:h-28 sm:w-28"
                />
              ) : (
                <div className="h-24 w-24 sm:h-28 sm:w-28 rounded-2xl bg-gradient-to-br from-emerald-500/20 to-emerald-600/10 border border-emerald-500/20 flex items-center justify-center mx-auto mb-4 shadow-2xl">
                  <Users className="w-10 h-10 text-emerald-400" />
                </div>
              )}
            </div>
          )}
          <h1 className="mb-3 break-words text-3xl font-extrabold tracking-tight !text-white sm:text-4xl md:text-5xl">
            {loading ? <span className="text-slate-300">...</span> : (club?.name ?? clubNameFromUrl)}
          </h1>
          {club?.city && <p className="text-slate-400 text-base mb-2">{club.city}</p>}
          <p className="text-slate-300 text-lg mt-2">
            {language === "it" ? "Scegli come accedere" : "Choose how to sign in"}
          </p>
        </div>

        {/* Existing sector-specific entry points */}
        <div className="grid auto-rows-fr grid-cols-1 items-stretch gap-4 sm:grid-cols-2">
          {SECTIONS.map((section) => (
            <Link key={section.key} href={section.href} className="block h-full min-w-0 rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
              <div
                className={`group relative h-full rounded-2xl border ${section.border} bg-gradient-to-br ${section.gradient} p-4 sm:p-6 cursor-pointer transition-all duration-200 hover:scale-[1.02] hover:shadow-xl ${section.glow}`}
              >
                <div className="flex items-start gap-4">
                  <div className={`w-12 h-12 rounded-xl ${section.iconBg} flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform`}>
                    <section.icon className={`w-6 h-6 ${section.iconColor}`} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="mb-1 break-words text-lg font-bold text-white [overflow-wrap:anywhere]">{section.label}</h3>
                    <p className="text-slate-300 text-sm leading-relaxed">{section.description}</p>
                  </div>
                  <ChevronRight className={`w-5 h-5 ${section.iconColor} mt-1 group-hover:translate-x-1 transition-transform shrink-0`} />
                </div>
              </div>
            </Link>
          ))}
        </div>

        <div className="mt-8 text-center">
          <p className="text-sm text-slate-400">{t.signInPickSectionHint}</p>
        </div>
      </div>
    </div>
  );
}

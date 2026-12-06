import { useState } from "react";
import { useLocation, Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  getCurrentUser,
  getGetCurrentUserQueryKey,
} from "@workspace/api-client-react";
import { setAuthToken } from "@/lib/auth-token";
import { PasswordInput } from "@/components/ui/password-input";
import { Shield, ArrowLeft, ChevronRight, Lock } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { withApi } from "@/lib/api-base";

export default function LoginClubPage() {
  const [, setLocation] = useLocation();
  const { t, language, setLanguage } = useLanguage();
  const [clubName, setClubName] = useState("");
  const [clubCode, setClubCode] = useState("");
  const [mode, setMode] = useState<"members" | "parents">("members");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [parentClubs, setParentClubs] = useState<
    { id: number; name: string; city?: string | null }[]
  >([]);
  const [selectedParentClub, setSelectedParentClub] = useState("");
  const queryClient = useQueryClient();
  const parentMode = mode === "parents";
  async function resolveParentClub() {
    const name = clubName.trim();
    if (!name)
      throw Error(
        language === "it"
          ? "Inserisci la società di riferimento."
          : "Enter your club name.",
      );
    const selected = parentClubs.find(
      (club) => String(club.id) === selectedParentClub,
    );
    if (selected) return selected;
    const response = await fetch(
      withApi("/api/clubs/public/search?name=" + encodeURIComponent(name)),
      { credentials: "include" },
    );
    if (!response.ok)
      throw Error(
        language === "it"
          ? "Impossibile cercare la società. Riprova."
          : "Unable to find the club. Try again.",
      );
    const data = await response.json();
    if (!Array.isArray(data)) throw Error(t.clubNotFound);
    const clubs = data.filter(
      (club) =>
        Number.isSafeInteger(club.id) &&
        club.id > 0 &&
        typeof club.name === "string",
    );
    const normalize = (text: string) =>
      text
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim()
        .replace(/\s+/g, " ")
        .toLowerCase();
    const exact = clubs.filter(
      (club) => normalize(club.name) === normalize(name),
    );
    const candidates = exact.length ? exact : clubs;
    if (candidates.length === 1) return candidates[0];
    if (!candidates.length) throw Error(t.clubNotFound);
    setParentClubs(candidates);
    setError(
      language === "it"
        ? "Sono presenti più società: seleziona quella corretta."
        : "More than one club found. Select your club.",
    );
    return null;
  }
  async function firstParentAccess() {
    setError("");
    setLoading(true);
    try {
      const club = await resolveParentClub();
      if (club) setLocation("/parent/login?clubId=" + club.id);
    } catch (error) {
      setError(error instanceof Error ? error.message : t.clubNotFound);
    } finally {
      setLoading(false);
    }
  }
  async function handleParentSubmit() {
    if (!email.trim() || !password) {
      setError(
        language === "it"
          ? "Inserisci e-mail e password personale."
          : "Enter your email and personal password.",
      );
      return;
    }
    setLoading(true);
    setError("");
    try {
      const club = await resolveParentClub();
      if (!club) return;
      const response = await fetch(withApi("/api/auth/parent-sign-in"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clubId: club.id,
          contact: email.trim(),
          password,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok)
        throw Error(
          data?.error ??
            (language === "it" ? "Accesso non riuscito." : "Sign-in failed."),
        );
      setAuthToken(data.authToken);
      const verified = await getCurrentUser();
      if (!verified?.user || verified.role !== "parent")
        throw Error(
          language === "it"
            ? "Sessione non confermata. Riprova."
            : "Session not confirmed. Try again.",
        );
      queryClient.setQueryData(getGetCurrentUserQueryKey(), verified);
      localStorage.setItem("ftb-workspace-club-id", String(club.id));
      localStorage.setItem("ftb-workspace-slug", encodeURIComponent(club.name));
      setPassword("");
      setLocation(
        data.parentDelegate?.requiresPersonalAccessCode
          ? "/parent/access"
          : "/parent-dashboard",
      );
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : language === "it"
            ? "Errore di connessione. Riprova."
            : "Connection error. Try again.",
      );
    } finally {
      setLoading(false);
    }
  }
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (parentMode) {
      await handleParentSubmit();
      return;
    }
    const trimmedName = clubName.trim();
    const trimmedCode = clubCode.trim();
    if (!trimmedName) {
      setError(t.clubNotFound);
      return;
    }
    if (!trimmedCode) {
      setError(t.clubCodeLabel + " required");
      return;
    }

    setLoading(true);
    setError("");
    try {
      const res = await fetch(withApi("/api/clubs/public/verify"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: clubName.trim(),
          code: clubCode.trim(),
        }),
      });
      if (res.status === 404) {
        setError(t.clubNotFound);
        return;
      }
      if (res.status === 401) {
        setError(t.invalidClubCode);
        return;
      }
      if (!res.ok) {
        setError(t.clubNotFound);
        return;
      }
      const club = await res.json();
      const slug = encodeURIComponent(club.name);
      localStorage.setItem("ftb-workspace-slug", slug);
      localStorage.setItem("ftb-workspace-club-id", String(club.id));
      setLocation(`/workspace/${slug}`);
    } catch {
      setError(t.clubNotFound);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mobile-safe-screen relative overflow-x-clip bg-[#080d18] text-white flex flex-col">
      <div className="absolute inset-0 bg-gradient-to-br from-emerald-950/30 via-[#080d18] to-blue-950/10 pointer-events-none" />
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[600px] h-[400px] bg-emerald-500/5 rounded-full blur-3xl pointer-events-none" />

      <header className="mobile-safe-header relative z-10 flex items-center justify-between px-4 pb-5 sm:px-8 sm:py-6">
        <Link href="/">
          <button className="flex items-center gap-2 text-slate-300 hover:text-white transition-colors text-sm">
            <ArrowLeft className="w-4 h-4" />
            {t.backToHome}
          </button>
        </Link>
        <div className="flex items-center gap-3">
          {/* Language toggle */}
          <div className="flex items-center gap-1 rounded-lg border border-slate-500 p-1 bg-white/5">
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
            <div className="leading-none">
              <span className="font-extrabold text-sm">FTB</span>
            </div>
          </div>
        </div>
      </header>

      <div className="mobile-safe-content relative z-10 flex-1 flex items-center justify-center px-6 pb-8 pt-6 sm:py-12">
        <div className="w-full max-w-md">
          <div className="text-center mb-10">
            <div className="w-16 h-16 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center mx-auto mb-6">
              <Lock className="w-8 h-8 text-emerald-400" />
            </div>
            <h1 className="text-3xl font-bold mb-3 !text-white">{t.findYourClub}</h1>
            <p className="text-slate-300 leading-relaxed">
              {parentMode
                ? language === "it"
                  ? "Inserisci il nome del club, la tua e-mail e la password personale."
                  : "Enter your club name, email and personal password."
                : t.findYourClubDesc}
            </p>
          </div>

          <div
            className="mb-6 grid grid-cols-2 gap-3"
            role="group"
            aria-label={language === "it" ? "Tipo di accesso" : "Sign-in type"}
          >
            {(["members", "parents"] as const).map((value) => (
              <button
                type="button"
                key={value}
                aria-pressed={mode === value}
                disabled={loading}
                onClick={() => {
                  setMode(value);
                  setError("");
                  setPassword("");
                }}
                className={
                  "min-h-11 rounded-xl border px-4 py-3 font-semibold transition-colors " +
                  (mode === value
                    ? "border-emerald-400 bg-emerald-500/15 text-emerald-200"
                    : "border-slate-500 bg-white/5 text-slate-300")
                }
              >
                {value === "members"
                  ? language === "it"
                    ? "Membri"
                    : "Members"
                  : language === "it"
                    ? "Genitori"
                    : "Parents"}
              </button>
            ))}
          </div>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="entry-club-name"
                className="block text-sm font-medium text-slate-200 mb-2"
              >
                {t.clubNameLabel}
              </label>
              <input
                type="text"
                id="entry-club-name"
                value={clubName}
                disabled={loading}
                onChange={(e) => {
                  setClubName(e.target.value);
                  setError("");
                  setParentClubs([]);
                  setSelectedParentClub("");
                }}
                placeholder="es. ASD Paolo Rossi"
                className="w-full px-4 py-3.5 rounded-xl bg-white/5 border border-slate-500 text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/40 transition-all text-base"
                autoFocus
              />
            </div>

            {!parentMode && (
              <div>
                <label
                  htmlFor="entry-club-code"
                  className="block text-sm font-medium text-slate-200 mb-2"
                >
                  {t.clubCodeLabel}
                </label>
                <input
                  type="text"
                  id="entry-club-code"
                  value={clubCode}
                  onChange={(e) => {
                    setClubCode(e.target.value);
                    setError("");
                  }}
                  placeholder={t.clubCodePlaceholder}
                  maxLength={8}
                  className="w-full px-4 py-3.5 rounded-xl bg-white/5 border border-slate-500 text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/40 transition-all text-base tracking-widest font-mono"
                />
              </div>
            )}
            {parentMode && (
              <>
                {parentClubs.length > 1 && (
                  <div>
                    <label
                      htmlFor="entry-parent-club"
                      className="mb-2 block text-sm font-medium text-slate-200"
                    >
                      {language === "it" ? "Seleziona società" : "Select club"}
                    </label>
                    <select
                      id="entry-parent-club"
                      value={selectedParentClub}
                      disabled={loading}
                      onChange={(event) => {
                        setSelectedParentClub(event.target.value);
                        setError("");
                      }}
                      className="min-h-12 w-full rounded-xl border border-slate-500 bg-[#080d18] px-4 text-base text-white"
                    >
                      <option value="">
                        {language === "it"
                          ? "Scegli la tua società"
                          : "Choose your club"}
                      </option>
                      {parentClubs.map((club) => (
                        <option key={club.id} value={String(club.id)}>
                          {club.name}
                          {club.city ? " · " + club.city : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label
                    htmlFor="entry-parent-email"
                    className="mb-2 block text-sm font-medium text-slate-200"
                  >
                    E-mail
                  </label>
                  <input
                    id="entry-parent-email"
                    type="email"
                    value={email}
                    onChange={(event) => {
                      setEmail(event.target.value);
                      setError("");
                    }}
                    autoComplete="username"
                    autoCapitalize="none"
                    required
                    disabled={loading}
                    placeholder={
                      language === "it"
                        ? "La tua e-mail personale"
                        : "Your email"
                    }
                    maxLength={254}
                    className="w-full rounded-xl border border-slate-500 bg-white/5 px-4 py-3.5 text-base text-white placeholder:text-slate-400 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-400/40"
                  />
                </div>
                <div className="[&_button]:text-slate-200 [&_button:hover]:text-white">
                  <label
                    htmlFor="entry-parent-password"
                    className="mb-2 block text-sm font-medium text-slate-200"
                  >
                    {language === "it"
                      ? "Password personale"
                      : "Personal password"}
                  </label>
                  <PasswordInput
                    id="entry-parent-password"
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      setError("");
                    }}
                    autoComplete="current-password"
                    required
                    maxLength={72}
                    disabled={loading}
                    placeholder={
                      language === "it" ? "La tua password" : "Your password"
                    }
                    className="h-auto rounded-xl border-slate-500 bg-white/5 px-4 py-3.5 text-base text-white placeholder:text-slate-400 focus-visible:border-emerald-400 focus-visible:ring-emerald-400/40"
                  />
                </div>
              </>
            )}
            {error && (
              <p role="alert" className="text-sm text-red-300">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 px-6 py-3.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-base rounded-xl transition-all shadow-lg shadow-emerald-500/20 hover:shadow-emerald-500/30 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {loading ? (
                <span className="flex items-center gap-2">
                  <svg
                    className="w-4 h-4 animate-spin"
                    fill="none"
                    viewBox="0 0 24 24"
                  >
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    />
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8v8z"
                    />
                  </svg>
                  ...
                </span>
              ) : (
                <>
                  {parentMode
                    ? language === "it"
                      ? "Accedi come genitore"
                      : "Parent sign-in"
                    : t.accessClubWorkspace}
                  <ChevronRight className="w-5 h-5" />
                </>
              )}
            </button>
          </form>
          {parentMode && (
            <button
              type="button"
              disabled={loading}
              onClick={() => void firstParentAccess()}
              className="mt-4 min-h-11 text-left text-sm font-medium text-emerald-300 hover:text-emerald-200"
            >
              {language === "it"
                ? "Primo accesso? Accedi con i codici della società"
                : "First sign-in? Use the codes provided by your club"}
            </button>
          )}

          <div className="mt-8 pt-6 border-t border-white/5 text-center">
            <p className="text-sm text-slate-300">
              {t.dontHaveClub}{" "}
              <Link href="/register">
                <span className="text-emerald-300 hover:text-emerald-200 font-medium cursor-pointer">
                  {t.createOneFree}
                </span>
              </Link>
            </p>
            <a
              href="/installa.html"
              className="mt-4 inline-block text-sm font-medium text-emerald-300 hover:text-emerald-200"
            >
              {language === "en"
                ? "Install FTB on your phone"
                : "Installa FTB sul telefono"}
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

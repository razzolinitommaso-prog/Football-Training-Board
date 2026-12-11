import { Link, useLocation, useSearch } from "wouter";
import { useEffect } from "react";
import { useTechnicalScope, technicalSections } from "@/components/technical-scope";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import SectionChampionshipsPage from "./SectionChampionshipsPage";
import SectionMatchCalendars from "../matches/SectionMatchCalendars";

export default function TechnicalChampionshipsPage({ programming = false }: { programming?: boolean }) {
  const scope = useTechnicalScope();
  const { role } = useAuth();
  const [path, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const view = params.get("view");
  const showProgramming = view === "programmazione" || (view !== "classifiche" && (programming || role === "secretary"));
  const allTeamsRequested = params.get("teamId") === "all";
  const directTeamId = Number(params.get("teamId"));
  const directTeam = scope.teams.find(team => team.id === directTeamId && team.clubSection === scope.section);

  useEffect(() => {
    if ((!directTeam && !allTeamsRequested) || scope.loading) return;
    const targetTeamId = directTeam?.id ?? null;
    if ((scope.teamId ?? null) !== targetTeamId) {
      scope.setTeam(targetTeamId == null ? "all" : String(targetTeamId));
      return;
    }
    const next = new URLSearchParams(search);
    next.delete("teamId");
    navigate(path + (next.size ? "?" + next : ""), { replace: true });
  }, [directTeam, allTeamsRequested, scope, search, path, navigate]);

  if (scope.loading) return <p role="status">Caricamento annate…</p>;
  if (scope.error) return <p role="alert">Impossibile caricare le annate. Ricarica la pagina.</p>;

  const section = scope.section;
  const sectionPrefix = path.match(/^\/(scuola-calcio|settore-giovanile|prima-squadra)\//)?.[0] ?? "/";
  const basePath = sectionPrefix + "campionati";
  const canProgram = ["admin", "director", "secretary", "sporting_director", "technical_director"].includes(role ?? "");
  const selectedTeamId = allTeamsRequested ? null : directTeam?.id ?? scope.teamId ?? null;

  function viewLink(nextView: "classifiche" | "programmazione") {
    const next = new URLSearchParams(search);
    next.set("view", nextView);
    next.delete("openMatchId");
    next.delete("championshipId");
    next.delete("groupId");
    return basePath + "?" + next.toString();
  }

  return (
    <div className="min-w-0 space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">Campionati e classifiche</h1>
      <nav className="flex flex-wrap gap-2" aria-label="Viste delle gare">
        <Button asChild size="sm" variant={showProgramming ? "outline" : "default"}>
          <Link href={viewLink("classifiche")} aria-current={showProgramming ? undefined : "page"}>Campionati e classifiche</Link>
        </Button>
        <Button asChild size="sm" variant={showProgramming ? "default" : "outline"}>
          <Link href={viewLink("programmazione")} aria-current={showProgramming ? "page" : undefined}>Programmazione gare</Link>
        </Button>
      </nav>
      {section ? (
        showProgramming ? (
          <SectionMatchCalendars key={section} section={section} programming canProgram={canProgram} selectedTeamId={selectedTeamId} />
        ) : (
          <SectionChampionshipsPage key={`${section}:${selectedTeamId ?? "all"}`} section={section}
            scopeTeamId={selectedTeamId} scopeBasePath={basePath}
            onClearTeam={() => scope.setTeam("all")} embedded />
        )
      ) : (
        <section className="space-y-3 rounded-xl border bg-card p-4">
          <p className="text-sm text-muted-foreground">Seleziona un settore per vedere le gare e le annate autorizzate.</p>
          <div className="flex flex-wrap gap-2">
            {scope.sections.map(value => (
              <Button key={value} type="button" variant="outline" onClick={() => scope.setSection(value)}>
                {technicalSections[value]}
              </Button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

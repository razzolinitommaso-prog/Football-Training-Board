// Local test harness only. Never imported by the production application.
const user = { id: 1, firstName: "Collaudo", lastName: "Nome molto lungo del responsabile", email: "collaudo@example.test" };
const club = { id: 999, name: "Società di collaudo con denominazione molto lunga" };
const initialRole = new URLSearchParams(location.search).get("role");
const initialScenario = new URLSearchParams(location.search).get("scenario");
export function useAuth() {
  const params=new URLSearchParams(location.search);const returning=new URL(params.get("returnTo")||"/",location.origin);
  const signedHomeParent=initialScenario?.startsWith("home-parent")&&localStorage.getItem("ftb-auth-token")==="home-parent-synthetic-token";
  const role = signedHomeParent?"parent":params.get("role") || returning.searchParams.get("role") || initialRole || "secretary";
  return {
    user:role==="anonymous"?null:user,
    club:role==="anonymous"?null:club,
    role,
    profileKey: "test:1",
    section: "scuola-calcio",
    sections: ["scuola-calcio"],
    isLoading: false,
    logout: () => {},
    login: () => {},
    register: () => {},
    isLoggingIn: false,
    isRegistering: false,
  };
}

import { createRoot } from "react-dom/client";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertActions, errorActions } from "@/components/ActionableAlert";
import { toast } from "@/hooks/use-toast";
import { Router as WouterRouter } from "wouter";
import App from "./App";
import { AuthProvider } from "@/hooks/use-auth";
import { AppErrorBoundary } from "@/components/AppErrorBoundary";
import { LanguageProvider } from "@/lib/i18n";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { withApi } from "@/lib/api-base";
import { authHeadersFor } from "@/lib/auth-token";
import "./index.css";
import { ThemeProvider } from "next-themes";
import { TechnicalScopeProvider } from "@/components/technical-scope";

const queryClient = new QueryClient({ mutationCache: new MutationCache({ onError: (error, _variables, _context, mutation) => {
  const actions = errorActions(error);
  if (!actions.length || mutation.meta?.inlineActionableError) return;
  setTimeout(() => toast({ title: error instanceof Error ? error.message : "Operazione non riuscita", description: <AlertActions actions={actions} />, variant: "destructive" }),0);
} }) });

if (typeof window !== "undefined") {
  const originalFetch = window.fetch.bind(window);

  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const authHeaders = authHeadersFor(input, init);
    const nextInit = authHeaders ? { ...init, headers: authHeaders } : init;

    if (typeof input === "string" && input.startsWith("/api")) {
      return originalFetch(withApi(input), nextInit);
    }

    if (input instanceof URL && input.pathname.startsWith("/api")) {
      return originalFetch(withApi(`${input.pathname}${input.search}${input.hash}`), nextInit);
    }

    if (typeof Request !== "undefined" && input instanceof Request) {
      const url = new URL(input.url, window.location.origin);
      if (url.origin === window.location.origin && url.pathname.startsWith("/api")) {
        const requestHeaders = authHeadersFor(input, nextInit);
        return originalFetch(
          new Request(withApi(`${url.pathname}${url.search}${url.hash}`), {
            ...input,
            headers: requestHeaders ?? input.headers,
          }),
          nextInit,
        );
      }
    }

    return originalFetch(input, nextInit);
  }) as typeof window.fetch;
}

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem storageKey="ftb-appearance">
    <TooltipProvider>
      <LanguageProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <AuthProvider>
            <TechnicalScopeProvider>
            <AppErrorBoundary>
              <App />
            </AppErrorBoundary>
            </TechnicalScopeProvider>
          </AuthProvider>
        </WouterRouter>
        <Toaster />
      </LanguageProvider>
    </TooltipProvider>
    </ThemeProvider>
  </QueryClientProvider>,
);

import { withApi } from "@/lib/api-base";
import { authHeadersFor } from "@/lib/auth-token";

export async function matchDocumentRequest(path: string, init?: RequestInit) {
  const url = withApi(path);
  const response = await fetch(url, { ...init, credentials: "include", headers: authHeadersFor(url, init) ?? init?.headers });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.error ?? "Impossibile accedere al documento.");
  }
  return response;
}

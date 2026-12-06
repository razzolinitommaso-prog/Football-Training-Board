import { withApi } from "@/lib/api-base";
import { authHeadersFor } from "@/lib/auth-token";

export const euroCents = (value: number) => new Intl.NumberFormat("it-IT", { style:"currency", currency:"EUR" }).format(value / 100);
export const euroToCents = (value: string) => Math.round(Number(value.replace(",", ".")) * 100);
export const eventParty = [
  ["athlete", "Atleta"], ["adult", "Adulto"], ["guestAdult", "Ospite adulto"], ["guestChild", "Ospite bambino"],
] as const;
export type EventPartyKey = typeof eventParty[number][0];
export type EventPartyCounts = Partial<Record<EventPartyKey, number>>;
export const parentEventLink = (event: { id:number; dateFrom:string }) => `/parent/attendance?date=${encodeURIComponent(event.dateFrom)}&event=${event.id}#evento-${event.id}`;
export const shortDay = (value: string) => value.split("-").reverse().join("/");

export async function familyApi<T>(path: string, method = "GET", data?: object): Promise<T> {
  const url = withApi("/api" + path);
  const init: RequestInit = { method, credentials:"include", headers:data ? { "Content-Type":"application/json" } : undefined,
    body:data ? JSON.stringify(data) : undefined };
  const response = await fetch(url, { ...init, headers:authHeadersFor(url, init) ?? init.headers });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.error ?? "Operazione non riuscita. Riprova.");
  return result as T;
}

import type { Request, Response, NextFunction } from "express";

// Administrative accounts retain the general calendar and financial workflows.
export function isAdministrativeTechnicalApi(path: string, method: string): boolean {
  const normalized = path.toLowerCase().replace(/\/+$/, "");
  const read = method === "GET" || method === "HEAD";
  if (normalized === "/matches" || normalized === "/training-calendar-overrides") return !read;
  return /^\/(?:training(?:-[^/]+)?|attendance(?:-[^/]+)?|exercises|boards|championships|championship-fixtures|callup-rules|callups|match-callup-summary|match-schedule-import|matches|player-event-requests|shared-tournaments|tournament-documents|tournament-ai)(?:\/|$)/.test(normalized)
    || /^\/teams\/[^/]+\/training-program(?:\/|$)/.test(normalized)
    || /^\/players\/[^/]+\/activity-summary(?:\/|$)/.test(normalized)
    || /^\/member-services\/attendance(?:\/|$)/.test(normalized);
}

export function restrictAdministrativeTechnicalApi(req: Request, res: Response, next: NextFunction) {
  if (req.session.role === "admin" && isAdministrativeTechnicalApi(req.path, req.method)) {
    res.status(403).json({ error: "Funzione tecnica non disponibile per Amministrazione e contabilità" });
    return;
  }
  next();
}

import type { Request, Response, NextFunction } from "express";

// The dedicated API allows assigned-team reads, report confirmation and the Piccoli Amici referee form.
export function restrictTeamManagerApi(req: Request, res: Response, next: NextFunction) {
  if (req.session.role !== "team_manager") return next();
  const path = req.path.replace(/\/+$/, "") || "/";
  const allowed = req.method === "GET" && ["/auth/me", "/account/profile", "/clubs/me", "/clubs/public/search", "/dirigenti/overview", "/attendance-register", "/calendar-extra-events", "/callup-rules"].includes(path)
    || req.method === "POST" && ["/auth/login", "/auth/logout", "/auth/parent-sign-in", "/auth/parent-login", "/auth/activation", "/auth/activation/status", "/account/password"].includes(path)
    || req.method === "POST" && /^\/matches\/[1-9]\d*\/report-confirmation$/.test(path)
    || (req.method === "GET" || req.method === "POST") && /^\/matches\/[1-9]\d*\/lineup-sheet\/pdf$/.test(path)
    || (req.method === "GET" || req.method === "PUT") && /^\/matches\/[1-9]\d*\/(?:piccoli-amici-referto|match-referto)$/.test(path)
    || req.method === "POST" && /^\/matches\/[1-9]\d*\/(?:piccoli-amici-referto|match-referto)\/signature$/.test(path)
    || req.method === "GET" && /^\/matches\/[1-9]\d*\/match-referto\/template$/.test(path)
    || req.method === "POST" && path === "/export-downloads"
    || req.method === "GET" && /^\/export-downloads\/[a-f0-9]{64}$/.test(path);
  if (!allowed) { res.status(403).json({ error: "Operazione non disponibile nell'area dirigenti" }); return; }
  next();
}

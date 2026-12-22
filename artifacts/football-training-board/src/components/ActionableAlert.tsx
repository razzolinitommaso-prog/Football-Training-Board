import { Button } from "@/components/ui/button";
import { Link } from "wouter";

export type AlertAction = { label: string; detail?: string; href?: string; kind?: string; matchId?: number };

export function errorActions(error: unknown): AlertAction[] {
  if (!error || typeof error !== "object" || !("data" in error)) return [];
  const data = error.data;
  if (!data || typeof data !== "object" || !("actions" in data) || !Array.isArray(data.actions)) return [];
  return data.actions.filter((action): action is AlertAction => !!action && typeof action.label === "string" && (!action.href || (typeof action.href === "string" && /^\/(?![\/\\])[^\\]*$/.test(action.href))));
}

export function AlertActions({ actions, onAction }: { actions: AlertAction[]; onAction?: (action: AlertAction) => void }) {
  return <div className="space-y-2">{actions.map((action,index) => <div key={`${action.href ?? action.label}-${index}`} className="min-w-0 space-y-1 rounded-md border p-2">
    {action.detail && <p className="break-words text-sm">{action.detail}</p>}
    {action.href ? onAction ? <Button type="button" size="sm" variant="outline" onClick={() => onAction(action)}>{action.label}</Button> : <Button asChild size="sm" variant="outline"><Link href={action.href}>{action.label}</Link></Button> : <p className="text-xs">Richiedi l’intervento di un membro con i permessi necessari.</p>}
  </div>)}</div>;
}

export function ActionableAlert({ error, onAction }: { error: Error; onAction?: (action: AlertAction) => void }) {
  const actions = errorActions(error);
  return <div role="alert" className="space-y-2 text-sm text-destructive"><p>{error.message}</p>{actions.length > 0 && <AlertActions actions={actions} onAction={onAction}/>}</div>;
}

export const operationalMemberRoles = [
  "warehouse_keeper", "maintenance", "groundskeeper", "driver", "physiotherapist",
  "doctor", "communications", "event_manager", "administrative_manager", "other", "collaborator",
] as const;

export const assignableMemberRoles = [
  "director", "admin", "sporting_director", "technical_director", "secretary",
  "athletic_director", "fitness_coach", "coach", "team_manager", ...operationalMemberRoles,
] as const;

export const memberAreaRoles: Record<string, readonly string[]> = {
  admin: ["admin"],
  presidente: ["presidente"],
  director: ["director"],
  sporting: ["sporting_director"],
  secretary: ["secretary"],
  technical: ["technical_director"],
  fitness: ["fitness_coach", "athletic_director"],
  coach: ["coach"],
  parent: ["parent"],
  manager: ["team_manager"],
  ...Object.fromEntries(operationalMemberRoles.map(role => [role, [role]])),
};

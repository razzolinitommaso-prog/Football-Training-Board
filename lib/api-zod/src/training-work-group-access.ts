const WORK_GROUP_ROLES = new Set(["technical_director", "coach", "fitness_coach", "athletic_director"]);

export function canManageTrainingWorkGroups(role: string): boolean {
  return WORK_GROUP_ROLES.has(role);
}

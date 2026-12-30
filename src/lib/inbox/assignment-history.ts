import type { Profile } from "@/types";

type Assignee = Pick<Profile, "user_id" | "full_name" | "account_role">;
export const ASSIGNMENT_PAGE_SIZE = 25;

export function eligibleManualAssignees<T extends Assignee>(profiles: T[], canManage: boolean, userId?: string): T[] {
  return profiles.filter(p => (p.account_role === "agent" || p.account_role === "owner" || p.account_role === "admin") && (canManage || p.user_id !== userId));
}

export function manualAssigneeLabel(profile?: Pick<Assignee, "full_name" | "account_role"> | null): string {
  const name = profile?.full_name?.trim();
  if (profile?.account_role === "owner" || profile?.account_role === "admin") {
    return name && !/^administrador$/i.test(name) ? "ADMINISTRADOR · " + name : "ADMINISTRADOR";
  }
  return name || "Asesor asignado";
}

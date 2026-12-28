import type { AccountRole } from "./roles";

const VALLE_ACCOUNT = "b16cd4cb-2330-444a-a97e-c4e11c2b104b";
const DISTRIBUTION_SUPERVISORS = new Set([
  "b64db5cb-ee07-41f0-89ca-6bd9e381bfb8",
  "4e19cc62-ab46-449c-9235-4279c7c0d7b9",
]);

/** Deliberately narrower than general administrator permissions. */
export function canManageSalesDistribution(
  role: AccountRole | null | undefined,
  accountId: string | null | undefined,
  userId: string | null | undefined,
): boolean {
  if (!accountId || !userId) return false;
  return role === "owner" || role === "admin" ||
    (role === "agent" && accountId === VALLE_ACCOUNT && DISTRIBUTION_SUPERVISORS.has(userId));
}

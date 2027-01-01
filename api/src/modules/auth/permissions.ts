import type { Role } from "@prisma/client";

export type Action =
  | "outlet:read"
  | "outlet:manage"
  | "tab:order"
  | "payment:take"
  | "item:void"
  | "day:close"
  | "ticket:ready"
  | "report:read";

// Waiter and beach boy roles are not listed until the client decides them
export const permissions: Record<Role, Action[]> = {
  ADMIN: ["outlet:read", "outlet:manage", "report:read"],
  MANAGER: ["outlet:read", "item:void", "day:close", "report:read"],
  CAPTAIN: ["outlet:read", "tab:order"],
  CASHIER: ["outlet:read", "payment:take"],
  STATION: ["outlet:read", "ticket:ready"],
  VIEWER: ["outlet:read", "report:read"],
};

export const can = (role: Role, action: Action) => permissions[role].includes(action);

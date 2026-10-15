import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import type { SessionUser } from "@/platform/auth/session";
import { withTenant } from "@/platform/db/tx";
import { can, ForbiddenError } from "@/platform/security/authorize";

/** Does the signed-in person hold this permission? Use to show or hide buttons; the server still checks every action. */
export function userCan(s: SessionUser, entity: string, action: string): Promise<boolean> {
  return withTenant(s.tenantId, (tx) => can(tx, s, catalogue, entity, action));
}

/** Pages call services that check permissions. If the person may not see the data, show "not found". */
export async function orNotFound<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (err) {
    if (err instanceof ForbiddenError) notFound();
    throw err;
  }
}

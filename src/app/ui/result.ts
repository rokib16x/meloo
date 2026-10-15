import { ModuleError } from "@/platform/modules/installer";
import { IdentityError } from "@/platform/identity/admin";
import { OrgError } from "@/platform/org/outlets";
import { UserError } from "@/platform/errors";
import { ForbiddenError } from "@/platform/security/authorize";

/** What a form action tells the page. `message` is always safe to show to the person. */
export type Result = { ok: boolean; message: string } | undefined;

export function failure(err: unknown): Result {
  if (err instanceof UserError || err instanceof IdentityError || err instanceof ModuleError || err instanceof OrgError) return { ok: false, message: err.message };
  if (err instanceof ForbiddenError) return { ok: false, message: "You don't have permission to do that." };
  console.error(err);
  return { ok: false, message: "Something went wrong. Nothing was changed." };
}

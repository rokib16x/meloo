"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireGroup } from "@/platform/auth/next";
import { adminResetTwoFactor } from "@/platform/auth/twofactor";
import { retryJob } from "@/platform/jobs";
import { setFieldRule } from "@/platform/security/fields";
import { createField, FieldError, updateField } from "@/platform/customfields/service";
import { catalogue } from "@modules/index";
import { createRole, createUser, inviteUser, deleteRole, resetUserPassword, setUserRoles, updateRole, updateUser, type RoleAssignment } from "@/platform/identity/admin";
import { createOutlet, updateOutlet } from "@/platform/org/outlets";
import { OrgError } from "@/platform/org/outlets";
import { resetTemplate, saveTemplate } from "@/platform/mail/templates";
import { createApiToken, revokeApiToken } from "@/platform/api/tokens";
import { createApiClient, revokeApiClient } from "@/platform/api/oauth";
import { createWebhook, deleteWebhook, setWebhookActive } from "@/platform/webhooks";
import { deleteRule, saveRule, type Condition } from "@/platform/automation/service";
import { setPolicy } from "@/platform/auth/policy";
import { failure, type Result } from "../ui/result";
import { getT } from "@/i18n/server";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const ids = (f: FormData, k: string) => f.getAll(k).map(String);

/** Checked roles with the place chosen for each, plus assignments the form can't edit but must keep. */
function assignmentsFrom(f: FormData): RoleAssignment[] {
  const picked: RoleAssignment[] = ids(f, "roleIds").map((roleId) => ({ roleId, scopeId: str(f, `scope:${roleId}`) || null }));
  const extra: RoleAssignment[] = ids(f, "extra").map((v) => {
    const [roleId = "", scopeId = ""] = v.split("|");
    return { roleId, scopeId: scopeId || null };
  });
  return [...picked, ...extra];
}

async function actor() {
  const s = await requireGroup("base.security_admin");
  return { tenantId: s.tenantId, userId: s.userId };
}

export async function createUserAction(_p: Result, form: FormData): Promise<Result> {
  const a = await actor();
  let id: string;
  try {
    id = await createUser(a, { email: str(form, "email"), name: str(form, "name"), password: str(form, "password"), roleIds: ids(form, "roleIds") });
  } catch (err) {
    return failure(err);
  }
  revalidatePath("/settings/users");
  redirect(`/settings/users/${id}`);
}

export async function inviteUserAction(_p: Result, form: FormData): Promise<Result> {
  const t = await getT();
  const a = await actor();
  try {
    await inviteUser(a, { email: str(form, "email"), name: str(form, "name"), roleIds: ids(form, "roleIds") });
  } catch (err) {
    return failure(err);
  }
  revalidatePath("/settings/users");
  return { ok: true, message: t("Invitation queued. They will get an email with a link to set their password (see Settings → Outbox).") };
}

export async function saveUserAction(_p: Result, form: FormData): Promise<Result> {
  const t = await getT();
  const a = await actor();
  const id = str(form, "id");
  try {
    await updateUser(a, id, { name: str(form, "name"), isActive: form.get("active") === "yes" });
    await setUserRoles(a, id, assignmentsFrom(form));
  } catch (err) {
    return failure(err);
  }
  revalidatePath("/settings/users");
  return { ok: true, message: t("Saved.") };
}

export async function resetPasswordAction(_p: Result, form: FormData): Promise<Result> {
  const t = await getT();
  const a = await actor();
  try {
    await resetUserPassword(a, str(form, "id"), str(form, "password"));
  } catch (err) {
    return failure(err);
  }
  return { ok: true, message: t("Password reset. They must choose a new one when they sign in, and were signed out everywhere.") };
}

export async function saveRoleAction(_p: Result, form: FormData): Promise<Result> {
  const t = await getT();
  const a = await actor();
  const id = str(form, "id");
  let newId: string | undefined;
  try {
    if (id) await updateRole(a, id, { name: str(form, "name"), groupIds: ids(form, "groupIds") });
    else newId = await createRole(a, { name: str(form, "name"), groupIds: ids(form, "groupIds") });
  } catch (err) {
    return failure(err);
  }
  revalidatePath("/settings/roles");
  if (newId) redirect(`/settings/roles/${newId}`);
  return { ok: true, message: t("Saved.") };
}

export async function deleteRoleAction(_p: Result, form: FormData): Promise<Result> {
  const t = await getT();
  const a = await actor();
  if (form.get("confirm") !== "yes") return { ok: false, message: t("Tick the box to confirm.") };
  try {
    await deleteRole(a, str(form, "id"));
  } catch (err) {
    return failure(err);
  }
  revalidatePath("/settings/roles");
  redirect("/settings/roles");
}

async function orgActor() {
  const s = await requireGroup("base.org_admin");
  return { tenantId: s.tenantId, userId: s.userId };
}

export async function createOutletAction(_p: Result, form: FormData): Promise<Result> {
  const a = await orgActor();
  try {
    await createOutlet(a, {
      parentId: str(form, "parentId"),
      kind: str(form, "kind") === "region" ? "region" : "outlet",
      name: str(form, "name"),
      code: str(form, "code"),
    });
  } catch (err) {
    return err instanceof OrgError ? { ok: false, message: err.message } : failure(err);
  }
  revalidatePath("/settings/outlets");
  redirect("/settings/outlets");
}

export async function saveOutletAction(_p: Result, form: FormData): Promise<Result> {
  const t = await getT();
  const a = await orgActor();
  try {
    await updateOutlet(a, str(form, "id"), { name: str(form, "name"), code: str(form, "code"), isActive: form.get("active") === "yes" });
  } catch (err) {
    return err instanceof OrgError ? { ok: false, message: err.message } : failure(err);
  }
  revalidatePath("/settings/outlets");
  return { ok: true, message: t("Saved.") };
}

export async function resetTwoFactorAction(_p: Result, form: FormData): Promise<Result> {
  const t = await getT();
  const s = await requireGroup("base.security_admin");
  try {
    await adminResetTwoFactor(s, str(form, "id"));
  } catch (err) {
    return failure(err);
  }
  return { ok: true, message: t("Two-factor removed. They were signed out and can set it up again.") };
}

export async function retryJobAction(_p: Result, form: FormData): Promise<Result> {
  const t = await getT();
  const s = await requireGroup("base.security_admin");
  const ok = await retryJob(s.tenantId, str(form, "id")).catch(() => false);
  revalidatePath("/settings/jobs");
  return ok ? { ok: true, message: t("Queued to run again.") } : { ok: false, message: t("That job can't be retried.") };
}

export async function createFieldAction(_p: Result, form: FormData): Promise<Result> {
  const t = await getT();
  const s = await requireGroup("base.security_admin");
  try {
    await createField(s, catalogue, {
      entity: str(form, "entity"), label: str(form, "label"), type: str(form, "type") as "text", help: str(form, "help") || undefined,
      options: str(form, "options").split("\n").map((x) => x.trim()).filter(Boolean), required: form.get("required") === "on",
    });
  } catch (err) {
    if (err instanceof FieldError) return { ok: false, message: err.message };
    return failure(err);
  }
  revalidatePath("/settings/fields");
  return { ok: true, message: t("Field added.") };
}

export async function toggleFieldAction(_p: Result, form: FormData): Promise<Result> {
  const t = await getT();
  const s = await requireGroup("base.security_admin");
  try {
    await updateField(s, str(form, "id"), { isActive: str(form, "active") === "yes" });
  } catch (err) {
    if (err instanceof FieldError) return { ok: false, message: err.message };
    return failure(err);
  }
  revalidatePath("/", "layout");
  return { ok: true, message: t("Saved.") };
}

export async function fieldRuleAction(_p: Result, form: FormData): Promise<Result> {
  const t = await getT();
  const s = await requireGroup("base.security_admin");
  try {
    await setFieldRule(s, catalogue, { entity: str(form, "entity"), field: str(form, "field"), readGroups: ids(form, "read"), writeGroups: ids(form, "write") });
  } catch (err) {
    if (err instanceof Error && !(err.name === "ForbiddenError")) return { ok: false, message: err.message };
    return failure(err);
  }
  revalidatePath("/", "layout");
  return { ok: true, message: t("Saved.") };
}

// ---------------------------------------------------------------- API tokens and webhooks

export async function createTokenAction(_p: Result, form: FormData): Promise<Result> {
  const t = await getT();
  const a = await actor();
  try {
    const token = await createApiToken(a, str(form, "name"), str(form, "scope") === "write" ? "write" : "read", ids(form, "areas"));
    return { ok: true, message: t("Copy it now, it is not shown again: {token}", { token }) };
  } catch (err) {
    return failure(err);
  }
}

export async function revokeTokenAction(form: FormData): Promise<void> {
  await revokeApiToken(await actor(), str(form, "id"));
  revalidatePath("/settings/api");
}

export async function createWebhookAction(_p: Result, form: FormData): Promise<Result> {
  const t = await getT();
  const a = await actor();
  try {
    const secret = await createWebhook(a, { url: str(form, "url"), events: ids(form, "events") });
    revalidatePath("/settings/api");
    return { ok: true, message: t("Saved. Signing secret (shown once): {secret}", { secret }) };
  } catch (err) {
    return failure(err);
  }
}

export async function toggleWebhookAction(form: FormData): Promise<void> {
  await setWebhookActive(await actor(), str(form, "id"), str(form, "active") === "yes");
  revalidatePath("/settings/api");
}

export async function deleteWebhookAction(form: FormData): Promise<void> {
  await deleteWebhook(await actor(), str(form, "id"));
  revalidatePath("/settings/api");
}

export async function saveTemplateAction(_p: Result, form: FormData): Promise<Result> {
  const t = await getT();
  const a = await actor();
  try {
    await saveTemplate(a, str(form, "key"), { subject: str(form, "subject"), body: str(form, "body") });
  } catch (err) {
    return failure(err);
  }
  revalidatePath("/settings/mail");
  return { ok: true, message: t("Saved.") };
}

export async function resetTemplateAction(form: FormData): Promise<void> {
  await resetTemplate(await actor(), str(form, "key"));
  revalidatePath("/settings/mail");
}

// ---------------------------------------------------------------- automation rules

export async function saveRuleAction(_p: Result, form: FormData): Promise<Result> {
  const t = await getT();
  const s = await requireGroup("base.security_admin");
  const field = str(form, "condField").trim();
  const conditions: Condition[] = field ? [{ field, op: str(form, "condOp") as Condition["op"], value: str(form, "condValue") }] : [];
  try {
    await saveRule(s, catalogue, {
      id: str(form, "id") || undefined, name: str(form, "name"), entity: str(form, "entity"), trigger: str(form, "trigger"), conditions, action: str(form, "action"), kind: str(form, "kind") || "todo",
      summary: str(form, "summary"), dueDays: Number(str(form, "dueDays") || 0), assigneeMode: str(form, "assigneeMode"), assigneeUserId: str(form, "assigneeUserId") || undefined, assigneeField: str(form, "assigneeField") || undefined,
      isActive: form.get("isActive") === "on" || !str(form, "id"), subject: str(form, "subject"), target: str(form, "target"), setField: str(form, "setField"), setValue: str(form, "setValue"),
    });
  } catch (err) {
    return failure(err);
  }
  revalidatePath("/settings/automation");
  return { ok: true, message: t("Saved.") };
}

export async function deleteRuleAction(_p: Result, form: FormData): Promise<Result> {
  const t = await getT();
  const s = await requireGroup("base.security_admin");
  try {
    await deleteRule(s, str(form, "id"));
  } catch (err) {
    return failure(err);
  }
  revalidatePath("/settings/automation");
  return { ok: true, message: t("Deleted.") };
}

export async function savePolicyAction(_p: Result, form: FormData): Promise<Result> {
  const t = await getT();
  const s = await requireGroup("base.security_admin");
  const idle = str(form, "idleMinutes").trim();
  try {
    await setPolicy(s, { minLength: Number(str(form, "minLength") || 10), requireMixedCase: form.get("requireMixedCase") === "on", requireDigit: form.get("requireDigit") === "on", requireSymbol: form.get("requireSymbol") === "on", idleMinutes: idle === "" ? null : Number(idle) });
  } catch (err) {
    return failure(err);
  }
  revalidatePath("/settings/policy");
  return { ok: true, message: t("Saved.") };
}

export async function createClientAction(_p: Result, form: FormData): Promise<Result> {
  const t = await getT();
  const a = await actor();
  try {
    const c = await createApiClient(a, str(form, "name"), str(form, "scope") === "write" ? "write" : "read", ids(form, "areas"));
    revalidatePath("/settings/api");
    return { ok: true, message: t("Copy these now, the secret is not shown again. Client id: {id} Secret: {secret}", { id: c.clientId, secret: c.clientSecret }) };
  } catch (err) {
    return failure(err);
  }
}

export async function revokeClientAction(form: FormData): Promise<void> {
  await revokeApiClient(await actor(), str(form, "id"));
  revalidatePath("/settings/api");
}

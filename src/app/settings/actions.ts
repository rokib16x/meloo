"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireGroup } from "@/platform/auth/next";
import { createRole, createUser, deleteRole, resetUserPassword, setUserRoles, updateRole, updateUser } from "@/platform/identity/admin";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const ids = (f: FormData, k: string) => f.getAll(k).map(String);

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

export async function saveUserAction(_p: Result, form: FormData): Promise<Result> {
  const a = await actor();
  const id = str(form, "id");
  try {
    await updateUser(a, id, { name: str(form, "name"), isActive: form.get("active") === "yes" });
    await setUserRoles(a, id, ids(form, "roleIds"));
  } catch (err) {
    return failure(err);
  }
  revalidatePath("/settings/users");
  return { ok: true, message: "Saved." };
}

export async function resetPasswordAction(_p: Result, form: FormData): Promise<Result> {
  const a = await actor();
  try {
    await resetUserPassword(a, str(form, "id"), str(form, "password"));
  } catch (err) {
    return failure(err);
  }
  return { ok: true, message: "Password reset. They must choose a new one when they sign in, and were signed out everywhere." };
}

export async function saveRoleAction(_p: Result, form: FormData): Promise<Result> {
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
  return { ok: true, message: "Saved." };
}

export async function deleteRoleAction(_p: Result, form: FormData): Promise<Result> {
  const a = await actor();
  if (form.get("confirm") !== "yes") return { ok: false, message: "Tick the box to confirm." };
  try {
    await deleteRole(a, str(form, "id"));
  } catch (err) {
    return failure(err);
  }
  revalidatePath("/settings/roles");
  redirect("/settings/roles");
}

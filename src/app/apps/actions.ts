"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { catalogue } from "@modules/index";
import { requireSession } from "@/platform/auth/next";
import { disableModule, installModules, ModuleError, uninstallModule, upgradeModules } from "@/platform/modules/installer";
import { ForbiddenError } from "@/platform/security/authorize";

export type Result = { ok: boolean; message: string } | undefined;

function fail(err: unknown): Result {
  if (err instanceof ForbiddenError) return { ok: false, message: "You don't have permission to manage apps." };
  if (err instanceof ModuleError) return { ok: false, message: err.message };
  console.error(err);
  return { ok: false, message: "Something went wrong. Nothing was changed." };
}

const moduleName = (form: FormData) => String(form.get("module") ?? "");

/** Installs or re-enables, depending on the module's current state. */
export async function installAction(_prev: Result, form: FormData): Promise<Result> {
  const s = await requireSession();
  try {
    const plan = await installModules(s.tenantId, catalogue, [moduleName(form)], s.userId);
    revalidatePath("/apps");
    return { ok: true, message: `Done: ${plan.steps.map((x) => catalogue.get(x.name)?.label ?? x.name).join(", ")}.` };
  } catch (err) {
    return fail(err);
  }
}

export async function disableAction(_prev: Result, form: FormData): Promise<Result> {
  const s = await requireSession();
  try {
    const done = await disableModule(s.tenantId, catalogue, moduleName(form), s.userId);
    revalidatePath("/apps");
    return { ok: true, message: `Disabled: ${done.map((n) => catalogue.get(n)?.label ?? n).join(", ")}. Your data is kept.` };
  } catch (err) {
    return fail(err);
  }
}

export async function uninstallAction(_prev: Result, form: FormData): Promise<Result> {
  const s = await requireSession();
  if (form.get("confirm") !== "yes") return { ok: false, message: "Tick the box to confirm that you want to delete this data." };
  try {
    await uninstallModule(s.tenantId, catalogue, moduleName(form), s.userId);
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/apps");
  redirect("/apps");
}

/** Brings every installed app up to the version shipped in this build. */
export async function upgradeAction(_prev: Result, _form: FormData): Promise<Result> {
  const s = await requireSession();
  try {
    const done = await upgradeModules(s.tenantId, catalogue, s.userId);
    revalidatePath("/apps");
    return { ok: true, message: done.length ? `Updated: ${done.map((d) => catalogue.get(d.module)?.label ?? d.module).join(", ")}.` : "Everything is up to date." };
  } catch (err) {
    return fail(err);
  }
}

"use server";

import { revalidatePath } from "next/cache";
import { catalogue } from "@modules/index";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { FieldError, listFields, saveValues } from "@/platform/customfields/service";
import { failure, type Result } from "./result";

export async function saveCustomFieldsAction(_p: Result, form: FormData): Promise<Result> {
  const t = await getT();
  const s = await requireSession();
  const entity = String(form.get("entity") ?? "");
  const recordId = String(form.get("recordId") ?? "");
  try {
    const fields = await listFields(s, entity);
    const values: Record<string, unknown> = {};
    for (const f of fields) {
      const raw = form.get(`cf_${f.key}`);
      values[f.key] = f.type === "boolean" ? raw === "on" : raw === null ? null : String(raw);
    }
    await saveValues(s, catalogue, entity, recordId, values);
  } catch (e) {
    if (e instanceof FieldError) return { ok: false, message: e.message };
    return failure(e);
  }
  revalidatePath("/", "layout");
  return { ok: true, message: t("Saved.") };
}

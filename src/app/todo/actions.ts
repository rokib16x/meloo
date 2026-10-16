"use server";

import { revalidatePath } from "next/cache";
import { addItem, deleteItem, setDone, updateItem } from "@modules/todo/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

export async function addItemAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await addItem(s, { title: str(f, "title"), dueDate: str(f, "dueDate"), priority: Number(str(f, "priority") || 0) });
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/todo", "layout");
  return { ok: true, message: t("Added.") };
}
export async function toggleAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await setDone(s, str(f, "id"), str(f, "done") === "1").catch(() => undefined);
  revalidatePath("/todo", "layout");
}
export async function deleteItemAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await deleteItem(s, str(f, "id")).catch(() => undefined);
  revalidatePath("/todo", "layout");
}
export async function editItemAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await updateItem(s, str(f, "id"), { title: str(f, "title"), note: str(f, "note"), dueDate: str(f, "dueDate"), priority: Number(str(f, "priority") || 0) });
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/todo", "layout");
  return { ok: true, message: t("Saved.") };
}

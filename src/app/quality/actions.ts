"use server";

import { revalidatePath } from "next/cache";
import { acceptFailed, deletePoint, performCheck, savePoint } from "@modules/quality/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

async function run(work: () => Promise<unknown>, ok: string): Promise<Result> {
  try {
    await work();
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/quality", "layout");
  return { ok: true, message: ok };
}

export async function performCheckAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const r = str(f, "result");
  return run(() => performCheck(s, str(f, "id"), { result: r === "pass" || r === "fail" ? r : undefined, measured: str(f, "measured"), note: str(f, "note") }), t("Recorded."));
}
export async function acceptFailedAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => acceptFailed(s, str(f, "id"), str(f, "note")), t("Accepted."));
}
export async function savePointAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const target = str(f, "target");
  return run(() => savePoint(s, {
    id: str(f, "id") || undefined, name: str(f, "name"), productId: target.startsWith("p:") ? target.slice(2) : "", categoryId: target.startsWith("c:") ? target.slice(2) : "",
    kind: str(f, "kind") === "measure" ? "measure" : "pass_fail", normMin: str(f, "normMin"), normMax: str(f, "normMax"), unit: str(f, "unit"), instructions: str(f, "instructions"), isActive: str(f, "id") ? f.get("isActive") === "on" : true,
  }), t("Saved."));
}
export async function deletePointAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deletePoint(s, str(f, "id")), t("Deleted."));
}

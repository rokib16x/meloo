"use server";

import { revalidatePath } from "next/cache";
import { cancelRequest, createRule, decide, setRuleActive } from "@modules/approvals/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

async function run(work: () => Promise<unknown>, ok: string): Promise<Result> {
  try {
    await work();
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/approvals", "layout");
  return { ok: true, message: ok };
}

export async function decideAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => decide(s, str(f, "id"), str(f, "decision") === "approve" ? "approve" : "reject", str(f, "note")), t("Saved."));
}
export async function cancelAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => cancelRequest(s, str(f, "id")), t("Withdrawn."));
}
export async function ruleAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => createRule(s, { name: str(f, "name"), guard: str(f, "guard"), minAmount: str(f, "minAmount") || "0", approverGroup: str(f, "approverGroup"), allowSelf: f.get("allowSelf") === "on" }), t("Rule added."));
}
export async function ruleToggleAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => setRuleActive(s, str(f, "id"), str(f, "active") === "yes"), t("Saved."));
}

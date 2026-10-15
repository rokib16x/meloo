"use server";

import { revalidatePath } from "next/cache";
import { cancelRequest, createRule, decide, setRuleActive } from "@modules/approvals/service";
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
  return run(() => decide(s, str(f, "id"), str(f, "decision") === "approve" ? "approve" : "reject", str(f, "note")), "Saved.");
}
export async function cancelAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => cancelRequest(s, str(f, "id")), "Withdrawn.");
}
export async function ruleAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => createRule(s, { name: str(f, "name"), guard: str(f, "guard"), minAmount: str(f, "minAmount") || "0", approverGroup: str(f, "approverGroup"), allowSelf: f.get("allowSelf") === "on" }), "Rule added.");
}
export async function ruleToggleAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => setRuleActive(s, str(f, "id"), str(f, "active") === "yes"), "Saved.");
}

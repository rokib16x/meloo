"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { acceptQuote, addCost, createProject, rejectQuote, reverseCost, reviseQuote, saveQuote, sendQuote, setPhaseProgress, setProjectStatus, type ProjectStatus } from "@modules/interior/service";
import { invoiceInstallment } from "@modules/interior_billing/service";
import { issueToProject } from "@modules/interior_stock/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");

async function run(work: () => Promise<unknown>, ok: string, to?: () => string): Promise<Result> {
  try {
    await work();
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
  revalidatePath("/interior", "layout");
  revalidatePath("/billing", "layout");
  revalidatePath("/inventory", "layout");
  if (to) redirect(to());
  return { ok: true, message: ok };
}

export async function projectAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  let id = "";
  return run(async () => { id = (await createProject(s, { outletId: str(f, "outletId"), name: str(f, "name"), clientId: str(f, "clientId"), siteAddress: str(f, "siteAddress"), startOn: str(f, "startOn"), targetEndOn: str(f, "targetEndOn") })).id; }, t("Project opened."), () => `/interior/projects/${id}`);
}
export async function statusAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => setProjectStatus(s, str(f, "id"), str(f, "to") as ProjectStatus), t("Saved."));
}
export async function quoteSaveAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  let id = "";
  return run(
    async () => {
      const phases = JSON.parse(str(f, "phases")) as { name: string; days: string; lines: { description: string; unit: string; qty: string; unitPrice: string; unitCost: string }[] }[];
      id = (await saveQuote(s, { quoteId: str(f, "quoteId"), projectId: str(f, "projectId"), kind: (str(f, "kind") || "original") as "original", validUntil: str(f, "validUntil"), discountPct: str(f, "discountPct") || "0", taxRate: str(f, "taxRate") || "0", note: str(f, "note"), phases })).id;
    },
    t("Saved."),
    () => `/interior/quotes/${id}`,
  );
}
export async function sendAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => sendQuote(s, str(f, "id")), t("Sent."));
}
export async function rejectAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => rejectQuote(s, str(f, "id")), t("Rejected."));
}
export async function reviseAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  let id = "";
  return run(async () => { id = (await reviseQuote(s, str(f, "id"))).id; }, t("New version."), () => `/interior/quotes/${id}`);
}
export async function acceptAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  let projectId = "";
  const rows = [0, 1, 2, 3, 4, 5].map((i) => ({ label: str(f, `label${i}`), pct: str(f, `pct${i}`), trigger: str(f, `trigger${i}`) as "date", phaseSeq: str(f, `phase${i}`), dueOn: str(f, `due${i}`) })).filter((r) => r.label && r.pct);
  return run(async () => { projectId = (await acceptQuote(s, { quoteId: str(f, "id"), startOn: str(f, "startOn"), installments: rows })).id; }, t("Accepted."), () => `/interior/projects/${projectId}`);
}
export async function progressAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => setPhaseProgress(s, str(f, "phaseId"), str(f, "pct")), t("Progress saved."));
}
export async function costAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => addCost(s, { projectId: str(f, "projectId"), phaseId: str(f, "phaseId"), costDate: str(f, "costDate"), kind: str(f, "kind") as "material", description: str(f, "description"), amount: str(f, "amount"), paidVia: (str(f, "paidVia") || "cash") as "cash" }), t("Cost recorded."));
}
export async function reverseCostAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => reverseCost(s, str(f, "id")), t("Reversed."));
}
export async function invoiceAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  let id = "";
  return run(async () => { id = (await invoiceInstallment(s, str(f, "id"))).id; }, t("Invoice drafted."), () => `/billing/${id}`);
}
export async function issueAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => issueToProject(s, { projectId: str(f, "projectId"), productId: str(f, "productId"), fromLocationId: str(f, "fromLocationId"), qty: str(f, "qty") }), t("Materials issued."));
}

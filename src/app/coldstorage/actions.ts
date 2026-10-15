"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { addCharge, createContract, createRoom, deleteCharge, generateStorageInvoice, updateContract } from "@modules/coldstorage/service";
import { applyCredits } from "@modules/billing/service";
import { requireSession } from "@/platform/auth/next";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");

async function run(work: () => Promise<unknown>, ok: string, to?: string): Promise<Result> {
  try {
    await work();
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
  revalidatePath("/coldstorage", "layout");
  revalidatePath("/billing", "layout");
  if (to) redirect(to);
  return { ok: true, message: ok };
}

export async function addRoomAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => createRoom(s, { outletId: str(f, "outletId"), name: str(f, "name"), capacityKg: str(f, "capacityKg") }), "Room added.");
}
export async function createContractAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  let id = "";
  const r = await run(async () => {
    id = (await createContract(s, {
      outletId: str(f, "outletId"), clientId: str(f, "clientId"), roomId: str(f, "roomId"), mode: str(f, "mode") as "both",
      monthlyRent: str(f, "monthlyRent") || "0", discountPct: str(f, "discountPct") || "0", ratePerKgDay: str(f, "ratePerKgDay") || "0", taxRate: str(f, "taxRate") || "0",
      startDate: str(f, "startDate"), endDate: str(f, "endDate"), note: str(f, "note"),
      tags: Object.fromEntries(f.getAll("tag").map(String).filter(Boolean).map((v) => v.split(":") as [string, string])),
    })).id;
  }, "Contract created.");
  if (r && !r.ok) return r;
  redirect(`/coldstorage/${id}`);
}
export async function updateContractAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => updateContract(s, str(f, "id"), { monthlyRent: str(f, "monthlyRent"), discountPct: str(f, "discountPct"), ratePerKgDay: str(f, "ratePerKgDay"), taxRate: str(f, "taxRate"), endDate: str(f, "endDate") || null, ended: f.get("ended") === "yes" }), "Saved. New rates apply to future bills only.");
}
export async function addChargeAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => addCharge(s, { contractId: str(f, "contractId"), date: str(f, "date"), label: str(f, "label"), amount: str(f, "amount") }), "Charge added; it goes on the next invoice.");
}
export async function deleteChargeAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => deleteCharge(s, str(f, "id")), "Removed.");
}
export async function billMonthAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const month = str(f, "month"); // YYYY-MM
  let to = "";
  const r = await run(async () => {
    to = `/billing/${(await generateStorageInvoice(s, { contractId: str(f, "contractId"), periodStart: `${month}-01`, termsDays: Number(str(f, "termsDays") || 0) })).invoice.id}`;
  }, "Invoice drafted.");
  if (r && !r.ok) return r;
  redirect(to);
}
export async function applyAdvancesAction(_p: Result, f: FormData) {
  const s = await requireSession();
  let applied = "0";
  const r = await run(async () => {
    applied = await applyCredits(s, str(f, "invoiceId"));
  }, "");
  return r && !r.ok ? r : { ok: true, message: Number(applied) > 0 ? `Applied ${applied} from the client's advance payments.` : "No unapplied payments from this client." };
}

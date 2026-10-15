"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { completeTrip, createVehicle, deleteDraftTrip, giveAdvance, payCrew, saveTrip, updateVehicle } from "@modules/fleet/service";
import { getT } from "@/i18n/server";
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
  revalidatePath("/fleet", "layout");
  revalidatePath("/billing", "layout");
  if (to) redirect(to);
  return { ok: true, message: ok };
}

export async function addVehicleAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => createVehicle(s, { outletId: str(f, "outletId"), regNo: str(f, "regNo"), name: str(f, "name"), capacityKg: str(f, "capacityKg"), purchaseCost: str(f, "purchaseCost") || "0", purchasedOn: str(f, "purchasedOn") }), t("Van added."));
}
export async function toggleVehicleAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => updateVehicle(s, str(f, "id"), { sold: f.get("sold") === "yes" }), t("Saved."));
}

export async function saveTripAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  let id = str(f, "id");
  const costKinds = f.getAll("costKind").map(String);
  const costAmounts = f.getAll("costAmount").map(String);
  const costPaidBy = f.getAll("costPaidBy").map(String);
  const costs = costKinds.map((k, i) => ({ kind: k as "fuel", amount: costAmounts[i] ?? "", paidBy: (costPaidBy[i] === "client" ? "client" : "company") as "company" })).filter((c) => c.amount.trim());
  const crewParty = f.getAll("crewParty").map(String);
  const crewRole = f.getAll("crewRole").map(String);
  const crewAmount = f.getAll("crewAmount").map(String);
  const crewAdv = f.getAll("crewAdvance").map(String);
  const crew = crewParty.map((p, i) => ({ partyId: p, role: (crewRole[i] === "helper" ? "helper" : "driver") as "driver", amount: crewAmount[i] ?? "", advanceDeducted: crewAdv[i] || "0" })).filter((c) => c.partyId && c.amount.trim());
  const r = await run(async () => {
    id = (await saveTrip(s, { id, outletId: str(f, "outletId"), vehicleId: str(f, "vehicleId"), clientId: str(f, "clientId"), route: str(f, "route"), tripDate: str(f, "tripDate"), price: str(f, "price") || "0", taxRate: str(f, "taxRate") || "0", note: str(f, "note"), costs, crew })).id;
  }, t("Draft saved."));
  if (r && !r.ok) return r;
  if (!str(f, "id")) redirect(`/fleet/trips/${id}`);
  return r;
}
export async function completeTripAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => completeTrip(s, str(f, "id"), { paidJournalId: str(f, "journalId") || undefined }), t("Trip completed and booked."));
}
export async function deleteTripAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteDraftTrip(s, str(f, "id")), t("Deleted."), "/fleet/trips");
}
export async function advanceAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => giveAdvance(s, { partyId: str(f, "partyId"), amount: str(f, "amount"), date: str(f, "date"), journalId: str(f, "journalId"), outletId: str(f, "outletId"), note: str(f, "note") }), t("Advance recorded."));
}
export async function payCrewAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => payCrew(s, { partyId: str(f, "partyId"), amount: str(f, "amount"), date: str(f, "date"), journalId: str(f, "journalId"), outletId: str(f, "outletId") }), t("Payment recorded."));
}

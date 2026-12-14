"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  addLine, addModifier, advanceTicket, archiveTable, setTicketStatus, attachGroup, createModifierGroup, createTable, deleteFloor, moveTab, saveFloor, saveLayout, updateTable, openTab, payTab, saveRecipe, saveServiceCharge, sendToKitchen, setLineQty, setStation, voidLine, voidTab,
} from "@modules/restaurant/service";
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
  revalidatePath("/restaurant", "layout");
  revalidatePath("/pos", "layout");
  revalidatePath("/inventory", "layout");
  if (to) redirect(to);
  return { ok: true, message: ok };
}

// ---- floor and setup (forms)
export async function openTabAction(_p: Result, f: FormData) {
  const s = await requireSession();
  let id = "";
  const r = await run(async () => { id = (await openTab(s, { outletId: str(f, "outletId"), tableId: str(f, "tableId"), guests: str(f, "guests") || "1" })).id; }, "Tab opened.");
  if (r && !r.ok) return r;
  redirect(`/restaurant/tabs/${id}`);
}
export async function addTableAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => createTable(s, { outletId: str(f, "outletId"), name: str(f, "name"), seats: str(f, "seats") || "2", floorId: str(f, "floorId") }), t("Table added."));
}
export async function addGroupAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => createModifierGroup(s, { name: str(f, "name"), minSelect: str(f, "minSelect") || "0", maxSelect: str(f, "maxSelect") || "1" }), t("Group added."));
}
export async function addOptionAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  const ing = str(f, "ingredientId");
  return run(() => addModifier(s, { groupId: str(f, "groupId"), name: str(f, "name"), extraPrice: str(f, "extraPrice") || "0", ingredients: ing ? [{ productId: ing, qty: str(f, "ingredientQty") || "1" }] : [] }), t("Option added."));
}
export async function attachGroupAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => attachGroup(s, str(f, "productId"), str(f, "groupId")), t("Choices attached."));
}
export async function stationAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => setStation(s, str(f, "productId"), str(f, "station") as "bar"), t("Station saved."));
}
export async function recipeAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  const lines = [0, 1, 2, 3, 4, 5].map((i) => ({ productId: str(f, `ing${i}`), qty: str(f, `qty${i}`) })).filter((l) => l.productId && l.qty);
  return run(() => saveRecipe(s, { productId: str(f, "productId"), yieldQty: str(f, "yieldQty") || "1", lines }), t("Recipe saved."));
}

// ---- the tab screen (called from client code; each returns a message or ok)
type Out = { ok: true } | { ok: false; message: string };
async function call(work: () => Promise<unknown>): Promise<Out> {
  const t = await getT();
  try {
    await work();
  } catch (e) {
    const r = failure(e);
    return { ok: false, message: r?.message ?? t("Something went wrong.") };
  }
  revalidatePath("/restaurant", "layout");
  revalidatePath("/inventory", "layout");
  return { ok: true };
}
export async function addLineAction(input: { tabId: string; productId: string; modifierIds: string[]; note?: string }): Promise<Out> {
  const s = await requireSession();
  return call(() => addLine(s, input));
}
export async function qtyAction(lineId: string, qty: string): Promise<Out> {
  const s = await requireSession();
  return call(() => setLineQty(s, lineId, qty));
}
export async function voidLineAction(lineId: string): Promise<Out> {
  const s = await requireSession();
  return call(() => voidLine(s, lineId));
}
export async function sendAction(tabId: string): Promise<Out> {
  const s = await requireSession();
  return call(() => sendToKitchen(s, tabId));
}
export async function moveAction(tabId: string, tableId: string): Promise<Out> {
  const s = await requireSession();
  return call(() => moveTab(s, tabId, tableId));
}
export async function voidTabAction(tabId: string): Promise<Out> {
  const s = await requireSession();
  const r = await call(() => voidTab(s, tabId));
  if (r.ok) redirect("/restaurant");
  return r;
}
export async function payAction(input: { tabId: string; sessionId: string; method: "cash" | "card" | "mobile"; amount: string; lineIds?: string[] }): Promise<Out> {
  const s = await requireSession();
  return call(() => payTab(s, { tabId: input.tabId, sessionId: input.sessionId, lineIds: input.lineIds?.length ? input.lineIds : undefined, payments: [{ method: input.method, amount: input.amount }] }));
}
export async function dragTicketAction(ticketId: string, to: string): Promise<{ ok: boolean }> {
  const s = await requireSession();
  try {
    await setTicketStatus(s, ticketId, to as "new");
  } catch {
    return { ok: false };
  }
  revalidatePath("/restaurant", "layout");
  return { ok: true };
}
export async function advanceAction(ticketId: string): Promise<Out> {
  const s = await requireSession();
  return call(() => advanceTicket(s, ticketId));
}

export async function serviceChargeAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveServiceCharge(s, { pct: str(f, "pct") || "0", productId: str(f, "productId") }), t("Saved."));
}

// ---- the floor plan (called from the plan's edit mode)
export async function saveTableAction(id: string, edit: { name?: string; seats?: number; shape?: "square" | "round"; color?: number; width?: number; height?: number; floorId?: string | null }): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => updateTable(s, id, edit), t("Saved."));
}
export async function saveLayoutAction(items: { id: string; x: number; y: number; w?: number; h?: number }[]): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveLayout(s, items), t("Layout saved."));
}
export async function addTableToFloorAction(outletId: string, floorId: string | null, name: string, seats: number): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => createTable(s, { outletId, floorId, name, seats }), t("Table added."));
}
export async function archiveTableAction(id: string): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => archiveTable(s, id), t("Table removed."));
}
export async function saveFloorAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveFloor(s, { id: str(f, "id") || undefined, outletId: str(f, "outletId") || undefined, name: str(f, "name") }), t("Saved."));
}
export async function deleteFloorAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteFloor(s, str(f, "id")), t("Deleted."));
}

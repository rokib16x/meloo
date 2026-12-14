"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cancelSalesOrder, chooseOptionalLine, confirmSalesOrder, deleteSalesOrder, deleteSalesTemplate, quoteFromTemplate, saveSalesOrder, saveTemplateFromQuote } from "@modules/sales/service";
import { createDelivery, deleteDraftDelivery, validateDelivery } from "@modules/sales_stock/service";
import { setCreditLimit, setCreditSettings } from "@modules/sales/credit";
import { setSalesTarget } from "@modules/sales/targets";
import { deleteCommissionPlan, saveCommissionPlan } from "@modules/sales/commission";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { failure, type Result } from "../ui/result";
import { runBulk } from "../ui/bulk";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");

function lines(f: FormData) {
  try {
    const rows = JSON.parse(str(f, "lines")) as { productId: string; qty: string; price: string; discount?: string; taxRate: string; optional?: boolean }[];
    // An empty price means "use the price list": the server prices it for this customer.
    return rows.map((r) => ({ productId: r.productId, qty: r.qty, unitPrice: r.price.trim() === "" ? undefined : r.price, discountPct: r.discount ?? "0", taxRate: r.taxRate, optional: !!r.optional }));
  } catch {
    return [];
  }
}

export async function saveOrderAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const o = await saveSalesOrder(s, { id: str(f, "id"), outletId: str(f, "outletId"), customerId: str(f, "customerId"), validUntil: str(f, "validUntil"), note: str(f, "note"), tags: Object.fromEntries(f.getAll("tag").map(String).filter(Boolean).map((v) => v.split(":") as [string, string])), lines: lines(f), labels: labels(f) });
    revalidatePath("/sales");
    if (!str(f, "id")) redirect(`/sales/${o.id}`);
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
  return { ok: true, message: t("Saved.") };
}

function labels(f: FormData) {
  try {
    const rows = JSON.parse(str(f, "labels") || "[]") as { kind: "section" | "note"; text: string; before: number }[];
    return rows.map((r) => ({ kind: r.kind, text: r.text, before: Number(r.before) || 0 }));
  } catch {
    return [];
  }
}

async function run(work: () => Promise<unknown>, ok: string, to?: string): Promise<Result> {
  try {
    await work();
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/sales", "layout");
  if (to) redirect(to);
  return { ok: true, message: ok };
}

export async function confirmOrderAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => confirmSalesOrder(s, str(f, "id")), t("Order confirmed."));
}
/** Confirm every ticked quote; each goes through the same checks as its own Confirm button. */
export async function confirmOrdersBulk(ids: string[]): Promise<Result> {
  const s = await requireSession();
  const r = await runBulk(ids, (id) => confirmSalesOrder(s, id));
  revalidatePath("/sales", "layout");
  return r;
}
export async function cancelOrderAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => cancelSalesOrder(s, str(f, "id")), t("Order cancelled."));
}
export async function deleteOrderAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteSalesOrder(s, str(f, "id")), t("Deleted."), "/sales");
}

export async function createDeliveryAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const rows: { orderLineId: string; qty: string }[] = [];
  for (const id of f.getAll("lineId").map(String)) {
    const qty = str(f, `qty:${id}`).trim();
    if (qty && Number(qty) !== 0) rows.push({ orderLineId: id, qty });
  }
  return run(() => createDelivery(s, { orderId: str(f, "orderId"), locationId: str(f, "locationId"), strategy: str(f, "strategy") === "fifo" ? "fifo" : "fefo", lines: rows }), t("Delivery drafted. Validate it when the goods leave."));
}
export async function validateDeliveryAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => validateDelivery(s, str(f, "id")), t("Goods delivered out of stock."));
}
export async function deleteDeliveryAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteDraftDelivery(s, str(f, "id")), t("Draft delivery deleted."));
}

export async function chooseOptionalAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await chooseOptionalLine(s, str(f, "lineId"));
  revalidatePath("/sales", "layout");
}

export async function saveTemplateAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await saveTemplateFromQuote(s, str(f, "orderId"), { name: str(f, "name"), validityDays: str(f, "validityDays") ? Number(str(f, "validityDays")) : undefined });
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/sales", "layout");
  return { ok: true, message: t("Saved as a template.") };
}

export async function quoteFromTemplateAction(f: FormData): Promise<void> {
  const s = await requireSession();
  const t = await getT();
  let id: string;
  try {
    id = (await quoteFromTemplate(s, { templateId: str(f, "templateId"), customerId: str(f, "customerId"), outletId: str(f, "outletId") })).id;
  } catch (e) {
    redirect(`/sales/templates?error=${encodeURIComponent(failure(e)?.message ?? t("Something went wrong."))}`);
  }
  redirect(`/sales/${id}`);
}

export async function deleteTemplateAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await deleteSalesTemplate(s, str(f, "id"));
  revalidatePath("/sales/templates");
}

export async function shareQuoteAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const { shareQuote } = await import("@modules/sales/share");
    const r = await shareQuote(s, str(f, "orderId"));
    return { ok: true, message: t("Link (valid {days} days, shown once): {url}", { days: r.expiresInDays, url: `${(process.env.MELOO_BASE_URL ?? "http://localhost:3001").replace(/\/+$/, "")}${r.path}` }) };
  } catch (e) {
    return failure(e);
  }
}

// ---------------------------------------------------------------- credit and targets

export async function setCreditLimitAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await setCreditLimit(s, { customerId: str(f, "customerId"), limit: str(f, "limit"), mode: str(f, "mode") as "block" | "warn" | "" });
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/sales", "layout");
  return { ok: true, message: t("Saved.") };
}
export async function setCreditSettingsAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await setCreditSettings(s, { defaultLimit: str(f, "defaultLimit"), mode: str(f, "mode") === "warn" ? "warn" : "block" });
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/sales", "layout");
  return { ok: true, message: t("Saved.") };
}
export async function setTargetAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await setSalesTarget(s, { userId: str(f, "userId"), month: str(f, "month"), amount: str(f, "amount") });
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/sales", "layout");
  return { ok: true, message: t("Saved.") };
}

export async function saveCommissionPlanAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await saveCommissionPlan(s, { id: str(f, "id") || undefined, name: str(f, "name"), rate: str(f, "rate"), basis: str(f, "basis") === "delivered" ? "delivered" : "ordered", memberIds: f.getAll("memberId").map(String), isActive: f.has("id") ? f.get("isActive") === "on" : undefined });
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/sales", "layout");
  return { ok: true, message: t("Saved.") };
}
export async function deleteCommissionPlanAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await deleteCommissionPlan(s, str(f, "id"));
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/sales", "layout");
  return { ok: true, message: t("Deleted.") };
}

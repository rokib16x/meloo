"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { setCashRounding, saveDraftPayment, postDraftPayments, deleteDraftPayment, markPaymentSent, type PaymentMethod, cancelInvoice, cancelPayment, draftCreditNote, refundCredit, useCredit, sendInvoice, deleteDraftInvoice, postInvoice, registerPayment, getInvoice, saveInvoice, saveTax, saveTaxGroup, registerBatchPayments, createFiscalPosition, assignFiscalPosition, sendFollowup, takeEarlyDiscount, saveWithholding, setWithholdingActive, saveTerm, setTaxActive, setTermActive, unallocate, type InvoiceKind } from "@modules/billing/service";
import { saveCompany } from "@modules/billing/mushak";
import { sendAllStatements, sendStatement } from "@modules/billing/statement";
import { invoiceSalesOrder } from "@modules/sales_billing/service";
import { billPurchaseOrder } from "@modules/purchase_billing/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { UserError } from "@/platform/errors";
import { failure, type Result } from "../ui/result";
import { runBulk } from "../ui/bulk";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");

function lines(f: FormData) {
  try {
    const rows = JSON.parse(str(f, "lines")) as { productId: string; description?: string; qty: string; price: string; taxRate: string; discount?: string; analytic?: Record<string, { valueId: string; share: string }[]> }[];
    const gross = f.get("pricesIncludeTax") === "on";
    return rows.map((r) => {
      // One tag at 100% is the line's tag; several (or a share under 100) is a split, checked when saved.
      const tags: Record<string, string> = {};
      const split: Record<string, { valueId: string; share: string }[]> = {};
      for (const [dim, parts] of Object.entries(r.analytic ?? {})) {
        if (!parts.length) continue;
        if (parts.length === 1 && parts[0]!.valueId && Number(parts[0]!.share) === 100) tags[dim] = parts[0]!.valueId;
        else split[dim] = parts;
      }
      return { productId: r.productId, description: r.productId ? undefined : r.description, qty: r.qty, unitPrice: r.price, taxRate: r.taxRate, discountPct: r.discount ?? "0", priceIncludesTax: gross, tags, split };
    });
  } catch {
    return [];
  }
}

/** `split:<dimension>` fields from the tag-or-split control. */
function splits(f: FormData): Record<string, { valueId: string; share: string }[]> {
  const out: Record<string, { valueId: string; share: string }[]> = {};
  for (const [k, v] of f.entries()) {
    if (!k.startsWith("split:")) continue;
    try {
      out[k.slice(6)] = JSON.parse(String(v));
    } catch {
      /* a broken field is no split */
    }
  }
  return out;
}

async function run(work: () => Promise<unknown>, ok: string, to?: string): Promise<Result> {
  try {
    await work();
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
  revalidatePath("/billing", "layout");
  revalidatePath("/sales", "layout");
  revalidatePath("/purchase", "layout");
  if (to) redirect(to);
  return { ok: true, message: ok };
}

export async function saveInvoiceAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  let id = str(f, "id");
  const r = await run(async () => {
    const inv = await saveInvoice(s, {
      id,
      kind: str(f, "kind") as InvoiceKind,
      outletId: str(f, "outletId"),
      partyId: str(f, "partyId"),
      invoiceDate: str(f, "invoiceDate"),
      accountingDate: str(f, "accountingDate"),
      salespersonId: str(f, "salespersonId"),
      deliveryAddress: str(f, "deliveryAddress"),
      incoterm: str(f, "incoterm") as never,
      incotermPlace: str(f, "incotermPlace"),
      noRounding: f.get("noRounding") === "on",
      termsDays: Number(str(f, "termsDays") || 0),
      termId: str(f, "termId"),
      currency: str(f, "currency"),
      fxRate: str(f, "fxRate"),
      ref: str(f, "ref"),
      note: str(f, "note"),
      originalInvoiceId: str(f, "originalInvoiceId"),
      tags: Object.fromEntries(f.getAll("tag").map(String).filter(Boolean).map((v) => v.split(":") as [string, string])),
      split: splits(f),
      lines: lines(f),
    });
    id = inv.id;
  }, t("Draft saved."));
  if (r && !r.ok) return r;
  if (!str(f, "id")) redirect(`/billing/${id}`);
  return r;
}
export async function postInvoiceAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => postInvoice(s, str(f, "id")), t("Posted."));
}
/** Post every ticked draft; each goes through the same checks and numbering as its own Post button. */
export async function postInvoicesBulk(ids: string[]): Promise<Result> {
  const s = await requireSession();
  const r = await runBulk(ids, (id) => postInvoice(s, id));
  revalidatePath("/billing", "layout");
  revalidatePath("/accounting", "layout");
  return r;
}
/** Email the invoice to the customer (or the address typed). */
export async function sendInvoiceAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  let to = "";
  const r = await run(async () => { to = (await sendInvoice(s, str(f, "id"), { to: str(f, "to"), message: str(f, "message") })).to; }, "");
  return r?.ok ? { ok: true, message: t("Sent to {email}.", { email: to }) } : r;
}
/** Email every ticked posted customer invoice to its customer's own address. */
export async function sendInvoicesBulk(ids: string[]): Promise<Result> {
  const s = await requireSession();
  const r = await runBulk(ids, (id) => sendInvoice(s, id));
  revalidatePath("/billing", "layout");
  return r;
}
/** Draft a credit note for this invoice and open it. */
export async function creditNoteAction(_p: Result, f: FormData) {
  const s = await requireSession();
  let id = "";
  const r = await run(async () => { id = (await draftCreditNote(s, str(f, "id"), { reason: str(f, "reason"), date: str(f, "date") })).id; }, "");
  if (r?.ok) redirect(`/billing/${id}`);
  return r;
}
/** Use a credit note's open credit on another invoice of the same partner. */
export async function useCreditAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(async () => {
    const used = await useCredit(s, { creditNoteId: str(f, "id"), invoiceId: str(f, "invoiceId"), amount: str(f, "amount") || undefined });
    return used;
  }, t("Credit used."));
}
/** Pay a credit note's open credit back to the customer (or receive it from the supplier). */
export async function refundCreditAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => refundCredit(s, { creditNoteId: str(f, "id"), journalId: str(f, "journalId"), date: str(f, "date"), amount: str(f, "amount") || undefined, ref: str(f, "ref") }), t("Refund recorded."));
}
export async function cancelInvoiceAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => cancelInvoice(s, str(f, "id")), t("Cancelled and reversed in the books."));
}
export async function deleteInvoiceAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteDraftInvoice(s, str(f, "id")), t("Deleted."), "/billing");
}
export async function invoiceOrderAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  let to = "";
  const r = await run(async () => {
    to = `/billing/${(await invoiceSalesOrder(s, str(f, "orderId"))).id}`;
  }, t("Invoice drafted."));
  if (r && !r.ok) return r;
  redirect(to);
}
export async function billOrderAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  let to = "";
  const r = await run(async () => {
    to = `/billing/${(await billPurchaseOrder(s, str(f, "orderId"), { supplierRef: str(f, "supplierRef") || undefined })).id}`;
  }, t("Bill drafted."));
  if (r && !r.ok) return r;
  redirect(to);
}

export async function registerPaymentAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const invoiceId = str(f, "invoiceId");
  return run(
    async () => {
      // Paying one invoice means paying in that invoice's currency.
      const currency = str(f, "currency") || (invoiceId ? ((await getInvoice(s, invoiceId)).currency ?? "") : "");
      const input = {
        currency,
        fxRate: str(f, "fxRate"),
        kind: (str(f, "kind") === "out" ? "out" : "in") as "in" | "out",
        partyId: str(f, "partyId"),
        amount: str(f, "amount"),
        date: str(f, "date"),
        journalId: str(f, "journalId"),
        outletId: str(f, "outletId"),
        ref: str(f, "ref"),
        allocations: invoiceId ? [{ invoiceId, amount: str(f, "amount") }] : [],
        autoApply: !invoiceId && f.get("autoApply") === "yes",
        withholdingCategoryId: str(f, "withholdingCategoryId"),
        method: str(f, "method") as PaymentMethod | "",
        chequeNumber: str(f, "chequeNumber"),
        writeOffAccountId: invoiceId && f.get("difference") === "writeoff" ? str(f, "writeOffAccountId") : "",
        writeOffLabel: str(f, "writeOffLabel"),
      };
      if (invoiceId && f.get("difference") === "writeoff" && !input.writeOffAccountId) throw new UserError(t("Choose the account to write the difference off to."));
      // The second button keeps it as a draft: no number and no ledger entry until it is posted.
      if (f.get("draft") === "1") await saveDraftPayment(s, input);
      else await registerPayment(s, input);
    },
    f.get("draft") === "1" ? t("Draft saved. Post it from the payments list.") : t("Payment recorded."),
    str(f, "after") || undefined,
  );
}
export async function unapplyAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => unallocate(s, str(f, "id")), t("Un-applied."));
}
export async function cancelPaymentAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => cancelPayment(s, str(f, "id")), t("Payment cancelled."));
}

export async function saveTaxAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  const scope = str(f, "scope");
  return run(() => saveTax(s, { name: str(f, "name"), rate: str(f, "rate"), scope: scope === "sales" || scope === "purchase" ? scope : "both" }), t("Tax added."));
}
export async function saveTaxGroupAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  const scope = str(f, "scope");
  return run(() => saveTaxGroup(s, { name: str(f, "name"), scope: scope === "sales" || scope === "purchase" ? scope : "both", compound: str(f, "compound") === "yes", memberIds: f.getAll("members").map(String) }), t("Tax group added."));
}
export async function saveTermAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  // Instalments are typed one per line as "percent days", for example "30 0" and "70 30".
  const lines = str(f, "instalments").split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const [pct = "", days = ""] = l.split(/[\s,;:]+/); return { pct, days: Number(days) }; });
  return run(() => saveTerm(s, { name: str(f, "name"), days: str(f, "days") === "" ? undefined : Number(str(f, "days")), lines: lines.length ? lines : undefined, discountPct: str(f, "discountPct") || undefined, discountDays: str(f, "discountDays") ? Number(str(f, "discountDays")) : undefined }), t("Payment terms added."));
}
export async function toggleTaxAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await setTaxActive(s, str(f, "id"), str(f, "active") === "yes");
  revalidatePath("/billing", "layout");
}
export async function toggleTermAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await setTermActive(s, str(f, "id"), str(f, "active") === "yes");
  revalidatePath("/billing", "layout");
}

export async function sendFollowupAction(f: FormData): Promise<void> {
  const s = await requireSession();
  try {
    await sendFollowup(s, str(f, "partyId"));
  } catch (e) {
    if (e instanceof UserError) redirect(`/billing/followups?error=${encodeURIComponent(e.message)}`);
    throw e;
  }
  redirect("/billing/followups?sent=1");
}

export async function batchPayAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const r = await registerBatchPayments(s, { kind: str(f, "kind") === "in" ? "in" : "out", date: str(f, "date"), journalId: str(f, "journalId"), outletId: str(f, "outletId"), invoiceIds: f.getAll("invoiceIds").map(String) });
    revalidatePath("/billing", "layout");
    return { ok: true, message: r.payments === 1 ? t("1 payment recorded, {total} in total.", { total: r.total }) : t("{n} payments recorded, {total} in total.", { n: r.payments, total: r.total }) };
  } catch (e) {
    return failure(e);
  }
}

export async function createPositionAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const mappings = str(f, "mappings").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const [from = "", to = ""] = l.split(/\s*(?:=|>|->)\s*/);
    return { from: from.replace("%", ""), to: to.replace("%", "") };
  });
  return run(() => createFiscalPosition(s, { name: str(f, "name"), mappings }), t("Fiscal position added."));
}

export async function assignPositionAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await assignFiscalPosition(s, str(f, "partyId"), str(f, "positionId") || null);
  revalidatePath("/billing/settings");
}

export async function revalueAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const { revalueForeignBalances } = await import("@modules/billing/revaluation");
    const r = await revalueForeignBalances(s, { asOf: str(f, "asOf") });
    revalidatePath("/billing", "layout");
    return { ok: true, message: Number(r.net) >= 0 ? t("Done. {n} balance(s) revalued; net gain {amount}. It reverses the next day.", { n: r.lines, amount: r.net.replace("-", "") }) : t("Done. {n} balance(s) revalued; net loss {amount}. It reverses the next day.", { n: r.lines, amount: r.net.replace("-", "") }) };
  } catch (e) {
    return failure(e);
  }
}

export async function takeDiscountAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => takeEarlyDiscount(s, str(f, "id")), t("Early-payment discount applied."));
}

export async function saveWithholdingAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const scope = str(f, "scope");
  return run(() => saveWithholding(s, { name: str(f, "name"), rate: str(f, "rate"), scope: scope === "sales" || scope === "both" ? scope : "purchase" }), t("Withholding tax added."));
}
export async function toggleWithholdingAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await setWithholdingActive(s, str(f, "id"), str(f, "active") === "yes");
  revalidatePath("/billing", "layout");
}

export async function sendStatementAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => sendStatement(s, str(f, "id"), { from: str(f, "from"), to: str(f, "to") }), t("Statement queued to send."));
}
export async function sendAllStatementsAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const r = await sendAllStatements(s, { from: str(f, "from"), to: str(f, "to") });
    return { ok: true, message: t("{sent} statements queued. {skipped} customers have no email address.", { sent: r.sent, skipped: r.noEmail }) };
  } catch (e) {
    return failure(e);
  }
}

export async function saveCompanyAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveCompany(s, { legalName: str(f, "legalName"), bin: str(f, "bin"), address: str(f, "address"), phone: str(f, "phone"), email: str(f, "email") }), t("Saved."));
}

export async function cashRoundingAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => setCashRounding(s, str(f, "step"), (str(f, "rule") || "half_up") as "half_up" | "up" | "down"), t("Saved."));
}
export async function postDraftPaymentsAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => postDraftPayments(s, f.getAll("id").map(String)), t("Posted."));
}
export async function deleteDraftPaymentAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteDraftPayment(s, str(f, "id")), t("Draft removed."));
}
export async function markPaymentSentAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  const sent = str(f, "sent") === "1";
  return run(() => markPaymentSent(s, str(f, "id"), sent), sent ? t("Marked as sent.") : t("Sent mark taken off."));
}

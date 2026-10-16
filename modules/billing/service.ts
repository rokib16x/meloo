import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, decimal, isoDate, percent, quantity, unitPrice, uuid } from "@/platform/data/validate";
import { emit } from "@/platform/events";
import { queueMail } from "@/platform/mail/outbox";
import { renderMail } from "@/platform/mail/templates";
import { redactRows } from "@/platform/security/fields";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import { assertCan, assertCanActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { mapLedgerError, postSystemEntryTx, reverseSystemEntryTx, settingsTx } from "../accounting/service";
import type { Party } from "../contacts/service";
import { baseCurrencyTx, rateOnTx } from "../accounting/currency";
import type { Product } from "../catalog/service";

const INVOICE = "billing.invoice";
const PAYMENT = "billing.payment";

export type InvoiceKind = "out_invoice" | "in_bill" | "out_refund" | "in_refund";
const PREFIX: Record<InvoiceKind, string> = { out_invoice: "INV", out_refund: "CN", in_bill: "BILL", in_refund: "DN" };
const isOut = (k: InvoiceKind) => k === "out_invoice" || k === "out_refund";
const isRefund = (k: InvoiceKind) => k === "out_refund" || k === "in_refund";
const DEBIT_NORMAL: Record<InvoiceKind, boolean> = { out_invoice: true, in_refund: true, in_bill: false, out_refund: false };

export interface Invoice {
  id: string;
  outlet_id: string;
  kind: InvoiceKind;
  number: string | null;
  status: "draft" | "posted" | "cancelled";
  party_id: string;
  invoice_date: string;
  due_date: string;
  /** The payment term it was issued under, and the early-payment discount that came with it. */
  term_id: string | null;
  discount_pct: string;
  discount_until: string | null;
  ref: string | null;
  note: string | null;
  source_type: string | null;
  source_id: string | null;
  original_invoice_id: string | null;
  tags: Record<string, string>;
  subtotal: string;
  tax_total: string;
  total: string;
  /** Currency code of the amounts, or null for the company's base currency. */
  currency: string | null;
  /** Base currency per one unit of the document's currency (1 for base). */
  fx_rate: string;
  move_id: string | null;
  created_by: string;
  posted_at: string | null;
}
export interface InvoiceLine {
  id: string;
  seq: number;
  product_id: string | null;
  description: string;
  account_id: string;
  qty: string;
  unit_price: string;
  discount_pct: string;
  tax_rate: string;
  line_subtotal: string;
  tax_amount: string;
  tags: Record<string, string>;
  source_line_id: string | null;
}
export interface Allocation {
  id: string;
  invoice_id: string;
  payment_id: string | null;
  refund_id: string | null;
  amount: string;
  allocated_on: string;
  from_number: string;
}
export interface InvoiceView extends Invoice {
  party_name: string;
  lines: InvoiceLine[];
  allocations: Allocation[];
  paid: string;
  residual: string;
}
export interface Payment {
  id: string;
  outlet_id: string;
  kind: "in" | "out";
  number: string;
  status: "posted" | "cancelled";
  party_id: string;
  journal_id: string;
  payment_date: string;
  amount: string;
  currency: string | null;
  fx_rate: string;
  ref: string | null;
  memo: string | null;
  move_id: string;
  withholding_category_id: string | null;
  /** Held back from this payment, in the payment's currency. */
  withholding_amount: string;
}

// ---------------------------------------------------------------- input

const tagMap = z.record(z.string().uuid(), z.string().uuid()).default({});
const lineInput = z.object({
  productId: z.string().uuid().nullable().optional().or(z.literal("").transform(() => null)),
  description: z.string().trim().max(300).optional(),
  accountId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  qty: quantity,
  unitPrice,
  discountPct: percent.default("0"),
  taxRate: percent.default("0"),
  /** The price already contains the tax; the net price is worked out from it. */
  priceIncludesTax: z.boolean().default(false),
  tags: tagMap.optional(),
  sourceLineId: z.string().uuid().optional(),
});
const invoiceInput = z.object({
  id: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  kind: z.enum(["out_invoice", "in_bill", "out_refund", "in_refund"]),
  outletId: uuid("Choose the outlet."),
  partyId: uuid("Choose a customer or supplier."),
  invoiceDate: isoDate,
  dueDate: isoDate.optional().or(z.literal("").transform(() => undefined)),
  termsDays: z.coerce.number().int().min(0).max(365).default(0),
  /** A named payment term: instalments and an early-payment discount come from it. Takes precedence over termsDays. */
  termId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  /** Three-letter code of a foreign currency; leave out for the base currency. */
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).optional().or(z.literal("").transform(() => undefined)),
  /** Base currency per one unit of the currency; left out, the latest rate on the invoice date is used. */
  fxRate: z.string().trim().regex(/^\d{1,12}(\.\d{1,8})?$/, "Enter the exchange rate as a number like 110.25.").optional().or(z.literal("").transform(() => undefined)),
  ref: z.string().trim().max(100).optional(),
  note: z.string().trim().max(2000).optional(),
  originalInvoiceId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  tags: tagMap.optional(),
  sourceType: z.string().max(40).optional(),
  sourceId: z.string().uuid().optional(),
  lines: z.array(lineInput).min(1, "Add at least one line.").max(300),
});
export type InvoiceInput = z.input<typeof invoiceInput>;

function friendly(err: unknown): never {
  const msg = String((err as Error)?.message ?? "");
  if (pgCode(err) === "23514") {
    if (msg.includes("exceeds what is still owed")) throw new UserError("That is more than is still owed on the invoice.");
    if (msg.includes("exceeds the amount available")) throw new UserError("That is more than the payment or credit note has left to apply.");
    if (msg.includes("only posted invoices")) throw new UserError("Only posted invoices can be settled.");
    if (msg.includes("not available")) throw new UserError("That payment or credit note isn't available.");
    if (msg.includes("posted document cannot be changed") || msg.includes("not a draft")) throw new UserError("Posted invoices can't be changed. Cancel it or issue a credit note.");
    if (msg.includes("only drafts")) throw new UserError("Posted invoices can't be deleted. Cancel it or issue a credit note.");
    if (msg.includes("due_date")) throw new UserError("The due date can't be before the invoice date.");
    if (msg.includes("qty_invoiced") || msg.includes("qty_billed")) throw new UserError("That is more than was ordered.");
  }
  if (uniqueViolation(err) !== null) throw new UserError("That number is already used.");
  return mapLedgerError(err);
}

async function party(tx: Tx, ctx: Ctx, id: string, kind: InvoiceKind): Promise<Party> {
  const p = await getRow<Party>(tx, ctx, catalogue, "contacts.party", id).catch(() => {
    throw new UserError("That customer or supplier doesn't exist or you can't use it.");
  });
  if (isOut(kind) && !p.is_customer) throw new UserError(`${p.name} isn't marked as a customer. Edit the contact first.`);
  if (!isOut(kind) && !p.is_supplier) throw new UserError(`${p.name} isn't marked as a supplier. Edit the contact first.`);
  if (!p.is_active) throw new UserError(`${p.name} is inactive.`);
  return p;
}

async function recompute(tx: Tx, id: string): Promise<void> {
  await tx.query(
    `UPDATE invoice i SET subtotal = t.s, tax_total = t.x, total = t.s + t.x, updated_at = now()
       FROM (SELECT COALESCE(sum(line_subtotal), 0) AS s, COALESCE(sum(tax_amount), 0) AS x FROM invoice_line WHERE invoice_id = $1) t
      WHERE i.id = $1`,
    [id],
  );
}

/** How much of a posted invoice is still unpaid. */
export async function residualTx(tx: Tx, invoiceId: string): Promise<string> {
  const r = await tx.query("SELECT (i.total - COALESCE((SELECT sum(amount) FROM invoice_allocation WHERE invoice_id = i.id), 0))::text AS r FROM invoice i WHERE i.id = $1", [invoiceId]);
  return r.rows[0].r as string;
}

// ---------------------------------------------------------------- drafting

export async function saveInvoice(ctx: Ctx, raw: InvoiceInput): Promise<Invoice> {
  return withTenant(ctx.tenantId, (tx) => saveInvoiceTx(tx, ctx, raw)).catch(friendly);
}

/** Same, inside a transaction the caller owns (glue modules draft invoices from orders this way). */
export async function saveInvoiceTx(tx: Tx, ctx: Ctx, raw: InvoiceInput): Promise<Invoice> {
  const d = check(invoiceInput, raw, UserError);
  await party(tx, ctx, d.partyId, d.kind);
  const settings = await settingsTx(tx);
  const defaultAccount = isOut(d.kind) ? settings.sales_income : settings.purchase_expense;
  if (!defaultAccount) throw new UserError("No default income/expense account is set. Ask an accounting manager to check Accounting settings.");

  let original: Invoice | null = null;
  if (isRefund(d.kind)) {
    if (!d.originalInvoiceId) throw new UserError("A credit note must say which invoice it corrects.");
    original = await getRow<Invoice>(tx, ctx, catalogue, INVOICE, d.originalInvoiceId).catch(() => {
      throw new UserError("The original invoice doesn't exist or you can't see it.");
    });
    if (original.status !== "posted" || original.kind !== (d.kind === "out_refund" ? "out_invoice" : "in_bill") || original.party_id !== d.partyId) {
      throw new UserError("A credit note must correct a posted invoice (or bill) of the same customer or supplier.");
    }
  }
  // A named term decides the due date (its last instalment) and carries the early-payment discount; otherwise it is days from the invoice date.
  let term: { id: string; days: number; discount_pct: string; discount_days: number } | null = null;
  if (d.termId && !isRefund(d.kind)) {
    term = (await tx.query("SELECT t.id, COALESCE((SELECT max(l.days) FROM payment_term_line l WHERE l.term_id = t.id), t.days) AS days, t.discount_pct::text, t.discount_days FROM payment_term t WHERE t.id = $1", [d.termId])).rows[0] ?? null;
    if (!term) throw new UserError("That payment term doesn't exist.");
  }
  const due = d.dueDate ?? (await tx.query("SELECT ($1::date + $2::int)::text AS d", [d.invoiceDate, term ? term.days : d.termsDays])).rows[0].d;
  if (due < d.invoiceDate) throw new UserError("The due date can't be before the invoice date.");

  // Currency: a credit note always follows the invoice it corrects; anything else uses what was asked, converted at the day's rate.
  const base = await baseCurrencyTx(tx);
  let currency: string | null = null;
  let fxRate = "1";
  if (original) {
    currency = original.currency;
    fxRate = original.fx_rate;
  } else if (d.currency && d.currency !== base) {
    const known = await tx.query("SELECT 1 FROM currency WHERE code = $1 AND is_active", [d.currency]);
    if (!known.rowCount) throw new UserError(`${d.currency} isn't set up. Add it under Accounting → Currencies.`);
    currency = d.currency;
    fxRate = d.fxRate ?? (await rateOnTx(tx, d.currency, d.invoiceDate));
    if (Number(fxRate) <= 0) throw new UserError("The exchange rate must be more than zero.");
  }
  const header = {
    currency,
    fx_rate: fxRate,
    outlet_id: d.outletId,
    party_id: d.partyId,
    invoice_date: d.invoiceDate,
    due_date: due,
    term_id: term?.id ?? null,
    discount_pct: term && Number(term.discount_pct) > 0 ? term.discount_pct : "0",
    discount_until: term && Number(term.discount_pct) > 0 ? ((await tx.query("SELECT ($1::date + $2::int)::text AS d", [d.invoiceDate, term.discount_days])).rows[0].d as string) : null,
    ref: d.ref || null,
    note: d.note || null,
    original_invoice_id: original?.id ?? null,
    tags: JSON.stringify(d.tags ?? {}),
  };
  let inv: Invoice;
  if (d.id) {
    const cur = await getRow<Invoice>(tx, ctx, catalogue, INVOICE, d.id);
    if (cur.status !== "draft") throw new UserError("Posted invoices can't be changed. Cancel it or issue a credit note.");
    if (cur.kind !== d.kind) throw new UserError("The type of a document can't be changed.");
    inv = await updateRow<Invoice>(tx, ctx, catalogue, INVOICE, d.id, header);
    await tx.query("DELETE FROM invoice_line WHERE invoice_id = $1", [d.id]);
  } else {
    inv = await insertRow<Invoice>(tx, ctx, catalogue, INVOICE, { ...header, kind: d.kind, source_type: d.sourceType ?? null, source_id: d.sourceId ?? null, created_by: ctx.userId });
  }

  const fiscal = await fiscalMapTx(tx, d.partyId);
  let seq = 0;
  for (const l of d.lines) {
    let product: Product | null = null;
    if (l.productId) {
      product = await getRow<Product>(tx, ctx, catalogue, "catalog.product", l.productId).catch(() => {
        throw new UserError("One of the products doesn't exist or you can't use it.");
      });
    }
    const description = l.description || product?.name;
    if (!description) throw new UserError("Every line needs a product or a description.");
    const net = l.priceIncludesTax ? ((await tx.query("SELECT round($1::numeric * 100 / (100 + $2::numeric), 4)::text AS p", [l.unitPrice, l.taxRate])).rows[0].p as string) : l.unitPrice;
    // A customer under a fiscal position pays the mapped rate instead (an exporter, a diplomat, a tax-free zone).
    const rate = fiscal.get(Number(l.taxRate)) ?? l.taxRate;
    await tx.query(
      `INSERT INTO invoice_line (tenant_id, invoice_id, seq, product_id, description, account_id, qty, unit_price, discount_pct, tax_rate, tags, source_line_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [ctx.tenantId, inv.id, ++seq, l.productId ?? null, description, l.accountId ?? defaultAccount, l.qty, net, l.discountPct, rate, JSON.stringify(l.tags ?? {}), l.sourceLineId ?? null],
    );
  }
  await recompute(tx, inv.id);
  return getRow<Invoice>(tx, ctx, catalogue, INVOICE, inv.id);
}

export async function deleteDraftInvoice(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const i = await getRow<Invoice>(tx, ctx, catalogue, INVOICE, id);
    if (i.status !== "draft") throw new UserError("Posted invoices can't be deleted. Cancel it or issue a credit note.");
    await deleteRow(tx, ctx, catalogue, INVOICE, id);
  }).catch(friendly);
}

// ---------------------------------------------------------------- posting

/** Number the invoice, book it to the ledger, and (for credit notes) apply it to the invoice it corrects. */
export async function postInvoiceTx(tx: Tx, ctx: Ctx, id: string): Promise<Invoice> {
  {
    const inv = await getRow<Invoice>(tx, ctx, catalogue, INVOICE, id);
    await assertCanActAt(tx, ctx, catalogue, INVOICE, "post", inv.outlet_id);
    if (inv.status !== "draft") throw new UserError("This document is already posted.");
    const p = await party(tx, ctx, inv.party_id, inv.kind);
    const lines = (await tx.query(
      "SELECT id, seq, description, account_id, line_subtotal::text AS subtotal, tax_amount::text AS tax, tags, source_line_id, qty::text AS qty FROM invoice_line WHERE invoice_id = $1 ORDER BY seq",
      [id],
    )).rows;
    if (!lines.length) throw new UserError("Add at least one line first.");
    await emit(tx, ctx, "approval.check", { entity: "billing.invoice", recordId: id, action: "post", amount: inv.total, summary: `${isOut(inv.kind) ? "Invoice" : "Bill"} for ${p.name}` });
    const settings = await settingsTx(tx);
    const control = isOut(inv.kind) ? settings.receivable : settings.payable;
    const vat = isOut(inv.kind) ? settings.vat_output : settings.vat_input;
    if (!control || !vat) throw new UserError("The receivable, payable or VAT accounts aren't set. Check Accounting settings.");

    const number = await nextNumber(tx, ctx.tenantId, `billing.${inv.kind}`, PREFIX[inv.kind]);
    // Debit-normal documents (customer invoices, supplier credit notes) debit the control account and credit income/VAT.
    const dn = DEBIT_NORMAL[inv.kind];
    const side = (amount: string, debit: boolean) => (debit ? { debit: amount } : { credit: amount });
    // In a foreign currency each ledger amount is the document amount converted at the document's rate, and the control line is
    // the sum of those, so the entry always balances.
    const conv = async (amount: string) => (await tx.query("SELECT round($1::numeric * $2::numeric, 2)::text AS v", [amount, inv.fx_rate])).rows[0].v as string;
    const baseLines = [] as { accountId: string; description: string; tags: Record<string, string>; amount: string }[];
    for (const l of lines) baseLines.push({ accountId: l.account_id as string, description: l.description as string, tags: { ...inv.tags, ...(l.tags as Record<string, string>) }, amount: await conv(l.subtotal) });
    const baseVat = await conv(inv.tax_total);
    const baseTotal = (await tx.query("SELECT (COALESCE(sum(x::numeric), 0) + $2::numeric)::text AS t FROM unnest($1::text[]) x", [baseLines.map((l) => l.amount), baseVat])).rows[0].t as string;
    const entryLines = [
      { accountId: control, partyId: inv.party_id, dueDate: inv.due_date, description: `${number} ${p.name}`, tags: inv.tags, ...side(baseTotal, dn) },
      ...baseLines.map((l) => ({ accountId: l.accountId, description: l.description, tags: l.tags, ...side(l.amount, !dn) })),
      { accountId: vat, description: `VAT ${number}`, tags: inv.tags, ...side(baseVat, !dn) },
    ];
    const entry = await postSystemEntryTx(tx, ctx, {
      journalCode: isOut(inv.kind) ? "SAL" : "PUR",
      outletId: inv.outlet_id,
      date: inv.invoice_date,
      ref: number,
      narration: `${p.name}${inv.ref ? ` (${inv.ref})` : ""}`,
      sourceType: "invoice",
      sourceId: inv.id,
      lines: entryLines,
    });
    await tx.query("UPDATE invoice SET status = 'posted', number = $2, move_id = $3, posted_at = now(), updated_at = now() WHERE id = $1", [id, number, entry.id]);
    await makeDueLinesTx(tx, ctx, inv);

    if (isRefund(inv.kind)) {
      const left = await residualTx(tx, inv.original_invoice_id!);
      if (Number((await tx.query("SELECT ($1::numeric > $2::numeric)::int AS over", [inv.total, left])).rows[0].over)) {
        throw new UserError("The credit note is larger than what is still owed on the invoice it corrects.");
      }
      await tx.query("INSERT INTO invoice_allocation (tenant_id, invoice_id, refund_id, amount, allocated_on, created_by) VALUES ($1,$2,$3,$4,$5,$6)", [ctx.tenantId, inv.original_invoice_id, id, inv.total, inv.invoice_date, ctx.userId]); // same currency and rate as the invoice: no exchange difference
    }
    await emit(tx, ctx, "invoice.posted", {
      invoiceId: id,
      kind: inv.kind,
      sourceType: inv.source_type,
      sourceId: inv.source_id,
      lines: lines.map((l) => ({ sourceLineId: l.source_line_id as string | null, qty: l.qty as string })),
    });
    return getRow<Invoice>(tx, ctx, catalogue, INVOICE, id);
  }
}

export async function postInvoice(ctx: Ctx, id: string): Promise<Invoice> {
  return withTenant(ctx.tenantId, (tx) => postInvoiceTx(tx, ctx, id)).catch(friendly);
}

/** Reverse a posted invoice in the books. Not possible while payments are applied to it. */
export async function cancelInvoice(ctx: Ctx, id: string): Promise<Invoice> {
  return withTenant(ctx.tenantId, async (tx) => {
    const inv = await getRow<Invoice>(tx, ctx, catalogue, INVOICE, id);
    await assertCanActAt(tx, ctx, catalogue, INVOICE, "cancel", inv.outlet_id);
    if (inv.status !== "posted") throw new UserError("Only posted invoices can be cancelled. Delete a draft instead.");
    if (isRefund(inv.kind)) {
      await tx.query("DELETE FROM invoice_allocation WHERE refund_id = $1", [id]);
    } else {
      const used = await tx.query("SELECT 1 FROM invoice_allocation WHERE invoice_id = $1 LIMIT 1", [id]);
      if (used.rowCount) throw new UserError("Payments or credit notes are applied to this invoice. Un-apply them first.");
    }
    await reverseSystemEntryTx(tx, ctx, inv.move_id!, new Date().toISOString().slice(0, 10));
    await tx.query("UPDATE invoice SET status = 'cancelled', updated_at = now() WHERE id = $1", [id]);
    const was = await tx.query("SELECT source_line_id, qty::text AS qty FROM invoice_line WHERE invoice_id = $1 ORDER BY seq", [id]);
    await emit(tx, ctx, "invoice.cancelled", {
      invoiceId: id,
      kind: inv.kind,
      sourceType: inv.source_type,
      sourceId: inv.source_id,
      lines: was.rows.map((l) => ({ sourceLineId: l.source_line_id as string | null, qty: l.qty as string })),
    });
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id) VALUES ($1,$2,'invoice.cancel','invoice',$3)", [ctx.tenantId, ctx.userId, id]);
    return getRow<Invoice>(tx, ctx, catalogue, INVOICE, id);
  }).catch(friendly);
}

// ---------------------------------------------------------------- payments

const paymentInput = z.object({
  kind: z.enum(["in", "out"]),
  partyId: uuid("Choose a customer or supplier."),
  amount: decimal({ int: 16, frac: 2, min: "positive", message: "Enter an amount greater than zero (up to 2 decimals)." }),
  date: isoDate,
  journalId: uuid("Choose where the money went (bank or cash)."),
  outletId: uuid("Choose the outlet."),
  ref: z.string().trim().max(100).optional(),
  memo: z.string().trim().max(500).optional(),
  allocations: z.array(z.object({ invoiceId: uuid(), amount: decimal({ int: 16, frac: 2, min: "positive", message: "Enter an amount greater than zero." }) })).default([]),
  /** Apply the payment to the party's oldest unpaid invoices first (only when no allocations are given). */
  autoApply: z.boolean().default(false),
  /** The currency the money was paid in (a payment settles invoices in the same currency); the base currency when left out. */
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).optional().or(z.literal("").transform(() => undefined)),
  fxRate: z.string().trim().regex(/^\d{1,12}(\.\d{1,8})?$/, "Enter the exchange rate as a number like 110.25.").optional().or(z.literal("").transform(() => undefined)),
  /** Hold back tax from the amount (calculated on the untaxed part of what the payment settles). The money moved is the amount less the tax. */
  withholdingCategoryId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
});
export type PaymentInput = z.input<typeof paymentInput>;

/** Money in from a customer or out to a supplier: booked at once, and optionally applied to invoices. Leftover stays as unapplied credit. */
export async function registerPayment(ctx: Ctx, raw: PaymentInput): Promise<Payment> {
  const d = check(paymentInput, raw, UserError);
  return withTenant(ctx.tenantId, (tx) => registerPaymentTx(tx, ctx, d)).catch(friendly);
}

/** Register a payment inside a transaction someone else holds (online payments book the payment and their own record together). */
export async function registerPaymentInTx(tx: Tx, ctx: Ctx, raw: PaymentInput): Promise<Payment> {
  return registerPaymentTx(tx, ctx, check(paymentInput, raw, UserError));
}

async function registerPaymentTx(tx: Tx, ctx: Ctx, d: z.output<typeof paymentInput>): Promise<Payment> {
  {
    await assertCanActAt(tx, ctx, catalogue, PAYMENT, "pay", d.outletId);
    const kindForParty: InvoiceKind = d.kind === "in" ? "out_invoice" : "in_bill";
    const p = await party(tx, ctx, d.partyId, kindForParty);
    const journal = (await tx.query("SELECT code, kind FROM journal WHERE id = $1 AND is_active", [d.journalId])).rows[0];
    if (!journal || (journal.kind !== "bank" && journal.kind !== "cash")) throw new UserError("Choose a bank or cash journal.");
    const settings = await settingsTx(tx);
    const money = journal.kind === "bank" ? settings.bank : settings.cash;
    const control = d.kind === "in" ? settings.receivable : settings.payable;
    if (!money || !control) throw new UserError("The bank, cash, receivable or payable accounts aren't set. Check Accounting settings.");
    const base = await baseCurrencyTx(tx);
    const currency = d.currency && d.currency !== base ? d.currency : null;
    let fxRate = "1";
    if (currency) {
      const known = await tx.query("SELECT 1 FROM currency WHERE code = $1 AND is_active", [currency]);
      if (!known.rowCount) throw new UserError(`${currency} isn't set up. Add it under Accounting → Currencies.`);
      fxRate = d.fxRate ?? (await rateOnTx(tx, currency, d.date));
      if (Number(fxRate) <= 0) throw new UserError("The exchange rate must be more than zero.");
    }
    const baseAmount = (await tx.query("SELECT round($1::numeric * $2::numeric, 2)::text AS v", [d.amount, fxRate])).rows[0].v as string;

    let allocations = d.allocations;
    if (d.autoApply && !allocations.length) {
      const scope = await scopedWhere(tx, ctx, catalogue, INVOICE, "read", 4);
      const plan = await tx.query(
        `WITH open AS (
           SELECT i.id, i.due_date, i.created_at, i.total - COALESCE((SELECT sum(amount) FROM invoice_allocation WHERE invoice_id = i.id), 0) AS residual
             FROM (SELECT * FROM invoice WHERE ${scope.sql}) i WHERE i.party_id = $1 AND i.status = 'posted' AND i.kind = $2 AND i.currency IS NOT DISTINCT FROM $${4 + scope.params.length}::text
         ), run AS (SELECT id, residual, sum(residual) OVER (ORDER BY due_date, created_at, id) AS cum FROM open WHERE residual > 0)
         SELECT id, LEAST(residual, $3::numeric - (cum - residual))::text AS amount FROM run WHERE $3::numeric - (cum - residual) > 0 ORDER BY cum`,
        [d.partyId, kindForParty, d.amount, ...scope.params, currency],
      );
      allocations = plan.rows.map((r) => ({ invoiceId: r.id as string, amount: r.amount as string }));
    }
    const sum = await tx.query("SELECT COALESCE(sum(a::numeric), 0) > $2::numeric AS over FROM unnest($1::text[]) a", [allocations.map((a) => a.amount), d.amount]);
    if (sum.rows[0].over) throw new UserError("You've applied more than the payment amount.");

    // Tax held back: a share of the untaxed part of what this payment settles. The ledger gets the net money and the tax on its own line.
    let withheld = "0";
    if (d.withholdingCategoryId) {
      const cat = (await tx.query("SELECT rate::text, scope, is_active FROM withholding_category WHERE id = $1", [d.withholdingCategoryId])).rows[0];
      if (!cat || !cat.is_active) throw new UserError("That withholding tax doesn't exist or is switched off.");
      if (cat.scope !== "both" && cat.scope !== (d.kind === "in" ? "sales" : "purchase")) throw new UserError(d.kind === "in" ? "That withholding tax is for payments to suppliers." : "That withholding tax is for payments from customers.");
      if (!allocations.length) throw new UserError("Withholding tax is worked out on invoices. Apply this payment to at least one invoice first.");
      withheld = (await tx.query(
        `SELECT round(COALESCE(sum(round(i.subtotal * a.amount::numeric / NULLIF(i.total, 0), 2)), 0) * $3::numeric / 100, 2)::text AS w
           FROM unnest($1::uuid[], $2::text[]) AS a(id, amount) JOIN invoice i ON i.id = a.id`,
        [allocations.map((a) => a.invoiceId), allocations.map((a) => a.amount), cat.rate],
      )).rows[0].w as string;
      if (Number(withheld) >= Number(d.amount)) throw new UserError("The tax held back would be the whole payment. Check the amounts.");
    }
    const baseWithheld = (await tx.query("SELECT round($1::numeric * $2::numeric, 2)::text AS v", [withheld, fxRate])).rows[0].v as string;
    const hasWithholding = Number(baseWithheld) > 0;
    const whAccount = d.kind === "in" ? settings.withholding_receivable : settings.withholding_payable;
    if (hasWithholding && !whAccount) throw new UserError("The withholding tax account isn't set. Check Accounting settings.");
    const baseNet = (await tx.query("SELECT ($1::numeric - $2::numeric)::text AS v", [baseAmount, baseWithheld])).rows[0].v as string;

    const number = await nextNumber(tx, ctx.tenantId, `billing.payment.${d.kind}`, d.kind === "in" ? "RCT" : "PAY");
    const entry = await postSystemEntryTx(tx, ctx, {
      journalCode: journal.code,
      outletId: d.outletId,
      date: d.date,
      ref: number,
      narration: `${d.kind === "in" ? "Received from" : "Paid to"} ${p.name}${d.ref ? ` (${d.ref})` : ""}`,
      sourceType: "payment",
      lines:
        d.kind === "in"
          ? [{ accountId: money, debit: baseNet, description: number }, ...(hasWithholding ? [{ accountId: whAccount!, debit: baseWithheld, description: `Tax held back ${number}` }] : []), { accountId: control, partyId: d.partyId, credit: baseAmount, description: number }]
          : [{ accountId: control, partyId: d.partyId, debit: baseAmount, description: number }, { accountId: money, credit: baseNet, description: number }, ...(hasWithholding ? [{ accountId: whAccount!, credit: baseWithheld, description: `Tax held back ${number}` }] : [])],
    });
    const pay = await insertRow<Payment>(tx, ctx, catalogue, PAYMENT, {
      outlet_id: d.outletId,
      kind: d.kind,
      number,
      party_id: d.partyId,
      journal_id: d.journalId,
      payment_date: d.date,
      amount: d.amount,
      currency,
      fx_rate: fxRate,
      ref: d.ref || null,
      memo: d.memo || null,
      move_id: entry.id,
      withholding_category_id: hasWithholding ? d.withholdingCategoryId : null,
      withholding_amount: hasWithholding ? withheld : "0",
      created_by: ctx.userId,
    });
    for (const a of allocations) await allocateTx(tx, ctx, pay, a.invoiceId, a.amount, d.date);
    return pay;
  }
}

/**
 * Pay (or collect) a whole set of invoices at once, the way a payment run works: one payment per customer or supplier for exactly what
 * is still owed on the chosen invoices, each applied to them. All succeed together or none does.
 */
export async function registerBatchPayments(ctx: Ctx, raw: { kind: "in" | "out"; date: string; journalId: string; outletId: string; invoiceIds: string[] }): Promise<{ payments: number; total: string }> {
  const d = check(z.object({ kind: z.enum(["in", "out"]), date: isoDate, journalId: uuid("Choose where the money goes (bank or cash)."), outletId: uuid("Choose the outlet."), invoiceIds: z.array(z.string().uuid()).min(1, "Choose at least one invoice.").max(200) }), raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const want: InvoiceKind = d.kind === "in" ? "out_invoice" : "in_bill";
    const scope = await scopedWhere(tx, ctx, catalogue, INVOICE, "read", 3);
    const rows = (
      await tx.query(
        `SELECT i.id, i.party_id, i.currency, (i.total - COALESCE((SELECT sum(amount) FROM invoice_allocation WHERE invoice_id = i.id), 0))::text AS residual
           FROM (SELECT * FROM invoice WHERE ${scope.sql}) i WHERE i.id = ANY($1::uuid[]) AND i.status = 'posted' AND i.kind = $2 ORDER BY i.party_id, i.due_date`,
        [[...new Set(d.invoiceIds)], want, ...scope.params],
      )
    ).rows;
    if (rows.length !== new Set(d.invoiceIds).size) throw new UserError("Some of the chosen invoices are not posted, are the wrong type, or can't be seen.");
    const byParty = new Map<string, { id: string; residual: string; partyId: string; currency: string | null }[]>();
    for (const r of rows) {
      if (Number(r.residual) <= 0) throw new UserError("One of the chosen invoices is already fully paid.");
      const key = `${r.party_id}|${r.currency ?? ''}`;
      byParty.set(key, [...(byParty.get(key) ?? []), { id: r.id, residual: r.residual, partyId: r.party_id, currency: r.currency }]);
    }
    let cents = 0;
    for (const list of byParty.values()) {
      const partyId = list[0]!.partyId;
      const amount = (await tx.query("SELECT sum(x::numeric)::numeric(20,2)::text AS t FROM unnest($1::text[]) x", [list.map((l) => l.residual)])).rows[0].t as string;
      if (!list[0]!.currency) cents += Math.round(Number(amount) * 100);
      await registerPaymentTx(tx, ctx, paymentInput.parse({ kind: d.kind, partyId, amount, currency: list[0]!.currency ?? undefined, date: d.date, journalId: d.journalId, outletId: d.outletId, ref: "Batch", allocations: list.map((l) => ({ invoiceId: l.id, amount: l.residual })) }));
    }
    return { payments: byParty.size, total: (cents / 100).toFixed(2) };
    // (the total counts base-currency payments only)
  }).catch(friendly);
}

/**
 * Record that a payment settles part of an invoice. When both are in a foreign currency at different rates, the base-currency
 * difference is booked as an exchange gain or loss in the same transaction, so the customer's or supplier's ledger balance clears exactly.
 */
async function insertAllocationTx(tx: Tx, ctx: Ctx, a: { invoice: Invoice; pay: Payment; amount: string; date: string }): Promise<void> {
  if ((a.invoice.currency ?? null) !== (a.pay.currency ?? null)) {
    throw new UserError(`This ${a.invoice.currency ?? "base currency"} invoice can't be settled by a payment in ${a.pay.currency ?? "the base currency"}. Record the payment in the invoice's currency.`);
  }
  let fxMove: string | null = null;
  if (a.invoice.currency) {
    const d = (await tx.query("SELECT (round($1::numeric * $3::numeric, 2) - round($1::numeric * $2::numeric, 2))::text AS diff", [a.amount, a.invoice.fx_rate, a.pay.fx_rate])).rows[0].diff as string;
    if (Number(d) !== 0) {
      const settings = await settingsTx(tx);
      const control = a.pay.kind === "in" ? settings.receivable : settings.payable;
      if (!settings.fx_gain || !settings.fx_loss || !control) throw new UserError("The exchange gain and loss accounts aren't set. Check Accounting settings.");
      const abs = (await tx.query("SELECT abs($1::numeric)::text AS v", [d])).rows[0].v as string;
      // Customer: received more base money than was booked = gain. Supplier: paid more base money than was booked = loss.
      const gain = a.pay.kind === "in" ? Number(d) > 0 : Number(d) < 0;
      // The control account must be moved back toward zero: the receivable was debited less (gain) so debit it; and so on.
      const controlDebit = a.pay.kind === "in" ? Number(d) > 0 : Number(d) < 0;
      const entry = await postSystemEntryTx(tx, ctx, {
        journalCode: "GEN",
        outletId: a.invoice.outlet_id,
        date: a.date,
        ref: `FX ${a.invoice.number ?? ""}`.trim(),
        narration: `Exchange ${gain ? "gain" : "loss"} settling ${a.invoice.number ?? "invoice"} with ${a.pay.number}`,
        sourceType: "fx",
        sourceId: a.invoice.id,
        lines: [
          { accountId: control, partyId: a.invoice.party_id, ...(controlDebit ? { debit: abs } : { credit: abs }), description: `Exchange difference ${a.pay.number}` },
          { accountId: gain ? settings.fx_gain : settings.fx_loss, ...(controlDebit ? { credit: abs } : { debit: abs }), description: `Exchange difference ${a.pay.number}` },
        ],
      });
      fxMove = entry.id;
    }
  }
  await tx.query("INSERT INTO invoice_allocation (tenant_id, invoice_id, payment_id, amount, allocated_on, created_by, fx_move_id) VALUES ($1,$2,$3,$4,$5,$6,$7)", [ctx.tenantId, a.invoice.id, a.pay.id, a.amount, a.date, ctx.userId, fxMove]);
}

async function allocateTx(tx: Tx, ctx: Ctx, pay: Payment, invoiceId: string, amount: string, date: string = pay.payment_date): Promise<void> {
  const inv = await getRow<Invoice>(tx, ctx, catalogue, INVOICE, invoiceId).catch(() => {
    throw new UserError("That invoice doesn't exist or you can't see it.");
  });
  const want: InvoiceKind = pay.kind === "in" ? "out_invoice" : "in_bill";
  if (inv.kind !== want || inv.party_id !== pay.party_id) throw new UserError("A payment can only be applied to that customer's invoices (or that supplier's bills).");
  await insertAllocationTx(tx, ctx, { invoice: inv, pay, amount, date });
}

/** Apply (more of) an existing payment to an invoice. */
export async function allocatePayment(ctx: Ctx, input: { paymentId: string; invoiceId: string; amount: string }): Promise<void> {
  const amount = check(decimal({ int: 16, frac: 2, min: "positive", message: "Enter an amount greater than zero." }), input.amount, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    const pay = await getRow<Payment>(tx, ctx, catalogue, PAYMENT, input.paymentId);
    await assertCanActAt(tx, ctx, catalogue, PAYMENT, "pay", pay.outlet_id);
    if (pay.status !== "posted") throw new UserError("That payment was cancelled.");
    await allocateTx(tx, ctx, pay, input.invoiceId, amount);
  }).catch(friendly);
}

export async function unallocate(ctx: Ctx, allocationId: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const a = (await tx.query("SELECT a.id, a.invoice_id, a.payment_id, a.refund_id, a.fx_move_id, a.amount::text AS amount, i.outlet_id FROM invoice_allocation a JOIN invoice i ON i.id = a.invoice_id WHERE a.id = $1", [allocationId])).rows[0];
    if (!a) throw new UserError("That allocation doesn't exist.");
    await assertCan(tx, ctx, catalogue, PAYMENT, "read");
    await assertCanActAt(tx, ctx, catalogue, PAYMENT, "unapply", a.outlet_id);
    if (a.refund_id) throw new UserError("A credit note stays applied to the invoice it corrects. Cancel the credit note instead.");
    await tx.query("DELETE FROM invoice_allocation WHERE id = $1", [allocationId]);
    if (a.fx_move_id) await reverseSystemEntryTx(tx, ctx, a.fx_move_id, new Date().toISOString().slice(0, 10));
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'payment.unapply','invoice',$3,$4)", [ctx.tenantId, ctx.userId, a.invoice_id, JSON.stringify({ amount: a.amount, paymentId: a.payment_id })]);
  }).catch(friendly);
}

/** Reverse a payment in the books. Un-apply it from invoices first. */
export async function cancelPayment(ctx: Ctx, id: string): Promise<Payment> {
  return withTenant(ctx.tenantId, async (tx) => {
    const pay = await getRow<Payment>(tx, ctx, catalogue, PAYMENT, id);
    await assertCanActAt(tx, ctx, catalogue, PAYMENT, "cancel", pay.outlet_id);
    if (pay.status !== "posted") throw new UserError("This payment is already cancelled.");
    if ((await tx.query("SELECT 1 FROM invoice_allocation WHERE payment_id = $1 LIMIT 1", [id])).rowCount) throw new UserError("This payment is applied to invoices. Un-apply it first.");
    await reverseSystemEntryTx(tx, ctx, pay.move_id, new Date().toISOString().slice(0, 10));
    await tx.query("UPDATE payment SET status = 'cancelled', updated_at = now() WHERE id = $1", [id]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id) VALUES ($1,$2,'payment.cancel','payment',$3)", [ctx.tenantId, ctx.userId, id]);
    return getRow<Payment>(tx, ctx, catalogue, PAYMENT, id);
  }).catch(friendly);
}

// ---------------------------------------------------------------- reading

export const getInvoice = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => getInvoiceTx(tx, ctx, id));

export async function getInvoiceTx(tx: Tx, ctx: Ctx, id: string): Promise<InvoiceView> {
  const inv = (await redactRows(tx, ctx, INVOICE, [await getRow<Invoice>(tx, ctx, catalogue, INVOICE, id)]))[0]!;
  const p = await tx.query("SELECT name FROM party WHERE id = $1", [inv.party_id]);
  const lines = await tx.query(
    `SELECT id, seq, product_id, description, account_id, qty::text AS qty, unit_price::text AS unit_price, discount_pct::text AS discount_pct, tax_rate::text AS tax_rate,
            line_subtotal::text AS line_subtotal, tax_amount::text AS tax_amount, tags, source_line_id FROM invoice_line WHERE invoice_id = $1 ORDER BY seq`,
    [id],
  );
  const allocs = await tx.query(
    `SELECT a.id, a.invoice_id, a.payment_id, a.refund_id, a.amount::text AS amount, a.allocated_on::text AS allocated_on, COALESCE(p.number, r.number) AS from_number
       FROM invoice_allocation a LEFT JOIN payment p ON p.id = a.payment_id LEFT JOIN invoice r ON r.id = a.refund_id WHERE a.invoice_id = $1 ORDER BY a.created_at`,
    [id],
  );
  const paid = await tx.query("SELECT COALESCE(sum(amount), 0)::text AS paid, (SELECT total FROM invoice WHERE id = $1)::numeric - COALESCE(sum(amount), 0) AS left FROM invoice_allocation WHERE invoice_id = $1", [id]);
  return { ...inv, party_name: p.rows[0]?.name ?? "", lines: lines.rows, allocations: allocs.rows, paid: paid.rows[0].paid, residual: String(paid.rows[0].left) };
}

export interface InvoiceListRow extends Invoice {
  party_name: string;
  residual: string;
}

export async function listInvoices(
  ctx: Ctx,
  f: { kinds?: InvoiceKind[]; status?: Invoice["status"]; q?: string; partyId?: string; unpaidOnly?: boolean; page?: number; pageSize?: number } = {},
): Promise<{ rows: InvoiceListRow[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, INVOICE, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, INVOICE, "read");
    const params: unknown[] = [...scope.params];
    const extra: string[] = [];
    if (f.kinds?.length) extra.push(`i.kind = ANY($${params.push(f.kinds)}::text[])`);
    if (f.status) extra.push(`i.status = $${params.push(f.status)}`);
    if (f.partyId) extra.push(`i.party_id = $${params.push(f.partyId)}`);
    if (f.unpaidOnly) extra.push(`i.status = 'posted' AND i.total > COALESCE((SELECT sum(amount) FROM invoice_allocation WHERE invoice_id = i.id), 0)`);
    if (f.q?.trim()) {
      const p = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      extra.push(`(i.number ILIKE ${p} OR i.ref ILIKE ${p} OR p.name ILIKE ${p})`);
    }
    const size = Math.min(f.pageSize ?? 25, 200);
    const base = `FROM (SELECT * FROM invoice WHERE ${scope.sql}) i JOIN party p ON p.id = i.party_id ${extra.length ? "WHERE " + extra.join(" AND ") : ""}`;
    const rows = await tx.query(
      `SELECT i.id, i.outlet_id, i.kind, i.number, i.status, i.party_id, i.invoice_date::text AS invoice_date, i.due_date::text AS due_date, i.ref, i.note, i.source_type, i.source_id,
              i.original_invoice_id, i.tags, i.subtotal::text AS subtotal, i.tax_total::text AS tax_total, i.total::text AS total, i.move_id, i.created_by, i.posted_at, p.name AS party_name,
              (i.total - COALESCE((SELECT sum(amount) FROM invoice_allocation WHERE invoice_id = i.id), 0))::text AS residual
         ${base} ORDER BY i.invoice_date DESC, i.created_at DESC, i.id LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      params,
    );
    const total = await tx.query(`SELECT count(*)::int AS n ${base}`, params);
    return { rows: rows.rows, total: total.rows[0].n };
  });
}

export interface PaymentListRow extends Payment {
  party_name: string;
  journal_code: string;
  unallocated: string;
}

export async function listPayments(ctx: Ctx, f: { kind?: "in" | "out"; partyId?: string; withCreditOnly?: boolean; page?: number; pageSize?: number } = {}): Promise<{ rows: PaymentListRow[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PAYMENT, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, PAYMENT, "read");
    const params: unknown[] = [...scope.params];
    const extra: string[] = [];
    if (f.kind) extra.push(`p.kind = $${params.push(f.kind)}`);
    if (f.partyId) extra.push(`p.party_id = $${params.push(f.partyId)}`);
    if (f.withCreditOnly) extra.push(`p.status = 'posted' AND p.amount > COALESCE((SELECT sum(amount) FROM invoice_allocation WHERE payment_id = p.id), 0)`);
    const size = Math.min(f.pageSize ?? 25, 200);
    const base = `FROM (SELECT * FROM payment WHERE ${scope.sql}) p JOIN party pa ON pa.id = p.party_id JOIN journal j ON j.id = p.journal_id ${extra.length ? "WHERE " + extra.join(" AND ") : ""}`;
    const rows = await tx.query(
      `SELECT p.id, p.outlet_id, p.kind, p.number, p.status, p.party_id, p.journal_id, p.payment_date::text AS payment_date, p.amount::text AS amount, p.ref, p.memo, p.move_id,
              pa.name AS party_name, j.code AS journal_code,
              (p.amount - COALESCE((SELECT sum(amount) FROM invoice_allocation WHERE payment_id = p.id), 0))::text AS unallocated
         ${base} ORDER BY p.payment_date DESC, p.created_at DESC, p.id LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      params,
    );
    const total = await tx.query(`SELECT count(*)::int AS n ${base}`, params);
    return { rows: rows.rows, total: total.rows[0].n };
  });
}

export interface AgedRow {
  party_id: string;
  party_name: string;
  current: string;
  d1_30: string;
  d31_60: string;
  d61_90: string;
  d90_plus: string;
  unapplied: string; // payments received/made but not yet applied to an invoice (shown as a credit)
  total: string;
}

/** Who owes us (or whom we owe), by how overdue. The total per party matches the ledger balance of the receivable/payable account. */
export async function agedBalances(ctx: Ctx, kind: "receivable" | "payable", asOf: string): Promise<{ rows: AgedRow[]; total: string }> {
  check(isoDate, asOf, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, INVOICE, "read");
    const inv = await scopedWhere(tx, ctx, catalogue, INVOICE, "read");
    const params: unknown[] = [...inv.params];
    const pay = await scopedWhere(tx, ctx, catalogue, PAYMENT, "read", params.length + 1);
    params.push(...pay.params);
    const kinds = kind === "receivable" ? ["out_invoice"] : ["in_bill"];
    const payKind = kind === "receivable" ? "in" : "out";
    params.push(asOf, kinds, payKind);
    const asOfP = `$${params.length - 2}`;
    const kindsP = `$${params.length - 1}`;
    const payKindP = `$${params.length}`;
    const r = await tx.query(
      `WITH open AS (
         SELECT i.party_id, d.due_date, round(d.residual * i.fx_rate, 2) AS residual
           FROM (SELECT * FROM invoice WHERE ${inv.sql}) i JOIN invoice_due_open d ON d.invoice_id = i.id WHERE i.status = 'posted' AND i.kind = ANY(${kindsP}::text[])
       ), unapplied AS (
         SELECT p.party_id, round((p.amount - COALESCE((SELECT sum(amount) FROM invoice_allocation WHERE payment_id = p.id), 0)) * p.fx_rate, 2) AS credit
           FROM (SELECT * FROM payment WHERE ${pay.sql}) p WHERE p.status = 'posted' AND p.kind = ${payKindP}
       ), buckets AS (
         SELECT party_id,
                COALESCE(sum(residual) FILTER (WHERE ${asOfP}::date - due_date <= 0), 0) AS current,
                COALESCE(sum(residual) FILTER (WHERE ${asOfP}::date - due_date BETWEEN 1 AND 30), 0) AS d1_30,
                COALESCE(sum(residual) FILTER (WHERE ${asOfP}::date - due_date BETWEEN 31 AND 60), 0) AS d31_60,
                COALESCE(sum(residual) FILTER (WHERE ${asOfP}::date - due_date BETWEEN 61 AND 90), 0) AS d61_90,
                COALESCE(sum(residual) FILTER (WHERE ${asOfP}::date - due_date > 90), 0) AS d90_plus
           FROM open WHERE residual > 0 GROUP BY party_id
       ), credits AS (SELECT party_id, sum(credit) AS credit FROM unapplied WHERE credit > 0 GROUP BY party_id)
       SELECT pa.id AS party_id, pa.name AS party_name,
              COALESCE(b.current, 0)::numeric(20, 2)::text AS current, COALESCE(b.d1_30, 0)::numeric(20, 2)::text AS d1_30, COALESCE(b.d31_60, 0)::numeric(20, 2)::text AS d31_60,
              COALESCE(b.d61_90, 0)::numeric(20, 2)::text AS d61_90, COALESCE(b.d90_plus, 0)::numeric(20, 2)::text AS d90_plus, (-COALESCE(c.credit, 0))::numeric(20, 2)::text AS unapplied,
              (COALESCE(b.current + b.d1_30 + b.d31_60 + b.d61_90 + b.d90_plus, 0) - COALESCE(c.credit, 0))::numeric(20, 2)::text AS total
         FROM party pa LEFT JOIN buckets b ON b.party_id = pa.id LEFT JOIN credits c ON c.party_id = pa.id
        WHERE b.party_id IS NOT NULL OR c.party_id IS NOT NULL ORDER BY pa.name`,
      params,
    );
    const t = await tx.query("SELECT COALESCE(sum(x::numeric), 0)::numeric(20, 2)::text AS t FROM unnest($1::text[]) x", [r.rows.map((x) => x.total)]);
    return { rows: r.rows, total: t.rows[0].t };
  });
}

export interface VatReport {
  from: string;
  to: string;
  sales: { rate: string; base: string; vat: string }[];
  purchases: { rate: string; base: string; vat: string }[];
  output_vat: string;
  input_vat: string;
  net_payable: string;
}

/** VAT for a period from posted invoices, bills and credit notes (cancelled ones are left out). Credit notes count negatively. */
export async function vatReport(ctx: Ctx, f: { from: string; to: string }): Promise<VatReport> {
  check(z.object({ from: isoDate, to: isoDate }), f, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, INVOICE, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, INVOICE, "read");
    const params = [...scope.params, f.from, f.to];
    const rows = await tx.query(
      `SELECT CASE WHEN i.kind IN ('out_invoice', 'out_refund') THEN 'sales' ELSE 'purchases' END AS side, l.tax_rate::text AS rate,
              sum(CASE WHEN i.kind IN ('out_refund', 'in_refund') THEN -round(l.line_subtotal * i.fx_rate, 2) ELSE round(l.line_subtotal * i.fx_rate, 2) END)::text AS base,
              sum(CASE WHEN i.kind IN ('out_refund', 'in_refund') THEN -round(l.tax_amount * i.fx_rate, 2) ELSE round(l.tax_amount * i.fx_rate, 2) END)::text AS vat
         FROM (SELECT * FROM invoice WHERE ${scope.sql}) i JOIN invoice_line l ON l.invoice_id = i.id
        WHERE i.status = 'posted' AND i.invoice_date >= $${params.length - 1} AND i.invoice_date <= $${params.length}
        GROUP BY side, l.tax_rate ORDER BY side, l.tax_rate`,
      params,
    );
    const pick = (side: string) => rows.rows.filter((r) => r.side === side).map((r) => ({ rate: r.rate, base: r.base, vat: r.vat }));
    const sums = await tx.query(
      `SELECT COALESCE(sum(v::numeric) FILTER (WHERE s = 'sales'), 0)::text AS o, COALESCE(sum(v::numeric) FILTER (WHERE s = 'purchases'), 0)::text AS i,
              (COALESCE(sum(v::numeric) FILTER (WHERE s = 'sales'), 0) - COALESCE(sum(v::numeric) FILTER (WHERE s = 'purchases'), 0))::text AS n
         FROM unnest($1::text[], $2::text[]) AS x(s, v)`,
      [rows.rows.map((r) => r.side), rows.rows.map((r) => r.vat)],
    );
    return { from: f.from, to: f.to, sales: pick("sales"), purchases: pick("purchases"), output_vat: sums.rows[0].o, input_vat: sums.rows[0].i, net_payable: sums.rows[0].n };
  });
}

/**
 * Apply the customer's (or supplier's) unapplied payments to a posted invoice, oldest first, up to what is owed.
 * This is how advances are "adjusted" against a monthly invoice. Returns the amount applied.
 */
export async function applyCredits(ctx: Ctx, invoiceId: string): Promise<string> {
  return withTenant(ctx.tenantId, async (tx) => {
    const inv = await getRow<Invoice>(tx, ctx, catalogue, INVOICE, invoiceId);
    await assertCanActAt(tx, ctx, catalogue, PAYMENT, "pay", inv.outlet_id);
    if (inv.status !== "posted" || (inv.kind !== "out_invoice" && inv.kind !== "in_bill")) throw new UserError("Credits can only be applied to a posted invoice or bill.");
    const kind = inv.kind === "out_invoice" ? "in" : "out";
    const plan = await tx.query(
      `WITH want AS (SELECT (i.total - COALESCE((SELECT sum(amount) FROM invoice_allocation WHERE invoice_id = i.id), 0)) AS residual FROM invoice i WHERE i.id = $1),
            cr AS (SELECT p.id, p.payment_date, p.created_at, p.amount - COALESCE((SELECT sum(amount) FROM invoice_allocation WHERE payment_id = p.id), 0) AS credit
                     FROM payment p WHERE p.party_id = $2 AND p.kind = $3 AND p.status = 'posted' AND p.currency IS NOT DISTINCT FROM $4::text),
            run AS (SELECT id, credit, sum(credit) OVER (ORDER BY payment_date, created_at, id) AS cum FROM cr WHERE credit > 0)
       SELECT run.id, LEAST(run.credit, (SELECT residual FROM want) - (run.cum - run.credit))::text AS amount
         FROM run WHERE (SELECT residual FROM want) - (run.cum - run.credit) > 0 ORDER BY run.cum`,
      [invoiceId, inv.party_id, kind, inv.currency],
    );
    const today = new Date().toISOString().slice(0, 10);
    for (const r of plan.rows) {
      const pay = await getRow<Payment>(tx, ctx, catalogue, PAYMENT, r.id as string);
      await insertAllocationTx(tx, ctx, { invoice: inv, pay, amount: r.amount as string, date: today });
    }
    const total = await tx.query("SELECT COALESCE(sum(a::numeric), 0)::numeric(20, 2)::text AS t FROM unnest($1::text[]) a", [plan.rows.map((r) => r.amount)]);
    return total.rows[0].t as string;
  }).catch(friendly);
}

// ---------------------------------------------------------------- taxes and payment terms

const SETUP = "billing.setup";
export interface Tax { id: string; name: string; rate: string; scope: "sales" | "purchase" | "both"; is_active: boolean }
export interface PaymentTerm { id: string; name: string; days: number; is_active: boolean; discount_pct: string; discount_days: number; lines: { pct: string; days: number }[] }

export async function listTaxes(ctx: Ctx, f: { forKind?: "sales" | "purchase"; includeInactive?: boolean } = {}): Promise<Tax[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SETUP, "read");
    return (await tx.query("SELECT id, name, rate::text, scope, is_active FROM tax WHERE ($1::boolean OR is_active) AND ($2::text IS NULL OR scope IN ('both', $2)) ORDER BY rate, name", [f.includeInactive ?? false, f.forKind ?? null])).rows;
  });
}

export async function saveTax(ctx: Ctx, input: { name: string; rate: string; scope: "sales" | "purchase" | "both" }): Promise<void> {
  const d = check(z.object({ name: z.string().trim().min(1, "Enter a name.").max(60), rate: percent, scope: z.enum(["sales", "purchase", "both"]) }), input, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SETUP, "create");
    await tx.query("INSERT INTO tax (tenant_id, name, rate, scope) VALUES ($1,$2,$3,$4)", [ctx.tenantId, d.name, d.rate, d.scope]);
  }).catch((e) => {
    if (uniqueViolation(e)) throw new UserError("A tax with that name already exists.");
    throw e;
  });
}

export async function setTaxActive(ctx: Ctx, id: string, active: boolean): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SETUP, "write");
    await tx.query("UPDATE tax SET is_active = $2 WHERE id = $1", [id, active]);
  });
}

export async function listTerms(ctx: Ctx, includeInactive = false): Promise<PaymentTerm[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SETUP, "read");
    return (await tx.query(
      `SELECT t.id, t.name, COALESCE((SELECT max(l.days) FROM payment_term_line l WHERE l.term_id = t.id), t.days) AS days, t.is_active, t.discount_pct::text, t.discount_days,
              COALESCE((SELECT json_agg(json_build_object('pct', l.pct::text, 'days', l.days) ORDER BY l.seq) FROM payment_term_line l WHERE l.term_id = t.id), '[]'::json) AS lines
         FROM payment_term t WHERE ($1::boolean OR t.is_active) ORDER BY 3, t.name`, [includeInactive])).rows;
  });
}

export async function saveTerm(ctx: Ctx, input: { name: string; days?: number; lines?: { pct: number | string; days: number }[]; discountPct?: number | string; discountDays?: number }): Promise<void> {
  const d = check(
    z.object({
      name: z.string().trim().min(1, "Enter a name.").max(60),
      days: z.number().int("Days are a whole number.").min(0).max(365).optional(),
      lines: z.array(z.object({ pct: z.union([z.string(), z.number()]).transform((v) => String(v)).refine((v) => /^\d{1,3}(\.\d{1,4})?$/.test(v) && Number(v) > 0 && Number(v) <= 100, "Each instalment needs a percentage between 0 and 100."), days: z.number().int("Days are a whole number.").min(0).max(730) })).max(12).optional(),
      discountPct: z.union([z.string(), z.number()]).transform((v) => String(v || "0")).refine((v) => /^\d{1,3}(\.\d{1,4})?$/.test(v) && Number(v) <= 100, "The discount is a percentage between 0 and 100.").optional(),
      discountDays: z.number().int().min(0).max(365).optional(),
    }),
    input,
    UserError,
  );
  const lines = d.lines ?? [];
  if (lines.length) {
    const sum = (await withTenant(ctx.tenantId, (tx) => tx.query("SELECT (SELECT COALESCE(sum(x::numeric), 0) FROM unnest($1::text[]) x) = 100 AS ok", [lines.map((l) => l.pct)]))).rows[0].ok as boolean;
    if (!sum) throw new UserError("The instalments must add up to exactly 100%.");
  } else if (d.days === undefined) throw new UserError("Give the number of days, or add instalments.");
  if (Number(d.discountPct ?? 0) > 0 && !(d.discountDays ?? 0)) throw new UserError("Say within how many days the early-payment discount applies.");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SETUP, "create");
    const days = lines.length ? Math.max(...lines.map((l) => l.days)) : d.days!;
    const t = await tx.query("INSERT INTO payment_term (tenant_id, name, days, discount_pct, discount_days) VALUES ($1,$2,$3,$4,$5) RETURNING id", [ctx.tenantId, d.name, days, d.discountPct ?? "0", d.discountDays ?? 0]);
    for (const [i, l] of lines.entries()) await tx.query("INSERT INTO payment_term_line (tenant_id, term_id, seq, pct, days) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, t.rows[0].id, i + 1, l.pct, l.days]);
  }).catch((e) => {
    if (uniqueViolation(e)) throw new UserError("Payment terms with that name already exist.");
    throw e;
  });
}

export async function setTermActive(ctx: Ctx, id: string, active: boolean): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SETUP, "write");
    await tx.query("UPDATE payment_term SET is_active = $2 WHERE id = $1", [id, active]);
  });
}

// ---------------------------------------------------------------- follow-ups (overdue reminders)

export interface FollowupRow { party_id: string; party_name: string; email: string | null; invoices: number; overdue: string; oldest_days: number; level: 1 | 2 | 3; last_sent: string | null }
const REMIND_EVERY_DAYS = 7;

/** Customers with invoices past their due date, worst first. The level grows with how late the oldest one is (1 to 14 days, 15 to 30, more). */
export async function overdueCustomers(ctx: Ctx): Promise<FollowupRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, INVOICE, "read");
    const inv = await scopedWhere(tx, ctx, catalogue, INVOICE, "read");
    const r = await tx.query(
      `WITH open AS (
         SELECT i.id AS invoice_id, i.party_id, d.due_date, d.residual
           FROM (SELECT * FROM invoice WHERE ${inv.sql}) i JOIN invoice_due_open d ON d.invoice_id = i.id WHERE i.status = 'posted' AND i.kind = 'out_invoice'
       )
       SELECT o.party_id, p.name AS party_name, p.email, count(DISTINCT o.invoice_id)::int AS invoices, sum(o.residual)::numeric(20,2)::text AS overdue,
              max(current_date - o.due_date)::int AS oldest_days,
              CASE WHEN max(current_date - o.due_date) > 30 THEN 3 WHEN max(current_date - o.due_date) > 14 THEN 2 ELSE 1 END AS level,
              (SELECT max(sent_at)::text FROM followup_log f WHERE f.party_id = o.party_id) AS last_sent
         FROM open o JOIN party p ON p.id = o.party_id
        WHERE o.residual > 0 AND o.due_date < current_date
        GROUP BY o.party_id, p.name, p.email ORDER BY max(current_date - o.due_date) DESC, p.name`,
      inv.params,
    );
    return r.rows;
  });
}

/** Email a customer a polite reminder listing what is overdue. Once a week at most per customer; needs an email address on the contact. */
export async function sendFollowup(ctx: Ctx, partyId: string): Promise<void> {
  uuid("Choose a customer.").parse(partyId);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, INVOICE, "write");
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`followup:${partyId}`]);
    const party = (await tx.query("SELECT name, email FROM party WHERE id = $1", [partyId])).rows[0];
    if (!party) throw new UserError("That customer no longer exists.");
    if (!party.email) throw new UserError(`${party.name} has no email address. Add one on the contact first.`);
    const recent = await tx.query("SELECT 1 FROM followup_log WHERE party_id = $1 AND sent_at > now() - make_interval(days => $2)", [partyId, REMIND_EVERY_DAYS]);
    if (recent.rowCount) throw new UserError(`${party.name} was reminded in the last ${REMIND_EVERY_DAYS} days.`);
    const inv = await scopedWhere(tx, ctx, catalogue, INVOICE, "read", 2);
    const rows = (
      await tx.query(
        `SELECT i.number, min(d.due_date)::text AS due, sum(d.residual)::numeric(20,2)::text AS owed, (current_date - min(d.due_date))::int AS days
           FROM (SELECT * FROM invoice WHERE ${inv.sql}) i JOIN invoice_due_open d ON d.invoice_id = i.id
          WHERE i.party_id = $1 AND i.status = 'posted' AND i.kind = 'out_invoice' AND d.due_date < current_date AND d.residual > 0
          GROUP BY i.id, i.number ORDER BY min(d.due_date)`,
        [partyId, ...inv.params],
      )
    ).rows;
    if (!rows.length) throw new UserError("Nothing is overdue for this customer.");
    const total = (await tx.query("SELECT sum(x)::numeric(20,2)::text AS t FROM unnest($1::numeric[]) x", [rows.map((r) => r.owed)])).rows[0].t as string;
    const level = rows[0]!.days > 30 ? 3 : rows[0]!.days > 14 ? 2 : 1;
    const tone = ["This is a friendly reminder that", "We have not yet received payment, and", "This is a final reminder that"][level - 1];
    const mail = await renderMail(tx, "followup", {
      name: party.name,
      reminder: level === 3 ? "Final reminder:" : "Reminder:",
      tone: tone!,
      invoices: rows.map((r) => `  ${r.number}  due ${r.due}  ${r.owed}  (${r.days} days late)`).join("\n"),
      total,
    });
    await queueMail(tx, ctx.tenantId, { to: party.email, ...mail });
    await tx.query("INSERT INTO followup_log (tenant_id, party_id, level, overdue_total, sent_by) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, partyId, level, total, ctx.userId]);
  });
}


// ---------------------------------------------------------------- fiscal positions

export interface FiscalPosition { id: string; name: string; mappings: { from_rate: string; to_rate: string }[]; customers: number }

/** The tax rate swaps for one customer or supplier: rate in (as typed or defaulted), rate out (what the invoice uses). */
async function fiscalMapTx(tx: Tx, partyId: string): Promise<Map<number, string>> {
  const r = await tx.query("SELECT m.from_rate::text, m.to_rate::text FROM party_fiscal_position pf JOIN fiscal_position_map m ON m.position_id = pf.position_id WHERE pf.party_id = $1", [partyId]);
  return new Map(r.rows.map((x) => [Number(x.from_rate), x.to_rate as string]));
}

export async function listFiscalPositions(ctx: Ctx): Promise<FiscalPosition[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SETUP, "read");
    return (
      await tx.query(
        `SELECT f.id, f.name, (SELECT count(*)::int FROM party_fiscal_position p WHERE p.position_id = f.id) AS customers,
                COALESCE((SELECT json_agg(json_build_object('from_rate', m.from_rate::text, 'to_rate', m.to_rate::text) ORDER BY m.from_rate) FROM fiscal_position_map m WHERE m.position_id = f.id), '[]') AS mappings
           FROM fiscal_position f ORDER BY f.name`,
      )
    ).rows;
  });
}

export async function createFiscalPosition(ctx: Ctx, input: { name: string; mappings: { from: string; to: string }[] }): Promise<void> {
  const d = check(z.object({ name: z.string().trim().min(1, "Enter a name.").max(60), mappings: z.array(z.object({ from: percent, to: percent })).min(1, "Add at least one rate swap.").max(20) }), input, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SETUP, "create");
    const id = (await tx.query("INSERT INTO fiscal_position (tenant_id, name) VALUES ($1,$2) RETURNING id", [ctx.tenantId, d.name])).rows[0].id as string;
    for (const m of d.mappings) await tx.query("INSERT INTO fiscal_position_map (tenant_id, position_id, from_rate, to_rate) VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id, position_id, from_rate) DO UPDATE SET to_rate = EXCLUDED.to_rate", [ctx.tenantId, id, m.from, m.to]);
  }).catch((e) => {
    if (uniqueViolation(e)) throw new UserError("A fiscal position with that name already exists.");
    throw e;
  });
}

export async function assignFiscalPosition(ctx: Ctx, partyId: string, positionId: string | null): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SETUP, "write");
    if (!positionId) await tx.query("DELETE FROM party_fiscal_position WHERE party_id = $1", [partyId]);
    else await tx.query("INSERT INTO party_fiscal_position (tenant_id, party_id, position_id) VALUES ($1,$2,$3) ON CONFLICT (tenant_id, party_id) DO UPDATE SET position_id = EXCLUDED.position_id", [ctx.tenantId, partyId, positionId]);
  });
}

export async function partyPositions(ctx: Ctx): Promise<{ party_id: string; party_name: string; position_id: string | null }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SETUP, "read");
    return (await tx.query("SELECT p.id AS party_id, p.name AS party_name, pf.position_id FROM party p LEFT JOIN party_fiscal_position pf ON pf.party_id = p.id WHERE p.is_active ORDER BY p.name LIMIT 500")).rows;
  });
}

// ---------------------------------------------------------------- instalments and the early-payment discount

/** When a posted invoice was issued under a term with instalments, record each due date and amount (the last takes the rounding remainder). */
async function makeDueLinesTx(tx: Tx, ctx: Ctx, inv: Invoice): Promise<void> {
  if (!inv.term_id || isRefund(inv.kind)) return;
  const lines = (await tx.query("SELECT pct::text, days FROM payment_term_line WHERE term_id = $1 ORDER BY seq", [inv.term_id])).rows as { pct: string; days: number }[];
  if (!lines.length) return;
  const total = (await tx.query("SELECT total::text FROM invoice WHERE id = $1", [inv.id])).rows[0].total as string;
  let left = total;
  for (const [i, l] of lines.entries()) {
    const last = i === lines.length - 1;
    const amt = last ? left : ((await tx.query("SELECT round($1::numeric * $2::numeric / 100, 2)::text AS a", [total, l.pct])).rows[0].a as string);
    left = (await tx.query("SELECT ($1::numeric - $2::numeric)::text AS l", [left, amt])).rows[0].l;
    if (Number(amt) <= 0) continue;
    await tx.query("INSERT INTO invoice_due_line (tenant_id, invoice_id, seq, due_date, amount) VALUES ($1,$2,$3,($4::date + $5::int),$6)", [ctx.tenantId, inv.id, i + 1, inv.invoice_date, l.days, amt]);
  }
}

export interface DueRow { seq: number; due_date: string; amount: string; residual: string }
/** The due dates of an invoice with what is still unpaid on each. */
export async function dueSchedule(ctx: Ctx, invoiceId: string): Promise<DueRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getRow<Invoice>(tx, ctx, catalogue, INVOICE, invoiceId);
    return (await tx.query("SELECT seq, due_date::text, amount::text, residual::text FROM invoice_due_open WHERE invoice_id = $1 ORDER BY seq", [invoiceId])).rows;
  });
}

export interface DiscountOffer { available: boolean; reason: string | null; pct: string; until: string | null; amount: string; taken: boolean }

/** Is an early-payment discount on offer for this invoice today, and how much would it be? */
export async function earlyDiscountOffer(ctx: Ctx, invoiceId: string): Promise<DiscountOffer> {
  return withTenant(ctx.tenantId, (tx) => offerTx(tx, ctx, invoiceId));
}

async function offerTx(tx: Tx, ctx: Ctx, invoiceId: string): Promise<DiscountOffer> {
  const inv = await getRow<Invoice>(tx, ctx, catalogue, INVOICE, invoiceId);
  const none = (reason: string | null, taken = false): DiscountOffer => ({ available: false, reason, pct: inv.discount_pct, until: inv.discount_until, amount: "0.00", taken });
  if (Number(inv.discount_pct) <= 0 || !inv.discount_until) return none(null);
  if (inv.status !== "posted" || (inv.kind !== "out_invoice" && inv.kind !== "in_bill")) return none("Only posted invoices and bills can take the discount.");
  if ((await tx.query("SELECT 1 FROM invoice_discount_taken WHERE invoice_id = $1", [invoiceId])).rowCount) return none("The discount was already taken.", true);
  if (Number((await tx.query("SELECT COALESCE(sum(amount), 0)::numeric AS n FROM invoice_allocation WHERE invoice_id = $1", [invoiceId])).rows[0].n) > 0) return none("The discount only applies before any payment is applied.");
  const today = new Date().toISOString().slice(0, 10);
  if (today > inv.discount_until) return none(`The offer ended on ${inv.discount_until}.`);
  const amount = (await tx.query("SELECT round($1::numeric * $2::numeric / 100, 2)::text AS a", [inv.total, inv.discount_pct])).rows[0].a as string;
  return { available: true, reason: null, pct: inv.discount_pct, until: inv.discount_until, amount, taken: false };
}

/**
 * Give the customer the early-payment discount (or take it from a supplier): a credit note for that percentage of every line, with the tax
 * reduced to match, posted and applied to the invoice, so the books and what is owed both drop by the same amount.
 */
export async function takeEarlyDiscount(ctx: Ctx, invoiceId: string): Promise<{ creditNoteId: string; amount: string }> {
  return withTenant(ctx.tenantId, async (tx) => {
    const inv = await getRow<Invoice>(tx, ctx, catalogue, INVOICE, invoiceId);
    await assertCanActAt(tx, ctx, catalogue, INVOICE, "post", inv.outlet_id);
    const offer = await offerTx(tx, ctx, invoiceId);
    if (!offer.available) throw new UserError(offer.reason ?? "There is no early-payment discount on this invoice.");
    const lines = (await tx.query("SELECT product_id, description, account_id, qty::text AS qty, unit_price::text AS unit_price, discount_pct::text AS discount_pct, tax_rate::text AS tax_rate FROM invoice_line WHERE invoice_id = $1 ORDER BY seq", [invoiceId])).rows;
    const out = inv.kind === "out_invoice";
    const credit = await saveInvoiceTx(tx, ctx, {
      kind: out ? "out_refund" : "in_refund", outletId: inv.outlet_id, partyId: inv.party_id, invoiceDate: new Date().toISOString().slice(0, 10), originalInvoiceId: invoiceId,
      ref: `Early-payment discount on ${inv.number}`, note: `${offer.pct}% for paying by ${offer.until}`,
      lines: await Promise.all(lines.map(async (l) => ({
        productId: l.product_id as string | null, description: `Early-payment discount: ${l.description as string}`, accountId: l.account_id as string, qty: l.qty as string,
        unitPrice: (await tx.query("SELECT round($1::numeric * $2::numeric / 100, 4)::text AS p", [l.unit_price, offer.pct])).rows[0].p as string,
        discountPct: l.discount_pct as string, taxRate: l.tax_rate as string,
      }))),
    });
    const posted = await postInvoiceTx(tx, ctx, credit.id);
    await tx.query("INSERT INTO invoice_discount_taken (tenant_id, invoice_id, credit_note_id, amount, taken_by) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, invoiceId, posted.id, posted.total, ctx.userId]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'invoice.early_discount','invoice',$3,$4)", [ctx.tenantId, ctx.userId, invoiceId, JSON.stringify({ creditNoteId: posted.id, amount: posted.total })]);
    return { creditNoteId: posted.id, amount: posted.total };
  }).catch(friendly);
}

// ---------------------------------------------------------------- withholding tax

export interface WithholdingCategory { id: string; name: string; rate: string; scope: "sales" | "purchase" | "both"; is_active: boolean }

export async function listWithholding(ctx: Ctx, f: { kind?: "in" | "out"; includeInactive?: boolean } = {}): Promise<WithholdingCategory[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SETUP, "read");
    return (await tx.query(
      "SELECT id, name, rate::text, scope, is_active FROM withholding_category WHERE ($1::boolean OR is_active) AND ($2::text IS NULL OR scope IN ('both', $2)) ORDER BY name",
      [f.includeInactive ?? false, f.kind ? (f.kind === "in" ? "sales" : "purchase") : null],
    )).rows;
  });
}

export async function saveWithholding(ctx: Ctx, input: { name: string; rate: string | number; scope?: "sales" | "purchase" | "both" }): Promise<void> {
  const d = check(z.object({ name: z.string().trim().min(1, "Enter a name.").max(60), rate: percent.refine((v) => Number(v) > 0, "Enter a rate above zero."), scope: z.enum(["sales", "purchase", "both"]).default("purchase") }), input, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SETUP, "create");
    await tx.query("INSERT INTO withholding_category (tenant_id, name, rate, scope) VALUES ($1,$2,$3,$4)", [ctx.tenantId, d.name, d.rate, d.scope]);
  }).catch((e) => {
    if (uniqueViolation(e)) throw new UserError("A withholding tax with that name already exists.");
    throw e;
  });
}

export async function setWithholdingActive(ctx: Ctx, id: string, active: boolean): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SETUP, "write");
    await tx.query("UPDATE withholding_category SET is_active = $2 WHERE id = $1", [id, active]);
  });
}

export interface WithholdingRow { payment_id: string; number: string; payment_date: string; party_name: string; kind: "in" | "out"; category: string; withheld: string; withheld_base: string }
/** Tax held back in a period, payment by payment, in the company's currency, with the total. "out" is what we owe the authority; "in" is what customers paid on our behalf. */
export async function withholdingReport(ctx: Ctx, f: { from: string; to: string }): Promise<{ rows: WithholdingRow[]; owed: string; claimable: string }> {
  check(z.object({ from: isoDate, to: isoDate }), f, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PAYMENT, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, PAYMENT, "read", 3);
    const r = await tx.query(
      `SELECT p.id AS payment_id, p.number, p.payment_date::text, pa.name AS party_name, p.kind, c.name AS category, p.withholding_amount::text AS withheld,
              round(p.withholding_amount * p.fx_rate, 2)::text AS withheld_base
         FROM (SELECT * FROM payment WHERE ${scope.sql}) p JOIN party pa ON pa.id = p.party_id JOIN withholding_category c ON c.id = p.withholding_category_id
        WHERE p.status = 'posted' AND p.withholding_amount > 0 AND p.payment_date BETWEEN $1::date AND $2::date ORDER BY p.payment_date, p.number`,
      [f.from, f.to, ...scope.params],
    );
    const sum = async (k: string) => (await tx.query("SELECT COALESCE(sum(x::numeric), 0)::numeric(20,2)::text AS t FROM unnest($1::text[]) x", [r.rows.filter((x) => x.kind === k).map((x) => x.withheld_base)])).rows[0].t as string;
    return { rows: r.rows, owed: await sum("out"), claimable: await sum("in") };
  });
}

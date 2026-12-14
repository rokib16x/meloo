import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, decimal, isoDate, percent, quantity, unitPrice, uuid } from "@/platform/data/validate";
import { emit } from "@/platform/events";
import { queueMail } from "@/platform/mail/outbox";
import { renderMail } from "@/platform/mail/templates";
import { appBaseUrl } from "@/platform/auth/reset";
import { redactRows } from "@/platform/security/fields";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import { assertCan, assertCanActAt, assertGroup, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { mapLedgerError, postSystemEntryTx, reverseSystemEntryTx, settingsTx } from "../accounting/service";
import type { Party } from "../contacts/service";
import { baseCurrencyTx, rateOnTx } from "../accounting/currency";
import { amountInWords } from "./words";
import { productModelsTx, type Share } from "./analytic";
import { STANDARD_CHEQUE, type ChequeLayout } from "../accounting/setup";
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
  /** Shared across several tags of a category: dimension id -> values and their share in percent. */
  split: Record<string, { valueId: string; share: string }[]>;
  /** Where the goods go, when not the customer's own address. */
  delivery_address: string | null;
  /** Incoterms 2020 code (FOB, CIF...) and the named place it refers to. */
  incoterm: Incoterm | null;
  incoterm_place: string | null;
  no_rounding: boolean;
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
  /** Who sold it (customer documents): the person who made the sales order, or who wrote the invoice. */
  salesperson_id: string | null;
  /** The date the ledger entry and VAT use when it differs from the invoice date (a bill that arrived late); null: the invoice date. */
  accounting_date: string | null;
  /** Added to make the total a round figure (cash rounding); 0 when not rounded. */
  rounding: string;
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
  split: Record<string, { valueId: string; share: string }[]>;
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
  /** What the row links to: the payment, or the other document (the credit note used, or the invoice it was used on). */
  other_kind: "payment" | "invoice" | "writeoff";
  other_id: string;
  /** A credit note applied to the invoice it corrects; it can't be un-applied, only cancelled. */
  correction: boolean;
}
export interface InvoiceView extends Invoice {
  party_name: string;
  salesperson_name: string | null;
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
  /** customer or supplier; null on older payments, which follow their direction (in = customer, out = supplier). */
  partner_type: "customer" | "supplier" | null;
  /** How the money moved: transfer, cheque, cash, card or online; null when not said. */
  method: PaymentMethod | null;
  cheque_number: string | null;
}
export const PAYMENT_METHODS = ["transfer", "cheque", "cash", "card", "online"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
/** Which side a payment is on: a refund to a customer goes out but is still the customer's. */
export const paymentSide = (p: Pick<Payment, "kind" | "partner_type">): "customer" | "supplier" => p.partner_type ?? (p.kind === "in" ? "customer" : "supplier");
/** The documents a payment settles: in from a customer pays invoices, out to a customer pays back credit notes, and so on. */
const docKindFor = (kind: Payment["kind"], side: "customer" | "supplier"): InvoiceKind =>
  side === "customer" ? (kind === "in" ? "out_invoice" : "out_refund") : kind === "out" ? "in_bill" : "in_refund";
const PAYMENT_SIDE_SQL = `COALESCE(p.partner_type, CASE p.kind WHEN 'in' THEN 'customer' ELSE 'supplier' END)`;

// ---------------------------------------------------------------- input

/** Incoterms 2020: who pays freight and insurance, and where the risk passes to the buyer. */
export const INCOTERMS = ["EXW", "FCA", "CPT", "CIP", "DAP", "DPU", "DDP", "FAS", "FOB", "CFR", "CIF"] as const;
export type Incoterm = (typeof INCOTERMS)[number];

const tagMap = z.record(z.string().uuid(), z.string().uuid()).default({});
const splitMap = z.record(z.string().uuid(), z.array(z.object({ valueId: z.string().uuid("Choose a tag on every row of a split."), share: z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/, "Enter each share as a percentage like 60 or 33.33.") })).max(20));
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
  /** The line shared across several tags of a category; wins over the line's own tag and the document's in that category. */
  split: z.lazy(() => splitMap).optional(),
  sourceLineId: z.string().uuid().optional(),
});
const invoiceInput = z.object({
  id: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  kind: z.enum(["out_invoice", "in_bill", "out_refund", "in_refund"]),
  outletId: uuid("Choose the outlet."),
  partyId: uuid("Choose a customer or supplier."),
  invoiceDate: isoDate,
  /** When the ledger entry should be dated differently from the invoice (later): the VAT and the books follow this date. */
  accountingDate: isoDate.optional().or(z.literal("").transform(() => undefined)),
  /** Who sold it; customer documents only. Left out on a new customer document: the person writing it. */
  salespersonId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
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
  /** Share the document across several tags of a category instead of one: dimension id -> values with shares adding up to 100. */
  split: splitMap.optional(),
  deliveryAddress: z.string().trim().max(300).optional(),
  incoterm: z.enum(INCOTERMS).optional().or(z.literal("").transform(() => undefined)),
  incotermPlace: z.string().trim().max(100).optional(),
  /** Keep this customer invoice's total exact even when the company rounds totals for cash. */
  noRounding: z.boolean().optional(),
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

/** A document's split: shares add up to 100 in each category, each tag named once and belonging to the category. */
async function checkSplitTx(tx: Tx, split: Record<string, { valueId: string; share: string }[]>): Promise<void> {
  for (const [dim, parts] of Object.entries(split)) {
    if (new Set(parts.map((x) => x.valueId)).size !== parts.length) throw new UserError("A tag can be named only once in a split.");
    const ok = (await tx.query(
      `SELECT sum(x.share::numeric) = 100 AND bool_and(x.share::numeric > 0) AS shares,
              bool_and(EXISTS (SELECT 1 FROM analytic_value v WHERE v.id = x.value_id::uuid AND v.dimension_id = $2)) AS tags
         FROM unnest($1::text[], $3::text[]) AS x(share, value_id)`,
      [parts.map((x) => x.share), dim, parts.map((x) => x.valueId)],
    )).rows[0];
    if (!ok.shares) throw new UserError("The shares of a split must add up to 100%.");
    if (!ok.tags) throw new UserError("Choose tags of the category being split.");
  }
}

async function recompute(tx: Tx, id: string): Promise<void> {
  // Customer documents in the base currency are rounded to the company's cash rounding step, if it has one; the difference
  // is the invoice's rounding (booked to the cash difference account when posted). A credit note for the whole of an invoice
  // takes the invoice's rounding, whatever the setting is now, so it cancels it exactly. A total that would round to
  // nothing stays exact.
  await tx.query(
    `UPDATE invoice i SET subtotal = t.s, tax_total = t.x, rounding = t.r, total = t.s + t.x + t.r, updated_at = now()
       FROM (SELECT s, x,
                    CASE WHEN o.id IS NOT NULL AND o.subtotal + o.tax_total = s + x THEN o.rounding
                         WHEN step IS NULL OR rounded <= 0 THEN 0
                         ELSE rounded - (s + x) END AS r
               FROM (SELECT s, x, step, CASE rule WHEN 'up' THEN ceil((s + x) / step) WHEN 'down' THEN floor((s + x) / step) ELSE round((s + x) / step) END * step AS rounded
                       FROM (SELECT COALESCE(sum(line_subtotal), 0) AS s, COALESCE(sum(tax_amount), 0) AS x FROM invoice_line WHERE invoice_id = $1) a
                       LEFT JOIN (SELECT c.cash_rounding AS step, c.cash_rounding_rule AS rule FROM billing_company c
                                    JOIN invoice d ON d.id = $1 AND d.kind IN ('out_invoice', 'out_refund') AND d.currency IS NULL AND NOT d.no_rounding) c ON TRUE) q
               LEFT JOIN invoice o ON o.id = (SELECT original_invoice_id FROM invoice WHERE id = $1)) t
      WHERE i.id = $1`,
    [id],
  );
}

export type RoundingRule = "half_up" | "up" | "down";

/** The company's cash rounding step (null: totals are not rounded). */
export async function getCashRounding(ctx: Ctx): Promise<string | null> {
  return (await getCashRoundingSetup(ctx)).step;
}
/** The step and how totals round to it: to the nearest step, always up, or always down. */
export async function getCashRoundingSetup(ctx: Ctx): Promise<{ step: string | null; rule: RoundingRule }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, INVOICE, "read");
    const r = (await tx.query("SELECT cash_rounding::text AS step, cash_rounding_rule AS rule FROM billing_company")).rows[0];
    return { step: (r?.step as string | null | undefined) ?? null, rule: (r?.rule as RoundingRule | undefined) ?? "half_up" };
  });
}

/** Round customer invoice totals to a step from now on (drafts are rounded when next saved); empty turns it off. */
export async function setCashRounding(ctx: Ctx, step: string, rule: RoundingRule = "half_up"): Promise<void> {
  const v = check(z.string().trim().regex(/^(\d{1,6}(\.\d{1,2})?)?$/, "Enter the step as a number like 1 or 0.50, or leave it empty."), step, UserError);
  const how = check(z.enum(["half_up", "up", "down"]), rule, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SETUP, "create");
    if (v && Number(v) <= 0) throw new UserError("The step must be more than zero.");
    await tx.query(
      `INSERT INTO billing_company (tenant_id, cash_rounding, cash_rounding_rule) VALUES ($1, $2, $3)
       ON CONFLICT (tenant_id) DO UPDATE SET cash_rounding = EXCLUDED.cash_rounding, cash_rounding_rule = EXCLUDED.cash_rounding_rule, updated_at = now()`,
      [ctx.tenantId, v || null, how],
    );
  });
}

/** How much of a posted invoice is still unpaid. */
export async function residualTx(tx: Tx, invoiceId: string): Promise<string> {
  const r = await tx.query("SELECT (i.total - COALESCE((SELECT sum(amount) FROM invoice_allocation WHERE invoice_id = i.id OR refund_id = i.id), 0))::text AS r FROM invoice i WHERE i.id = $1", [invoiceId]);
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
  // Lines that name no account go to the sales (or purchase) journal's own account, else the company-wide default.
  const journalAccount = (await tx.query("SELECT default_account_id FROM journal WHERE code = $1", [isOut(d.kind) ? "SAL" : "PUR"])).rows[0]?.default_account_id as string | null | undefined;
  const defaultAccount = journalAccount ?? (isOut(d.kind) ? settings.sales_income : settings.purchase_expense);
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
  // Rows without a tag are dropped; a category left with no rows has no split.
  const split = Object.fromEntries(Object.entries(d.split ?? {}).map(([dim, parts]) => [dim, parts.filter((x) => x.valueId)] as const).filter(([, parts]) => parts.length));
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
    tags: JSON.stringify(Object.fromEntries(Object.entries(d.tags ?? {}).filter(([dim]) => !split[dim]))),
    split: JSON.stringify(split),
    delivery_address: d.deliveryAddress || null,
    incoterm: d.incoterm ?? null,
    incoterm_place: d.incoterm ? d.incotermPlace || null : null,
    no_rounding: d.noRounding ?? (original ? original.no_rounding : false),
    accounting_date: d.accountingDate && d.accountingDate !== d.invoiceDate ? d.accountingDate : null,
    // Named, else kept from the draft, else the corrected invoice's, else the person writing it. Someone who has since left
    // stays on what they sold (the company-scoped key still checks the person belongs to this company).
    salesperson_id: isOut(d.kind)
      ? (d.salespersonId ?? (d.id ? ((await tx.query("SELECT salesperson_id FROM invoice WHERE id = $1", [d.id])).rows[0]?.salesperson_id as string | null | undefined) : null) ?? original?.salesperson_id ?? ctx.userId)
      : null,
  };
  if (d.accountingDate && d.accountingDate < d.invoiceDate) throw new UserError("The accounting date can't be before the invoice date.");
  await checkSplitTx(tx, split);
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
    const lineSplit = Object.fromEntries(Object.entries(l.split ?? {}).map(([dim, parts]) => [dim, parts.filter((x) => x.valueId)] as const).filter(([, parts]) => parts.length));
    await checkSplitTx(tx, lineSplit);
    const lineTags = Object.fromEntries(Object.entries(l.tags ?? {}).filter(([dim]) => !lineSplit[dim]));
    await tx.query(
      `INSERT INTO invoice_line (tenant_id, invoice_id, seq, product_id, description, account_id, qty, unit_price, discount_pct, tax_rate, tags, source_line_id, split)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [ctx.tenantId, inv.id, ++seq, l.productId ?? null, description, l.accountId ?? defaultAccount, l.qty, net, l.discountPct, rate, JSON.stringify(lineTags), l.sourceLineId ?? null, JSON.stringify(lineSplit)],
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
      "SELECT id, seq, product_id, description, account_id, line_subtotal::text AS subtotal, tax_amount::text AS tax, tags, split, source_line_id, qty::text AS qty FROM invoice_line WHERE invoice_id = $1 ORDER BY seq",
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
    const baseLines = [] as { accountId: string; description: string; tags: Record<string, string>; split: Record<string, { valueId: string; share: string }[]>; amount: string }[];
    // Per category, the first that applies wins: the line's split, the line's tag, the document's split, the document's tag,
    // a model for the line's product; the ledger's account and partner models then fill what is still untagged.
    const byProduct = lines.some((l) => l.product_id) ? await productModelsTx(tx) : new Map();
    for (const l of lines) {
      const lineSplit = (l.split ?? {}) as Record<string, Share[]>;
      const own = l.tags as Record<string, string>;
      const docSplit = Object.fromEntries(Object.entries(inv.split ?? {}).filter(([dim, parts]) => !own[dim] && !lineSplit[dim] && parts.length));
      const tags = Object.fromEntries(Object.entries({ ...inv.tags, ...own }).filter(([dim]) => !lineSplit[dim] && (own[dim] || !docSplit[dim])));
      const split: Record<string, Share[]> = { ...docSplit, ...lineSplit };
      for (const [dim, parts] of (byProduct.get(l.product_id) ?? new Map<string, Share[]>()) as Map<string, Share[]>) {
        if (tags[dim] || split[dim]) continue;
        if (parts.length === 1) tags[dim] = parts[0]!.valueId;
        else split[dim] = parts;
      }
      baseLines.push({ accountId: l.account_id as string, description: l.description as string, tags, split, amount: await conv(l.subtotal) });
    }
    const baseVat = await conv(inv.tax_total);
    const baseRounding = await conv(inv.rounding ?? "0");
    if (Number(baseRounding) !== 0 && !settings.cash_difference) throw new UserError("The cash difference account isn't set. Check Accounting settings.");
    const baseTotal = (await tx.query("SELECT (COALESCE(sum(x::numeric), 0) + $2::numeric + $3::numeric)::text AS t FROM unnest($1::text[]) x", [baseLines.map((l) => l.amount), baseVat, baseRounding])).rows[0].t as string;
    const entryLines = [
      { accountId: control, partyId: inv.party_id, dueDate: inv.due_date, description: `${number} ${p.name}`, tags: inv.tags, ...side(baseTotal, dn) },
      ...baseLines.map((l) => ({ accountId: l.accountId, description: l.description, tags: l.tags, split: l.split, ...side(l.amount, !dn) })),
      { accountId: vat, description: `VAT ${number}`, tags: inv.tags, ...side(baseVat, !dn) },
      // Rounded up: a little more owed (booked like income); rounded down: a little less (like a cost).
      ...(Number(baseRounding) !== 0 ? [{ accountId: settings.cash_difference!, description: `Rounding ${number}`, ...(baseRounding.startsWith("-") ? side(baseRounding.slice(1), dn) : side(baseRounding, !dn)) }] : []),
    ];
    const entry = await postSystemEntryTx(tx, ctx, {
      journalCode: isOut(inv.kind) ? "SAL" : "PUR",
      outletId: inv.outlet_id,
      date: inv.accounting_date ?? inv.invoice_date,
      ref: number,
      narration: `${p.name}${inv.ref ? ` (${inv.ref})` : ""}`,
      sourceType: "invoice",
      sourceId: inv.id,
      lines: entryLines,
    });
    await tx.query("UPDATE invoice SET status = 'posted', number = $2, move_id = $3, posted_at = now(), updated_at = now() WHERE id = $1", [id, number, entry.id]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'post','billing.invoice',$3,$4)", [ctx.tenantId, ctx.userId, id, JSON.stringify({ number, total: inv.total })]);
    await makeDueLinesTx(tx, ctx, inv);

    if (isRefund(inv.kind)) {
      // The credit note settles what is still owed on the invoice it corrects; anything beyond that stays open on the
      // credit note as credit, to use on other invoices or pay back (useCredit, refundCredit).
      const original = (await tx.query("SELECT id, total FROM invoice WHERE id = $1 FOR UPDATE", [inv.original_invoice_id])).rows[0];
      if (!original) throw new UserError("The invoice this corrects no longer exists.");
      // However they are used, the credit notes of one invoice can't add up to more than the invoice itself.
      const over = (await tx.query(
        "SELECT COALESCE(sum(total), 0) > $2::numeric AS over FROM invoice WHERE original_invoice_id = $1 AND status = 'posted'",
        [inv.original_invoice_id, original.total],
      )).rows[0].over;
      if (over) throw new UserError("The credit notes for this invoice would add up to more than the invoice.");
      const left = await residualTx(tx, inv.original_invoice_id!);
      const apply = (await tx.query("SELECT LEAST($1::numeric, GREATEST($2::numeric, 0))::text AS a", [inv.total, left])).rows[0].a as string;
      if (Number(apply) > 0) {
        await tx.query("INSERT INTO invoice_allocation (tenant_id, invoice_id, refund_id, amount, allocated_on, created_by) VALUES ($1,$2,$3,$4,$5,$6)", [ctx.tenantId, inv.original_invoice_id, id, apply, inv.invoice_date, ctx.userId]); // same currency and rate as the invoice: no exchange difference
      }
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
      const paidBack = await tx.query("SELECT 1 FROM invoice_allocation WHERE invoice_id = $1 LIMIT 1", [id]);
      if (paidBack.rowCount) throw new UserError("Money has been paid back against this credit note. Cancel that refund first.");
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
  method: z.enum(PAYMENT_METHODS).optional().or(z.literal("").transform(() => undefined)),
  chequeNumber: z.string().trim().max(40).optional().or(z.literal("").transform(() => undefined)),
  /** Paying one invoice for less than it owes and marking it fully paid: the rest is written off to this account. */
  writeOffAccountId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  writeOffLabel: z.string().trim().max(120).optional().or(z.literal("").transform(() => undefined)),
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

async function registerPaymentTx(tx: Tx, ctx: Ctx, d: z.output<typeof paymentInput>, opts: { side?: "customer" | "supplier" } = {}): Promise<Payment> {
  {
    await assertCanActAt(tx, ctx, catalogue, PAYMENT, "pay", d.outletId);
    const side = opts.side ?? (d.kind === "in" ? "customer" : "supplier");
    const refund = side !== (d.kind === "in" ? "customer" : "supplier");
    const kindForParty: InvoiceKind = docKindFor(d.kind, side);
    const p = await party(tx, ctx, d.partyId, kindForParty);
    if (refund && d.withholdingCategoryId) throw new UserError("Tax can't be held back from a refund.");
    const journal = (await tx.query("SELECT code, kind, default_account_id FROM journal WHERE id = $1 AND is_active", [d.journalId])).rows[0];
    if (!journal || (journal.kind !== "bank" && journal.kind !== "cash")) throw new UserError("Choose a bank or cash journal.");
    const settings = await settingsTx(tx);
    const money = journal.default_account_id ?? (journal.kind === "bank" ? settings.bank : settings.cash);
    const control = side === "customer" ? settings.receivable : settings.payable;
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
           SELECT i.id, i.due_date, i.created_at, i.total - COALESCE((SELECT sum(amount) FROM invoice_allocation WHERE invoice_id = i.id OR refund_id = i.id), 0) AS residual
             FROM (SELECT * FROM invoice WHERE ${scope.sql}) i WHERE i.party_id = $1 AND i.status = 'posted' AND i.kind = $2 AND i.currency IS NOT DISTINCT FROM $${4 + scope.params.length}::text
         ), run AS (SELECT id, residual, sum(residual) OVER (ORDER BY due_date, created_at, id) AS cum FROM open WHERE residual > 0)
         SELECT id, LEAST(residual, $3::numeric - (cum - residual))::text AS amount FROM run WHERE $3::numeric - (cum - residual) > 0 ORDER BY cum`,
        [d.partyId, kindForParty, d.amount, ...scope.params, currency],
      );
      allocations = plan.rows.map((r) => ({ invoiceId: r.id as string, amount: r.amount as string }));
    }
    const sum = await tx.query("SELECT COALESCE(sum(a::numeric), 0) > $2::numeric AS over, COALESCE(sum(a::numeric), 0) < $2::numeric AS under FROM unnest($1::text[]) a", [allocations.map((a) => a.amount), d.amount]);
    if (sum.rows[0].over) throw new UserError("You've applied more than the payment amount.");
    // A refund only pays back credit notes; it never leaves money of its own as credit.
    if (refund && sum.rows[0].under) throw new UserError("A refund must be applied in full to credit notes.");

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
      partner_type: side,
      method: d.method ?? null,
      cheque_number: d.method === "cheque" ? d.chequeNumber ?? null : null,
      created_by: ctx.userId,
    });
    for (const a of allocations) await allocateTx(tx, ctx, pay, a.invoiceId, a.amount, d.date);
    if (d.writeOffAccountId) {
      if (refund) throw new UserError("A refund can't write off a difference.");
      if (allocations.length !== 1) throw new UserError("A difference can be written off only when the payment pays one invoice.");
      const inv = await getRow<Invoice>(tx, ctx, catalogue, INVOICE, allocations[0]!.invoiceId);
      const left = await residualTx(tx, inv.id);
      if (Number(left) <= 0) throw new UserError("Nothing is left to write off: the payment covers the whole invoice.");
      await writeOffTx(tx, ctx, inv, left, d.writeOffAccountId, d.writeOffLabel ?? "Payment difference", d.date, number);
    }
    return pay;
  }
}

/**
 * Settle what is left on an invoice or bill without money: a customer's short payment written off as a loss (bank charges, a small
 * discount), or what a supplier let go. Booked at the document's own rate, so no exchange difference arises.
 */
async function writeOffTx(tx: Tx, ctx: Ctx, inv: Invoice, amount: string, accountId: string, label: string, date: string, ref: string): Promise<void> {
  if (inv.kind !== "out_invoice" && inv.kind !== "in_bill") throw new UserError("Only invoices and bills can have a difference written off.");
  const acc = (await tx.query("SELECT subtype, is_active FROM account WHERE id = $1", [accountId])).rows[0];
  if (!acc || !acc.is_active) throw new UserError("Choose an active account for the write-off.");
  if (["receivable", "payable", "bank", "cash"].includes(acc.subtype)) throw new UserError("Write the difference off to an income, expense or other account, not a receivable, payable, bank or cash account.");
  const settings = await settingsTx(tx);
  const control = inv.kind === "out_invoice" ? settings.receivable : settings.payable;
  if (!control) throw new UserError("The receivable or payable account isn't set. Check Accounting settings.");
  const base = (await tx.query("SELECT round($1::numeric * $2::numeric, 2)::text AS v", [amount, inv.fx_rate])).rows[0].v as string;
  const entry = await postSystemEntryTx(tx, ctx, {
    journalCode: "GEN",
    outletId: inv.outlet_id,
    date,
    ref: `${ref} ${inv.number ?? ""}`.trim(),
    narration: `${label}: ${inv.number ?? "invoice"}`,
    sourceType: "writeoff",
    sourceId: inv.id,
    lines:
      inv.kind === "out_invoice"
        ? [{ accountId, debit: base, description: label }, { accountId: control, partyId: inv.party_id, credit: base, description: label }]
        : [{ accountId: control, partyId: inv.party_id, debit: base, description: label }, { accountId, credit: base, description: label }],
  });
  await tx.query(
    "INSERT INTO invoice_allocation (tenant_id, invoice_id, amount, allocated_on, created_by, writeoff_move_id, writeoff_label) VALUES ($1,$2,$3,$4,$5,$6,$7)",
    [ctx.tenantId, inv.id, amount, date, ctx.userId, entry.id, label],
  );
}

/**
 * Pay (or collect) a whole set of invoices at once, the way a payment run works: one payment per customer or supplier for exactly what
 * is still owed on the chosen invoices, each applied to them. All succeed together or none does.
 */
// ---------------------------------------------------------------- draft payments and sending

export interface PaymentDraft {
  id: string; outlet_id: string; kind: "in" | "out"; party_id: string; party_name: string; journal_id: string; journal_name: string;
  payment_date: string; amount: string; currency: string | null; ref: string | null; method: PaymentMethod | null; cheque_number: string | null;
  created_by: string; created_at: string;
}

/** VAT on a document by rate, added up in the database: the totals footer shows one line per rate. */
export async function vatByRate(ctx: Ctx, invoiceId: string): Promise<{ rate: string; base: string; tax: string }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getRow<Invoice>(tx, ctx, catalogue, INVOICE, invoiceId);
    return (await tx.query(
      `SELECT trim_scale(tax_rate)::text AS rate, sum(line_subtotal)::text AS base, sum(tax_amount)::text AS tax
         FROM invoice_line WHERE invoice_id = $1 AND tax_rate <> 0 GROUP BY tax_rate ORDER BY tax_rate DESC`, [invoiceId])).rows;
  });
}

/** Draft payments that will pay this invoice once posted (named on it, or set to pay the party's oldest invoices first). */
export async function draftPaymentsFor(ctx: Ctx, invoiceId: string): Promise<{ id: string; amount: string; payment_date: string; named: boolean }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    const inv = await getRow<Invoice>(tx, ctx, catalogue, INVOICE, invoiceId);
    const scope = await scopedWhere(tx, ctx, catalogue, PAYMENT, "read", 3);
    return (await tx.query(
      `SELECT d.id, d.amount::text, d.payment_date::text, (d.input->'allocations') @> jsonb_build_array(jsonb_build_object('invoiceId', $1::text)) AS named
         FROM (SELECT * FROM payment_draft WHERE ${scope.sql}) d
        WHERE d.status = 'draft' AND d.party_id = $2
          AND ((d.input->'allocations') @> jsonb_build_array(jsonb_build_object('invoiceId', $1::text))
               OR (COALESCE(jsonb_array_length(d.input->'allocations'), 0) = 0 AND (d.input->>'autoApply')::boolean))
        ORDER BY d.payment_date`,
      [invoiceId, inv.party_id, ...scope.params],
    )).rows;
  });
}

/**
 * Prepare a payment to post later: checked now like a payment would be at its form, but given no number and no ledger entry
 * until it is posted. Anyone who may record payments at the outlet may prepare one; posting needs the same right.
 */
export async function saveDraftPayment(ctx: Ctx, raw: PaymentInput & { id?: string }): Promise<{ id: string }> {
  const d = check(paymentInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, PAYMENT, "pay", d.outletId);
    await party(tx, ctx, d.partyId, d.kind === "in" ? "out_invoice" : "in_bill");
    const journal = (await tx.query("SELECT kind FROM journal WHERE id = $1 AND is_active", [d.journalId])).rows[0];
    if (!journal || (journal.kind !== "bank" && journal.kind !== "cash")) throw new UserError("Choose a bank or cash journal.");
    const vals = [d.outletId, d.kind, d.partyId, d.journalId, d.date, d.amount, d.currency ?? null, d.ref || null, d.method ?? null, d.method === "cheque" ? d.chequeNumber ?? null : null, JSON.stringify(d)];
    if (raw.id) {
      const was = (await tx.query("SELECT outlet_id FROM payment_draft WHERE id = $1 AND status = 'draft'", [raw.id])).rows[0];
      if (!was) throw new UserError("That draft was posted or removed.");
      await assertCanActAt(tx, ctx, catalogue, PAYMENT, "pay", was.outlet_id);
      const r = await tx.query(
        `UPDATE payment_draft SET outlet_id = $2, kind = $3, party_id = $4, journal_id = $5, payment_date = $6, amount = $7, currency = $8, ref = $9, method = $10, cheque_number = $11, input = $12
          WHERE id = $1 AND status = 'draft' RETURNING id`,
        [raw.id, ...vals],
      );
      if (!r.rowCount) throw new UserError("That draft was posted or removed.");
      return { id: raw.id };
    }
    const r = await tx.query(
      `INSERT INTO payment_draft (tenant_id, outlet_id, kind, party_id, journal_id, payment_date, amount, currency, ref, method, cheque_number, input, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
      [ctx.tenantId, ...vals, ctx.userId],
    );
    return { id: r.rows[0].id as string };
  }).catch(friendly);
}

export async function listDraftPayments(ctx: Ctx, f: { kind?: "in" | "out" } = {}): Promise<PaymentDraft[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PAYMENT, "read");
    // Drafts follow the same outlet limits as payments.
    const scope = await scopedWhere(tx, ctx, catalogue, PAYMENT, "read", 2);
    return (await tx.query(
      `SELECT d.id, d.outlet_id, d.kind, d.party_id, p.name AS party_name, d.journal_id, j.name AS journal_name, d.payment_date::text AS payment_date,
              d.amount::text AS amount, d.currency, d.ref, d.method, d.cheque_number, d.created_by, d.created_at::text AS created_at
         FROM (SELECT * FROM payment_draft WHERE ${scope.sql}) d JOIN party p ON p.id = d.party_id JOIN journal j ON j.id = d.journal_id
        WHERE d.status = 'draft' AND ($1::text IS NULL OR d.kind = $1) ORDER BY d.payment_date, d.created_at`,
      [f.kind ?? null, ...scope.params],
    )).rows;
  });
}

/** Post drafts as payments, all or none: each gets its number and ledger entry now, and is applied as its draft asked. */
export async function postDraftPayments(ctx: Ctx, ids: string[]): Promise<{ posted: number }> {
  const list = check(z.array(z.string().uuid()).min(1, "Choose at least one draft.").max(200), [...new Set(ids)], UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const rows = (await tx.query("SELECT id, input FROM payment_draft WHERE id = ANY($1::uuid[]) AND status = 'draft' ORDER BY payment_date, created_at FOR UPDATE", [list])).rows;
    if (rows.length !== list.length) throw new UserError("Some of those drafts were already posted or removed.");
    for (const r of rows) {
      const pay = await registerPaymentTx(tx, ctx, check(paymentInput, r.input, UserError));
      await tx.query("UPDATE payment_draft SET status = 'posted', payment_id = $2 WHERE id = $1", [r.id, pay.id]);
    }
    return { posted: rows.length };
  }).catch(friendly);
}

export async function deleteDraftPayment(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const d = (await tx.query("SELECT outlet_id FROM payment_draft WHERE id = $1 AND status = 'draft'", [id])).rows[0];
    if (!d) throw new UserError("That draft was posted or removed.");
    await assertCanActAt(tx, ctx, catalogue, PAYMENT, "pay", d.outlet_id);
    await tx.query("DELETE FROM payment_draft WHERE id = $1", [id]);
  });
}

/** Mark a posted payment as sent (the cheque handed over, the transfer instruction given to the bank), or take the mark off. */
export async function markPaymentSent(ctx: Ctx, id: string, sent: boolean, date?: string): Promise<void> {
  const on = check(isoDate.optional(), date || undefined, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    const pay = await getRow<Payment>(tx, ctx, catalogue, PAYMENT, id);
    await assertCanActAt(tx, ctx, catalogue, PAYMENT, "pay", pay.outlet_id);
    if (pay.status !== "posted") throw new UserError("Only a posted payment can be marked as sent.");
    if (pay.kind !== "out") throw new UserError("Only money going out is sent.");
    if (sent) {
      await tx.query(
        "INSERT INTO payment_send (tenant_id, payment_id, sent_on, sent_by) VALUES ($1,$2,COALESCE($3::date, current_date),$4) ON CONFLICT (tenant_id, payment_id) DO NOTHING",
        [ctx.tenantId, id, on ?? null, ctx.userId],
      );
    } else {
      await tx.query("DELETE FROM payment_send WHERE payment_id = $1", [id]);
    }
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,$3,'billing.payment',$4,'{}')", [ctx.tenantId, ctx.userId, sent ? "payment.sent" : "payment.unsent", id]);
  });
}

export async function registerBatchPayments(ctx: Ctx, raw: { kind: "in" | "out"; date: string; journalId: string; outletId: string; invoiceIds: string[] }): Promise<{ payments: number; total: string }> {
  const d = check(z.object({ kind: z.enum(["in", "out"]), date: isoDate, journalId: uuid("Choose where the money goes (bank or cash)."), outletId: uuid("Choose the outlet."), invoiceIds: z.array(z.string().uuid()).min(1, "Choose at least one invoice.").max(200) }), raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const want: InvoiceKind = d.kind === "in" ? "out_invoice" : "in_bill";
    const scope = await scopedWhere(tx, ctx, catalogue, INVOICE, "read", 3);
    const rows = (
      await tx.query(
        `SELECT i.id, i.party_id, i.currency, (i.total - COALESCE((SELECT sum(amount) FROM invoice_allocation WHERE invoice_id = i.id OR refund_id = i.id), 0))::text AS residual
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
    const baseAmounts: string[] = [];
    for (const list of byParty.values()) {
      const partyId = list[0]!.partyId;
      const amount = (await tx.query("SELECT sum(x::numeric)::numeric(20,2)::text AS t FROM unnest($1::text[]) x", [list.map((l) => l.residual)])).rows[0].t as string;
      if (!list[0]!.currency) baseAmounts.push(amount);
      await registerPaymentTx(tx, ctx, paymentInput.parse({ kind: d.kind, partyId, amount, currency: list[0]!.currency ?? undefined, date: d.date, journalId: d.journalId, outletId: d.outletId, ref: "Batch", allocations: list.map((l) => ({ invoiceId: l.id, amount: l.residual })) }));
    }
    // The total counts base-currency payments only, added up in the database.
    const total = (await tx.query("SELECT COALESCE(sum(x::numeric), 0)::numeric(20,2)::text AS t FROM unnest($1::text[]) x", [baseAmounts])).rows[0].t as string;
    return { payments: byParty.size, total };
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
  const want = docKindFor(pay.kind, paymentSide(pay));
  if (inv.kind !== want || inv.party_id !== pay.party_id) {
    throw new UserError(isRefund(want) ? "A refund can only be applied to that partner's credit notes." : "A payment can only be applied to that customer's invoices (or that supplier's bills).");
  }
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
    const a = (await tx.query("SELECT a.id, a.invoice_id, a.payment_id, a.refund_id, a.fx_move_id, a.writeoff_move_id, a.amount::text AS amount, i.outlet_id FROM invoice_allocation a JOIN invoice i ON i.id = a.invoice_id WHERE a.id = $1", [allocationId])).rows[0];
    if (!a) throw new UserError("That allocation doesn't exist.");
    await assertCan(tx, ctx, catalogue, PAYMENT, "read");
    await assertCanActAt(tx, ctx, catalogue, PAYMENT, "unapply", a.outlet_id);
    if (a.refund_id) {
      const own = (await tx.query("SELECT original_invoice_id FROM invoice WHERE id = $1", [a.refund_id])).rows[0];
      if (own?.original_invoice_id === a.invoice_id) throw new UserError("A credit note stays applied to the invoice it corrects. Cancel the credit note instead.");
    }
    if (a.payment_id) {
      const pay = (await tx.query("SELECT kind, partner_type FROM payment WHERE id = $1", [a.payment_id])).rows[0] as Pick<Payment, "kind" | "partner_type">;
      if (paymentSide(pay) !== (pay.kind === "in" ? "customer" : "supplier")) throw new UserError("A refund stays applied to its credit note. Cancel the refund instead.");
    }
    await tx.query("DELETE FROM invoice_allocation WHERE id = $1", [allocationId]);
    if (a.fx_move_id) await reverseSystemEntryTx(tx, ctx, a.fx_move_id, new Date().toISOString().slice(0, 10));
    if (a.writeoff_move_id) await reverseSystemEntryTx(tx, ctx, a.writeoff_move_id, new Date().toISOString().slice(0, 10));
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'payment.unapply','invoice',$3,$4)", [ctx.tenantId, ctx.userId, a.invoice_id, JSON.stringify({ amount: a.amount, paymentId: a.payment_id })]);
  }).catch(friendly);
}

/** Reverse a payment in the books. Un-apply it from invoices first. */
export async function cancelPayment(ctx: Ctx, id: string): Promise<Payment> {
  return withTenant(ctx.tenantId, async (tx) => {
    const pay = await getRow<Payment>(tx, ctx, catalogue, PAYMENT, id);
    await assertCanActAt(tx, ctx, catalogue, PAYMENT, "cancel", pay.outlet_id);
    if (pay.status !== "posted") throw new UserError("This payment is already cancelled.");
    if (paymentSide(pay) !== (pay.kind === "in" ? "customer" : "supplier")) {
      // A refund is part of its credit note: cancelling it gives the credit back to the credit note.
      await tx.query("DELETE FROM invoice_allocation WHERE payment_id = $1", [id]);
    } else if ((await tx.query("SELECT 1 FROM invoice_allocation WHERE payment_id = $1 LIMIT 1", [id])).rowCount) {
      throw new UserError("This payment is applied to invoices. Un-apply it first.");
    }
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
            line_subtotal::text AS line_subtotal, tax_amount::text AS tax_amount, tags, split, source_line_id FROM invoice_line WHERE invoice_id = $1 ORDER BY seq`,
    [id],
  );
  const allocs = await tx.query(
    // On an invoice: the payments and credit notes that settle it. On a credit note also: the invoices it was used on.
    `SELECT a.id, a.invoice_id, a.payment_id, a.refund_id, a.amount::text AS amount, a.allocated_on::text AS allocated_on,
            CASE WHEN a.refund_id = $1 THEN iv.number ELSE COALESCE(p.number, r.number, a.writeoff_label) END AS from_number,
            CASE WHEN a.payment_id IS NOT NULL THEN 'payment' WHEN a.writeoff_move_id IS NOT NULL THEN 'writeoff' ELSE 'invoice' END AS other_kind,
            COALESCE(a.payment_id, a.writeoff_move_id, CASE WHEN a.refund_id = $1 THEN a.invoice_id ELSE a.refund_id END) AS other_id,
            (r.original_invoice_id IS NOT DISTINCT FROM a.invoice_id AND a.refund_id IS NOT NULL) AS correction
       FROM invoice_allocation a LEFT JOIN payment p ON p.id = a.payment_id LEFT JOIN invoice r ON r.id = a.refund_id JOIN invoice iv ON iv.id = a.invoice_id
      WHERE a.invoice_id = $1 OR a.refund_id = $1 ORDER BY a.created_at`,
    [id],
  );
  const paid = await tx.query(`SELECT COALESCE(sum(amount), 0)::text AS paid, (SELECT total FROM invoice WHERE id = $1)::numeric - COALESCE(sum(amount), 0) AS left FROM invoice_allocation WHERE invoice_id = $1 OR refund_id = $1`, [id]);
  const sp = inv.salesperson_id ? ((await tx.query("SELECT name FROM app_user WHERE id = $1", [inv.salesperson_id])).rows[0]?.name as string | undefined) ?? null : null;
  return { ...inv, party_name: p.rows[0]?.name ?? "", salesperson_name: sp, lines: lines.rows, allocations: allocs.rows, paid: paid.rows[0].paid, residual: String(paid.rows[0].left) };
}

export interface InvoiceListRow extends Invoice {
  party_name: string;
  salesperson_name: string | null;
  residual: string;
  /** draft, not_paid, partial, paid or cancelled. */
  pay_state: PayState;
  /** When it was last emailed, if ever. */
  sent_at: string | null;
}
/** credit: a credit note (or debit note) with credit left to use or pay back; it is never owed. */
export type PayState = "draft" | "not_paid" | "partial" | "paid" | "credit" | "cancelled";
export type InvoiceGroup = "pay_state" | "partner" | "salesperson" | "invoice_month" | "due_month";

export interface InvoiceSearch {
  kinds?: InvoiceKind[]; status?: Invoice["status"]; statuses?: Invoice["status"][]; q?: string; partyId?: string; unpaidOnly?: boolean;
  /** Posted, not fully paid and past its due date. */
  overdueOnly?: boolean;
  /** Payment filters, OR-ed: still owed (unpaid), partly paid, paid, or still owed and past due. */
  pay?: ("unpaid" | "partial" | "paid" | "overdue")[];
  /** Posted and never emailed. */
  notSent?: boolean;
  /** Text per field; several values in one field are OR-ed. */
  number?: string[]; partner?: string[]; reference?: string[]; salesperson?: string[];
  /** Customer documents of one salesperson. */
  salespersonId?: string;
  /** From (inclusive) and to (exclusive), ISO dates. */
  invoiceDate?: { from: string; to: string }; dueDate?: { from: string; to: string };
}

// A credit note is used up by the allocations it makes (refund_id); an invoice is settled by the ones made to it (invoice_id).
// What a credit note has settled on the invoice it corrects is stored with refund_id = the credit note; money paid back
// against a credit note, like payments on an invoice, with invoice_id = the document.
const RESIDUAL_SQL = `(i.total - COALESCE((SELECT sum(a.amount) FROM invoice_allocation a WHERE a.invoice_id = i.id OR a.refund_id = i.id), 0))`;
const PAY_STATE_SQL = `(CASE WHEN i.status = 'draft' THEN 'draft' WHEN i.status = 'cancelled' THEN 'cancelled'
  WHEN ${RESIDUAL_SQL} <= 0 THEN 'paid' WHEN i.kind IN ('out_refund', 'in_refund') THEN 'credit'
  WHEN ${RESIDUAL_SQL} < i.total THEN 'partial' ELSE 'not_paid' END)`;
// Credit left on a credit note is owed to the partner, not by them: it never counts as unpaid or overdue.
const OWED_KIND_SQL = `i.kind IN ('out_invoice', 'in_bill')`;

/** The FROM and WHERE shared by the invoice list and its totals. */
async function invoiceFrom(tx: Tx, ctx: Ctx, f: InvoiceSearch): Promise<{ from: string; params: unknown[] }> {
  await assertCan(tx, ctx, catalogue, INVOICE, "read");
  const scope = await scopedWhere(tx, ctx, catalogue, INVOICE, "read");
  const params: unknown[] = [...scope.params];
  const extra: string[] = [];
  if (f.kinds?.length) extra.push(`i.kind = ANY($${params.push(f.kinds)}::text[])`);
  if (f.status) extra.push(`i.status = $${params.push(f.status)}`);
  if (f.partyId) extra.push(`i.party_id = $${params.push(f.partyId)}`);
  if (f.unpaidOnly) extra.push(`i.status = 'posted' AND ${OWED_KIND_SQL} AND ${RESIDUAL_SQL} > 0`);
  if (f.overdueOnly) extra.push(`i.status = 'posted' AND ${OWED_KIND_SQL} AND i.due_date < current_date AND ${RESIDUAL_SQL} > 0`);
  if (f.statuses?.length) extra.push(`i.status = ANY($${params.push(f.statuses)}::text[])`);
  if (f.pay?.length) {
    const any = f.pay.map((x) =>
      x === "unpaid" ? `${PAY_STATE_SQL} IN ('not_paid', 'partial')` : x === "partial" ? `${PAY_STATE_SQL} = 'partial'` : x === "paid" ? `${PAY_STATE_SQL} = 'paid'`
        : `(i.status = 'posted' AND ${OWED_KIND_SQL} AND i.due_date < current_date AND ${RESIDUAL_SQL} > 0)`);
    extra.push(`(${any.join(" OR ")})`);
  }
  if (f.notSent) extra.push(`i.status = 'posted' AND NOT EXISTS (SELECT 1 FROM invoice_send s WHERE s.invoice_id = i.id)`);
  const anyLike = (vals: string[] | undefined, sql: (p: string) => string) => {
    const v = (vals ?? []).map((x) => x.trim()).filter(Boolean).slice(0, 10);
    if (v.length) extra.push(`(${v.map((x) => sql(`$${params.push(`%${x.replace(/[\\%_]/g, "\\$&")}%`)}`)).join(" OR ")})`);
  };
  anyLike(f.number, (p) => `i.number ILIKE ${p}`);
  anyLike(f.partner, (p) => `p.name ILIKE ${p}`);
  anyLike(f.reference, (p) => `i.ref ILIKE ${p}`);
  anyLike(f.salesperson, (p) => `EXISTS (SELECT 1 FROM app_user u WHERE u.id = i.salesperson_id AND u.name ILIKE ${p})`);
  if (f.salespersonId) extra.push(`i.salesperson_id = $${params.push(f.salespersonId)}`);
  if (f.invoiceDate) extra.push(`i.invoice_date >= $${params.push(f.invoiceDate.from)}::date AND i.invoice_date < $${params.push(f.invoiceDate.to)}::date`);
  if (f.dueDate) extra.push(`i.due_date >= $${params.push(f.dueDate.from)}::date AND i.due_date < $${params.push(f.dueDate.to)}::date`);
  if (f.q?.trim()) {
    const p = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
    extra.push(`(i.number ILIKE ${p} OR i.ref ILIKE ${p} OR p.name ILIKE ${p})`);
  }
  return { from: `FROM (SELECT * FROM invoice WHERE ${scope.sql}) i JOIN party p ON p.id = i.party_id ${extra.length ? "WHERE " + extra.join(" AND ") : ""}`, params };
}

/** Active people who can be named as an invoice's salesperson. */
export async function listSalespeople(ctx: Ctx): Promise<{ id: string; name: string }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, INVOICE, "read");
    return (await tx.query("SELECT id, name FROM app_user WHERE is_active ORDER BY name")).rows as { id: string; name: string }[];
  });
}

export async function listInvoices(ctx: Ctx, f: InvoiceSearch & { page?: number; pageSize?: number } = {}): Promise<{ rows: InvoiceListRow[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    const { from, params } = await invoiceFrom(tx, ctx, f);
    const size = Math.min(f.pageSize ?? 25, 200);
    const rows = await tx.query(
      `SELECT i.id, i.outlet_id, i.kind, i.number, i.status, i.party_id, i.invoice_date::text AS invoice_date, i.due_date::text AS due_date, i.ref, i.note, i.source_type, i.source_id,
              i.original_invoice_id, i.tags, i.split, i.subtotal::text AS subtotal, i.tax_total::text AS tax_total, i.total::text AS total, i.currency, i.fx_rate::text AS fx_rate,
              i.move_id, i.created_by, i.posted_at, i.salesperson_id, i.accounting_date::text AS accounting_date, p.name AS party_name,
              (SELECT u.name FROM app_user u WHERE u.id = i.salesperson_id) AS salesperson_name, ${RESIDUAL_SQL}::text AS residual, ${PAY_STATE_SQL} AS pay_state,
              (SELECT max(s.sent_at) FROM invoice_send s WHERE s.invoice_id = i.id)::text AS sent_at
         ${from} ORDER BY i.invoice_date DESC, i.created_at DESC, i.id LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      params,
    );
    const total = await tx.query(`SELECT count(*)::int AS n ${from}`, params);
    return { rows: rows.rows, total: total.rows[0].n };
  });
}

export interface InvoiceSummaryRow { key: string | null; count: number; subtotal: string; tax: string; total: string; residual: string }

/**
 * Counts and sums of the invoices a search finds, for the list's totals line, its groups and its graph. Credit notes count as negative.
 * Amounts are in the company's currency (foreign documents at their own rate) and are added up in the database. No groupBy: one row, key null.
 */
export async function invoiceSummary(ctx: Ctx, f: InvoiceSearch & { groupBy?: InvoiceGroup }): Promise<InvoiceSummaryRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    const { from, params } = await invoiceFrom(tx, ctx, f);
    const key = f.groupBy === "pay_state" ? PAY_STATE_SQL : f.groupBy === "partner" ? "p.name" : f.groupBy === "salesperson" ? "(SELECT u.name FROM app_user u WHERE u.id = i.salesperson_id)" : f.groupBy === "invoice_month" ? "to_char(i.invoice_date, 'YYYY-MM')" : f.groupBy === "due_month" ? "to_char(i.due_date, 'YYYY-MM')" : "NULL::text";
    const sign = "(CASE WHEN i.kind IN ('out_refund', 'in_refund') THEN -1 ELSE 1 END)";
    const base = (col: string) => `COALESCE(sum(round(${col} * i.fx_rate, 2) * ${sign}), 0)::numeric(20,2)::text`;
    const r = await tx.query(
      `SELECT ${key} AS key, count(*)::int AS count, ${base("i.subtotal")} AS subtotal, ${base("i.tax_total")} AS tax, ${base("i.total")} AS total,
              ${base(`CASE WHEN i.status = 'posted' THEN ${RESIDUAL_SQL} ELSE 0 END`)} AS residual
         ${from} GROUP BY 1 ORDER BY ${f.groupBy?.endsWith("month") ? "1 DESC" : f.groupBy === "partner" || f.groupBy === "salesperson" ? "sum(i.total * i.fx_rate) DESC" : "1"} LIMIT 100`,
      params,
    );
    return r.rows;
  });
}

export interface PaymentListRow extends Payment {
  party_name: string;
  /** When it was marked as sent (cheque handed over, transfer instruction given), if it was. */
  sent_on: string | null;
  /** A line of its entry is matched to a bank statement line. */
  reconciled: boolean;
  journal_code: string;
  journal_name: string;
  unallocated: string;
}
export type PaymentGroup = "partner" | "journal" | "month" | "kind";

// ---------------------------------------------------------------- invoice analysis

export type AnalysisDim = "partner" | "product" | "account" | "month" | "kind";
export type AnalysisMeasure = "untaxed" | "total" | "qty";
/** One cell of the invoice analysis: a row value, a column value (either null for the totals), the number of invoices and the measure. */
export interface AnalysisCell { row: string | null; col: string | null; count: number; total: string }

/**
 * Invoice lines added up in the database by two of partner, product, account, month and kind, for a pivot.
 * Amounts are in the company currency; credit notes and debit notes count as negative.
 */
export async function invoiceAnalysis(ctx: Ctx, f: InvoiceSearch & { rows: AnalysisDim; cols: AnalysisDim; measure?: AnalysisMeasure }): Promise<AnalysisCell[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    const { from, params } = await invoiceFrom(tx, ctx, f);
    // Each dimension is never null, so a null in the result always means "all" (the totals the grouping sets add).
    const dim = (d: AnalysisDim) =>
      d === "partner" ? "i.party_name" : d === "product" ? "COALESCE(pr.name, '—')" : d === "account" ? "(a.code || ' ' || a.name)" : d === "month" ? "to_char(i.invoice_date, 'YYYY-MM')" : "i.kind";
    const sign = "(CASE WHEN i.kind IN ('out_refund', 'in_refund') THEN -1 ELSE 1 END)";
    const value =
      f.measure === "qty" ? `l.qty * ${sign}` : f.measure === "total" ? `round((l.line_subtotal + l.tax_amount) * i.fx_rate, 2) * ${sign}` : `round(l.line_subtotal * i.fx_rate, 2) * ${sign}`;
    const r = await tx.query(
      `SELECT ${dim(f.rows)} AS r, ${dim(f.cols)} AS c, count(DISTINCT i.id)::int AS count,
              COALESCE(sum(${value}), 0)::numeric(20, ${f.measure === "qty" ? 2 : 2})::text AS total
         FROM invoice_line l JOIN (SELECT i.*, p.name AS party_name ${from}) i ON i.id = l.invoice_id
         JOIN account a ON a.id = l.account_id LEFT JOIN product pr ON pr.id = l.product_id
        WHERE i.status <> 'cancelled'
        GROUP BY GROUPING SETS ((${dim(f.rows)}, ${dim(f.cols)}), (${dim(f.rows)}), (${dim(f.cols)}), ())`,
      params,
    );
    return r.rows.map((x) => ({ row: x.r, col: x.c, count: x.count, total: x.total }));
  });
}

export interface PaymentSearch {
  kind?: "in" | "out"; kinds?: ("in" | "out")[]; partyId?: string; journalId?: string;
  /** Customer payments (with refunds paid to customers) or supplier payments (with refunds received from suppliers). */
  side?: "customer" | "supplier";
  /** Posted and not yet fully applied to invoices. */
  withCreditOnly?: boolean;
  statuses?: Payment["status"][];
  /** Applied state, OR-ed: some money still free (open) or all of it applied (matched). Cancelled payments are neither. */
  applied?: ("open" | "matched")[];
  /** Matched to a bank statement line (yes) or not yet (no); both or none: no filter. */
  reconciled?: ("yes" | "no")[];
  /** Marked as sent (yes) or not yet (no); both or none: no filter. */
  sent?: ("yes" | "no")[];
  q?: string; number?: string[]; partner?: string[]; reference?: string[];
  /** From (inclusive) and to (exclusive), ISO dates. */
  date?: { from: string; to: string };
}

const UNALLOCATED_SQL = "(p.amount - COALESCE((SELECT sum(amount) FROM invoice_allocation WHERE payment_id = p.id), 0))";
// Reconciled: a line of the payment's entry has been matched to a bank statement line (alone, or as part of a bundled deposit).
const RECONCILED_SQL = `EXISTS (SELECT 1 FROM move_line ml WHERE ml.move_id = p.move_id AND (EXISTS (SELECT 1 FROM bank_statement_line s WHERE s.matched_line_id = ml.id)
  OR EXISTS (SELECT 1 FROM bank_match_extra x WHERE x.ledger_line_id = ml.id)))`;

async function paymentFrom(tx: Tx, ctx: Ctx, f: PaymentSearch): Promise<{ from: string; params: unknown[] }> {
  await assertCan(tx, ctx, catalogue, PAYMENT, "read");
  const scope = await scopedWhere(tx, ctx, catalogue, PAYMENT, "read");
  const params: unknown[] = [...scope.params];
  const extra: string[] = [];
  if (f.kind) extra.push(`p.kind = $${params.push(f.kind)}`);
  if (f.kinds?.length) extra.push(`p.kind = ANY($${params.push(f.kinds)}::text[])`);
  if (f.side) extra.push(`${PAYMENT_SIDE_SQL} = $${params.push(f.side)}`);
  if (f.partyId) extra.push(`p.party_id = $${params.push(f.partyId)}`);
  if (f.journalId) extra.push(`p.journal_id = $${params.push(f.journalId)}`);
  if (f.withCreditOnly) extra.push(`p.status = 'posted' AND ${UNALLOCATED_SQL} > 0`);
  if (f.statuses?.length) extra.push(`p.status = ANY($${params.push(f.statuses)}::text[])`);
  if (f.reconciled?.length === 1) extra.push(f.reconciled[0] === "yes" ? `(p.status = 'posted' AND ${RECONCILED_SQL})` : `(p.status = 'posted' AND NOT ${RECONCILED_SQL})`);
  if (f.sent?.length === 1) extra.push(`p.status = 'posted' AND ${f.sent[0] === "yes" ? "" : "NOT "}EXISTS (SELECT 1 FROM payment_send ps WHERE ps.payment_id = p.id)`);
  if (f.applied?.length) {
    extra.push(`(${f.applied.map((a) => (a === "open" ? `(p.status = 'posted' AND ${UNALLOCATED_SQL} > 0)` : `(p.status = 'posted' AND ${UNALLOCATED_SQL} <= 0)`)).join(" OR ")})`);
  }
  const anyLike = (vals: string[] | undefined, sql: (x: string) => string) => {
    const v = (vals ?? []).map((x) => x.trim()).filter(Boolean).slice(0, 10);
    if (v.length) extra.push(`(${v.map((x) => sql(`$${params.push(`%${x.replace(/[\\%_]/g, "\\$&")}%`)}`)).join(" OR ")})`);
  };
  anyLike(f.number, (x) => `p.number ILIKE ${x}`);
  anyLike(f.partner, (x) => `pa.name ILIKE ${x}`);
  anyLike(f.reference, (x) => `(p.ref ILIKE ${x} OR p.memo ILIKE ${x})`);
  if (f.date) extra.push(`p.payment_date >= $${params.push(f.date.from)}::date AND p.payment_date < $${params.push(f.date.to)}::date`);
  if (f.q?.trim()) {
    const x = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
    extra.push(`(p.number ILIKE ${x} OR p.ref ILIKE ${x} OR p.memo ILIKE ${x} OR pa.name ILIKE ${x})`);
  }
  return { from: `FROM (SELECT * FROM payment WHERE ${scope.sql}) p JOIN party pa ON pa.id = p.party_id JOIN journal j ON j.id = p.journal_id ${extra.length ? "WHERE " + extra.join(" AND ") : ""}`, params };
}

export async function listPayments(ctx: Ctx, f: PaymentSearch & { page?: number; pageSize?: number } = {}): Promise<{ rows: PaymentListRow[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    const { from, params } = await paymentFrom(tx, ctx, f);
    const size = Math.min(f.pageSize ?? 25, 200);
    const rows = await tx.query(
      `SELECT p.id, p.outlet_id, p.kind, p.number, p.status, p.party_id, p.journal_id, p.payment_date::text AS payment_date, p.amount::text AS amount, p.currency, p.fx_rate::text AS fx_rate,
              p.ref, p.memo, p.move_id, p.withholding_category_id, p.withholding_amount::text AS withholding_amount, p.partner_type, p.method, p.cheque_number,
              (SELECT ps.sent_on::text FROM payment_send ps WHERE ps.payment_id = p.id) AS sent_on,
              pa.name AS party_name, j.code AS journal_code, j.name AS journal_name, ${UNALLOCATED_SQL}::text AS unallocated, ${RECONCILED_SQL} AS reconciled
         ${from} ORDER BY p.payment_date DESC, p.created_at DESC, p.id LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      params,
    );
    const total = await tx.query(`SELECT count(*)::int AS n ${from}`, params);
    return { rows: rows.rows, total: total.rows[0].n };
  });
}

export interface PaymentSummaryRow { key: string | null; count: number; amount: string; unallocated: string }

/** Counts and sums of the payments a search finds, in the company's currency; cancelled payments count but add nothing. No groupBy: one row. */
export async function paymentSummary(ctx: Ctx, f: PaymentSearch & { groupBy?: PaymentGroup }): Promise<PaymentSummaryRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    const { from, params } = await paymentFrom(tx, ctx, f);
    const key = f.groupBy === "partner" ? "pa.name" : f.groupBy === "journal" ? "j.name" : f.groupBy === "month" ? "to_char(p.payment_date, 'YYYY-MM')" : f.groupBy === "kind" ? "p.kind" : "NULL::text";
    // Cancelled payments add nothing; a refund (money out to a customer, in from a supplier) counts against the rest.
    const live = `(CASE WHEN p.status <> 'posted' THEN 0 WHEN ${PAYMENT_SIDE_SQL} = CASE p.kind WHEN 'in' THEN 'customer' ELSE 'supplier' END THEN 1 ELSE -1 END)`;
    const r = await tx.query(
      `SELECT ${key} AS key, count(*)::int AS count,
              COALESCE(sum(round(p.amount * p.fx_rate, 2) * ${live}), 0)::numeric(20,2)::text AS amount,
              COALESCE(sum(round(${UNALLOCATED_SQL} * p.fx_rate, 2) * ${live}), 0)::numeric(20,2)::text AS unallocated
         ${from} GROUP BY 1 ORDER BY ${f.groupBy === "month" ? "1 DESC" : f.groupBy === "partner" || f.groupBy === "journal" ? "sum(p.amount * p.fx_rate) DESC" : "1"} LIMIT 100`,
      params,
    );
    return r.rows;
  });
}

export interface PaymentView extends PaymentListRow {
  /** The invoices and bills it settles. */
  applied: { id: string; invoice_id: string; number: string | null; kind: InvoiceKind; amount: string; allocated_on: string }[];
}

/** One payment with the invoices it was applied to. */
export async function getPayment(ctx: Ctx, id: string): Promise<PaymentView> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getRow<Payment>(tx, ctx, catalogue, PAYMENT, id);
    const { from, params } = await paymentFrom(tx, ctx, {});
    const row = (await tx.query(
      `SELECT p.id, p.outlet_id, p.kind, p.number, p.status, p.party_id, p.journal_id, p.payment_date::text AS payment_date, p.amount::text AS amount, p.currency, p.fx_rate::text AS fx_rate,
              p.ref, p.memo, p.move_id, p.withholding_category_id, p.withholding_amount::text AS withholding_amount, p.partner_type, p.method, p.cheque_number,
              (SELECT ps.sent_on::text FROM payment_send ps WHERE ps.payment_id = p.id) AS sent_on,
              pa.name AS party_name, j.code AS journal_code, j.name AS journal_name, ${UNALLOCATED_SQL}::text AS unallocated, ${RECONCILED_SQL} AS reconciled
         ${from} WHERE p.id = $${params.push(id)}`, // no filters given, so there is no outer WHERE yet
      params,
    )).rows[0];
    if (!row) throw new UserError("That payment doesn't exist or you can't see it.");
    const applied = (await tx.query(
      `SELECT a.id, a.invoice_id, i.number, i.kind, a.amount::text AS amount, a.allocated_on::text AS allocated_on
         FROM invoice_allocation a JOIN invoice i ON i.id = a.invoice_id WHERE a.payment_id = $1 ORDER BY a.created_at`,
      [id],
    )).rows;
    return { ...row, applied };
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
export async function agedBalances(ctx: Ctx, kind: "receivable" | "payable", asOf: string): Promise<{ rows: AgedRow[]; total: string; totals: Omit<AgedRow, "party_id" | "party_name"> }> {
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
           FROM (SELECT * FROM payment WHERE ${pay.sql}) p WHERE p.status = 'posted' AND p.kind = ${payKindP} AND ${PAYMENT_SIDE_SQL} = CASE ${payKindP} WHEN 'in' THEN 'customer' ELSE 'supplier' END
         UNION ALL
         -- Credit notes larger than what their invoice still owed: the rest is credit, like an unapplied payment.
         SELECT c.party_id, round((c.total - COALESCE((SELECT sum(amount) FROM invoice_allocation a WHERE a.invoice_id = c.id OR a.refund_id = c.id), 0)) * c.fx_rate, 2)
           FROM (SELECT * FROM invoice WHERE ${inv.sql}) c WHERE c.status = 'posted' AND c.kind = CASE ${payKindP} WHEN 'in' THEN 'out_refund' ELSE 'in_refund' END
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
    const cols = ["current", "d1_30", "d31_60", "d61_90", "d90_plus", "unapplied", "total"] as const;
    const sums = (await tx.query(
      `SELECT ${cols.map((c, i) => `COALESCE((SELECT sum(x::numeric) FROM unnest($${i + 1}::text[]) x), 0)::numeric(20, 2)::text AS ${c}`).join(", ")}`,
      cols.map((c) => r.rows.map((x) => x[c])),
    )).rows[0] as Record<(typeof cols)[number], string>;
    return { rows: r.rows, total: sums.total, totals: sums };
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
        WHERE i.status = 'posted' AND COALESCE(i.accounting_date, i.invoice_date) >= $${params.length - 1} AND COALESCE(i.accounting_date, i.invoice_date) <= $${params.length}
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
      `WITH want AS (SELECT (i.total - COALESCE((SELECT sum(amount) FROM invoice_allocation WHERE invoice_id = i.id OR refund_id = i.id), 0)) AS residual FROM invoice i WHERE i.id = $1),
            cr AS (SELECT p.id, p.payment_date, p.created_at, p.amount - COALESCE((SELECT sum(amount) FROM invoice_allocation WHERE payment_id = p.id), 0) AS credit
                     FROM payment p WHERE p.party_id = $2 AND p.kind = $3 AND ${PAYMENT_SIDE_SQL} = $5 AND p.status = 'posted' AND p.currency IS NOT DISTINCT FROM $4::text),
            run AS (SELECT id, credit, sum(credit) OVER (ORDER BY payment_date, created_at, id) AS cum FROM cr WHERE credit > 0)
       SELECT run.id, LEAST(run.credit, (SELECT residual FROM want) - (run.cum - run.credit))::text AS amount
         FROM run WHERE (SELECT residual FROM want) - (run.cum - run.credit) > 0 ORDER BY run.cum`,
      [invoiceId, inv.party_id, kind, inv.currency, inv.kind === "out_invoice" ? "customer" : "supplier"],
    );
    const today = new Date().toISOString().slice(0, 10);
    const used: string[] = [];
    for (const r of plan.rows) {
      const pay = await getRow<Payment>(tx, ctx, catalogue, PAYMENT, r.id as string);
      await insertAllocationTx(tx, ctx, { invoice: inv, pay, amount: r.amount as string, date: today });
      used.push(r.amount as string);
    }
    // Then open credit notes of the same partner, in the same currency at the same rate (so no exchange difference arises).
    const noteScope = await scopedWhere(tx, ctx, catalogue, INVOICE, "read", 5);
    const notes = await tx.query(
      `SELECT c.id FROM (SELECT * FROM invoice WHERE ${noteScope.sql}) c WHERE c.party_id = $1 AND c.kind = $2 AND c.status = 'posted' AND c.currency IS NOT DISTINCT FROM $3::text AND c.fx_rate = $4::numeric
         AND c.total > COALESCE((SELECT sum(amount) FROM invoice_allocation a WHERE a.invoice_id = c.id OR a.refund_id = c.id), 0)
        ORDER BY c.invoice_date, c.created_at`,
      [inv.party_id, inv.kind === "out_invoice" ? "out_refund" : "in_refund", inv.currency, inv.fx_rate, ...noteScope.params],
    );
    for (const n of notes.rows) {
      const a = await creditUseTx(tx, ctx, n.id as string, inv.id, null, today);
      if (a === "0.00") break;
      used.push(a);
    }
    const total = await tx.query("SELECT COALESCE(sum(a::numeric), 0)::numeric(20, 2)::text AS t FROM unnest($1::text[]) a", [used]);
    return total.rows[0].t as string;
  }).catch(friendly);
}

/**
 * Use open credit on a credit note against another posted invoice of the same partner (or a debit note against a bill).
 * Settles at most what both still carry; returns the amount used ("0.00" when nothing could be).
 */
async function creditUseTx(tx: Tx, ctx: Ctx, creditNoteId: string, invoiceId: string, amount: string | null, date: string): Promise<string> {
  // Same lock order as the allocation trigger (the invoice, then the credit note), so two people can't deadlock.
  const inv = (await tx.query("SELECT id, kind, status, party_id, currency, fx_rate::text AS fx_rate, number FROM invoice WHERE id = $1 FOR UPDATE", [invoiceId])).rows[0];
  const cn = (await tx.query("SELECT id, kind, status, party_id, currency, fx_rate::text AS fx_rate, number FROM invoice WHERE id = $1 FOR UPDATE", [creditNoteId])).rows[0];
  if (!inv || !cn) throw new UserError("That document no longer exists.");
  if (cn.status !== "posted" || !isRefund(cn.kind)) throw new UserError("Only a posted credit note can be used.");
  if (inv.status !== "posted" || inv.kind !== (cn.kind === "out_refund" ? "out_invoice" : "in_bill") || inv.party_id !== cn.party_id) {
    throw new UserError("A credit note can only be used on a posted invoice of the same partner.");
  }
  if ((inv.currency ?? null) !== (cn.currency ?? null) || inv.fx_rate !== cn.fx_rate) {
    throw new UserError("The credit note and the invoice are in different currencies or at different exchange rates.");
  }
  const r = (await tx.query(
    `SELECT LEAST(
        (SELECT i.total - COALESCE((SELECT sum(a.amount) FROM invoice_allocation a WHERE a.invoice_id = i.id OR a.refund_id = i.id), 0) FROM invoice i WHERE i.id = $1),
        (SELECT c.total - COALESCE((SELECT sum(a.amount) FROM invoice_allocation a WHERE a.invoice_id = c.id OR a.refund_id = c.id), 0) FROM invoice c WHERE c.id = $2),
        COALESCE($3::numeric, 'Infinity'::numeric))::numeric(20, 2)::text AS amount`,
    [invoiceId, creditNoteId, amount],
  )).rows[0].amount as string;
  if (Number(r) <= 0) return "0.00";
  await tx.query("INSERT INTO invoice_allocation (tenant_id, invoice_id, refund_id, amount, allocated_on, created_by) VALUES ($1,$2,$3,$4,$5,$6)", [ctx.tenantId, invoiceId, creditNoteId, r, date, ctx.userId]);
  await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'credit.use','billing.invoice',$3,$4)", [
    ctx.tenantId, ctx.userId, invoiceId, JSON.stringify({ amount: r, creditNote: cn.number }),
  ]);
  return r;
}

/** Use a credit note's open credit on another invoice of the same partner. Leave the amount out to use as much as fits. */
export async function useCredit(ctx: Ctx, input: { creditNoteId: string; invoiceId: string; amount?: string }): Promise<string> {
  const amount = input.amount ? check(decimal({ int: 16, frac: 2, min: "positive", message: "Enter an amount greater than zero." }), input.amount, UserError) : null;
  return withTenant(ctx.tenantId, async (tx) => {
    const inv = await getRow<Invoice>(tx, ctx, catalogue, INVOICE, input.invoiceId);
    await getRow<Invoice>(tx, ctx, catalogue, INVOICE, input.creditNoteId);
    await assertCanActAt(tx, ctx, catalogue, PAYMENT, "pay", inv.outlet_id);
    const used = await creditUseTx(tx, ctx, input.creditNoteId, input.invoiceId, amount, new Date().toISOString().slice(0, 10));
    if (used === "0.00") throw new UserError("There is nothing left to settle on one of the two documents.");
    return used;
  }).catch(friendly);
}

/** Pay back a credit note's open credit: money out to the customer (or in from the supplier), applied to the credit note. */
export async function refundCredit(ctx: Ctx, input: { creditNoteId: string; journalId: string; date: string; amount?: string; ref?: string }): Promise<Payment> {
  return withTenant(ctx.tenantId, async (tx) => {
    const cn = await getRow<Invoice>(tx, ctx, catalogue, INVOICE, input.creditNoteId);
    if (cn.status !== "posted" || !isRefund(cn.kind)) throw new UserError("Only a posted credit note can be paid back.");
    const left = await residualTx(tx, cn.id);
    const amount = input.amount || left;
    if (Number(left) <= 0) throw new UserError("This credit note has no credit left to pay back.");
    if ((await tx.query("SELECT $1::numeric > $2::numeric AS over", [amount, left])).rows[0].over) throw new UserError("That is more than the credit left on this credit note.");
    const d = check(
      paymentInput,
      {
        kind: cn.kind === "out_refund" ? "out" : "in",
        partyId: cn.party_id,
        amount,
        date: input.date,
        journalId: input.journalId,
        outletId: cn.outlet_id,
        ref: input.ref || cn.number || undefined,
        memo: `Refund of ${cn.number}`,
        currency: cn.currency ?? undefined,
        fxRate: cn.currency ? cn.fx_rate : undefined, // the credit note's own rate: no exchange difference on the refund
        allocations: [{ invoiceId: cn.id, amount }],
      },
      UserError,
    );
    return registerPaymentTx(tx, ctx, d, { side: cn.kind === "out_refund" ? "customer" : "supplier" });
  }).catch(friendly);
}

// ---------------------------------------------------------------- sending and credit notes

export interface InvoiceSend { id: string; to_email: string; subject: string; sent_at: string; sent_by_name: string }
export interface InvoiceRelated {
  /** Credit notes (or debit notes) that correct this invoice. */
  corrections: { id: string; number: string | null; status: Invoice["status"]; total: string }[];
  /** Emails sent with it, newest first. */
  sends: InvoiceSend[];
  /** The customer's or supplier's address, the default for Send. */
  party_email: string | null;
}

/** What hangs off an invoice: the credit notes that correct it and when it was emailed. */
export async function invoiceRelated(ctx: Ctx, id: string): Promise<InvoiceRelated> {
  return withTenant(ctx.tenantId, async (tx) => {
    const inv = await getRow<Invoice>(tx, ctx, catalogue, INVOICE, id);
    const scope = await scopedWhere(tx, ctx, catalogue, INVOICE, "read", 2);
    const corrections = (await tx.query(
      `SELECT i.id, i.number, i.status, i.total::text AS total FROM (SELECT * FROM invoice WHERE ${scope.sql}) i WHERE i.original_invoice_id = $1 ORDER BY i.created_at`,
      [id, ...scope.params],
    )).rows;
    const sends = (await tx.query(
      `SELECT s.id, s.to_email, s.subject, s.sent_at::text AS sent_at, COALESCE(u.name, u.email) AS sent_by_name
         FROM invoice_send s JOIN app_user u ON u.id = s.sent_by WHERE s.invoice_id = $1 ORDER BY s.sent_at DESC LIMIT 20`,
      [id],
    )).rows;
    const party_email = ((await tx.query("SELECT email FROM party WHERE id = $1", [inv.party_id])).rows[0]?.email as string | null) ?? null;
    return { corrections, sends, party_email };
  });
}

/**
 * Email a posted customer invoice or credit note: its lines, total and what is still owed, with a link to the customer portal when the
 * customer has a portal sign-in. Each send is recorded, which is what "Sent" and "Not sent" in the list read.
 */
export async function sendInvoice(ctx: Ctx, id: string, raw: { to?: string; message?: string } = {}): Promise<{ to: string }> {
  const d = check(
    z.object({
      to: z.string().trim().toLowerCase().email("Enter a valid email address.").optional().or(z.literal("").transform(() => undefined)),
      message: z.string().trim().max(4000).optional(),
    }),
    raw,
    UserError,
  );
  return withTenant(ctx.tenantId, async (tx) => {
    const inv = await getInvoiceTx(tx, ctx, id);
    await assertCanActAt(tx, ctx, catalogue, INVOICE, "write", inv.outlet_id);
    if (inv.status !== "posted") throw new UserError("Post it first. Only posted invoices can be sent.");
    if (!isOut(inv.kind)) throw new UserError("Only customer invoices and credit notes are sent from here.");
    const party = (await tx.query("SELECT name, email FROM party WHERE id = $1", [inv.party_id])).rows[0] as { name: string; email: string | null };
    const to = d.to ?? party.email?.trim().toLowerCase();
    if (!to) throw new UserError(`${party.name} has no email address. Add one on the contact first, or type an address.`);
    const company = (await tx.query("SELECT name FROM tenant")).rows[0]?.name as string;
    const portal = (await tx.query("SELECT 1 FROM portal_link WHERE party_id = $1 LIMIT 1", [inv.party_id])).rowCount ? `${appBaseUrl()}/portal/invoices/${id}` : "";
    const money = (v: string) => `${inv.currency ? `${inv.currency} ` : ""}${v}`;
    const mail = await renderMail(tx, "invoice", {
      name: party.name,
      company,
      document: inv.kind === "out_refund" ? "Credit note" : "Invoice",
      number: inv.number ?? "",
      date: inv.invoice_date,
      due: inv.due_date,
      lines: inv.lines.map((l) => `  ${l.description}  ${Number(l.qty)} x ${l.unit_price}  ${l.line_subtotal}`).join("\n"),
      total: money(inv.total),
      owed: money(inv.kind === "out_refund" ? "0.00" : inv.residual),
      message: d.message ? `${d.message}\n\n` : "",
      link: portal ? `You can also see it online: ${portal}\n` : "",
    });
    await queueMail(tx, ctx.tenantId, { to, ...mail });
    await tx.query("INSERT INTO invoice_send (tenant_id, invoice_id, to_email, subject, sent_by) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, id, to, mail.subject, ctx.userId]);
    return { to };
  });
}

/**
 * Start a credit note (or a supplier's credit, a debit note) for a posted invoice or bill: a draft with the same lines, tax rates and tags,
 * dated today unless told otherwise, with the reason in its note. It settles the invoice when it is posted.
 */
export async function draftCreditNote(ctx: Ctx, id: string, raw: { reason?: string; date?: string } = {}): Promise<Invoice> {
  const d = check(z.object({ reason: z.string().trim().max(300).optional(), date: isoDate.optional().or(z.literal("").transform(() => undefined)) }), raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const inv = await getInvoiceTx(tx, ctx, id);
    if (inv.status !== "posted" || (inv.kind !== "out_invoice" && inv.kind !== "in_bill")) throw new UserError("A credit note can only correct a posted invoice or bill.");
    const date = d.date ?? (await tx.query("SELECT current_date::text AS d")).rows[0].d;
    // Not before the invoice, nor before the day the invoice is in the books, so the reversal never lands ahead of it.
    if (date < (inv.accounting_date ?? inv.invoice_date)) throw new UserError("The credit note can't be dated before the invoice.");
    const cn = await saveInvoiceTx(tx, ctx, {
      kind: inv.kind === "out_invoice" ? "out_refund" : "in_refund",
      outletId: inv.outlet_id,
      partyId: inv.party_id,
      invoiceDate: date,
      dueDate: date,
      note: d.reason ? `Reversal of ${inv.number}: ${d.reason}` : `Reversal of ${inv.number}`,
      originalInvoiceId: id,
      tags: inv.tags,
      split: inv.split,
      deliveryAddress: inv.delivery_address ?? undefined,
      incoterm: inv.incoterm ?? undefined,
      incotermPlace: inv.incoterm_place ?? undefined,
      lines: inv.lines.map((l) => ({ productId: l.product_id, description: l.description, accountId: l.account_id, qty: l.qty, unitPrice: l.unit_price, discountPct: l.discount_pct, taxRate: l.tax_rate, tags: l.tags, split: l.split })),
    });
    // The invoice's rates already went through any fiscal position; keep them as they are rather than mapping them twice.
    await tx.query("UPDATE invoice_line n SET tax_rate = o.tax_rate FROM invoice_line o WHERE n.invoice_id = $1 AND o.invoice_id = $2 AND o.seq = n.seq AND n.tax_rate <> o.tax_rate", [cn.id, id]);
    await recompute(tx, cn.id);
    return getRow<Invoice>(tx, ctx, catalogue, INVOICE, cn.id);
  }).catch(friendly);
}

// ---------------------------------------------------------------- audit trail

export type AuditKind = "invoice" | "payment" | "entry" | "setup";
export interface AuditRow {
  id: string;
  at: string;
  actor: string | null;
  action: string;
  /** invoice, payment, entry or setup (accounts, journals, taxes, terms, lock dates...). */
  kind: AuditKind;
  record_id: string | null;
  /** The document's number (or account code and name), when it still exists. */
  label: string | null;
  /** Fields that changed, for edits. */
  fields: string[];
}

// Older rows name the document type alone ('invoice'); newer ones use the entity name ('billing.invoice').
const AUDIT_KIND_SQL = `CASE WHEN l.entity IN ('invoice', 'billing.invoice') THEN 'invoice' WHEN l.entity IN ('payment', 'billing.payment') THEN 'payment'
  WHEN l.entity = 'accounting.move' THEN 'entry' ELSE 'setup' END`;

/**
 * Who did what to the books: invoices, payments, journal entries and the accounting setup, newest first, from the company's audit log.
 * For accounting managers only (it spans every outlet).
 */
export async function auditTrail(
  ctx: Ctx,
  f: { kinds?: AuditKind[]; actions?: string[]; actor?: string[]; label?: string[]; at?: { from: string; to: string }; page?: number; pageSize?: number } = {},
): Promise<{ rows: AuditRow[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertGroup(tx, ctx.userId, "accounting.manager");
    const params: unknown[] = [];
    const where = [`(l.entity IN ('invoice', 'payment', 'accounting') OR l.entity LIKE 'billing.%' OR l.entity LIKE 'accounting.%')`];
    if (f.kinds?.length) where.push(`${AUDIT_KIND_SQL} = ANY($${params.push(f.kinds)}::text[])`);
    if (f.actions?.length) where.push(`split_part(l.action, '.', array_length(string_to_array(l.action, '.'), 1)) = ANY($${params.push(f.actions)}::text[])`);
    const like = (vals: string[] | undefined, col: string) => {
      const v = (vals ?? []).map((x) => x.trim()).filter(Boolean).slice(0, 10);
      if (v.length) where.push(`(${v.map((x) => `${col} ILIKE $${params.push(`%${x.replace(/[\\%_]/g, "\\$&")}%`)}`).join(" OR ")})`);
    };
    like(f.actor, "COALESCE(u.name, u.email)");
    like(f.label, "d.label");
    if (f.at) where.push(`l.at >= $${params.push(f.at.from)}::date AND l.at < $${params.push(f.at.to)}::date`);
    const base = `FROM audit_log l LEFT JOIN app_user u ON u.id = l.actor_id
      LEFT JOIN LATERAL (SELECT CASE ${AUDIT_KIND_SQL}
          WHEN 'invoice' THEN (SELECT number FROM invoice WHERE id::text = l.entity_id)
          WHEN 'payment' THEN (SELECT number FROM payment WHERE id::text = l.entity_id)
          WHEN 'entry' THEN (SELECT number FROM move WHERE id::text = l.entity_id)
          ELSE CASE l.entity WHEN 'accounting.account' THEN (SELECT code || ' ' || name FROM account WHERE id::text = l.entity_id)
                             WHEN 'accounting.journal' THEN (SELECT name FROM journal WHERE id::text = l.entity_id) END END AS label) d ON true
      WHERE ${where.join(" AND ")}`;
    const size = Math.min(f.pageSize ?? 50, 200);
    const rows = (await tx.query(
      `SELECT l.id::text AS id, l.at::text AS at, COALESCE(u.name, u.email) AS actor, l.action, ${AUDIT_KIND_SQL} AS kind, l.entity_id AS record_id, d.label,
              COALESCE(ARRAY(SELECT jsonb_array_elements_text(l.detail -> 'fields')), '{}') AS fields
         ${base} ORDER BY l.at DESC, l.id DESC LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      params,
    )).rows;
    const total = (await tx.query(`SELECT count(*)::int AS n ${base}`, params)).rows[0].n as number;
    return { rows, total };
  });
}

// ---------------------------------------------------------------- taxes and payment terms

const SETUP = "billing.setup";
export interface Tax { id: string; name: string; rate: string; scope: "sales" | "purchase" | "both"; is_active: boolean; is_group: boolean; compound: boolean; members: string[] }
export interface PaymentTerm { id: string; name: string; days: number; is_active: boolean; discount_pct: string; discount_days: number; lines: { pct: string; days: number }[] }

export async function listTaxes(ctx: Ctx, f: { forKind?: "sales" | "purchase"; includeInactive?: boolean } = {}): Promise<Tax[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SETUP, "read");
    return (await tx.query(
      `SELECT t.id, t.name, t.rate::text, t.scope, t.is_active, t.is_group, t.compound,
              COALESCE((SELECT array_agg(m.name ORDER BY g.seq) FROM tax_member g JOIN tax m ON m.id = g.member_id WHERE g.group_id = t.id), '{}') AS members
         FROM tax t WHERE ($1::boolean OR t.is_active) AND ($2::text IS NULL OR t.scope IN ('both', $2)) ORDER BY t.rate, t.name`, [f.includeInactive ?? false, f.forKind ?? null])).rows;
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

/**
 * A tax group: several taxes charged together under one name. Added up, the effective rate is the sum of the members; compounded, each member is
 * charged on the price plus the taxes before it. The group keeps that effective rate, so an invoice line still carries one rate.
 */
export async function saveTaxGroup(ctx: Ctx, input: { name: string; scope: "sales" | "purchase" | "both"; compound?: boolean; memberIds: string[] }): Promise<void> {
  const d = check(z.object({ name: z.string().trim().min(1, "Enter a name.").max(60), scope: z.enum(["sales", "purchase", "both"]), compound: z.boolean().default(false), memberIds: z.array(uuid()).min(2, "Pick at least two taxes for a group.").max(10, "A group holds at most 10 taxes.") }), input, UserError);
  if (new Set(d.memberIds).size !== d.memberIds.length) throw new UserError("A tax can be in a group only once.");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SETUP, "create");
    const found = (await tx.query("SELECT id, name, rate::text AS rate, scope, is_active, is_group FROM tax WHERE id = ANY($1::uuid[])", [d.memberIds])).rows;
    if (found.length !== d.memberIds.length) throw new UserError("One of those taxes doesn't exist.");
    for (const m of found) {
      if (m.is_group) throw new UserError("A group can't contain another group.");
      if (!m.is_active) throw new UserError("Tax {name} is switched off.".replace("{name}", m.name));
      if (d.scope !== "both" && m.scope !== "both" && m.scope !== d.scope) throw new UserError("Tax {name} is not used for that side.".replace("{name}", m.name));
      if (d.scope === "both" && m.scope !== "both") throw new UserError("Tax {name} is not used for that side.".replace("{name}", m.name));
    }
    // Effective rate in SQL (numeric): the sum, or the compounded product. Members keep the order they were picked in.
    const rates = d.memberIds.map((id) => found.find((m) => m.id === id)!.rate as string);
    const eff = (await tx.query(
      d.compound
        ? "SELECT round((prod - 1) * 100, 4)::text AS r FROM (SELECT exp(sum(ln(1 + r::numeric / 100))) AS prod FROM unnest($1::text[]) r) q"
        : "SELECT round(sum(r::numeric), 4)::text AS r FROM unnest($1::text[]) r", [rates])).rows[0].r as string;
    if (Number(eff) > 100) throw new UserError("Together those taxes come to more than 100%.");
    const g = await tx.query("INSERT INTO tax (tenant_id, name, rate, scope, is_group, compound) VALUES ($1,$2,$3,$4,true,$5) RETURNING id", [ctx.tenantId, d.name, eff, d.scope, d.compound]);
    for (const [i, id] of d.memberIds.entries()) await tx.query("INSERT INTO tax_member (tenant_id, group_id, member_id, seq) VALUES ($1,$2,$3,$4)", [ctx.tenantId, g.rows[0].id, id, i + 1]);
  }).catch((e) => {
    if (uniqueViolation(e)) throw new UserError("A tax with that name already exists.");
    throw e;
  });
}

/** What each tax in a group comes to on a price (untaxed amount), worked out in SQL. A plain tax comes back as one line. */
export async function taxBreakdown(ctx: Ctx, taxId: string, base: string): Promise<{ name: string; rate: string; amount: string }[]> {
  const b = check(decimal({ int: 14, frac: 4, min: "zero", message: "Enter the amount before tax." }), base, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SETUP, "read");
    const t = (await tx.query("SELECT id, name, rate::text AS rate, is_group, compound FROM tax WHERE id = $1", [taxId])).rows[0];
    if (!t) throw new UserError("That tax doesn't exist.");
    if (!t.is_group) return (await tx.query("SELECT $1::text AS name, $2::numeric::text AS rate, round($3::numeric * $2::numeric / 100, 2)::text AS amount", [t.name, t.rate, b])).rows;
    return (await tx.query(
      `SELECT m.name, m.rate::text AS rate,
              round(CASE WHEN $2::boolean
                         THEN ($3::numeric + COALESCE(sum($3::numeric * m.rate / 100) OVER (ORDER BY g.seq ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)) * m.rate / 100
                         ELSE $3::numeric * m.rate / 100 END, 2)::text AS amount
         FROM tax_member g JOIN tax m ON m.id = g.member_id WHERE g.group_id = $1 ORDER BY g.seq`, [taxId, t.compound, b])).rows;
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

// ---------------------------------------------------------------- cheques

export interface ChequePrint {
  payment: PaymentView;
  /** Positions on the bank's own leaf (null: the standard layout). */
  layout: ChequeLayout | null;
  /** The currency the cheque is written in (the payment's, else the company's base currency). */
  currency: string;
  /** What the bank pays out: the payment less any tax held back. */
  amount: string;
  amount_in_words: string;
  company: string;
}

/** What a printed cheque shows: a posted payment going out by cheque, its payee, date and amount in figures and words. */
export async function chequePrint(ctx: Ctx, id: string): Promise<ChequePrint> {
  const payment = await getPayment(ctx, id);
  if (payment.kind !== "out" || payment.method !== "cheque") throw new UserError("Only payments going out by cheque can be printed as a cheque.");
  if (payment.status !== "posted") throw new UserError("A cancelled payment can't be printed as a cheque.");
  return withTenant(ctx.tenantId, async (tx) => {
    const currency = payment.currency ?? (await baseCurrencyTx(tx));
    const company = (await tx.query("SELECT COALESCE(c.legal_name, t.name) AS n FROM tenant t LEFT JOIN billing_company c ON TRUE")).rows[0].n as string;
    const amount = (await tx.query("SELECT ($1::numeric - $2::numeric)::numeric(20, 2)::text AS v", [payment.amount, payment.withholding_amount])).rows[0].v as string;
    // A bank's own cheque book: where its leaf wants each field, if the journal has been lined up.
    const custom = (await tx.query("SELECT cheque_layout FROM journal WHERE id = $1", [payment.journal_id])).rows[0]?.cheque_layout as ChequeLayout | null | undefined;
    return { payment, currency, amount, amount_in_words: amountInWords(amount, currency), company, layout: custom ? { ...STANDARD_CHEQUE, ...custom } : null };
  });
}

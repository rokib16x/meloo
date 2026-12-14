import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, decimal, isoDate, uuid } from "@/platform/data/validate";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import { assertCan, assertCanActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { mapLedgerError, postSystemEntryTx, settingsTx } from "../accounting/service";
import { saveInvoiceTx, type Invoice } from "../billing/service";
import { onHandOwnedTx, revalueStockTx } from "../inventory/service";
import { getPurchaseOrderTx } from "../purchase/service";

const LC = "landed_cost.lc";
const COST = "landed_cost.cost";

export interface Lc {
  id: string;
  outlet_id: string;
  lc_no: string;
  purchase_order_id: string;
  bank_name: string;
  opened_on: string;
  lc_amount: string;
  margin_amount: string;
  charges_amount: string;
  status: "open" | "settled";
  note: string | null;
  open_move_id: string | null;
  settle_move_id: string | null;
}
export interface LandedCost {
  id: string;
  outlet_id: string;
  number: string | null;
  status: "draft" | "posted";
  cost_date: string;
  description: string | null;
  lc_id: string | null;
  method: "value" | "qty";
  receipt_ids: string[];
  tags: Record<string, string>;
  total: string;
  move_id: string | null;
}
export interface LandedCostView extends LandedCost {
  lines: { id: string; seq: number; kind: string; label: string; amount: string }[];
  targets: { id: string; receipt_number: string; product_name: string; lot_code: string | null; allocated: string; to_stock: string; to_cogs: string }[];
}

const amount = decimal({ int: 16, frac: 2, min: "positive", message: "Enter an amount greater than zero (up to 2 decimals)." });
const amountOrZero = decimal({ int: 16, frac: 2, message: "Enter an amount (up to 2 decimals, not negative)." });

function friendly(err: unknown): never {
  const msg = String((err as Error)?.message ?? "");
  if (pgCode(err) === "23514" && msg.includes("not a draft")) throw new UserError("A posted landed cost can't be changed.");
  if (pgCode(err) === "23514" && msg.includes("only drafts")) throw new UserError("A posted landed cost can't be deleted.");
  if (pgCode(err) === "23514" && (msg.includes("LC cannot be changed") || msg.includes("settled"))) throw new UserError("An opened LC can't be changed.");
  if (uniqueViolation(err)?.includes("lc_no")) throw new UserError("An LC with this number already exists.");
  return mapLedgerError(err);
}

// ---------------------------------------------------------------- letters of credit

const lcInput = z.object({
  outletId: uuid("Choose the outlet."),
  lcNo: z.string().trim().min(1, "Enter the LC number.").max(60),
  purchaseOrderId: uuid("Choose the purchase order this LC pays for."),
  bankName: z.string().trim().min(1, "Enter the bank.").max(120),
  openedOn: isoDate,
  lcAmount: amount,
  marginAmount: amountOrZero.default("0"),
  chargesAmount: amountOrZero.default("0"),
  journalId: uuid("Choose the bank journal the margin and charges were paid from."),
  note: z.string().trim().max(500).optional(),
});
export type LcInput = z.input<typeof lcInput>;

/**
 * Open an LC against a purchase order. The margin deposited with the bank is an asset (until it is applied to the
 * supplier); the opening charges wait in "landed costs clearing" until they are spread onto the goods.
 */
export async function openLc(ctx: Ctx, raw: LcInput): Promise<Lc> {
  const d = check(lcInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, LC, "open", d.outletId);
    const po = await getPurchaseOrderTx(tx, ctx, d.purchaseOrderId).catch(() => {
      throw new UserError("That purchase order doesn't exist or you can't see it.");
    });
    if (po.status === "draft" || po.status === "cancelled") throw new UserError("An LC can only be opened for a confirmed purchase order.");
    if (Number((await tx.query("SELECT ($1::numeric > $2::numeric)::int AS over", [d.marginAmount, d.lcAmount])).rows[0].over)) throw new UserError("The margin can't be more than the LC amount.");
    const journal = (await tx.query("SELECT code, kind, default_account_id FROM journal WHERE id = $1 AND is_active", [d.journalId])).rows[0];
    if (!journal || (journal.kind !== "bank" && journal.kind !== "cash")) throw new UserError("Choose a bank or cash journal.");
    const settings = await settingsTx(tx);
    const money = journal.default_account_id ?? (journal.kind === "bank" ? settings.bank : settings.cash);
    if (!money || !settings.lc_margin || !settings.landed_cost_clearing) throw new UserError("The LC margin, landed cost clearing or bank accounts aren't set. Check Accounting settings.");

    const paid = (await tx.query("SELECT ($1::numeric + $2::numeric)::text AS t", [d.marginAmount, d.chargesAmount])).rows[0].t as string;
    let moveId: string | null = null;
    if (Number(paid) > 0) {
      moveId = (
        await postSystemEntryTx(tx, ctx, {
          journalCode: journal.code,
          outletId: d.outletId,
          date: d.openedOn,
          ref: `LC ${d.lcNo}`,
          narration: `Opened LC ${d.lcNo} with ${d.bankName} for ${po.number}`,
          sourceType: "lc",
          lines: [
            { accountId: settings.lc_margin, debit: d.marginAmount, description: `LC margin ${d.lcNo}` },
            { accountId: settings.landed_cost_clearing, debit: d.chargesAmount, description: `LC charges ${d.lcNo}` },
            { accountId: money, credit: paid, description: `LC ${d.lcNo}` },
          ],
        })
      ).id;
    }
    const lc = await insertRow<Lc>(tx, ctx, catalogue, LC, {
      outlet_id: d.outletId,
      lc_no: d.lcNo,
      purchase_order_id: d.purchaseOrderId,
      bank_name: d.bankName,
      opened_on: d.openedOn,
      lc_amount: d.lcAmount,
      margin_amount: d.marginAmount,
      charges_amount: d.chargesAmount,
      note: d.note || null,
      open_move_id: moveId,
      created_by: ctx.userId,
    });
    return lc;
  }).catch(friendly);
}

/** The LC is paid out: the margin deposit is applied against what we owe the supplier. */
export async function settleLc(ctx: Ctx, id: string): Promise<Lc> {
  return withTenant(ctx.tenantId, async (tx) => {
    const lc = await getRow<Lc>(tx, ctx, catalogue, LC, id);
    await assertCanActAt(tx, ctx, catalogue, LC, "settle", lc.outlet_id);
    if (lc.status !== "open") throw new UserError("This LC is already settled.");
    let moveId: string | null = null;
    if (Number(lc.margin_amount) > 0) {
      const po = await getPurchaseOrderTx(tx, ctx, lc.purchase_order_id);
      const settings = await settingsTx(tx);
      moveId = (
        await postSystemEntryTx(tx, ctx, {
          journalCode: "GEN",
          outletId: lc.outlet_id,
          date: new Date().toISOString().slice(0, 10),
          ref: `LC ${lc.lc_no} settled`,
          sourceType: "lc",
          sourceId: lc.id,
          lines: [
            { accountId: settings.payable!, partyId: po.supplier_id, debit: lc.margin_amount, description: `LC ${lc.lc_no} margin applied` },
            { accountId: settings.lc_margin!, credit: lc.margin_amount, description: `LC ${lc.lc_no}` },
          ],
        })
      ).id;
    }
    await tx.query("UPDATE lc SET status = 'settled', settle_move_id = $2 WHERE id = $1", [id, moveId]);
    return getRow<Lc>(tx, ctx, catalogue, LC, id);
  }).catch(friendly);
}

export const getLc = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => getRow<Lc>(tx, ctx, catalogue, LC, id));

export async function listLcs(ctx: Ctx): Promise<(Lc & { po_number: string })[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LC, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, LC, "read");
    const r = await tx.query(
      `SELECT l.id, l.outlet_id, l.lc_no, l.purchase_order_id, l.bank_name, l.opened_on::text AS opened_on, l.lc_amount::text AS lc_amount, l.margin_amount::text AS margin_amount,
              l.charges_amount::text AS charges_amount, l.status, l.note, l.open_move_id, l.settle_move_id, p.number AS po_number
         FROM (SELECT * FROM lc WHERE ${scope.sql}) l JOIN purchase_order p ON p.id = l.purchase_order_id ORDER BY l.opened_on DESC, l.lc_no`,
      scope.params,
    );
    return r.rows;
  });
}

// ---------------------------------------------------------------- landed costs

const costInput = z.object({
  id: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  outletId: uuid("Choose the outlet."),
  costDate: isoDate,
  description: z.string().trim().max(300).optional(),
  lcId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  includeLcCharges: z.boolean().default(false),
  method: z.enum(["value", "qty"]).default("value"),
  tags: z.record(z.string().uuid(), z.string().uuid()).optional(),
  receiptIds: z.array(uuid()).min(1, "Choose the receipts these costs belong to.").max(100),
  lines: z.array(z.object({ kind: z.enum(["duty", "freight", "clearing", "port", "other"]), label: z.string().trim().min(1, "Describe each cost.").max(200), amount })).max(100).default([]),
});
export type LandedCostInput = z.input<typeof costInput>;

/** Draft a landed cost: the costs, and the goods receipts they are spread over. Nothing changes until it is posted. */
export async function saveLandedCost(ctx: Ctx, raw: LandedCostInput): Promise<LandedCost> {
  const d = check(costInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const lines: { kind: string; label: string; amount: string }[] = [...d.lines];
    if (d.lcId && d.includeLcCharges) {
      const lc = await getRow<Lc>(tx, ctx, catalogue, LC, d.lcId).catch(() => {
        throw new UserError("That LC doesn't exist or you can't see it.");
      });
      if (Number(lc.charges_amount) <= 0) throw new UserError("That LC has no charges to include.");
      const used = await tx.query(
        `SELECT 1 FROM landed_cost_line l JOIN landed_cost c ON c.id = l.landed_cost_id
          WHERE c.lc_id = $1 AND l.kind = 'lc_charges' AND c.status = 'posted' AND c.id IS DISTINCT FROM $2::uuid LIMIT 1`,
        [d.lcId, d.id ?? null],
      );
      if (used.rowCount) throw new UserError("The charges of that LC were already included in a posted landed cost.");
      lines.push({ kind: "lc_charges", label: `LC ${lc.lc_no} charges`, amount: lc.charges_amount });
    }
    if (!lines.length) throw new UserError("Add at least one cost.");

    // The goods receipts must exist, be validated, and be visible to this person.
    for (const rid of d.receiptIds) {
      const r = await getRow<{ status: string }>(tx, ctx, catalogue, "purchase_stock.receipt", rid).catch(() => {
        throw new UserError("One of the receipts doesn't exist or you can't see it.");
      });
      if (r.status !== "done") throw new UserError("Landed costs can only be spread over validated receipts.");
    }

    const header = { outlet_id: d.outletId, cost_date: d.costDate, description: d.description || null, lc_id: d.lcId ?? null, method: d.method, receipt_ids: d.receiptIds, tags: JSON.stringify(d.tags ?? {}) };
    let cost: LandedCost;
    if (d.id) {
      const cur = await getRow<LandedCost>(tx, ctx, catalogue, COST, d.id);
      if (cur.status !== "draft") throw new UserError("A posted landed cost can't be changed.");
      cost = await updateRow<LandedCost>(tx, ctx, catalogue, COST, d.id, header);
      await tx.query("DELETE FROM landed_cost_line WHERE landed_cost_id = $1", [d.id]);
    } else {
      cost = await insertRow<LandedCost>(tx, ctx, catalogue, COST, { ...header, created_by: ctx.userId });
    }
    let seq = 0;
    for (const l of lines) await tx.query("INSERT INTO landed_cost_line (tenant_id, landed_cost_id, seq, kind, label, amount) VALUES ($1,$2,$3,$4,$5,$6)", [ctx.tenantId, cost.id, ++seq, l.kind, l.label, l.amount]);
    await tx.query("UPDATE landed_cost SET total = (SELECT COALESCE(sum(amount), 0) FROM landed_cost_line WHERE landed_cost_id = $1) WHERE id = $1", [cost.id]);
    return getRow<LandedCost>(tx, ctx, catalogue, COST, cost.id);
  }).catch(friendly);
}

export async function deleteDraftLandedCost(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const c = await getRow<LandedCost>(tx, ctx, catalogue, COST, id);
    if (c.status !== "draft") throw new UserError("A posted landed cost can't be deleted.");
    await deleteRow(tx, ctx, catalogue, COST, id);
  }).catch(friendly);
}

/**
 * Spread the costs over the received goods (by value or by quantity, to the cent) and put them where they belong:
 * on stock still held (raising its batch cost) and, for goods already sold, into cost of goods sold. One ledger entry,
 * credited to "landed costs clearing" which the suppliers' bills then clear.
 */
export async function postLandedCost(ctx: Ctx, id: string): Promise<LandedCostView> {
  return withTenant(ctx.tenantId, async (tx) => {
    const c = await getRow<LandedCost>(tx, ctx, catalogue, COST, id);
    await assertCanActAt(tx, ctx, catalogue, COST, "post", c.outlet_id);
    if (c.status !== "draft") throw new UserError("This landed cost is already posted.");
    const settings = await settingsTx(tx);
    if (!settings.stock || !settings.cogs || !settings.landed_cost_clearing) throw new UserError("The stock, cost of goods or landed cost clearing accounts aren't set. Check Accounting settings.");

    // Largest-remainder allocation, so the shares add up to the total to the cent.
    const alloc = await tx.query(
      `WITH t AS (
         SELECT rl.id AS rl_id, rl.qty, rl.lot_code, pl.product_id,
                CASE WHEN $2 = 'value' THEN rl.qty * pl.unit_cost ELSE rl.qty END AS base
           FROM receipt_line rl JOIN purchase_line pl ON pl.id = rl.order_line_id
          WHERE rl.receipt_id = ANY($3::uuid[])
       ), s AS (
         SELECT t.*, sum(base) OVER () AS sb, floor($1::numeric * 100 * base / NULLIF(sum(base) OVER (), 0)) AS cents,
                ($1::numeric * 100 * base / NULLIF(sum(base) OVER (), 0)) - floor($1::numeric * 100 * base / NULLIF(sum(base) OVER (), 0)) AS frac
           FROM t
       ), r AS (
         SELECT s.*, row_number() OVER (ORDER BY frac DESC, rl_id) AS rk, ($1::numeric * 100 - sum(cents) OVER ()) AS rest FROM s
       )
       SELECT rl_id, qty::text AS qty, lot_code, product_id, sb::text AS sb, ((cents + CASE WHEN rk <= rest THEN 1 ELSE 0 END) / 100)::numeric(20, 2)::text AS allocated FROM r ORDER BY rl_id`,
      [c.total, c.method, c.receipt_ids],
    );
    if (!alloc.rowCount) throw new UserError("The chosen receipts have no goods to spread the costs over.");
    if (alloc.rows.some((r) => r.sb === null || Number(r.sb) === 0)) throw new UserError("The goods have no value to spread by. Choose \"by quantity\" instead.");

    let toStockTotal = "0";
    let toCogsTotal = "0";
    for (const a of alloc.rows) {
      const lot = a.lot_code
        ? (await tx.query("SELECT id FROM lot WHERE product_id = $1 AND code = $2 AND owner_party_id IS NULL", [a.product_id, a.lot_code])).rows[0]?.id ?? null
        : null;
      const onhand = await onHandOwnedTx(tx, a.product_id, lot);
      const split = await tx.query(
        `SELECT CASE WHEN $2::numeric <= 0 THEN 0 ELSE round($1::numeric * LEAST($2::numeric, $3::numeric) / $3::numeric, 2) END::text AS to_stock`,
        [a.allocated, onhand, a.qty],
      );
      const toStock = split.rows[0].to_stock as string;
      const toCogs = (await tx.query("SELECT ($1::numeric - $2::numeric)::text AS c", [a.allocated, toStock])).rows[0].c as string;
      if (Number(toStock) > 0) await revalueStockTx(tx, ctx, { productId: a.product_id, lotId: lot, amount: toStock, refType: "landed_cost", refId: id, note: `Landed cost ${c.description ?? ""}`.trim() });
      await tx.query("INSERT INTO landed_cost_target (tenant_id, landed_cost_id, receipt_line_id, allocated, to_stock, to_cogs) VALUES ($1,$2,$3,$4,$5,$6)", [ctx.tenantId, id, a.rl_id, a.allocated, toStock, toCogs]);
      toStockTotal = (await tx.query("SELECT ($1::numeric + $2::numeric)::text AS t", [toStockTotal, toStock])).rows[0].t;
      toCogsTotal = (await tx.query("SELECT ($1::numeric + $2::numeric)::text AS t", [toCogsTotal, toCogs])).rows[0].t;
    }

    const number = await nextNumber(tx, ctx.tenantId, "landed_cost", "LCS");
    const hasStockJournal = (await tx.query("SELECT 1 FROM journal WHERE code = 'STK'")).rowCount === 1;
    const entry = await postSystemEntryTx(tx, ctx, {
      journalCode: hasStockJournal ? "STK" : "GEN",
      outletId: c.outlet_id,
      date: c.cost_date,
      ref: number,
      narration: c.description ?? "Landed costs",
      sourceType: "landed_cost",
      sourceId: id,
      lines: [
        { accountId: settings.stock, debit: toStockTotal, description: `${number} onto stock`, tags: c.tags },
        { accountId: settings.cogs, debit: toCogsTotal, description: `${number} goods already sold`, tags: c.tags },
        { accountId: settings.landed_cost_clearing, credit: c.total, description: number, tags: c.tags },
      ],
    });
    await tx.query("UPDATE landed_cost SET status = 'posted', number = $2, move_id = $3, posted_at = now() WHERE id = $1", [id, number, entry.id]);
    return getLandedCostTx(tx, ctx, id);
  }).catch(friendly);
}

export const getLandedCost = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => getLandedCostTx(tx, ctx, id));

async function getLandedCostTx(tx: Tx, ctx: Ctx, id: string): Promise<LandedCostView> {
  const c = await getRow<LandedCost>(tx, ctx, catalogue, COST, id);
  const lines = await tx.query("SELECT id, seq, kind, label, amount::text AS amount FROM landed_cost_line WHERE landed_cost_id = $1 ORDER BY seq", [id]);
  const targets = await tx.query(
    `SELECT t.id, r.number AS receipt_number, p.name AS product_name, rl.lot_code, t.allocated::text AS allocated, t.to_stock::text AS to_stock, t.to_cogs::text AS to_cogs
       FROM landed_cost_target t JOIN receipt_line rl ON rl.id = t.receipt_line_id JOIN receipt r ON r.id = rl.receipt_id
       JOIN purchase_line pl ON pl.id = rl.order_line_id JOIN product p ON p.id = pl.product_id WHERE t.landed_cost_id = $1 ORDER BY r.number, p.name`,
    [id],
  );
  return { ...c, lines: lines.rows, targets: targets.rows };
}

export async function listLandedCosts(ctx: Ctx): Promise<LandedCost[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, COST, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, COST, "read");
    const r = await tx.query(
      `SELECT id, outlet_id, number, status, cost_date::text AS cost_date, description, lc_id, method, receipt_ids, tags, total::text AS total, move_id
         FROM (SELECT * FROM landed_cost WHERE ${scope.sql}) c ORDER BY cost_date DESC, created_at DESC`,
      scope.params,
    );
    return r.rows;
  });
}

/**
 * Draft the supplier bill for a landed cost's lines (customs, freight forwarder...). It debits "landed costs clearing",
 * which cancels the credit made when the cost was spread onto the goods. Bank charges of an LC are already paid, so they are skipped.
 */
export async function billLandedCost(ctx: Ctx, id: string, input: { supplierId: string; supplierRef?: string; termsDays?: number }): Promise<Invoice> {
  return withTenant(ctx.tenantId, async (tx) => {
    if ((await tx.query("SELECT 1 FROM module_state WHERE module = 'billing' AND state = 'installed'")).rowCount !== 1) {
      throw new UserError("Install Invoicing to record supplier bills.");
    }
    const c = await getLandedCostTx(tx, ctx, id);
    const settings = await settingsTx(tx);
    const lines = c.lines.filter((l) => l.kind !== "lc_charges");
    if (!lines.length) throw new UserError("There is nothing to bill: only LC charges, which were paid to the bank directly.");
    return saveInvoiceTx(tx, ctx, {
      kind: "in_bill",
      outletId: c.outlet_id,
      partyId: input.supplierId,
      invoiceDate: c.cost_date,
      termsDays: input.termsDays ?? 0,
      ref: input.supplierRef ?? c.number ?? undefined,
      sourceType: "landed_cost",
      sourceId: c.id,
      tags: c.tags,
      lines: lines.map((l) => ({ description: l.label, qty: "1", unitPrice: l.amount, taxRate: "0", accountId: settings.landed_cost_clearing })),
    });
  }).catch(friendly);
}

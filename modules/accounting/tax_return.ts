import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import type { Tx } from "@/platform/db/pool";
import { check, isoDate } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { assertCan, assertCanActAt, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { postSystemEntryTx, settingsTx } from "./service";

/** Where a period's VAT came from, by the kind of document that booked it. */
export interface VatSource { source: string; amount: string }

export interface TaxReturnPreview {
  from: string;
  to: string;
  /** VAT charged: the credit balance of the VAT charged account at the end of the period. */
  output: { total: string; earlier: string; sources: VatSource[] };
  /** VAT paid: the debit balance of the VAT paid account at the end of the period. */
  input: { total: string; earlier: string; sources: VatSource[] };
  /** Charged less paid: positive is owed to the tax office, negative can be reclaimed. */
  net: string;
  /** The last filed return's end, if any: the next return starts the day after. */
  lastTo: string | null;
  lockDate: string | null;
}

export interface TaxReturn { id: string; period_from: string; period_to: string; output_vat: string; input_vat: string; net: string; move_id: string; move_number: string | null; created_at: string; created_by: string | null; amends_id: string | null }

/** What changed in a filed period since its return (and any amendment) was filed: the VAT left in the accounts at its end. */
export interface TaxAmendment { returnId: string; from: string; to: string; output: string; input: string; net: string; latest: boolean; lockDate: string | null }

const period = z.object({ from: isoDate, to: isoDate }).refine((p) => p.from <= p.to, { message: "The period ends before it starts.", path: ["to"] });

/**
 * The figures of a VAT return, read from the ledger rather than from invoices, so VAT booked by the point of sale,
 * expenses or a journal entry counts too. Amounts are what the VAT accounts hold at the end of the period, company-wide;
 * whatever an earlier period left unsettled is shown apart.
 */
async function previewTx(tx: Tx, p: { from: string; to: string }): Promise<TaxReturnPreview> {
  const s = await settingsTx(tx);
  if (!s.vat_output || !s.vat_input) throw new UserError("The VAT accounts aren't set. Check Accounting settings.");
  const side = async (account: string, sign: 1 | -1) => {
    // sign 1: credit balance (VAT charged), -1: debit balance (VAT paid)
    const r = await tx.query(
      `SELECT CASE WHEN m.move_date < $2::date THEN 'earlier' ELSE COALESCE(m.source_type, 'entry') END AS source,
              (sum(l.credit - l.debit) * $4)::numeric(20, 2)::text AS amount
         FROM move_line l JOIN move m ON m.id = l.move_id
        WHERE l.account_id = $1 AND m.status = 'posted' AND m.move_date <= $3::date
        GROUP BY 1 HAVING sum(l.credit - l.debit) <> 0 ORDER BY 1`,
      [account, p.from, p.to, sign],
    );
    const total = (await tx.query("SELECT COALESCE(sum(x::numeric), 0)::numeric(20, 2)::text AS t FROM unnest($1::text[]) x", [r.rows.map((x) => x.amount)])).rows[0].t as string;
    const earlier = (r.rows.find((x) => x.source === "earlier")?.amount as string | undefined) ?? "0.00";
    return { total, earlier, sources: r.rows.filter((x) => x.source !== "earlier") as VatSource[] };
  };
  const output = await side(s.vat_output, 1);
  const input = await side(s.vat_input, -1);
  const net = (await tx.query("SELECT ($1::numeric - $2::numeric)::numeric(20, 2)::text AS n", [output.total, input.total])).rows[0].n as string;
  const lastTo = ((await tx.query("SELECT max(period_to)::text AS d FROM tax_return")).rows[0].d as string | null) ?? null;
  const lockDate = ((await tx.query("SELECT lock_date::text AS d FROM accounting_lock")).rows[0]?.d as string | undefined) ?? null;
  return { from: p.from, to: p.to, output, input, net, lastTo, lockDate };
}

/** What a return for the period would hold. Accounting managers only (the same right as closing the books). */
export async function taxReturnPreview(ctx: Ctx, raw: { from: string; to: string }): Promise<TaxReturnPreview> {
  const p = check(period, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, "accounting.move", "lock", null);
    return previewTx(tx, p);
  });
}

/**
 * File a VAT return: one entry dated the last day of the period empties the VAT charged and VAT paid accounts into the
 * settlement account, which then holds what is owed to the tax office (or can be reclaimed). Paying it is an ordinary
 * bank entry against that account. Periods follow each other without overlapping; optionally the books are closed up
 * to the period end at the same time, after the closing entry is posted.
 */
export async function fileTaxReturn(ctx: Ctx, raw: { from: string; to: string; lock?: boolean }): Promise<{ id: string; net: string; number: string }> {
  const p = check(period, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, "accounting.move", "lock", null);
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`taxreturn:${ctx.tenantId}`]);
    if (p.to > new Date().toISOString().slice(0, 10)) throw new UserError("The period hasn't ended yet.");
    const s = await settingsTx(tx);
    if (!s.vat_settlement) throw new UserError("The VAT settlement account isn't set. Check Accounting settings.");
    const pv = await previewTx(tx, p);
    if (pv.lastTo && p.from <= pv.lastTo) throw new UserError(`A return already covers up to ${pv.lastTo}. The next one starts the day after.`);
    if (pv.lockDate && p.to <= pv.lockDate) throw new UserError(`The books are closed up to ${pv.lockDate}, so the closing entry can't be dated ${p.to}.`);
    if (Number(pv.output.total) === 0 && Number(pv.input.total) === 0) throw new UserError("There is no VAT to close for this period.");

    const amt = (v: string, debitWhenPositive: boolean) =>
      v.startsWith("-") ? (debitWhenPositive ? { credit: v.slice(1) } : { debit: v.slice(1) }) : debitWhenPositive ? { debit: v } : { credit: v };
    const lines = [
      ...(Number(pv.output.total) !== 0 ? [{ accountId: s.vat_output!, ...amt(pv.output.total, true), description: "VAT charged" }] : []),
      ...(Number(pv.input.total) !== 0 ? [{ accountId: s.vat_input!, ...amt(pv.input.total, false), description: "VAT paid" }] : []),
      ...(Number(pv.net) !== 0 ? [{ accountId: s.vat_settlement!, ...amt(pv.net, false), description: "VAT to settle" }] : []),
    ];
    const root = (await tx.query("SELECT id FROM outlet WHERE parent_id IS NULL")).rows[0].id as string;
    const id = (await tx.query("SELECT gen_random_uuid() AS id")).rows[0].id as string;
    const entry = await postSystemEntryTx(tx, ctx, {
      journalCode: "GEN",
      outletId: root,
      date: p.to,
      ref: `VAT ${p.from} – ${p.to}`,
      narration: "VAT return: VAT charged less VAT paid moved to the settlement account",
      sourceType: "tax_return",
      sourceId: id,
      lines,
    });
    await tx.query(
      "INSERT INTO tax_return (id, tenant_id, period_from, period_to, output_vat, input_vat, net, move_id, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [id, ctx.tenantId, p.from, p.to, pv.output.total, pv.input.total, pv.net, entry.id, ctx.userId],
    );
    if (raw.lock) {
      await tx.query("INSERT INTO accounting_lock (tenant_id, lock_date) VALUES ($1,$2) ON CONFLICT (tenant_id) DO UPDATE SET lock_date = GREATEST(accounting_lock.lock_date, EXCLUDED.lock_date)", [ctx.tenantId, p.to]);
      await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'accounting.lock','accounting',$3,$4)", [ctx.tenantId, ctx.userId, "lock", JSON.stringify({ lockDate: p.to, by: "tax_return" })]);
    }
    return { id, net: pv.net, number: entry.number };
  });
}

async function amendmentTx(tx: Tx, id: string): Promise<TaxAmendment> {
  const s = await settingsTx(tx);
  if (!s.vat_output || !s.vat_input) throw new UserError("The VAT accounts aren't set. Check Accounting settings.");
  const r = (await tx.query("SELECT period_from::text AS f, period_to::text AS t FROM tax_return WHERE id = $1 AND amends_id IS NULL", [id])).rows[0];
  if (!r) throw new UserError("That return doesn't exist.");
  const bal = async (account: string, sign: 1 | -1) =>
    (await tx.query(
      `SELECT (COALESCE(sum(l.credit - l.debit), 0) * $3)::numeric(20, 2)::text AS v FROM move_line l JOIN move m ON m.id = l.move_id
        WHERE l.account_id = $1 AND m.status = 'posted' AND m.move_date <= $2::date`,
      [account, r.t, sign],
    )).rows[0].v as string;
  const output = await bal(s.vat_output, 1);
  const input = await bal(s.vat_input, -1);
  const net = (await tx.query("SELECT ($1::numeric - $2::numeric)::numeric(20, 2)::text AS n", [output, input])).rows[0].n as string;
  const latest = !(await tx.query("SELECT 1 FROM tax_return WHERE period_to > $1::date", [r.t])).rowCount;
  const lockDate = ((await tx.query("SELECT lock_date::text AS d FROM accounting_lock")).rows[0]?.d as string | undefined) ?? null;
  return { returnId: id, from: r.f, to: r.t, output, input, net, latest, lockDate };
}

/** What an amendment of a filed return would book (zero when nothing changed in its period). */
export async function taxAmendmentPreview(ctx: Ctx, id: string): Promise<TaxAmendment> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, "accounting.move", "lock", null);
    return amendmentTx(tx, id);
  });
}

/**
 * File an amendment: VAT booked inside the period after its return was filed moves into the settlement account,
 * dated the period end. Only the latest return can be amended (a later return has already swept the difference in
 * as "left from earlier periods"), and not once the books are closed over its end.
 */
export async function amendTaxReturn(ctx: Ctx, id: string): Promise<{ id: string; net: string; number: string }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, "accounting.move", "lock", null);
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`taxreturn:${ctx.tenantId}`]);
    const s = await settingsTx(tx);
    if (!s.vat_settlement) throw new UserError("The VAT settlement account isn't set. Check Accounting settings.");
    const a = await amendmentTx(tx, id);
    if (!a.latest) throw new UserError("Only the latest return can be amended. A later return already took in what changed.");
    if (a.lockDate && a.to <= a.lockDate) throw new UserError(`The books are closed up to ${a.lockDate}, so nothing can have changed in this period.`);
    if (Number(a.output) === 0 && Number(a.input) === 0) throw new UserError("Nothing changed in this period since the return was filed.");
    const amt = (v: string, debitWhenPositive: boolean) =>
      v.startsWith("-") ? (debitWhenPositive ? { credit: v.slice(1) } : { debit: v.slice(1) }) : debitWhenPositive ? { debit: v } : { credit: v };
    const lines = [
      ...(Number(a.output) !== 0 ? [{ accountId: s.vat_output!, ...amt(a.output, true), description: "VAT charged (amendment)" }] : []),
      ...(Number(a.input) !== 0 ? [{ accountId: s.vat_input!, ...amt(a.input, false), description: "VAT paid (amendment)" }] : []),
      ...(Number(a.net) !== 0 ? [{ accountId: s.vat_settlement!, ...amt(a.net, false), description: "VAT to settle (amendment)" }] : []),
    ];
    const root = (await tx.query("SELECT id FROM outlet WHERE parent_id IS NULL")).rows[0].id as string;
    const newId = (await tx.query("SELECT gen_random_uuid() AS id")).rows[0].id as string;
    const entry = await postSystemEntryTx(tx, ctx, {
      journalCode: "GEN",
      outletId: root,
      date: a.to,
      ref: `VAT ${a.from} – ${a.to} (amended)`,
      narration: "Amended VAT return: VAT booked in the period after it was filed, moved to the settlement account",
      sourceType: "tax_return",
      sourceId: newId,
      lines,
    });
    await tx.query(
      "INSERT INTO tax_return (id, tenant_id, period_from, period_to, output_vat, input_vat, net, move_id, created_by, amends_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
      [newId, ctx.tenantId, a.from, a.to, a.output, a.input, a.net, entry.id, ctx.userId, id],
    );
    return { id: newId, net: a.net, number: entry.number };
  });
}

export async function listTaxReturns(ctx: Ctx): Promise<TaxReturn[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "accounting.move", "read");
    return (await tx.query(
      `SELECT r.id, r.period_from::text, r.period_to::text, r.output_vat::text, r.input_vat::text, r.net::text, r.move_id, m.number AS move_number,
              r.created_at::text, u.name AS created_by, r.amends_id
         FROM tax_return r LEFT JOIN move m ON m.id = r.move_id LEFT JOIN app_user u ON u.id = r.created_by ORDER BY r.period_to DESC, r.created_at DESC`,
    )).rows;
  });
}

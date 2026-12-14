import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { check, isoDate } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { assertCan, assertCanActAt, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { postSystemEntryTx, reverseSystemEntryTx, settingsTx } from "../accounting/service";
import { rateOnTx } from "../accounting/currency";

export interface Revaluation { id: string; as_of: string; net_effect: string; move_number: string | null; created_at: string }

/**
 * Bring what is owed in foreign currencies to the closing rate: customers' open invoices, credit left on credit notes and unapplied
 * receipts; suppliers' open bills, credit left on debit notes and unapplied payments. One entry on the closing date shows the unrealised gain or loss; a second entry reverses it the next day, so the real
 * difference is still booked when the money moves. Each date can be done once. Needs the lock permission, like closing a period.
 */
export async function revalueForeignBalances(ctx: Ctx, input: { asOf: string }): Promise<{ net: string; lines: number }> {
  const d = check(z.object({ asOf: isoDate }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, "accounting.move", "lock", null);
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`fxreval:${ctx.tenantId}`]);
    if (d.asOf > new Date().toISOString().slice(0, 10)) throw new UserError("That date hasn't come yet.");
    if ((await tx.query("SELECT 1 FROM fx_revaluation WHERE as_of = $1", [d.asOf])).rowCount) throw new UserError("That date was already revalued.");
    const settings = await settingsTx(tx);
    if (!settings.fx_gain || !settings.fx_loss || !settings.receivable || !settings.payable) throw new UserError("The exchange gain and loss, receivable or payable accounts aren't set. Check Accounting settings.");

    // The closing rate of every foreign currency with something still open (settled currencies may have no rate on file).
    const currencies = (await tx.query(
      `SELECT DISTINCT i.currency FROM invoice i WHERE i.status = 'posted' AND i.currency IS NOT NULL AND COALESCE(i.accounting_date, i.invoice_date) <= $1::date
          AND i.total > COALESCE((SELECT sum(amount) FROM invoice_allocation a WHERE a.invoice_id = i.id OR a.refund_id = i.id), 0)
       UNION
       SELECT DISTINCT p.currency FROM payment p WHERE p.status = 'posted' AND p.currency IS NOT NULL AND p.payment_date <= $1::date
          AND p.amount > COALESCE((SELECT sum(amount) FROM invoice_allocation a WHERE a.payment_id = p.id), 0)`,
      [d.asOf],
    )).rows.map((r) => r.currency as string);
    if (!currencies.length) throw new UserError("Nothing is owed in a foreign currency on that date.");
    const rates: string[] = [];
    for (const c of currencies) rates.push(await rateOnTx(tx, c, d.asOf));

    // Each open foreign document: what is left, re-valued at the closing rate against the rate it was booked at, and its
    // effect on the partner's control account (debit positive). Customers: an invoice is a debit, credit left on a credit
    // note and an unapplied receipt are credits. Suppliers: a bill is a credit, credit left on a debit note and an
    // unapplied payment are debits. Everything is added up here, in the database.
    const effects = (await tx.query(
      `WITH rates AS (SELECT * FROM unnest($2::text[], $3::numeric[]) AS r(currency, rate)),
       docs AS (
         SELECT i.kind IN ('out_invoice', 'out_refund') AS customer, CASE WHEN i.kind IN ('out_invoice', 'in_refund') THEN 1 ELSE -1 END AS sign,
                i.party_id, i.outlet_id, i.currency, i.fx_rate AS booked,
                i.total - COALESCE((SELECT sum(amount) FROM invoice_allocation a WHERE a.invoice_id = i.id OR a.refund_id = i.id), 0) AS left_amount
           FROM invoice i WHERE i.status = 'posted' AND i.currency IS NOT NULL AND COALESCE(i.accounting_date, i.invoice_date) <= $1::date
         UNION ALL
         SELECT COALESCE(p.partner_type, CASE p.kind WHEN 'in' THEN 'customer' ELSE 'supplier' END) = 'customer',
                CASE WHEN p.kind = 'in' THEN -1 ELSE 1 END, p.party_id, p.outlet_id, p.currency, p.fx_rate,
                p.amount - COALESCE((SELECT sum(amount) FROM invoice_allocation a WHERE a.payment_id = p.id), 0)
           FROM payment p WHERE p.status = 'posted' AND p.currency IS NOT NULL AND p.payment_date <= $1::date
       ), e AS (
         SELECT d.customer, d.party_id, (min(d.outlet_id::text))::uuid AS outlet_id,
                sum(d.sign * (round(d.left_amount * r.rate, 2) - round(d.left_amount * d.booked, 2))) AS effect
           FROM docs d JOIN rates r USING (currency) WHERE d.left_amount > 0 GROUP BY d.customer, d.party_id
       )
       SELECT customer, party_id, outlet_id, effect::numeric(20, 2)::text AS effect, (sum(effect) OVER ())::numeric(20, 2)::text AS net
         FROM e WHERE effect <> 0 ORDER BY customer DESC, party_id`,
      [d.asOf, currencies, rates],
    )).rows as { customer: boolean; party_id: string; outlet_id: string; effect: string; net: string }[];
    if (!effects.length) throw new UserError("The rates haven't moved since these were booked, so nothing needs revaluing.");
    const net = effects[0]!.net; // effect on the control accounts; the gain or loss is the other side
    const root = (await tx.query("SELECT id FROM outlet WHERE parent_id IS NULL")).rows[0].id as string;
    const side = (v: string) => (v.startsWith("-") ? { credit: v.slice(1) } : { debit: v });
    const gainLoss = (await tx.query("SELECT (-$1::numeric)::numeric(20, 2)::text AS g", [net])).rows[0].g as string;
    const entry = await postSystemEntryTx(tx, ctx, {
      journalCode: "GEN",
      outletId: root,
      date: d.asOf,
      ref: `FX revaluation ${d.asOf}`,
      narration: "Unrealised exchange difference on open foreign-currency balances (reversed the next day)",
      sourceType: "fx_revaluation",
      lines: [
        ...effects.map((p) => ({ accountId: p.customer ? settings.receivable! : settings.payable!, partyId: p.party_id, ...side(p.effect), description: "Revaluation" })),
        // A rise in what is owed to us is a gain: the control accounts went up (debit), so the gain is credited.
        ...(Number(gainLoss) !== 0 ? [{ accountId: gainLoss.startsWith("-") ? settings.fx_gain! : settings.fx_loss!, ...side(gainLoss), description: "Revaluation" }] : []),
      ],
    });
    const next = (await tx.query("SELECT ($1::date + 1)::text AS d", [d.asOf])).rows[0].d as string;
    const reversal = await reverseSystemEntryTx(tx, ctx, entry.id, next);
    await tx.query("INSERT INTO fx_revaluation (tenant_id, as_of, move_id, reversal_id, net_effect, created_by) VALUES ($1,$2,$3,$4,$5,$6)", [ctx.tenantId, d.asOf, entry.id, reversal.id, net, ctx.userId]);
    return { net, lines: effects.length };
  });
}

export async function listRevaluations(ctx: Ctx): Promise<Revaluation[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "accounting.account", "read");
    return (await tx.query("SELECT r.id, r.as_of::text, r.net_effect::text, m.number AS move_number, r.created_at::text FROM fx_revaluation r LEFT JOIN move m ON m.id = r.move_id ORDER BY r.as_of DESC")).rows;
  });
}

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
 * Bring what is owed in foreign currencies to the closing rate: customers' open invoices and unapplied receipts, suppliers' open bills and
 * unapplied payments. One entry on the closing date shows the unrealised gain or loss; a second entry reverses it the next day, so the real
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

    // Each open foreign document: what is left, the rate it was booked at, and the rate at the closing date.
    const docs = (
      await tx.query(
        `SELECT 'invoice' AS what, i.kind, i.party_id, i.outlet_id, i.currency, i.fx_rate::text AS booked_rate,
                (i.total - COALESCE((SELECT sum(amount) FROM invoice_allocation a WHERE a.invoice_id = i.id), 0))::text AS left
           FROM invoice i WHERE i.status = 'posted' AND i.currency IS NOT NULL AND i.invoice_date <= $1::date AND i.kind IN ('out_invoice', 'in_bill')
         UNION ALL
         SELECT 'payment', p.kind, p.party_id, p.outlet_id, p.currency, p.fx_rate::text,
                (p.amount - COALESCE((SELECT sum(amount) FROM invoice_allocation a WHERE a.payment_id = p.id), 0))::text
           FROM payment p WHERE p.status = 'posted' AND p.currency IS NOT NULL AND p.payment_date <= $1::date`,
        [d.asOf],
      )
    ).rows.filter((r) => Number(r.left) > 0);
    if (!docs.length) throw new UserError("Nothing is owed in a foreign currency on that date.");

    // Effect on each party's control account, debit positive: receivable side first, then payable side.
    const rates = new Map<string, string>();
    const perParty = new Map<string, { accountId: string; partyId: string; outletId: string; cents: number }>();
    const gainLoss = { cents: 0 };
    for (const r of docs) {
      if (!rates.has(r.currency)) rates.set(r.currency, await rateOnTx(tx, r.currency, d.asOf));
      const diff = Math.round(Number((await tx.query("SELECT (round($1::numeric * $2::numeric, 2) - round($1::numeric * $3::numeric, 2))::text AS v", [r.left, rates.get(r.currency), r.booked_rate])).rows[0].v) * 100);
      if (diff === 0) continue;
      // Receivable (invoice out / receipt in): an invoice is a debit, a receipt a credit. Payable: a bill is a credit, a payment a debit.
      const receivable = r.kind === "out_invoice" || (r.what === "payment" && r.kind === "in");
      const sign = r.what === "invoice" ? (receivable ? 1 : -1) : receivable ? -1 : 1; // effect on the control account if the value rises
      const effect = sign * diff;
      const key = `${receivable ? "r" : "p"}|${r.party_id}`;
      const cur = perParty.get(key) ?? { accountId: receivable ? settings.receivable! : settings.payable!, partyId: r.party_id as string, outletId: r.outlet_id as string, cents: 0 };
      cur.cents += effect;
      perParty.set(key, cur);
      gainLoss.cents -= effect; // the other side of the same entry
    }
    const lines = [...perParty.values()].filter((p) => p.cents !== 0);
    if (!lines.length) throw new UserError("The rates haven't moved since these were booked, so nothing needs revaluing.");
    const root = (await tx.query("SELECT id FROM outlet WHERE parent_id IS NULL")).rows[0].id as string;
    const side = (cents: number) => (cents > 0 ? { debit: (cents / 100).toFixed(2) } : { credit: (-cents / 100).toFixed(2) });
    const entry = await postSystemEntryTx(tx, ctx, {
      journalCode: "GEN",
      outletId: root,
      date: d.asOf,
      ref: `FX revaluation ${d.asOf}`,
      narration: "Unrealised exchange difference on open foreign-currency balances (reversed the next day)",
      sourceType: "fx_revaluation",
      lines: [
        ...lines.map((p) => ({ accountId: p.accountId, partyId: p.partyId, ...side(p.cents), description: "Revaluation" })),
        ...(gainLoss.cents !== 0 ? [{ accountId: gainLoss.cents < 0 ? settings.fx_gain! : settings.fx_loss!, ...side(gainLoss.cents), description: "Revaluation" }] : []),
      ],
    });
    const next = (await tx.query("SELECT ($1::date + 1)::text AS d", [d.asOf])).rows[0].d as string;
    const reversal = await reverseSystemEntryTx(tx, ctx, entry.id, next);
    await tx.query("INSERT INTO fx_revaluation (tenant_id, as_of, move_id, reversal_id, net_effect, created_by) VALUES ($1,$2,$3,$4,$5,$6)", [ctx.tenantId, d.asOf, entry.id, reversal.id, (-gainLoss.cents / 100).toFixed(2), ctx.userId]);
    return { net: (-gainLoss.cents / 100).toFixed(2), lines: lines.length };
  });
}

export async function listRevaluations(ctx: Ctx): Promise<Revaluation[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "accounting.account", "read");
    return (await tx.query("SELECT r.id, r.as_of::text, r.net_effect::text, m.number AS move_number, r.created_at::text FROM fx_revaluation r LEFT JOIN move m ON m.id = r.move_id ORDER BY r.as_of DESC")).rows;
  });
}

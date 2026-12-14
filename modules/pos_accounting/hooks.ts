import { onEvent } from "@/platform/events";
import { UserError } from "@/platform/errors";
import { mapLedgerError, postSystemEntryTx, settingsTx } from "../accounting/service";
import type { ClosedPayload, PaidPayload } from "../pos/service";
import type { GiftIssued } from "../retail/service";

/**
 * Each paid order is one entry in the Point of sale journal:
 *   sale     Dr Cash (or Bank for card and mobile)   Cr Sales   Cr VAT on sales
 *   refund   Dr Sales   Dr VAT on sales              Cr Cash / Bank
 * The cost of the goods is booked by stock valuation when the stock moves.
 */
onEvent<PaidPayload>("pos.order.paid", "pos_accounting", async (tx, ctx, { order, payments }) => {
  const s = await settingsTx(tx);
  if (!s.sales_income || !s.vat_output || !s.cash || !s.bank) throw new UserError("The sales, VAT, cash or bank accounts aren't set. Check Accounting settings.");
  const sale = order.kind === "sale";
  // A gift card spent reduces what the shop owes on cards; points spent are a cost of the loyalty scheme.
  if (payments.some((p) => p.method === "gift_card") && !s.gift_card_liability) throw new UserError("The gift card account isn't set. Check Accounting settings.");
  if (payments.some((p) => p.method === "loyalty") && !s.loyalty_expense) throw new UserError("The loyalty rewards account isn't set. Check Accounting settings.");
  const money = (method: string) => (method === "cash" ? s.cash! : method === "gift_card" ? s.gift_card_liability! : method === "loyalty" ? s.loyalty_expense! : s.bank!);
  const lines: { accountId: string; debit?: string; credit?: string; description?: string }[] = [];
  for (const p of payments) lines.push(sale ? { accountId: money(p.method), debit: p.amount, description: `${order.number} ${p.method}` } : { accountId: money(p.method), credit: p.amount, description: `${order.number} ${p.method}` });
  lines.push(sale ? { accountId: s.sales_income, credit: order.subtotal, description: order.number } : { accountId: s.sales_income, debit: order.subtotal, description: order.number });
  if (Number(order.tax_total) > 0) lines.push(sale ? { accountId: s.vat_output, credit: order.tax_total, description: order.number } : { accountId: s.vat_output, debit: order.tax_total, description: order.number });
  // A tip is paid with the bill but belongs to the staff: it is owed, not earned.
  if (sale && Number(order.tip) > 0) {
    if (!s.tips_payable) throw new UserError("The tips account isn't set. Check Accounting settings.");
    lines.push({ accountId: s.tips_payable, credit: order.tip, description: `${order.number} tip` });
  }
  try {
    await postSystemEntryTx(tx, ctx, { journalCode: "POS", outletId: order.outlet_id, date: order.created_at.slice(0, 10), ref: order.number, sourceType: "pos_order", sourceId: order.id, lines });
  } catch (err) {
    mapLedgerError(err);
  }
});

// Counting the drawer: a shortage is an expense, an overage is income, both on the cash difference account.
onEvent<ClosedPayload>("pos.session.closed", "pos_accounting", async (tx, ctx, { session, difference }) => {
  if (Number(difference) === 0) return;
  const s = await settingsTx(tx);
  if (!s.cash_difference || !s.cash) throw new UserError("The cash difference account isn't set. Check Accounting settings.");
  const short = Number(difference) < 0;
  const amount = difference.replace("-", "");
  try {
    await postSystemEntryTx(tx, ctx, {
      journalCode: "POS",
      outletId: session.outlet_id,
      date: new Date().toISOString().slice(0, 10),
      ref: `${session.number} cash ${short ? "short" : "over"}`,
      sourceType: "pos_session",
      sourceId: session.id,
      lines: short
        ? [{ accountId: s.cash_difference, debit: amount }, { accountId: s.cash, credit: amount }]
        : [{ accountId: s.cash, debit: amount }, { accountId: s.cash_difference, credit: amount }],
    });
  } catch (err) {
    mapLedgerError(err);
  }
});

// Selling a gift card: the money comes in, but it is owed back as goods later, so it is a liability and not income.
onEvent<GiftIssued>("giftcard.issued", "pos_accounting", async (tx, ctx, g) => {
  const s = await settingsTx(tx);
  if (!s.gift_card_liability || !s.cash || !s.bank) throw new UserError("The gift card, cash or bank accounts aren't set. Check Accounting settings.");
  try {
    await postSystemEntryTx(tx, ctx, {
      journalCode: "POS",
      outletId: g.outletId,
      date: new Date().toISOString().slice(0, 10),
      ref: `Gift card ${g.code}`,
      sourceType: "gift_card",
      sourceId: g.cardId,
      lines: [{ accountId: g.method === "cash" ? s.cash : s.bank, debit: g.amount }, { accountId: s.gift_card_liability, credit: g.amount }],
    });
  } catch (err) {
    mapLedgerError(err);
  }
});

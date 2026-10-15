import { onEvent } from "@/platform/events";
import { UserError } from "@/platform/errors";
import { mapLedgerError, postSystemEntryTx, settingsTx } from "../accounting/service";
import type { Location, Move } from "../inventory/service";

/**
 * A stock movement changes the books only when the company's OWN stock enters or leaves (or is corrected):
 *   supplier -> own stock        Dr Stock            Cr Goods received not billed
 *   own stock -> customer        Dr Cost of goods    Cr Stock
 *   customer -> own stock        Dr Stock            Cr Cost of goods        (a return)
 *   own stock -> supplier        Dr Goods received   Cr Stock                (a return to supplier, or an undone receipt)
 *   adjustment -> own stock      Dr Stock            Cr Stock adjustments    (count gain)
 *   own stock -> adjustment      Dr Stock adjustments Cr Stock               (count loss, wastage)
 * Moves between the company's own locations, and anything involving a client's goods, change nothing.
 */
onEvent<{ move: Move; from: Location; to: Location }>("stock.move", "stock_account", async (tx, ctx, { move, from, to }) => {
  const own = (l: Location) => l.kind === "internal" && l.owner_party_id === null;
  const settings = await settingsTx(tx);
  let debit: string | undefined;
  let credit: string | undefined;
  if (from.kind === "supplier" && own(to)) [debit, credit] = [settings.stock, settings.goods_received_not_billed];
  else if (own(from) && to.kind === "customer") [debit, credit] = [settings.cogs, settings.stock];
  else if (from.kind === "customer" && own(to)) [debit, credit] = [settings.stock, settings.cogs];
  else if (own(from) && to.kind === "supplier") [debit, credit] = [settings.goods_received_not_billed, settings.stock];
  else if (from.kind === "adjustment" && own(to)) [debit, credit] = [settings.stock, settings.stock_adjustment];
  else if (own(from) && to.kind === "adjustment") [debit, credit] = [settings.stock_adjustment, settings.stock];
  else return;
  if (!debit || !credit) throw new UserError("The stock accounts aren't set. Ask an accounting manager to check Accounting settings.");

  const amount = (await tx.query("SELECT round($1::numeric * $2::numeric, 2)::text AS a", [move.qty, move.unit_cost])).rows[0].a as string;
  if (Number(amount) === 0) return;
  const sku = (await tx.query("SELECT sku FROM product WHERE id = $1", [move.product_id])).rows[0]?.sku as string | undefined;
  try {
    await postSystemEntryTx(tx, ctx, {
      journalCode: "STK",
      outletId: move.outlet_id,
      date: new Date().toISOString().slice(0, 10),
      ref: `${sku ?? "stock"} ${move.qty}`,
      narration: move.note ?? undefined,
      sourceType: "stock_move",
      sourceId: move.id,
      lines: [
        { accountId: debit, debit: amount, description: sku },
        { accountId: credit, credit: amount, description: sku },
      ],
    });
  } catch (err) {
    mapLedgerError(err);
  }
});

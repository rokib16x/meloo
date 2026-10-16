import type { Tx } from "@/platform/db/pool";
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
 *   own stock -> production      Dr Work in progress  Cr Stock               (components used to make something)
 *   production -> own stock      Dr Stock             Cr Work in progress    (the finished goods, at what the components cost)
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
  else if (own(from) && to.kind === "production") [debit, credit] = [settings.wip, settings.stock];
  else if (from.kind === "production" && own(to)) [debit, credit] = [settings.stock, settings.wip];
  else return;
  if (!debit || !credit) throw new UserError("The stock accounts aren't set. Ask an accounting manager to check Accounting settings.");

  const amount = (await tx.query("SELECT round($1::numeric * $2::numeric, 2)::text AS a", [move.qty, move.unit_cost])).rows[0].a as string;
  if (Number(amount) === 0) return;
  const sku = (await tx.query("SELECT sku FROM product WHERE id = $1", [move.product_id])).rows[0]?.sku as string | undefined;
  const tags = await orderTags(tx, move.ref_type, move.ref_id);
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
        { accountId: debit, debit: amount, description: sku, tags },
        { accountId: credit, credit: amount, description: sku, tags },
      ],
    });
  } catch (err) {
    mapLedgerError(err);
  }
});

/** A delivery or receipt belongs to an order; its business-line / vehicle tags follow the goods into the books. */
async function orderTags(tx: Tx, refType: string | null, refId: string | null): Promise<Record<string, string>> {
  if (!refType || !refId) return {};
  // Materials issued to an interior project carry the project's tag.
  if (refType === "int_project") {
    const p = await tx.query("SELECT v.dimension_id, v.id FROM int_project j JOIN analytic_value v ON v.id = j.tag_value_id WHERE j.id = $1", [refId]);
    return p.rows[0] ? { [p.rows[0].dimension_id]: p.rows[0].id } : {};
  }
  const table = refType === "delivery" ? ["delivery", "sales_order"] : refType === "receipt" ? ["receipt", "purchase_order"] : null;
  if (!table) return {};
  const [doc, order] = table as [string, string];
  const present = await tx.query("SELECT to_regclass($1) IS NOT NULL AND to_regclass($2) IS NOT NULL AS ok", [doc, order]);
  if (!present.rows[0].ok) return {};
  const r = await tx.query(`SELECT o.tags FROM ${doc} d JOIN ${order} o ON o.id = d.order_id WHERE d.id = $1`, [refId]);
  return (r.rows[0]?.tags as Record<string, string> | undefined) ?? {};
}

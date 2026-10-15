import { withTenant } from "@/platform/db/tx";
import { assertCan, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

/** Does the ledger's stock account agree with the stock subledger (inventory valued at cost)? */
export async function stockReconciliation(ctx: Ctx): Promise<{ ledger: string; subledger: string; difference: string }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "accounting.line", "read");
    await assertCan(tx, ctx, catalogue, "inventory.value", "read");
    const r = await tx.query(
      `SELECT COALESCE((SELECT sum(l.debit - l.credit) FROM move_line l JOIN move m ON m.id = l.move_id JOIN account_setting s ON s.account_id = l.account_id AND s.key = 'stock' WHERE m.status = 'posted'), 0)::numeric(20, 2)::text AS ledger,
              COALESCE((SELECT sum(value) FROM stock_value), 0)::numeric(20, 2)::text AS subledger`,
    );
    const { ledger, subledger } = r.rows[0] as { ledger: string; subledger: string };
    const diff = await tx.query("SELECT ($1::numeric - $2::numeric)::numeric(20, 2)::text AS d", [ledger, subledger]);
    return { ledger, subledger, difference: diff.rows[0].d };
  });
}

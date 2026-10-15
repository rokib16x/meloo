import { onEvent } from "@/platform/events";
import { UserError, pgCode } from "@/platform/errors";
import { refreshPurchaseStatus } from "../purchase/service";

interface Payload {
  invoiceId: string;
  kind: string;
  sourceType: string | null;
  sourceId: string | null;
  lines: { sourceLineId: string | null; qty: string }[];
}

onEvent<Payload>("invoice.posted", "purchase_billing", async (tx, _ctx, p) => {
  if (p.kind !== "in_bill" || p.sourceType !== "purchase_order" || !p.sourceId) return;
  for (const l of p.lines) {
    if (l.sourceLineId) {
      await tx.query("UPDATE purchase_line SET qty_billed = qty_billed + $2 WHERE id = $1", [l.sourceLineId, l.qty]).catch((e) => {
        if (pgCode(e) === "23514") throw new UserError("That is more than was ordered. Another invoice already covers some of these quantities.");
        throw e;
      });
    }
  }
  await refreshPurchaseStatus(tx, p.sourceId);
});

onEvent<Payload>("invoice.cancelled", "purchase_billing", async (tx, _ctx, p) => {
  if (p.kind !== "in_bill" || p.sourceType !== "purchase_order" || !p.sourceId) return;
  for (const l of p.lines) {
    if (l.sourceLineId) await tx.query("UPDATE purchase_line SET qty_billed = qty_billed - $2 WHERE id = $1", [l.sourceLineId, l.qty]);
  }
  await refreshPurchaseStatus(tx, p.sourceId);
});

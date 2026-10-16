import { onEvent } from "@/platform/events";
import { UserError } from "@/platform/errors";
import { blockingChecksTx, createChecksTx } from "./service";

interface Receipt { receiptId: string; number: string; productIds: string[] }

// A new goods receipt gets the checks that apply to what it brings in.
onEvent<Receipt>("receipt.created", "quality", async (tx, ctx, p) => {
  await createChecksTx(tx, ctx, { refType: "receipt", refId: p.receiptId, refLabel: p.number, productIds: p.productIds });
});

// Goods are not put into stock while checks are open or failed (a manager can accept failed goods).
onEvent<Receipt>("receipt.validating", "quality", async (tx, ctx, p) => {
  await createChecksTx(tx, ctx, { refType: "receipt", refId: p.receiptId, refLabel: p.number, productIds: p.productIds });
  const b = await blockingChecksTx(tx, "receipt", p.receiptId);
  if (b.todo > 0) throw new UserError(`${b.todo === 1 ? "A quality check is" : `${b.todo} quality checks are`} still to do for ${p.number}. Do them in Quality first.`);
  if (b.failed > 0) throw new UserError(`${b.failed === 1 ? "A quality check" : `${b.failed} quality checks`} failed for ${p.number}. A quality manager has to accept the goods, or send them back.`);
});

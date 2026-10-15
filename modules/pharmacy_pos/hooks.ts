import { onEvent } from "@/platform/events";
import { UserError } from "@/platform/errors";
import { canActAt } from "@/platform/security/authorize";
import { catalogue } from "../index";
import type { CheckPayload, PaidPayload } from "../pos/service";

/**
 * Before a sale is written: medicine that needs a prescription is only sold by a pharmacist, against a valid prescription
 * with enough left on it, and controlled medicine only to the patient named on it.
 */
onEvent<CheckPayload>("pos.checkout.check", "pharmacy_pos", async (tx, ctx, p) => {
  const items = await tx.query("SELECT i.product_id, i.schedule, pr.name FROM pharmacy_item i JOIN product pr ON pr.id = i.product_id WHERE i.product_id = ANY($1::uuid[]) AND i.schedule <> 'otc'", [p.lines.map((l) => l.productId)]);
  const schedule = new Map(items.rows.map((r) => [r.product_id as string, r as { schedule: string; name: string }]));
  // A prescription line on any line, medicine or not, must belong to that very product: it is what gets counted off.
  for (const l of p.lines) {
    if (!l.extra.rxLineId || schedule.has(l.productId)) continue;
    const m = await tx.query("SELECT product_id FROM pharmacy_rx_line WHERE id = $1", [l.extra.rxLineId]);
    if (!m.rows[0] || m.rows[0].product_id !== l.productId) throw new UserError("That prescription line is for a different medicine.");
  }
  if (!items.rowCount) return;
  const asked = new Map<string, number>(); // quantity wanted per prescription line across the whole basket
  for (const l of p.lines) {
    const it = schedule.get(l.productId);
    if (!it) continue;
    if (!(await canActAt(tx, ctx, catalogue, "pharmacy.prescription", "dispense", p.outletId))) throw new UserError(`${it.name} is a prescription medicine. Only a pharmacist can sell it.`);
    const rxLineId = l.extra.rxLineId;
    if (!rxLineId) throw new UserError(`${it.name} needs a prescription. Choose the prescription line it is dispensed against.`);
    const rx = (
      await tx.query(
        `SELECT rl.product_id, rl.qty_prescribed::text AS prescribed, rl.qty_dispensed::text AS dispensed, r.status, r.valid_until::text AS valid_until, r.patient_id, r.outlet_id, r.number
           FROM pharmacy_rx_line rl JOIN pharmacy_prescription r ON r.id = rl.rx_id WHERE rl.id = $1`,
        [rxLineId],
      )
    ).rows[0];
    if (!rx) throw new UserError("That prescription line doesn't exist.");
    if (rx.product_id !== l.productId) throw new UserError(`Prescription ${rx.number} is not for ${it.name}.`);
    if (rx.status !== "active") throw new UserError(`Prescription ${rx.number} has been cancelled.`);
    if (rx.valid_until < new Date().toISOString().slice(0, 10)) throw new UserError(`Prescription ${rx.number} expired on ${rx.valid_until}.`);
    if (rx.outlet_id !== p.outletId) throw new UserError(`Prescription ${rx.number} was entered at another branch.`);
    if (it.schedule === "controlled" && p.customerId !== rx.patient_id) throw new UserError(`${it.name} is a controlled medicine: choose the patient named on prescription ${rx.number} as the customer.`);
    const total = (asked.get(rxLineId) ?? 0) + Number(l.qty);
    asked.set(rxLineId, total);
    const left = (await tx.query("SELECT ($1::numeric - $2::numeric)::text AS left", [rx.prescribed, rx.dispensed])).rows[0].left as string;
    if (total > Number(left)) throw new UserError(`Only ${Number(left)} of ${it.name} is left on prescription ${rx.number}.`);
  }
});

// After a sale is written: count what was handed over against the prescription, and log it. A refund undoes its share.
onEvent<PaidPayload>("pos.order.paid", "pharmacy_pos", async (tx, ctx, { order, lines }) => {
  const sign = order.kind === "sale" ? 1 : -1;
  for (const l of lines) {
    const rxLineId = l.extra?.rxLineId;
    if (!rxLineId) continue;
    await tx.query("UPDATE pharmacy_rx_line SET qty_dispensed = qty_dispensed + ($2::numeric * $3::int) WHERE id = $1", [rxLineId, l.qty, sign]);
    await tx.query("INSERT INTO pharmacy_dispense (tenant_id, outlet_id, rx_line_id, pos_line_id, qty, dispensed_by) VALUES ($1,$2,$3,$4,$5,$6)", [ctx.tenantId, order.outlet_id, rxLineId, l.id, sign === 1 ? l.qty : "-" + l.qty, ctx.userId]);
  }
});

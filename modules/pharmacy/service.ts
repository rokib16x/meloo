import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { getRow, insertRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, isoDate, quantity, uuid } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { assertCan, assertCanActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const ITEM = "pharmacy.item";
const RX = "pharmacy.prescription";
const DISPENSE = "pharmacy.dispense";

export type Schedule = "otc" | "rx" | "controlled";

/** Mark how a medicine may be sold. Everything not marked is over the counter. */
export async function setSchedule(ctx: Ctx, input: { productId: string; schedule: Schedule; genericName?: string; strength?: string; form?: string }): Promise<void> {
  const d = check(z.object({ productId: uuid("Choose a product."), schedule: z.enum(["otc", "rx", "controlled"]), genericName: z.string().trim().max(120).optional(), strength: z.string().trim().max(60).optional(), form: z.string().trim().max(60).optional() }), input, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ITEM, "write");
    const p = await tx.query("SELECT kind FROM product WHERE id = $1", [d.productId]);
    if (!p.rows[0]) throw new UserError("That product doesn't exist.");
    if (p.rows[0].kind !== "goods") throw new UserError("Only stocked goods can be medicines.");
    await tx.query(
      `INSERT INTO pharmacy_item (tenant_id, product_id, schedule, generic_name, strength, form) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (tenant_id, product_id) DO UPDATE SET schedule = EXCLUDED.schedule, generic_name = EXCLUDED.generic_name, strength = EXCLUDED.strength, form = EXCLUDED.form`,
      [ctx.tenantId, d.productId, d.schedule, d.genericName ?? null, d.strength ?? null, d.form ?? null],
    );
  });
}

export interface MedicineRow { product_id: string; sku: string; name: string; schedule: Schedule; generic_name: string | null; strength: string | null; form: string | null }

export async function listMedicines(ctx: Ctx): Promise<MedicineRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ITEM, "read");
    const r = await tx.query("SELECT i.product_id, p.sku, p.name, i.schedule, i.generic_name, i.strength, i.form FROM pharmacy_item i JOIN product p ON p.id = i.product_id ORDER BY CASE i.schedule WHEN 'controlled' THEN 0 WHEN 'rx' THEN 1 ELSE 2 END, p.name");
    return r.rows;
  });
}

export interface Prescription {
  id: string; outlet_id: string; number: string; patient_id: string; prescriber_name: string; prescriber_reg: string | null;
  issued_on: string; valid_until: string; status: "active" | "void"; note: string | null; created_by: string;
}
export interface RxLine { id: string; seq: number; product_id: string; product_name: string; qty_prescribed: string; qty_dispensed: string; remaining: string; directions: string | null }
export interface PrescriptionView extends Prescription { patient_name: string; state: "active" | "expired" | "fulfilled" | "void"; lines: RxLine[] }

const rxInput = z.object({
  outletId: uuid("Choose the branch."),
  patientId: uuid("Choose the patient."),
  prescriberName: z.string().trim().min(1, "Enter the prescriber's name.").max(120),
  prescriberReg: z.string().trim().max(60).optional(),
  issuedOn: isoDate,
  validDays: z.coerce.number().int().min(1).max(365).default(30),
  note: z.string().trim().max(500).optional(),
  lines: z.array(z.object({ productId: uuid("Choose the medicine."), qty: quantity, directions: z.string().trim().max(300).optional() })).min(1, "Add at least one medicine.").max(30),
});

/** Enter a prescription as written. It is valid for the given number of days from the day it was issued. */
export async function createPrescription(ctx: Ctx, raw: z.input<typeof rxInput>): Promise<PrescriptionView> {
  const d = check(rxInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const patient = await tx.query("SELECT name FROM party WHERE id = $1 AND is_active", [d.patientId]);
    if (!patient.rows[0]) throw new UserError("That patient doesn't exist.");
    const meds = await tx.query("SELECT i.product_id, i.schedule FROM pharmacy_item i WHERE i.product_id = ANY($1::uuid[])", [d.lines.map((l) => l.productId)]);
    const sched = new Map(meds.rows.map((r) => [r.product_id as string, r.schedule as Schedule]));
    for (const l of d.lines) if (!sched.has(l.productId)) throw new UserError("One of the medicines isn't set up as a medicine yet. Set its schedule first.");
    const number = await nextNumber(tx, ctx.tenantId, "pharmacy.rx", "RX");
    const valid = (await tx.query("SELECT ($1::date + $2::int)::text AS v", [d.issuedOn, d.validDays])).rows[0].v as string;
    const rx = await insertRow<Prescription>(tx, ctx, catalogue, RX, { outlet_id: d.outletId, number, patient_id: d.patientId, prescriber_name: d.prescriberName, prescriber_reg: d.prescriberReg ?? null, issued_on: d.issuedOn, valid_until: valid, note: d.note ?? null, created_by: ctx.userId });
    let seq = 1;
    for (const l of d.lines) await tx.query("INSERT INTO pharmacy_rx_line (tenant_id, rx_id, seq, product_id, qty_prescribed, directions) VALUES ($1,$2,$3,$4,$5,$6)", [ctx.tenantId, rx.id, seq++, l.productId, l.qty, l.directions ?? null]);
    return viewTx(tx, ctx, rx.id);
  });
}

async function viewTx(tx: Parameters<Parameters<typeof withTenant>[1]>[0], ctx: Ctx, id: string): Promise<PrescriptionView> {
  const rx = await getRow<Prescription>(tx, ctx, catalogue, RX, id);
  const lines = (await tx.query("SELECT l.id, l.seq, l.product_id, p.name AS product_name, l.qty_prescribed::text AS qty_prescribed, l.qty_dispensed::text AS qty_dispensed, (l.qty_prescribed - l.qty_dispensed)::text AS remaining, l.directions FROM pharmacy_rx_line l JOIN product p ON p.id = l.product_id WHERE l.rx_id = $1 ORDER BY l.seq", [id])).rows as RxLine[];
  const patient = (await tx.query("SELECT name FROM party WHERE id = $1", [rx.patient_id])).rows[0]?.name as string;
  const today = new Date().toISOString().slice(0, 10);
  const issued = typeof rx.issued_on === "string" ? rx.issued_on : new Date(rx.issued_on).toISOString().slice(0, 10);
  const until = typeof rx.valid_until === "string" ? rx.valid_until : new Date(rx.valid_until).toISOString().slice(0, 10);
  const state = rx.status === "void" ? "void" : lines.every((l) => Number(l.remaining) === 0) ? "fulfilled" : until < today ? "expired" : "active";
  return { ...rx, issued_on: issued, valid_until: until, patient_name: patient, state, lines };
}

export async function getPrescription(ctx: Ctx, id: string): Promise<PrescriptionView> {
  return withTenant(ctx.tenantId, (tx) => viewTx(tx, ctx, id));
}

export async function listPrescriptions(ctx: Ctx, f: { patientId?: string; onlyOpen?: boolean; limit?: number } = {}): Promise<PrescriptionView[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, RX, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, RX, "read");
    const params = [...scope.params];
    const extra: string[] = [];
    if (f.patientId) extra.push(`r.patient_id = $${params.push(f.patientId)}`);
    if (f.onlyOpen) extra.push(`r.status = 'active' AND r.valid_until >= current_date AND EXISTS (SELECT 1 FROM pharmacy_rx_line l WHERE l.rx_id = r.id AND l.qty_dispensed < l.qty_prescribed)`);
    const ids = await tx.query(`SELECT r.id FROM (SELECT * FROM pharmacy_prescription WHERE ${scope.sql}) r ${extra.length ? "WHERE " + extra.join(" AND ") : ""} ORDER BY r.created_at DESC LIMIT ${Math.min(f.limit ?? 50, 200)}`, params);
    const out: PrescriptionView[] = [];
    for (const r of ids.rows) out.push(await viewTx(tx, ctx, r.id as string));
    return out;
  });
}

/** Cancel a prescription (written in error, or the patient changed doctor). Medicine already given stays on the log. */
export async function voidPrescription(ctx: Ctx, id: string, reason?: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const rx = await getRow<Prescription>(tx, ctx, catalogue, RX, id);
    await assertCanActAt(tx, ctx, catalogue, RX, "void", rx.outlet_id);
    if (rx.status === "void") throw new UserError("That prescription is already cancelled.");
    await tx.query("UPDATE pharmacy_prescription SET status = 'void', note = COALESCE($2, note) WHERE id = $1", [id, reason ?? null]);
  });
}

export interface DispenseRow {
  dispensed_at: string; rx_number: string; patient_name: string; prescriber_name: string; prescriber_reg: string | null; product_name: string; schedule: Schedule;
  qty: string; batches: string | null; pharmacist: string; receipt: string;
}

/** The dispensing register: who got what, on whose prescription, from which batch, handed over by whom. Controlled medicine only, or everything. */
export async function dispensingRegister(ctx: Ctx, f: { from: string; to: string; controlledOnly?: boolean }): Promise<DispenseRow[]> {
  check(z.object({ from: isoDate, to: isoDate }), f, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, DISPENSE, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, DISPENSE, "read");
    const n = scope.params.length;
    const r = await tx.query(
      `SELECT d.dispensed_at::text AS dispensed_at, rx.number AS rx_number, pt.name AS patient_name, rx.prescriber_name, rx.prescriber_reg, p.name AS product_name, i.schedule, d.qty::text AS qty,
              (SELECT string_agg(DISTINCT lt.code || COALESCE(' (exp ' || lt.expiry_date::text || ')', ''), ', ') FROM stock_move m JOIN lot lt ON lt.id = m.lot_id WHERE m.ref_type = 'pos_order' AND m.ref_id = o.id AND m.product_id = l.product_id) AS batches,
              u.name AS pharmacist, o.number AS receipt
         FROM (SELECT * FROM pharmacy_dispense WHERE ${scope.sql}) d
         JOIN pharmacy_rx_line l ON l.id = d.rx_line_id JOIN pharmacy_prescription rx ON rx.id = l.rx_id JOIN party pt ON pt.id = rx.patient_id
         JOIN product p ON p.id = l.product_id JOIN pharmacy_item i ON i.product_id = l.product_id
         JOIN pos_line pl ON pl.id = d.pos_line_id JOIN pos_order o ON o.id = pl.order_id JOIN app_user u ON u.id = d.dispensed_by
        WHERE d.dispensed_at::date BETWEEN $${n + 1} AND $${n + 2} ${f.controlledOnly ? "AND i.schedule = 'controlled'" : ""}
        ORDER BY d.dispensed_at DESC`,
      [...scope.params, f.from, f.to],
    );
    return r.rows;
  });
}

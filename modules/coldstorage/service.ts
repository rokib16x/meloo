import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, listRows, updateRow } from "@/platform/data/crud";
import { check, decimal, isoDate, percent, uuid } from "@/platform/data/validate";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import { assertCan, assertCanActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { settingsTx } from "../accounting/service";
import { saveInvoiceTx, type Invoice } from "../billing/service";
import type { Party } from "../contacts/service";

const CONTRACT = "coldstorage.contract";
const ROOM = "coldstorage.room";
const CHARGE = "coldstorage.charge";

export interface Room {
  id: string;
  outlet_id: string;
  name: string;
  capacity_kg: string | null;
  is_active: boolean;
}
export interface Contract {
  id: string;
  outlet_id: string;
  client_id: string;
  room_id: string | null;
  location_id: string;
  mode: "room" | "weight" | "both";
  monthly_rent: string;
  discount_pct: string;
  rate_per_kg_day: string;
  tax_rate: string;
  start_date: string;
  end_date: string | null;
  status: "active" | "ended";
  tags: Record<string, string>;
  note: string | null;
}
export interface Charge {
  id: string;
  outlet_id: string;
  contract_id: string;
  charge_date: string;
  label: string;
  amount: string;
  status: "pending" | "billed";
  invoice_id: string | null;
}
export interface Run {
  id: string;
  contract_id: string;
  period_start: string;
  period_end: string;
  billable_days: number;
  kg_days: string;
  applied_monthly_rent: string;
  applied_discount_pct: string;
  applied_rate_per_kg_day: string;
  rent_amount: string;
  weight_amount: string;
  extras_amount: string;
  invoice_id: string;
}

const money = decimal({ int: 16, frac: 2, min: "positive", message: "Enter an amount greater than zero (up to 2 decimals)." });
const money0 = decimal({ int: 16, frac: 2, message: "Enter an amount (up to 2 decimals, not negative)." });
const rate = decimal({ int: 12, frac: 4, message: "Enter a rate like 2.5 (up to 4 decimals, not negative)." });

function friendly(err: unknown): never {
  const msg = String((err as Error)?.message ?? "");
  if (uniqueViolation(err)?.includes("period_start")) throw new UserError("That month has already been billed for this contract.");
  if (uniqueViolation(err) !== null) throw new UserError("That name or place is already in use.");
  if (pgCode(err) === "23514") throw new UserError("Check the figures: " + (msg.includes("check") ? "a value is out of range." : msg));
  throw err;
}

// ---------------------------------------------------------------- rooms

export const listRooms = (ctx: Ctx) =>
  withTenant(ctx.tenantId, (tx) => listRows<Room>(tx, ctx, catalogue, ROOM, { orderBy: "name", limit: 200 })).then((r) => r.rows);

export async function createRoom(ctx: Ctx, input: { outletId: string; name: string; capacityKg?: string }): Promise<Room> {
  const d = check(z.object({ outletId: uuid("Choose the outlet."), name: z.string().trim().min(1, "Enter a name.").max(100), capacityKg: decimal({ int: 14, frac: 3, min: "positive", message: "Enter the capacity in kg." }).optional().or(z.literal("").transform(() => undefined)) }), input, UserError);
  return withTenant(ctx.tenantId, (tx) => insertRow<Room>(tx, ctx, catalogue, ROOM, { outlet_id: d.outletId, name: d.name, capacity_kg: d.capacityKg ?? null })).catch(friendly);
}

// ---------------------------------------------------------------- contracts

const contractInput = z.object({
  outletId: uuid("Choose the outlet."),
  clientId: uuid("Choose the client."),
  roomId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  mode: z.enum(["room", "weight", "both"]),
  monthlyRent: money0.default("0"),
  discountPct: percent.default("0"),
  ratePerKgDay: rate.default("0"),
  taxRate: percent.default("0"),
  startDate: isoDate,
  endDate: isoDate.optional().or(z.literal("").transform(() => undefined)),
  tags: z.record(z.string().uuid(), z.string().uuid()).optional(),
  note: z.string().trim().max(500).optional(),
});
export type ContractInput = z.input<typeof contractInput>;

/**
 * Sign up a client. Their goods get their own stock location (owned by the client), so what they store is tracked
 * with batches and expiry like any stock but never counts as ours.
 */
export async function createContract(ctx: Ctx, raw: ContractInput): Promise<Contract> {
  const d = check(contractInput, raw, UserError);
  if (d.mode !== "weight" && Number(d.monthlyRent) <= 0) throw new UserError("Enter the monthly room rent.");
  if (d.mode !== "room" && Number(d.ratePerKgDay) <= 0) throw new UserError("Enter the rate per kg per day.");
  if (d.endDate && d.endDate < d.startDate) throw new UserError("The contract can't end before it starts.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, CONTRACT, "bill", d.outletId); // managers only (rates are agreed per client)
    const client = await getRow<Party>(tx, ctx, catalogue, "contacts.party", d.clientId).catch(() => {
      throw new UserError("That client doesn't exist or you can't see it.");
    });
    if (!client.is_customer) throw new UserError(`${client.name} isn't marked as a customer. Edit the contact first.`);
    let roomName = "";
    if (d.roomId) {
      const room = await getRow<Room>(tx, ctx, catalogue, ROOM, d.roomId).catch(() => {
        throw new UserError("That room doesn't exist or you can't see it.");
      });
      roomName = ` · ${room.name}`;
    }
    // A client can hold several contracts; each gets its own location, so numbers stay apart.
    const base = `${client.name}${roomName}`;
    const taken = (await tx.query("SELECT count(*)::int AS n FROM location WHERE outlet_id = $1 AND (name = $2 OR name LIKE $3)", [d.outletId, base, `${base.replace(/[\\%_]/g, "\\$&")} (%)`])).rows[0].n as number;
    const loc = await tx.query("INSERT INTO location (tenant_id, outlet_id, name, kind, owner_party_id) VALUES ($1,$2,$3,'internal',$4) RETURNING id", [ctx.tenantId, d.outletId, taken ? `${base} (${taken + 1})` : base, d.clientId]);
    return insertRow<Contract>(tx, ctx, catalogue, CONTRACT, {
      outlet_id: d.outletId,
      client_id: d.clientId,
      room_id: d.roomId ?? null,
      location_id: loc.rows[0].id,
      mode: d.mode,
      monthly_rent: d.monthlyRent,
      discount_pct: d.discountPct,
      rate_per_kg_day: d.ratePerKgDay,
      tax_rate: d.taxRate,
      start_date: d.startDate,
      end_date: d.endDate ?? null,
      tags: JSON.stringify(d.tags ?? {}),
      note: d.note || null,
      created_by: ctx.userId,
    });
  }).catch(friendly);
}

/** Change rates or end the contract. Past invoices keep the rates that were applied to them. */
export async function updateContract(ctx: Ctx, id: string, patch: { monthlyRent?: string; discountPct?: string; ratePerKgDay?: string; taxRate?: string; endDate?: string | null; ended?: boolean; note?: string }): Promise<Contract> {
  const values: Record<string, unknown> = {};
  if (patch.monthlyRent !== undefined) values.monthly_rent = check(money0, patch.monthlyRent, UserError);
  if (patch.discountPct !== undefined) values.discount_pct = check(percent, patch.discountPct, UserError);
  if (patch.ratePerKgDay !== undefined) values.rate_per_kg_day = check(rate, patch.ratePerKgDay, UserError);
  if (patch.taxRate !== undefined) values.tax_rate = check(percent, patch.taxRate, UserError);
  if (patch.endDate !== undefined) values.end_date = patch.endDate ? check(isoDate, patch.endDate, UserError) : null;
  if (patch.ended !== undefined) values.status = patch.ended ? "ended" : "active";
  if (patch.note !== undefined) values.note = patch.note;
  return withTenant(ctx.tenantId, async (tx) => {
    const c = await getRow<Contract>(tx, ctx, catalogue, CONTRACT, id);
    await assertCanActAt(tx, ctx, catalogue, CONTRACT, "bill", c.outlet_id);
    const updated = await updateRow<Contract>(tx, ctx, catalogue, CONTRACT, id, values);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'coldstorage.contract.update','contract',$3,$4)", [ctx.tenantId, ctx.userId, id, JSON.stringify(values)]);
    return updated;
  }).catch(friendly);
}

export const getContract = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => getRow<Contract>(tx, ctx, catalogue, CONTRACT, id));

export async function listContracts(ctx: Ctx): Promise<(Contract & { client_name: string; room_name: string | null; kg_now: string })[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, CONTRACT, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, CONTRACT, "read");
    const r = await tx.query(
      `SELECT c.id, c.outlet_id, c.client_id, c.room_id, c.location_id, c.mode, c.monthly_rent::text AS monthly_rent, c.discount_pct::text AS discount_pct, c.rate_per_kg_day::text AS rate_per_kg_day,
              c.tax_rate::text AS tax_rate, c.start_date::text AS start_date, c.end_date::text AS end_date, c.status, c.tags, c.note, p.name AS client_name, rm.name AS room_name,
              COALESCE((SELECT sum(b.qty * u.ratio) FROM stock_balance b JOIN product pr ON pr.id = b.product_id JOIN uom u ON u.id = pr.uom_id JOIN uom_category uc ON uc.id = u.category_id AND uc.name = 'Weight'
                         WHERE b.location_id = c.location_id), 0)::numeric(20, 3)::text AS kg_now
         FROM (SELECT * FROM storage_contract WHERE ${scope.sql}) c JOIN party p ON p.id = c.client_id LEFT JOIN storage_room rm ON rm.id = c.room_id
        ORDER BY p.name, c.start_date`,
      scope.params,
    );
    return r.rows;
  });
}

// ---------------------------------------------------------------- daily weight

export interface WeightDay {
  day: string;
  kg: string;
}

/**
 * Kilograms held for the client at the end of each day (UTC), worked out from the stock ledger.
 * Only goods measured in weight units count; the day's closing balance is what is charged for that day.
 */
async function weightSeriesTx(tx: Tx, locationId: string, from: string, to: string): Promise<WeightDay[]> {
  const r = await tx.query(
    `WITH net AS (
       SELECT (m.moved_at AT TIME ZONE 'UTC')::date AS day,
              sum(CASE WHEN m.to_location_id = $1 THEN m.qty ELSE -m.qty END * u.ratio) AS kg
         FROM stock_move m JOIN product p ON p.id = m.product_id JOIN uom u ON u.id = p.uom_id JOIN uom_category c ON c.id = u.category_id AND c.name = 'Weight'
        WHERE m.to_location_id = $1 OR m.from_location_id = $1 GROUP BY 1
     ), days AS (SELECT d::date AS day FROM generate_series($2::date, $3::date, interval '1 day') d)
     SELECT days.day::text AS day,
            (SELECT COALESCE(sum(n.kg), 0) FROM net n WHERE n.day <= days.day)::numeric(20, 3)::text AS kg
       FROM days ORDER BY days.day`,
    [locationId, from, to],
  );
  return r.rows;
}

export async function weightSeries(ctx: Ctx, contractId: string, from: string, to: string): Promise<WeightDay[]> {
  check(z.object({ from: isoDate, to: isoDate }), { from, to }, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const c = await getRow<Contract>(tx, ctx, catalogue, CONTRACT, contractId);
    return weightSeriesTx(tx, c.location_id, from, to);
  });
}

/** Save the weight for each day in a range (idempotent), as the evidence behind an invoice. Never for days still to come. */
async function snapshotTx(tx: Tx, c: Contract, from: string, to: string): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  const last = to < today ? to : today;
  if (last < from) return;
  const series = await weightSeriesTx(tx, c.location_id, from, last);
  for (const d of series) {
    await tx.query(
      `INSERT INTO storage_snapshot (tenant_id, contract_id, day, kg) VALUES (app_tenant(), $1, $2, GREATEST($3::numeric, 0))
       ON CONFLICT (contract_id, day) DO UPDATE SET kg = EXCLUDED.kg, taken_at = now()`,
      [c.id, d.day, d.kg],
    );
  }
}

/** For the daily job: save today's (or a given day's) weight for every active contract of a company. */
export async function snapshotAllContracts(tenantId: string, day = new Date().toISOString().slice(0, 10)): Promise<number> {
  return withTenant(tenantId, async (tx) => {
    const rows = (await tx.query("SELECT id, location_id, start_date::text AS start_date, end_date::text AS end_date FROM storage_contract WHERE status = 'active' AND start_date <= $1 AND (end_date IS NULL OR end_date >= $1)", [day])).rows;
    for (const r of rows) await snapshotTx(tx, { id: r.id, location_id: r.location_id } as Contract, day, day);
    return rows.length;
  });
}

export async function listSnapshots(ctx: Ctx, contractId: string, from: string, to: string): Promise<WeightDay[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getRow<Contract>(tx, ctx, catalogue, CONTRACT, contractId);
    const r = await tx.query("SELECT day::text AS day, kg::text AS kg FROM storage_snapshot WHERE contract_id = $1 AND day BETWEEN $2 AND $3 ORDER BY day", [contractId, from, to]);
    return r.rows;
  });
}

// ---------------------------------------------------------------- extra charges

export async function addCharge(ctx: Ctx, input: { contractId: string; date: string; label: string; amount: string }): Promise<Charge> {
  const d = check(z.object({ contractId: uuid(), date: isoDate, label: z.string().trim().min(1, "Describe the charge.").max(200), amount: money }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const c = await getRow<Contract>(tx, ctx, catalogue, CONTRACT, d.contractId);
    return insertRow<Charge>(tx, ctx, catalogue, CHARGE, { outlet_id: c.outlet_id, contract_id: d.contractId, charge_date: d.date, label: d.label, amount: d.amount, created_by: ctx.userId });
  }).catch(friendly);
}

export async function deleteCharge(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const ch = await getRow<Charge>(tx, ctx, catalogue, CHARGE, id);
    if (ch.status !== "pending") throw new UserError("That charge has already been billed.");
    await deleteRow(tx, ctx, catalogue, CHARGE, id);
  });
}

export const listCharges = (ctx: Ctx, contractId: string) =>
  withTenant(ctx.tenantId, (tx) => listRows<Charge>(tx, ctx, catalogue, CHARGE, { where: { contract_id: contractId }, orderBy: "charge_date", limit: 200 })).then((r) => r.rows);

// ---------------------------------------------------------------- monthly invoice

const runInput = z.object({
  contractId: uuid(),
  periodStart: isoDate,
  periodEnd: isoDate.optional().or(z.literal("").transform(() => undefined)),
  termsDays: z.coerce.number().int().min(0).max(365).default(0),
});
export type RunInput = z.input<typeof runInput>;

/**
 * Draft the month's invoice for a contract:
 *   room rent (pro-rated for part months, less the agreed discount)
 *   + rate per kg per day x the kilograms held each day (from the saved daily weights)
 *   + loading, handling and other pending charges.
 * One calendar month at a time, only once the month is over, and never twice for the same days.
 */
export async function generateStorageInvoice(ctx: Ctx, raw: RunInput): Promise<{ invoice: Invoice; run: Run }> {
  const d = check(runInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const c = await getRow<Contract>(tx, ctx, catalogue, CONTRACT, d.contractId);
    await assertCanActAt(tx, ctx, catalogue, CONTRACT, "bill", c.outlet_id);
    const cal = (await tx.query(
      `SELECT date_trunc('month', $1::date)::date::text AS ms, (date_trunc('month', $1::date) + interval '1 month - 1 day')::date::text AS me,
              extract(day FROM (date_trunc('month', $1::date) + interval '1 month - 1 day'))::int AS dim, current_date::text AS today`,
      [d.periodStart],
    )).rows[0];
    const start = d.periodStart;
    const end = d.periodEnd ?? cal.me;
    if (end < start) throw new UserError("The period can't end before it starts.");
    if (end > cal.me) throw new UserError("Bill one calendar month at a time.");
    if (end >= cal.today) throw new UserError("That period isn't over yet. Bill it after its last day.");

    const from = start > c.start_date ? start : c.start_date;
    const to = c.end_date && c.end_date < end ? c.end_date : end;
    if (to < from) throw new UserError("The contract doesn't cover any of that period.");
    const overlap = await tx.query("SELECT 1 FROM storage_invoice_run WHERE contract_id = $1 AND period_start <= $3 AND period_end >= $2 LIMIT 1", [c.id, start, end]);
    if (overlap.rowCount) throw new UserError("Some of those days have already been billed for this contract.");

    await snapshotTx(tx, c, from, to);
    const calc = (await tx.query(
      `SELECT ($2::date - $1::date + 1)::int AS days,
              COALESCE((SELECT sum(kg) FROM storage_snapshot WHERE contract_id = $3 AND day BETWEEN $1 AND $2), 0)::numeric(24, 3)::text AS kg_days`,
      [from, to, c.id],
    )).rows[0] as { days: number; kg_days: string };
    const rentPrice = (await tx.query("SELECT (CASE WHEN $3::int = $2::int THEN $1::numeric ELSE round($1::numeric * $3::int / $2::int, 4) END)::text AS p", [c.monthly_rent, cal.dim, calc.days])).rows[0].p as string;

    const settings = await settingsTx(tx);
    const income = settings.storage_income;
    if (!income) throw new UserError("The cold storage income account isn't set. Check Accounting settings.");
    const label = (await tx.query("SELECT to_char($1::date, 'DD Mon') || ' to ' || to_char($2::date, 'DD Mon YYYY') AS l", [from, to])).rows[0].l as string;
    const lines: { description: string; qty: string; unitPrice: string; discountPct: string; taxRate: string; accountId: string }[] = [];
    let rentAmount = "0.00";
    let weightAmount = "0.00";
    if (c.mode !== "weight") {
      lines.push({ description: `Cold room rent, ${label} (${calc.days} day${calc.days === 1 ? "" : "s"})`, qty: "1", unitPrice: rentPrice, discountPct: c.discount_pct, taxRate: c.tax_rate, accountId: income });
      rentAmount = (await tx.query("SELECT round(round($1::numeric, 2) * (1 - $2::numeric / 100), 2)::text AS a", [rentPrice, c.discount_pct])).rows[0].a;
    }
    if (c.mode !== "room" && Number(calc.kg_days) > 0) {
      lines.push({ description: `Cold storage by weight, ${label}: ${calc.kg_days} kg-days at ${c.rate_per_kg_day} per kg per day`, qty: calc.kg_days, unitPrice: c.rate_per_kg_day, discountPct: "0", taxRate: c.tax_rate, accountId: income });
      weightAmount = (await tx.query("SELECT round($1::numeric * $2::numeric, 2)::text AS a", [calc.kg_days, c.rate_per_kg_day])).rows[0].a;
    }
    const extras = (await tx.query("SELECT id, label, charge_date::text AS charge_date, amount::text AS amount FROM storage_charge WHERE contract_id = $1 AND status = 'pending' AND charge_date <= $2 ORDER BY charge_date, id", [c.id, end])).rows;
    for (const e of extras) lines.push({ description: `${e.label} (${e.charge_date})`, qty: "1", unitPrice: e.amount, discountPct: "0", taxRate: c.tax_rate, accountId: income });
    const extrasAmount = (await tx.query("SELECT COALESCE(sum(a::numeric), 0)::numeric(20, 2)::text AS t FROM unnest($1::text[]) a", [extras.map((e) => e.amount)])).rows[0].t as string;
    if (!lines.length) throw new UserError("There is nothing to bill for that period: no weight was stored and no rent or charges apply.");

    const invoice = await saveInvoiceTx(tx, ctx, {
      kind: "out_invoice",
      outletId: c.outlet_id,
      partyId: c.client_id,
      invoiceDate: end,
      termsDays: d.termsDays,
      ref: `Cold storage ${start.slice(0, 7)}`,
      sourceType: "storage_contract",
      sourceId: c.id,
      tags: c.tags,
      lines,
    });
    const run = (await tx.query(
      `INSERT INTO storage_invoice_run (tenant_id, contract_id, period_start, period_end, billable_days, kg_days, applied_monthly_rent, applied_discount_pct, applied_rate_per_kg_day,
              rent_amount, weight_amount, extras_amount, invoice_id, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id, contract_id, period_start::text, period_end::text, billable_days, kg_days::text, applied_monthly_rent::text,
              applied_discount_pct::text, applied_rate_per_kg_day::text, rent_amount::text, weight_amount::text, extras_amount::text, invoice_id`,
      [ctx.tenantId, c.id, start, end, calc.days, calc.kg_days, c.monthly_rent, c.discount_pct, c.rate_per_kg_day, rentAmount, weightAmount, extrasAmount, invoice.id, ctx.userId],
    )).rows[0] as Run;
    if (extras.length) await tx.query("UPDATE storage_charge SET status = 'billed', invoice_id = $2 WHERE id = ANY($1::uuid[])", [extras.map((e) => e.id), invoice.id]);
    return { invoice, run };
  }).catch(friendly);
}

export async function listRuns(ctx: Ctx, contractId: string): Promise<(Run & { invoice_number: string | null; invoice_status: string })[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getRow<Contract>(tx, ctx, catalogue, CONTRACT, contractId);
    const r = await tx.query(
      `SELECT r.id, r.contract_id, r.period_start::text AS period_start, r.period_end::text AS period_end, r.billable_days, r.kg_days::text AS kg_days, r.applied_monthly_rent::text AS applied_monthly_rent,
              r.applied_discount_pct::text AS applied_discount_pct, r.applied_rate_per_kg_day::text AS applied_rate_per_kg_day, r.rent_amount::text AS rent_amount,
              r.weight_amount::text AS weight_amount, r.extras_amount::text AS extras_amount, r.invoice_id, i.number AS invoice_number, i.status AS invoice_status
         FROM storage_invoice_run r JOIN invoice i ON i.id = r.invoice_id WHERE r.contract_id = $1 ORDER BY r.period_start DESC`,
      [contractId],
    );
    return r.rows;
  });
}

export interface IncomeRow {
  client_id: string;
  client_name: string;
  month: string;
  rent: string;
  weight: string;
  extras: string;
  total: string;
}

/** Cold storage billed per client per month (posted invoices only; cancelled ones are left out). */
export async function storageIncome(ctx: Ctx, f: { from: string; to: string }): Promise<IncomeRow[]> {
  check(z.object({ from: isoDate, to: isoDate }), f, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, CONTRACT, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, CONTRACT, "read");
    const r = await tx.query(
      `SELECT c.client_id, p.name AS client_name, to_char(r.period_start, 'YYYY-MM') AS month,
              sum(r.rent_amount)::numeric(20, 2)::text AS rent, sum(r.weight_amount)::numeric(20, 2)::text AS weight, sum(r.extras_amount)::numeric(20, 2)::text AS extras,
              sum(r.rent_amount + r.weight_amount + r.extras_amount)::numeric(20, 2)::text AS total
         FROM (SELECT * FROM storage_contract WHERE ${scope.sql}) c JOIN storage_invoice_run r ON r.contract_id = c.id
         JOIN invoice i ON i.id = r.invoice_id AND i.status = 'posted' JOIN party p ON p.id = c.client_id
        WHERE r.period_start >= $${scope.params.length + 1} AND r.period_start <= $${scope.params.length + 2}
        GROUP BY c.client_id, p.name, to_char(r.period_start, 'YYYY-MM') ORDER BY month, p.name`,
      [...scope.params, f.from, f.to],
    );
    return r.rows;
  });
}

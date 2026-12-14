import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, listRows, updateRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, decimal, isoDate, percent, uuid } from "@/platform/data/validate";
import { emit } from "@/platform/events";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import { assertCan, assertCanActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { mapLedgerError, postSystemEntryTx, settingsTx } from "../accounting/service";
import { saveInvoiceTx, type Invoice } from "../billing/service";
import type { Party } from "../contacts/service";

const VEHICLE = "fleet.vehicle";
const TRIP = "fleet.trip";
const ADVANCE = "fleet.advance";

export interface Vehicle {
  id: string;
  outlet_id: string;
  reg_no: string;
  name: string | null;
  capacity_kg: string | null;
  purchase_cost: string;
  purchased_on: string | null;
  status: "active" | "sold";
  tag_value_id: string;
}
export interface Trip {
  id: string;
  outlet_id: string;
  number: string | null;
  status: "draft" | "done";
  vehicle_id: string;
  client_id: string | null;
  route: string;
  trip_date: string;
  price: string;
  tax_rate: string;
  note: string | null;
  invoice_id: string | null;
  cost_move_id: string | null;
  crew_move_id: string | null;
}
export interface TripView extends Trip {
  reg_no: string;
  client_name: string | null;
  costs: { id: string; seq: number; kind: "fuel" | "toll" | "other"; amount: string; paid_by: "company" | "client"; note: string | null }[];
  crew: { id: string; seq: number; party_id: string; person: string; role: "driver" | "helper"; amount: string; advance_deducted: string }[];
}

const money = decimal({ int: 16, frac: 2, min: "positive", message: "Enter an amount greater than zero (up to 2 decimals)." });
const money0 = decimal({ int: 16, frac: 2, message: "Enter an amount (up to 2 decimals, not negative)." });

function friendly(err: unknown): never {
  const msg = String((err as Error)?.message ?? "");
  if (pgCode(err) === "23514" && (msg.includes("completed trip") || msg.includes("not a draft"))) throw new UserError("A completed trip can't be changed.");
  if (pgCode(err) === "23514" && msg.includes("only drafts")) throw new UserError("A completed trip can't be deleted.");
  if (uniqueViolation(err)?.includes("reg_no")) throw new UserError("A vehicle with this registration already exists.");
  return mapLedgerError(err);
}

// ---------------------------------------------------------------- vehicles

async function vehicleDimension(tx: Tx): Promise<string> {
  const r = await tx.query("INSERT INTO analytic_dimension (tenant_id, key, name) VALUES (app_tenant(), 'vehicle', 'Vehicle') ON CONFLICT (tenant_id, key) DO UPDATE SET key = EXCLUDED.key RETURNING id");
  return r.rows[0].id as string;
}

const vehicleInput = z.object({
  outletId: uuid("Choose the outlet."),
  regNo: z.string().trim().min(1, "Enter the registration number.").max(30),
  name: z.string().trim().max(100).optional(),
  capacityKg: decimal({ int: 14, frac: 3, min: "positive", message: "Enter the capacity in kg." }).optional().or(z.literal("").transform(() => undefined)),
  purchaseCost: money0.default("0"),
  purchasedOn: isoDate.optional().or(z.literal("").transform(() => undefined)),
});
export type VehicleInput = z.input<typeof vehicleInput>;

/** Register a van. It gets its own value in the "vehicle" tag category, which every cost and income of the van carries. */
export async function createVehicle(ctx: Ctx, raw: VehicleInput): Promise<Vehicle> {
  const d = check(vehicleInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const dim = await vehicleDimension(tx);
    const value = await tx.query("INSERT INTO analytic_value (tenant_id, dimension_id, code, name) VALUES (app_tenant(), $1, $2, $3) RETURNING id", [dim, d.regNo, d.name ? `${d.regNo} · ${d.name}` : d.regNo]);
    const v = await insertRow<Vehicle>(tx, ctx, catalogue, VEHICLE, {
      outlet_id: d.outletId,
      reg_no: d.regNo,
      name: d.name || null,
      capacity_kg: d.capacityKg ?? null,
      purchase_cost: d.purchaseCost,
      purchased_on: d.purchasedOn ?? null,
      tag_value_id: value.rows[0].id,
      created_by: ctx.userId,
    });
    await emit(tx, ctx, "vehicle.created", { vehicleId: v.id, regNo: v.reg_no, name: v.name, purchaseCost: v.purchase_cost, purchasedOn: v.purchased_on, tagValueId: v.tag_value_id, outletId: v.outlet_id, dimensionId: dim });
    return v;
  }).catch((e) => {
    if (uniqueViolation(e) !== null) throw new UserError("A vehicle with this registration already exists.");
    return friendly(e);
  });
}

export async function updateVehicle(ctx: Ctx, id: string, patch: { name?: string; capacityKg?: string; sold?: boolean }): Promise<Vehicle> {
  const values: Record<string, unknown> = {};
  if (patch.name !== undefined) values.name = patch.name.trim() || null;
  if (patch.capacityKg !== undefined) values.capacity_kg = patch.capacityKg ? check(decimal({ int: 14, frac: 3, min: "positive", message: "Enter the capacity in kg." }), patch.capacityKg, UserError) : null;
  if (patch.sold !== undefined) values.status = patch.sold ? "sold" : "active";
  return withTenant(ctx.tenantId, (tx) => updateRow<Vehicle>(tx, ctx, catalogue, VEHICLE, id, values));
}

export const listVehicles = (ctx: Ctx) =>
  withTenant(ctx.tenantId, (tx) => listRows<Vehicle>(tx, ctx, catalogue, VEHICLE, { orderBy: "reg_no", limit: 200 })).then((r) => r.rows);

// ---------------------------------------------------------------- trips

const tripInput = z.object({
  id: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  outletId: uuid("Choose the outlet."),
  vehicleId: uuid("Choose the van."),
  clientId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  route: z.string().trim().min(1, "Enter the route.").max(200),
  tripDate: isoDate,
  price: money0.default("0"),
  taxRate: percent.default("0"),
  note: z.string().trim().max(500).optional(),
  costs: z.array(z.object({ kind: z.enum(["fuel", "toll", "other"]), amount: money, paidBy: z.enum(["company", "client"]).default("company"), note: z.string().trim().max(200).optional() })).max(50).default([]),
  crew: z.array(z.object({ partyId: uuid("Choose the crew member."), role: z.enum(["driver", "helper"]), amount: money, advanceDeducted: money0.default("0") })).max(10).default([]),
});
export type TripInput = z.input<typeof tripInput>;

/** Plan a trip: van, client, route, costs and what the crew will be paid. Nothing is booked until it is completed. */
export async function saveTrip(ctx: Ctx, raw: TripInput): Promise<Trip> {
  const d = check(tripInput, raw, UserError);
  for (const c of d.crew) {
    if (Number(c.advanceDeducted) > Number(c.amount)) throw new UserError("An advance deduction can't be more than the trip pay.");
  }
  return withTenant(ctx.tenantId, async (tx) => {
    const van = await getRow<Vehicle>(tx, ctx, catalogue, VEHICLE, d.vehicleId).catch(() => {
      throw new UserError("That van doesn't exist or you can't see it.");
    });
    if (van.status !== "active") throw new UserError(`${van.reg_no} has been sold.`);
    if (d.clientId) {
      const client = await getRow<Party>(tx, ctx, catalogue, "contacts.party", d.clientId).catch(() => {
        throw new UserError("That client doesn't exist or you can't see it.");
      });
      if (!client.is_customer) throw new UserError(`${client.name} isn't marked as a customer. Edit the contact first.`);
    }
    for (const c of d.crew) {
      const p = await getRow<Party>(tx, ctx, catalogue, "contacts.party", c.partyId).catch(() => {
        throw new UserError("One of the crew members doesn't exist or you can't see them.");
      });
      if (!p.is_active) throw new UserError(`${p.name} is inactive.`);
    }
    const header = { outlet_id: d.outletId, vehicle_id: d.vehicleId, client_id: d.clientId ?? null, route: d.route, trip_date: d.tripDate, price: d.price, tax_rate: d.taxRate, note: d.note || null };
    let trip: Trip;
    if (d.id) {
      const cur = await getRow<Trip>(tx, ctx, catalogue, TRIP, d.id);
      if (cur.status !== "draft") throw new UserError("A completed trip can't be changed.");
      trip = await updateRow<Trip>(tx, ctx, catalogue, TRIP, d.id, header);
      await tx.query("DELETE FROM trip_cost WHERE trip_id = $1", [d.id]);
      await tx.query("DELETE FROM trip_crew WHERE trip_id = $1", [d.id]);
    } else {
      trip = await insertRow<Trip>(tx, ctx, catalogue, TRIP, { ...header, created_by: ctx.userId });
    }
    let seq = 0;
    for (const c of d.costs) await tx.query("INSERT INTO trip_cost (tenant_id, trip_id, seq, kind, amount, paid_by, note) VALUES ($1,$2,$3,$4,$5,$6,$7)", [ctx.tenantId, trip.id, ++seq, c.kind, c.amount, c.paidBy, c.note || null]);
    seq = 0;
    for (const c of d.crew) await tx.query("INSERT INTO trip_crew (tenant_id, trip_id, seq, party_id, role, amount, advance_deducted) VALUES ($1,$2,$3,$4,$5,$6,$7)", [ctx.tenantId, trip.id, ++seq, c.partyId, c.role, c.amount, c.advanceDeducted]);
    return getRow<Trip>(tx, ctx, catalogue, TRIP, trip.id);
  }).catch(friendly);
}

export async function deleteDraftTrip(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const t = await getRow<Trip>(tx, ctx, catalogue, TRIP, id);
    if (t.status !== "draft") throw new UserError("A completed trip can't be deleted.");
    await deleteRow(tx, ctx, catalogue, TRIP, id);
  }).catch(friendly);
}

export const getTrip = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => getTripTx(tx, ctx, id));

async function getTripTx(tx: Tx, ctx: Ctx, id: string): Promise<TripView> {
  const t = await getRow<Trip>(tx, ctx, catalogue, TRIP, id);
  const head = (await tx.query("SELECT v.reg_no, p.name AS client_name FROM vehicle v LEFT JOIN party p ON p.id = $2 WHERE v.id = $1", [t.vehicle_id, t.client_id])).rows[0];
  const costs = await tx.query("SELECT id, seq, kind, amount::text AS amount, paid_by, note FROM trip_cost WHERE trip_id = $1 ORDER BY seq", [id]);
  const crew = await tx.query("SELECT c.id, c.seq, c.party_id, p.name AS person, c.role, c.amount::text AS amount, c.advance_deducted::text AS advance_deducted FROM trip_crew c JOIN party p ON p.id = c.party_id WHERE c.trip_id = $1 ORDER BY c.seq", [id]);
  return { ...t, reg_no: head.reg_no, client_name: head.client_name, costs: costs.rows, crew: crew.rows };
}

export async function listTrips(ctx: Ctx, f: { vehicleId?: string; status?: "draft" | "done"; page?: number; pageSize?: number } = {}): Promise<{ rows: (Trip & { reg_no: string; client_name: string | null; cost_total: string; crew_total: string })[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TRIP, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, TRIP, "read");
    const params: unknown[] = [...scope.params];
    const extra: string[] = [];
    if (f.vehicleId) extra.push(`t.vehicle_id = $${params.push(f.vehicleId)}`);
    if (f.status) extra.push(`t.status = $${params.push(f.status)}`);
    const size = Math.min(f.pageSize ?? 25, 200);
    const base = `FROM (SELECT * FROM trip WHERE ${scope.sql}) t JOIN vehicle v ON v.id = t.vehicle_id LEFT JOIN party p ON p.id = t.client_id ${extra.length ? "WHERE " + extra.join(" AND ") : ""}`;
    const rows = await tx.query(
      `SELECT t.id, t.outlet_id, t.number, t.status, t.vehicle_id, t.client_id, t.route, t.trip_date::text AS trip_date, t.price::text AS price, t.tax_rate::text AS tax_rate, t.note, t.invoice_id,
              t.cost_move_id, t.crew_move_id, v.reg_no, p.name AS client_name,
              COALESCE((SELECT sum(amount) FROM trip_cost WHERE trip_id = t.id AND paid_by = 'company'), 0)::numeric(20, 2)::text AS cost_total,
              COALESCE((SELECT sum(amount) FROM trip_crew WHERE trip_id = t.id), 0)::numeric(20, 2)::text AS crew_total
         ${base} ORDER BY t.trip_date DESC, t.created_at DESC LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      params,
    );
    const total = await tx.query(`SELECT count(*)::int AS n ${base}`, params);
    return { rows: rows.rows, total: total.rows[0].n };
  });
}

/** What the company has advanced to a person and not yet deducted from trip pay. */
async function advanceOutstanding(tx: Tx, partyId: string): Promise<string> {
  const r = await tx.query(
    `SELECT (COALESCE((SELECT sum(amount) FROM crew_advance WHERE party_id = $1), 0)
           - COALESCE((SELECT sum(c.advance_deducted) FROM trip_crew c JOIN trip t ON t.id = c.trip_id WHERE c.party_id = $1 AND t.status = 'done'), 0))::numeric(20, 2)::text AS o`,
    [partyId],
  );
  return r.rows[0].o as string;
}

async function tripTags(tx: Tx, vehicleTagValueId: string): Promise<Record<string, string>> {
  const dim = await tx.query("SELECT dimension_id FROM analytic_value WHERE id = $1", [vehicleTagValueId]);
  const tags: Record<string, string> = { [dim.rows[0].dimension_id]: vehicleTagValueId };
  const bl = await tx.query("SELECT v.dimension_id, v.id FROM analytic_value v JOIN analytic_dimension d ON d.id = v.dimension_id WHERE d.key = 'business_line' AND v.code = 'TRN' AND v.is_active");
  if (bl.rowCount) tags[bl.rows[0].dimension_id] = bl.rows[0].id;
  return tags;
}

/**
 * Finish a trip: book the costs the company paid (fuel, toll...), accrue the crew's pay per person (net of any advance
 * deducted), and draft the client's invoice. Everything carries the van's tag (and the Transport business line), so profit
 * per van is a ledger query. A completed trip can't be changed.
 */
export async function completeTrip(ctx: Ctx, id: string, opts: { paidJournalId?: string } = {}): Promise<TripView> {
  return withTenant(ctx.tenantId, async (tx) => {
    const t = await getTripTx(tx, ctx, id);
    await assertCanActAt(tx, ctx, catalogue, TRIP, "complete", t.outlet_id);
    if (t.status !== "draft") throw new UserError("This trip is already completed.");
    const van = await getRow<Vehicle>(tx, ctx, catalogue, VEHICLE, t.vehicle_id);
    const settings = await settingsTx(tx);
    const tags = await tripTags(tx, van.tag_value_id);
    const number = await nextNumber(tx, ctx.tenantId, "fleet.trip", "TRP");

    const mine = t.costs.filter((c) => c.paid_by === "company");
    let costMove: string | null = null;
    if (mine.length) {
      const journal = opts.paidJournalId
        ? (await tx.query("SELECT code, kind, default_account_id FROM journal WHERE id = $1 AND is_active", [opts.paidJournalId])).rows[0]
        : (await tx.query("SELECT code, kind, default_account_id FROM journal WHERE kind = 'cash' AND is_active ORDER BY code LIMIT 1")).rows[0];
      if (!journal || (journal.kind !== "bank" && journal.kind !== "cash")) throw new UserError("Choose the bank or cash journal the costs were paid from.");
      const money = journal.default_account_id ?? (journal.kind === "bank" ? settings.bank : settings.cash);
      const account = (k: string) => ({ fuel: settings.fuel_expense, toll: settings.toll_expense, other: settings.purchase_expense })[k];
      if (!money || mine.some((c) => !account(c.kind))) throw new UserError("The fuel, toll, expense or cash accounts aren't set. Check Accounting settings.");
      const total = (await tx.query("SELECT COALESCE(sum(a::numeric), 0)::numeric(20, 2)::text AS t FROM unnest($1::text[]) a", [mine.map((c) => c.amount)])).rows[0].t as string;
      costMove = (
        await postSystemEntryTx(tx, ctx, {
          journalCode: journal.code,
          outletId: t.outlet_id,
          date: t.trip_date,
          ref: number,
          narration: `Trip costs ${van.reg_no}: ${t.route}`,
          sourceType: "trip",
          sourceId: t.id,
          lines: [...mine.map((c) => ({ accountId: account(c.kind)!, debit: c.amount, description: `${c.kind}${c.note ? ` · ${c.note}` : ""}`, tags })), { accountId: money, credit: total, description: number }],
        })
      ).id;
    }

    let crewMove: string | null = null;
    if (t.crew.length) {
      if (!settings.crew_expense || !settings.crew_payable || !settings.crew_advance) throw new UserError("The crew pay accounts aren't set. Check Accounting settings.");
      for (const c of t.crew) {
        if (Number(c.advance_deducted) > 0 && Number(c.advance_deducted) > Number(await advanceOutstanding(tx, c.party_id))) {
          throw new UserError(`${c.person} hasn't been given that much in advance.`);
        }
      }
      const lines: { accountId: string; partyId?: string; debit?: string; credit?: string; description?: string; tags?: Record<string, string> }[] = [];
      for (const c of t.crew) {
        const net = (await tx.query("SELECT ($1::numeric - $2::numeric)::text AS n", [c.amount, c.advance_deducted])).rows[0].n as string;
        lines.push({ accountId: settings.crew_expense, debit: c.amount, description: `${c.person} (${c.role})`, tags });
        lines.push({ accountId: settings.crew_payable, partyId: c.party_id, credit: net, description: `${c.person} ${number}`, tags });
        if (Number(c.advance_deducted) > 0) lines.push({ accountId: settings.crew_advance, partyId: c.party_id, credit: c.advance_deducted, description: `Advance deducted ${number}`, tags });
      }
      crewMove = (await postSystemEntryTx(tx, ctx, { journalCode: "GEN", outletId: t.outlet_id, date: t.trip_date, ref: number, narration: `Crew pay ${van.reg_no}: ${t.route}`, sourceType: "trip", sourceId: t.id, lines })).id;
    }

    let invoiceId: string | null = null;
    if (t.client_id && Number(t.price) > 0) {
      const inv = await saveInvoiceTx(tx, ctx, {
        kind: "out_invoice",
        outletId: t.outlet_id,
        partyId: t.client_id,
        invoiceDate: t.trip_date,
        ref: number,
        sourceType: "trip",
        sourceId: t.id,
        tags,
        lines: [{ description: `Transport ${t.route}, ${t.trip_date}, van ${van.reg_no}`, qty: "1", unitPrice: t.price, taxRate: t.tax_rate, accountId: settings.transport_income }],
      });
      invoiceId = inv.id;
    }
    await tx.query("UPDATE trip SET status = 'done', number = $2, invoice_id = $3, cost_move_id = $4, crew_move_id = $5, done_at = now() WHERE id = $1", [id, number, invoiceId, costMove, crewMove]);
    return getTripTx(tx, ctx, id);
  }).catch(friendly);
}

// ---------------------------------------------------------------- crew advances and payments

async function cashAccount(tx: Tx, journalId: string): Promise<{ code: string; account: string }> {
  const j = (await tx.query("SELECT code, kind, default_account_id FROM journal WHERE id = $1 AND is_active", [journalId])).rows[0];
  if (!j || (j.kind !== "bank" && j.kind !== "cash")) throw new UserError("Choose a bank or cash journal.");
  const s = await settingsTx(tx);
  const account = j.default_account_id ?? (j.kind === "bank" ? s.bank : s.cash);
  if (!account) throw new UserError("The bank or cash account isn't set. Check Accounting settings.");
  return { code: j.code, account };
}

const payInput = z.object({ partyId: uuid("Choose the person."), amount: money, date: isoDate, journalId: uuid("Choose the bank or cash journal."), outletId: uuid("Choose the outlet."), note: z.string().trim().max(200).optional() });

/** Cash handed to a driver or helper ahead of trips. It is deducted from what they earn. */
export async function giveAdvance(ctx: Ctx, raw: z.input<typeof payInput>): Promise<{ id: string }> {
  const d = check(payInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ADVANCE, "pay_crew", d.outletId);
    await getRow<Party>(tx, ctx, catalogue, "contacts.party", d.partyId).catch(() => {
      throw new UserError("That person doesn't exist or you can't see them.");
    });
    const { code, account } = await cashAccount(tx, d.journalId);
    const s = await settingsTx(tx);
    if (!s.crew_advance) throw new UserError("The crew advance account isn't set. Check Accounting settings.");
    const entry = await postSystemEntryTx(tx, ctx, {
      journalCode: code,
      outletId: d.outletId,
      date: d.date,
      ref: "Crew advance",
      narration: d.note,
      sourceType: "crew_advance",
      lines: [{ accountId: s.crew_advance, partyId: d.partyId, debit: d.amount, description: "Advance" }, { accountId: account, credit: d.amount, description: "Crew advance" }],
    });
    const r = await insertRow<{ id: string }>(tx, ctx, catalogue, ADVANCE, { outlet_id: d.outletId, party_id: d.partyId, advance_date: d.date, amount: d.amount, note: d.note || null, move_id: entry.id, created_by: ctx.userId });
    return { id: r.id };
  }).catch(friendly);
}

/** Pay out what a person has earned (from completed trips). Can't pay more than is owed. */
export async function payCrew(ctx: Ctx, raw: z.input<typeof payInput>): Promise<void> {
  const d = check(payInput, raw, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ADVANCE, "pay_crew", d.outletId);
    const owed = await crewPayableTx(tx, d.partyId);
    if (Number((await tx.query("SELECT ($1::numeric > $2::numeric)::int AS over", [d.amount, owed])).rows[0].over)) throw new UserError(`That is more than is owed to this person (${owed}).`);
    const { code, account } = await cashAccount(tx, d.journalId);
    const s = await settingsTx(tx);
    await postSystemEntryTx(tx, ctx, {
      journalCode: code,
      outletId: d.outletId,
      date: d.date,
      ref: "Crew payment",
      narration: d.note,
      sourceType: "crew_payment",
      lines: [{ accountId: s.crew_payable!, partyId: d.partyId, debit: d.amount, description: "Crew pay" }, { accountId: account, credit: d.amount, description: "Crew pay" }],
    });
  }).catch(friendly);
}

async function crewPayableTx(tx: Tx, partyId: string): Promise<string> {
  const r = await tx.query(
    `SELECT COALESCE(sum(l.credit - l.debit), 0)::numeric(20, 2)::text AS owed
       FROM move_line l JOIN move m ON m.id = l.move_id AND m.status = 'posted' JOIN account_setting s ON s.account_id = l.account_id AND s.key = 'crew_payable'
      WHERE l.party_id = $1`,
    [partyId],
  );
  return r.rows[0].owed as string;
}

/** Per person: what they are owed for finished trips, and what they have been advanced and not yet repaid. */
export async function crewBalances(ctx: Ctx): Promise<{ party_id: string; person: string; owed: string; advance: string }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ADVANCE, "read");
    const r = await tx.query(
      `SELECT p.id AS party_id, p.name AS person,
              COALESCE((SELECT sum(l.credit - l.debit) FROM move_line l JOIN move m ON m.id = l.move_id AND m.status = 'posted' JOIN account_setting s ON s.account_id = l.account_id AND s.key = 'crew_payable' WHERE l.party_id = p.id), 0)::numeric(20, 2)::text AS owed,
              (COALESCE((SELECT sum(amount) FROM crew_advance WHERE party_id = p.id), 0) - COALESCE((SELECT sum(c.advance_deducted) FROM trip_crew c JOIN trip t ON t.id = c.trip_id WHERE c.party_id = p.id AND t.status = 'done'), 0))::numeric(20, 2)::text AS advance
         FROM party p WHERE EXISTS (SELECT 1 FROM trip_crew WHERE party_id = p.id) OR EXISTS (SELECT 1 FROM crew_advance WHERE party_id = p.id) ORDER BY p.name`,
    );
    return r.rows;
  });
}

// ---------------------------------------------------------------- profit per van

export interface VanProfit {
  vehicle_id: string;
  reg_no: string;
  name: string | null;
  trips: number;
  income: string;
  expense: string;
  profit: string;
}

/** Income and costs per van for a period, straight from the ledger's vehicle tag (costs, crew pay, depreciation, invoices). */
export async function vanProfit(ctx: Ctx, f: { from: string; to: string }): Promise<VanProfit[]> {
  check(z.object({ from: isoDate, to: isoDate }), f, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, VEHICLE, "read");
    await assertCan(tx, ctx, catalogue, "accounting.line", "read");
    const lines = await scopedWhere(tx, ctx, catalogue, "accounting.line", "read");
    const r = await tx.query(
      `WITH pl AS (
         SELECT l.id, l.account_id, l.debit, l.credit FROM (SELECT * FROM move_line WHERE ${lines.sql}) l JOIN move m ON m.id = l.move_id AND m.status = 'posted'
          WHERE m.move_date BETWEEN $${lines.params.length + 1} AND $${lines.params.length + 2}
       )
       SELECT v.id AS vehicle_id, v.reg_no, v.name,
              (SELECT count(*)::int FROM trip t WHERE t.vehicle_id = v.id AND t.status = 'done' AND t.trip_date BETWEEN $${lines.params.length + 1} AND $${lines.params.length + 2}) AS trips,
              COALESCE(sum((pl.credit - pl.debit) * t.share / 100) FILTER (WHERE a.type = 'income'), 0)::numeric(20, 2)::text AS income,
              COALESCE(sum((pl.debit - pl.credit) * t.share / 100) FILTER (WHERE a.type = 'expense'), 0)::numeric(20, 2)::text AS expense,
              (COALESCE(sum((pl.credit - pl.debit) * t.share / 100) FILTER (WHERE a.type = 'income'), 0) - COALESCE(sum((pl.debit - pl.credit) * t.share / 100) FILTER (WHERE a.type = 'expense'), 0))::numeric(20, 2)::text AS profit
         FROM vehicle v
         LEFT JOIN move_line_tag t ON t.value_id = v.tag_value_id
         LEFT JOIN pl ON pl.id = t.line_id
         LEFT JOIN account a ON a.id = pl.account_id AND a.type IN ('income', 'expense')
        GROUP BY v.id ORDER BY v.reg_no`,
      [...lines.params, f.from, f.to],
    );
    return r.rows;
  });
}

export type { Invoice };

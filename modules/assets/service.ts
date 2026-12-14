import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { getRow, insertRow } from "@/platform/data/crud";
import { check, decimal, isoDate, uuid } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { assertCan, assertCanActAt, canActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { mapLedgerError, postSystemEntryTx, settingsTx } from "../accounting/service";

const ASSET = "assets.asset";

export interface Asset {
  id: string;
  outlet_id: string;
  name: string;
  category: "vehicle" | "building" | "equipment" | "other";
  cost: string;
  salvage: string;
  acquired_on: string;
  life_months: number;
  asset_account_id: string;
  accumulated_account_id: string;
  expense_account_id: string;
  tags: Record<string, string>;
  status: "active" | "disposed";
  disposed_on: string | null;
  purchase_booked: boolean;
  source_type: string | null;
  note: string | null;
}
export interface AssetRow extends Asset {
  accumulated: string;
  book_value: string;
  monthly: string;
}

const money = decimal({ int: 16, frac: 2, min: "positive", message: "Enter an amount greater than zero (up to 2 decimals)." });
const money0 = decimal({ int: 16, frac: 2, message: "Enter an amount (up to 2 decimals, not negative)." });

const assetInput = z.object({
  outletId: uuid("Choose the outlet."),
  name: z.string().trim().min(1, "Enter a name.").max(150),
  category: z.enum(["vehicle", "building", "equipment", "other"]).default("other"),
  cost: money,
  salvage: money0.default("0"),
  acquiredOn: isoDate,
  lifeMonths: z.coerce.number().int().min(1, "Enter the useful life in months.").max(1200),
  tags: z.record(z.string().uuid(), z.string().uuid()).optional(),
  note: z.string().trim().max(500).optional(),
  /** Book the purchase now (asset debited, this bank or cash journal credited). Leave out if a supplier bill covers it. */
  purchaseJournalId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
});
export type AssetInput = z.input<typeof assetInput>;

function friendly(err: unknown): never {
  return mapLedgerError(err);
}

/** Add an asset to the register. Depreciation runs monthly from the month it was acquired, straight line, down to its salvage value. */
export async function registerAsset(ctx: Ctx, raw: AssetInput): Promise<Asset> {
  const d = check(assetInput, raw, UserError);
  if (Number(d.salvage) >= Number(d.cost)) throw new UserError("The salvage value must be less than the cost.");
  return withTenant(ctx.tenantId, async (tx) => {
    const s = await settingsTx(tx);
    const assetAccount = d.category === "vehicle" ? s.asset_vehicles : s.asset_equipment;
    if (!assetAccount || !s.accumulated_depreciation || !s.depreciation_expense) throw new UserError("The asset or depreciation accounts aren't set. Check Accounting settings.");
    if (d.purchaseJournalId) await assertCanActAt(tx, ctx, catalogue, ASSET, "book_purchase", d.outletId);
    const a = await insertRow<Asset>(tx, ctx, catalogue, ASSET, {
      outlet_id: d.outletId,
      name: d.name,
      category: d.category,
      cost: d.cost,
      salvage: d.salvage,
      acquired_on: d.acquiredOn,
      life_months: d.lifeMonths,
      asset_account_id: assetAccount,
      accumulated_account_id: s.accumulated_depreciation,
      expense_account_id: s.depreciation_expense,
      tags: JSON.stringify(d.tags ?? {}),
      note: d.note || null,
      created_by: ctx.userId,
    });
    if (d.purchaseJournalId) await bookPurchaseTx(tx, ctx, a, d.purchaseJournalId, d.acquiredOn);
    return getRow<Asset>(tx, ctx, catalogue, ASSET, a.id);
  }).catch(friendly);
}

async function moneyAccount(tx: Tx, journalId: string): Promise<{ code: string; account: string }> {
  const j = (await tx.query("SELECT code, kind, default_account_id FROM journal WHERE id = $1 AND is_active", [journalId])).rows[0];
  if (!j || (j.kind !== "bank" && j.kind !== "cash")) throw new UserError("Choose a bank or cash journal.");
  const s = await settingsTx(tx);
  const account = j.default_account_id ?? (j.kind === "bank" ? s.bank : s.cash);
  if (!account) throw new UserError("The bank or cash account isn't set. Check Accounting settings.");
  return { code: j.code, account };
}

async function bookPurchaseTx(tx: Tx, ctx: Ctx, a: Asset, journalId: string, date: string): Promise<void> {
  const { code, account } = await moneyAccount(tx, journalId);
  await postSystemEntryTx(tx, ctx, {
    journalCode: code,
    outletId: a.outlet_id,
    date,
    ref: `Purchase of ${a.name}`,
    sourceType: "asset",
    sourceId: a.id,
    lines: [{ accountId: a.asset_account_id, debit: a.cost, description: a.name, tags: a.tags }, { accountId: account, credit: a.cost, description: a.name }],
  });
  await tx.query("UPDATE asset SET purchase_booked = true WHERE id = $1", [a.id]);
}

/** Book the purchase of an asset that was registered without it (e.g. a van added with the fleet). */
export async function bookAssetPurchase(ctx: Ctx, id: string, input: { journalId: string; date?: string }): Promise<Asset> {
  return withTenant(ctx.tenantId, async (tx) => {
    const a = await getRow<Asset>(tx, ctx, catalogue, ASSET, id);
    await assertCanActAt(tx, ctx, catalogue, ASSET, "book_purchase", a.outlet_id);
    if (a.purchase_booked) throw new UserError("The purchase has already been booked.");
    if (a.status !== "active") throw new UserError("That asset was disposed of.");
    await bookPurchaseTx(tx, ctx, a, input.journalId, input.date ?? a.acquired_on);
    return getRow<Asset>(tx, ctx, catalogue, ASSET, id);
  }).catch(friendly);
}

/**
 * Book depreciation for every month up to and including the month of `through`, for every asset you may manage.
 * Safe to run again: months already booked are skipped. The last month of an asset's life absorbs any rounding.
 */
export async function runDepreciation(ctx: Ctx, input: { through: string }): Promise<{ entries: number; total: string }> {
  const through = check(isoDate, input.through, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ASSET, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ASSET, "read");
    const assets = (await tx.query(`SELECT * FROM asset WHERE ${scope.sql} AND status = 'active' ORDER BY acquired_on, name`, scope.params)).rows as Asset[];
    let entries = 0;
    const amounts: string[] = [];
    for (const a of assets) {
      if (!(await canActAt(tx, ctx, catalogue, ASSET, "depreciate", a.outlet_id))) continue;
      const due = await tx.query(
        `WITH m AS (
           SELECT gs AS idx, (date_trunc('month', $2::date) + make_interval(months => gs))::date AS period_start
             FROM generate_series(0, $3::int - 1) gs
         ), per AS (SELECT round(($4::numeric - $5::numeric) / $3::int, 2) AS monthly)
         SELECT m.period_start::text AS period_start, to_char(m.period_start, 'YYYY-MM') AS label,
                (CASE WHEN m.idx = $3::int - 1 THEN ($4::numeric - $5::numeric) - per.monthly * ($3::int - 1) ELSE per.monthly END)::text AS amount,
                (m.period_start + interval '1 month - 1 day')::date::text AS month_end
           FROM m, per
          WHERE m.period_start <= date_trunc('month', $6::date)
            AND NOT EXISTS (SELECT 1 FROM asset_depreciation d WHERE d.asset_id = $1 AND d.period_start = m.period_start)
          ORDER BY m.idx`,
        [a.id, a.acquired_on, a.life_months, a.cost, a.salvage, through],
      );
      for (const row of due.rows) {
        if (Number(row.amount) <= 0) continue;
        const e = await postSystemEntryTx(tx, ctx, {
          journalCode: "GEN",
          outletId: a.outlet_id,
          date: row.month_end,
          ref: `Depreciation ${a.name} ${row.label}`,
          sourceType: "depreciation",
          sourceId: a.id,
          lines: [
            { accountId: a.expense_account_id, debit: row.amount, description: `${a.name} ${row.label}`, tags: a.tags },
            { accountId: a.accumulated_account_id, credit: row.amount, description: `${a.name} ${row.label}`, tags: a.tags },
          ],
        });
        await tx.query("INSERT INTO asset_depreciation (tenant_id, asset_id, period_start, amount, move_id, created_by) VALUES ($1,$2,$3,$4,$5,$6)", [ctx.tenantId, a.id, row.period_start, row.amount, e.id, ctx.userId]);
        entries++;
        amounts.push(row.amount);
      }
    }
    const total = (await tx.query("SELECT COALESCE(sum(a::numeric), 0)::numeric(20, 2)::text AS t FROM unnest($1::text[]) a", [amounts])).rows[0].t as string;
    return { entries, total };
  }).catch(friendly);
}

/** Sell or scrap an asset: remove its cost and accumulated depreciation, take any proceeds, and book the gain or loss. */
export async function disposeAsset(ctx: Ctx, id: string, input: { date: string; proceeds?: string; journalId?: string }): Promise<Asset> {
  const date = check(isoDate, input.date, UserError);
  const proceeds = check(money0, input.proceeds ?? "0", UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const a = await getRow<Asset>(tx, ctx, catalogue, ASSET, id);
    await assertCanActAt(tx, ctx, catalogue, ASSET, "dispose", a.outlet_id);
    if (a.status !== "active") throw new UserError("That asset was already disposed of.");
    if (!a.purchase_booked) throw new UserError("Book the purchase of this asset first, so its cost is in the books.");
    if (date < a.acquired_on) throw new UserError("The disposal can't be before the asset was acquired.");
    const s = await settingsTx(tx);
    const acc = (await tx.query("SELECT COALESCE(sum(amount), 0)::numeric(20, 2)::text AS t FROM asset_depreciation WHERE asset_id = $1", [id])).rows[0].t as string;
    const diff = (await tx.query("SELECT ($1::numeric - ($2::numeric - $3::numeric))::numeric(20, 2)::text AS d", [proceeds, a.cost, acc])).rows[0].d as string; // proceeds minus book value
    const lines: { accountId: string; debit?: string; credit?: string; description?: string; tags?: Record<string, string> }[] = [];
    let journalCode = "GEN";
    if (Number(proceeds) > 0) {
      if (!input.journalId) throw new UserError("Choose where the proceeds were received (bank or cash).");
      const m = await moneyAccount(tx, input.journalId);
      journalCode = m.code;
      lines.push({ accountId: m.account, debit: proceeds, description: `Sale of ${a.name}` });
    }
    if (Number(acc) > 0) lines.push({ accountId: a.accumulated_account_id, debit: acc, description: `${a.name} accumulated depreciation`, tags: a.tags });
    if (Number(diff) < 0) lines.push({ accountId: s.purchase_expense!, debit: diff.replace("-", ""), description: `Loss on disposal of ${a.name}`, tags: a.tags });
    lines.push({ accountId: a.asset_account_id, credit: a.cost, description: a.name, tags: a.tags });
    if (Number(diff) > 0) lines.push({ accountId: s.other_income!, credit: diff, description: `Gain on disposal of ${a.name}`, tags: a.tags });
    await postSystemEntryTx(tx, ctx, { journalCode, outletId: a.outlet_id, date, ref: `Disposal of ${a.name}`, sourceType: "asset", sourceId: a.id, lines });
    await tx.query("UPDATE asset SET status = 'disposed', disposed_on = $2 WHERE id = $1", [id, date]);
    return getRow<Asset>(tx, ctx, catalogue, ASSET, id);
  }).catch(friendly);
}

export async function listAssets(ctx: Ctx): Promise<AssetRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ASSET, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ASSET, "read");
    const r = await tx.query(
      `SELECT a.id, a.outlet_id, a.name, a.category, a.cost::text AS cost, a.salvage::text AS salvage, a.acquired_on::text AS acquired_on, a.life_months, a.asset_account_id,
              a.accumulated_account_id, a.expense_account_id, a.tags, a.status, a.disposed_on::text AS disposed_on, a.purchase_booked, a.source_type, a.note,
              COALESCE((SELECT sum(amount) FROM asset_depreciation WHERE asset_id = a.id), 0)::numeric(20, 2)::text AS accumulated,
              (a.cost - COALESCE((SELECT sum(amount) FROM asset_depreciation WHERE asset_id = a.id), 0))::numeric(20, 2)::text AS book_value,
              round((a.cost - a.salvage) / a.life_months, 2)::text AS monthly
         FROM (SELECT * FROM asset WHERE ${scope.sql}) a ORDER BY a.status, a.acquired_on, a.name`,
      scope.params,
    );
    return r.rows;
  });
}

export async function getAsset(ctx: Ctx, id: string): Promise<AssetRow & { schedule: { period: string; amount: string; move_id: string }[] }> {
  return withTenant(ctx.tenantId, async (tx) => {
    const a = (await listAssetsTx(tx, ctx)).find((x) => x.id === id);
    if (!a) throw new UserError("That asset doesn't exist or you can't see it.");
    const sch = await tx.query("SELECT to_char(period_start, 'YYYY-MM') AS period, amount::text AS amount, move_id FROM asset_depreciation WHERE asset_id = $1 ORDER BY period_start", [id]);
    return { ...a, schedule: sch.rows };
  });
}

async function listAssetsTx(tx: Tx, ctx: Ctx): Promise<AssetRow[]> {
  await assertCan(tx, ctx, catalogue, ASSET, "read");
  const scope = await scopedWhere(tx, ctx, catalogue, ASSET, "read");
  const r = await tx.query(
    `SELECT a.id, a.outlet_id, a.name, a.category, a.cost::text AS cost, a.salvage::text AS salvage, a.acquired_on::text AS acquired_on, a.life_months, a.asset_account_id, a.accumulated_account_id,
            a.expense_account_id, a.tags, a.status, a.disposed_on::text AS disposed_on, a.purchase_booked, a.source_type, a.note,
            COALESCE((SELECT sum(amount) FROM asset_depreciation WHERE asset_id = a.id), 0)::numeric(20, 2)::text AS accumulated,
            (a.cost - COALESCE((SELECT sum(amount) FROM asset_depreciation WHERE asset_id = a.id), 0))::numeric(20, 2)::text AS book_value,
            round((a.cost - a.salvage) / a.life_months, 2)::text AS monthly
       FROM (SELECT * FROM asset WHERE ${scope.sql}) a`,
    scope.params,
  );
  return r.rows;
}

export interface ScheduleRow { id: string; name: string; category: string; cost: string; opening: string; depreciation: string; closing: string; status: string }

/**
 * The depreciation schedule for a calendar year: for every asset bought by the end of the year, its book value at the start, what was
 * depreciated during the year, and its book value at the end. Assets disposed of before the year began are left out. Money is added up in the database.
 */
export async function depreciationSchedule(ctx: Ctx, year: number): Promise<{ rows: ScheduleRow[]; totals: { cost: string; opening: string; depreciation: string; closing: string } }> {
  if (!Number.isInteger(year) || year < 1990 || year > 2200) throw new UserError("Choose a year.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ASSET, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ASSET, "read");
    const params: unknown[] = [...scope.params, `${year}-01-01`];
    const from = `$${params.length}::date`;
    const { rows } = await tx.query(
      `SELECT a.id, a.name, a.category, a.cost::text AS cost, a.status,
              (a.cost - COALESCE(sum(d.amount) FILTER (WHERE d.period_start < ${from}), 0))::numeric(20,2)::text AS opening,
              COALESCE(sum(d.amount) FILTER (WHERE d.period_start >= ${from} AND d.period_start < ${from} + interval '1 year'), 0)::numeric(20,2)::text AS depreciation,
              (a.cost - COALESCE(sum(d.amount) FILTER (WHERE d.period_start < ${from} + interval '1 year'), 0))::numeric(20,2)::text AS closing
         FROM (SELECT * FROM asset WHERE ${scope.sql}) a LEFT JOIN asset_depreciation d ON d.asset_id = a.id
        WHERE a.acquired_on < ${from} + interval '1 year' AND (a.disposed_on IS NULL OR a.disposed_on >= ${from})
        GROUP BY a.id, a.name, a.category, a.cost, a.status, a.acquired_on ORDER BY a.category, a.acquired_on, a.name`,
      params,
    );
    const t = (await tx.query(
      `SELECT COALESCE(sum(c::numeric), 0)::numeric(20,2)::text AS cost, COALESCE(sum(o::numeric), 0)::numeric(20,2)::text AS opening, COALESCE(sum(d::numeric), 0)::numeric(20,2)::text AS depreciation, COALESCE(sum(e::numeric), 0)::numeric(20,2)::text AS closing
         FROM unnest($1::text[], $2::text[], $3::text[], $4::text[]) AS x(c, o, d, e)`,
      [rows.map((r) => r.cost), rows.map((r) => r.opening), rows.map((r) => r.depreciation), rows.map((r) => r.closing)],
    )).rows[0];
    return { rows: rows as ScheduleRow[], totals: t };
  });
}

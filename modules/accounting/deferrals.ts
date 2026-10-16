import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { insertRow, updateRow } from "@/platform/data/crud";
import { check, decimal, isoDate, uuid } from "@/platform/data/validate";
import { defineJob } from "@/platform/jobs";
import { UserError } from "@/platform/errors";
import { assertCan, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { postSystemEntryTx } from "./service";

const DEFERRAL = "accounting.deferral";

export interface Deferral {
  id: string; name: string; kind: "revenue" | "expense"; total: string; start_month: string; months: number; balance_account_id: string; pl_account_id: string; outlet_id: string; party_id: string | null;
  ref: string | null; state: "active" | "done" | "cancelled"; recognised_count: number; last_error: string | null; created_at: string;
}
export interface DeferralRow extends Deferral { balance_account: string; pl_account: string; recognised: string; remaining: string }
export interface ScheduleLine { seq: number; month: string; date: string; amount: string; done: boolean }

const input = z.object({
  name: z.string().trim().min(1, "Give it a name.").max(120),
  kind: z.enum(["revenue", "expense"]),
  total: decimal({ int: 18, frac: 2, message: "Enter an amount like 12000.00." }),
  startMonth: isoDate,
  months: z.number().int().min(2, "Spread it over at least 2 months.").max(120, "At most 120 months."),
  balanceAccountId: uuid("Choose the account the money sits in until it is recognised."),
  plAccountId: uuid("Choose the income or expense account."),
  partyId: z.union([uuid(), z.literal(""), z.null()]).transform((v) => v || null).optional(),
  ref: z.string().trim().max(120).optional(),
});
export type DeferralInput = z.input<typeof input>;

/** The months of a deferral: an equal share each month in cents, the last month taking whatever rounding leaves. Pure, so the screen can preview it. */
export function planSchedule(total: string, months: number, startMonth: string): { month: string; date: string; amount: string }[] {
  const [whole = "0", frac = ""] = total.split(".");
  const cents = BigInt(whole) * 100n + BigInt(frac.padEnd(2, "0").slice(0, 2) || "0");
  const m = BigInt(months);
  const base = cents / m;
  const out: { month: string; date: string; amount: string }[] = [];
  const [y0, mo0] = [Number(startMonth.slice(0, 4)), Number(startMonth.slice(5, 7))];
  for (let i = 0; i < months; i++) {
    const amt = i === months - 1 ? cents - base * (m - 1n) : base;
    const first = new Date(Date.UTC(y0, mo0 - 1 + i, 1));
    const last = new Date(Date.UTC(y0, mo0 + i, 0));
    const s = amt.toString().padStart(3, "0");
    out.push({ month: first.toISOString().slice(0, 10), date: last.toISOString().slice(0, 10), amount: `${s.slice(0, -2)}.${s.slice(-2)}` });
  }
  return out;
}

export async function createDeferral(ctx: Ctx, raw: DeferralInput): Promise<Deferral> {
  const d = check(input, raw, UserError);
  const start = `${d.startMonth.slice(0, 7)}-01`;
  return withTenant(ctx.tenantId, async (tx) => {
    const acc = (await tx.query("SELECT id, type, is_active FROM account WHERE id = ANY($1::uuid[])", [[d.balanceAccountId, d.plAccountId]])).rows as { id: string; type: string; is_active: boolean }[];
    const bal = acc.find((a) => a.id === d.balanceAccountId);
    const pl = acc.find((a) => a.id === d.plAccountId);
    if (!bal || !pl) throw new UserError("Choose accounts from the chart.");
    if (d.kind === "revenue" && (bal.type !== "liability" || pl.type !== "income")) throw new UserError("Deferred revenue sits in a liability account and is recognised into an income account.");
    if (d.kind === "expense" && (bal.type !== "asset" || pl.type !== "expense")) throw new UserError("A prepaid expense sits in an asset account and is recognised into an expense account.");
    const outlet = (await tx.query("SELECT id FROM outlet WHERE parent_id IS NULL")).rows[0].id as string;
    return insertRow<Deferral>(tx, ctx, catalogue, DEFERRAL, {
      name: d.name, kind: d.kind, total: d.total, start_month: start, months: d.months, balance_account_id: d.balanceAccountId, pl_account_id: d.plAccountId, outlet_id: outlet, party_id: d.partyId ?? null, ref: d.ref || null, created_by: ctx.userId,
    });
  });
}

/** Stop recognising what is left. What was already booked stays: undo it by reversing those entries. */
export async function cancelDeferral(ctx: Ctx, id: string): Promise<Deferral> {
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = (await tx.query("SELECT state FROM deferral WHERE id = $1", [id])).rows[0];
    if (!cur) throw new UserError("That schedule doesn't exist.");
    if (cur.state !== "active") throw new UserError("Only a running schedule can be cancelled.");
    return updateRow<Deferral>(tx, ctx, catalogue, DEFERRAL, id, { state: "cancelled" });
  });
}

export async function listDeferrals(ctx: Ctx, f: { states?: Deferral["state"][] } = {}): Promise<DeferralRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, DEFERRAL, "read");
    return (await tx.query(
      `SELECT d.id, d.name, d.kind, d.total::text, d.start_month::text, d.months, d.balance_account_id, d.pl_account_id, d.outlet_id, d.party_id, d.ref, d.state, d.recognised_count, d.last_error, d.created_at::text,
              b.code || ' ' || b.name AS balance_account, p.code || ' ' || p.name AS pl_account,
              COALESCE((SELECT sum(r.amount) FROM deferral_run r WHERE r.deferral_id = d.id), 0)::numeric(20,2)::text AS recognised,
              (d.total - COALESCE((SELECT sum(r.amount) FROM deferral_run r WHERE r.deferral_id = d.id), 0))::numeric(20,2)::text AS remaining
         FROM deferral d JOIN account b ON b.id = d.balance_account_id JOIN account p ON p.id = d.pl_account_id
        WHERE ($1::text[] IS NULL OR d.state = ANY($1)) ORDER BY (d.state = 'active') DESC, d.start_month DESC, d.name`,
      [f.states ?? null],
    )).rows as DeferralRow[];
  });
}

export async function deferralSchedule(ctx: Ctx, id: string): Promise<ScheduleLine[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, DEFERRAL, "read");
    const d = (await tx.query("SELECT total::text, months, start_month::text FROM deferral WHERE id = $1", [id])).rows[0];
    if (!d) throw new UserError("That schedule doesn't exist.");
    const done = new Set((await tx.query("SELECT seq FROM deferral_run WHERE deferral_id = $1", [id])).rows.map((r) => r.seq as number));
    return planSchedule(d.total, d.months, d.start_month).map((l, i) => ({ seq: i + 1, ...l, done: done.has(i + 1) }));
  });
}

/**
 * Book every month that has ended and is not booked yet, for every running schedule (as the person who set it up).
 * Revenue: debit the deferred balance, credit income. Expense: debit the expense, credit the prepaid balance.
 * A schedule that fails (say its period is locked) keeps the reason and is tried again later; the others carry on.
 */
export async function recogniseDeferrals(tenantId: string, today: string): Promise<number> {
  const due = await withTenant(tenantId, async (tx) => (await tx.query("SELECT id FROM deferral WHERE state = 'active' AND start_month <= $1::date ORDER BY start_month", [today])).rows.map((r) => r.id as string));
  let made = 0;
  for (const id of due) {
    for (let guard = 0; guard < 120; guard++) {
      try {
        const did = await withTenant(tenantId, async (tx) => {
          const d = (await tx.query("SELECT *, total::text AS total_text, start_month::text AS start_text FROM deferral WHERE id = $1 AND state = 'active' FOR UPDATE", [id])).rows[0];
          if (!d) return false;
          const plan = planSchedule(d.total_text as string, d.months, d.start_text as string);
          const next = plan[d.recognised_count];
          if (!next || next.date > today) return false;
          const ctx: Ctx = { tenantId, userId: d.created_by };
          const lines = d.kind === "revenue"
            ? [{ accountId: d.balance_account_id, debit: next.amount, description: d.name, partyId: d.party_id }, { accountId: d.pl_account_id, credit: next.amount, description: d.name }]
            : [{ accountId: d.pl_account_id, debit: next.amount, description: d.name }, { accountId: d.balance_account_id, credit: next.amount, description: d.name, partyId: d.party_id }];
          const e = await postSystemEntryTx(tx, ctx, { journalCode: "GEN", outletId: d.outlet_id, date: next.date, ref: d.ref ?? d.name, narration: `Deferral ${d.recognised_count + 1}/${d.months}: ${d.name}`, sourceType: "deferral", sourceId: id, lines });
          await tx.query("INSERT INTO deferral_run (tenant_id, deferral_id, seq, month, amount, move_id) VALUES ($1,$2,$3,$4,$5,$6)", [tenantId, id, d.recognised_count + 1, next.month, next.amount, e.id]);
          await tx.query("UPDATE deferral SET recognised_count = recognised_count + 1, last_error = NULL, state = CASE WHEN recognised_count + 1 >= months THEN 'done' ELSE state END WHERE id = $1", [id]);
          return true;
        });
        if (!did) break;
        made++;
      } catch (e) {
        await withTenant(tenantId, (tx) => tx.query("UPDATE deferral SET last_error = $2 WHERE id = $1", [id, (e instanceof UserError ? e.message : "Something went wrong while booking this month.").slice(0, 300)]));
        break;
      }
    }
  }
  return made;
}

defineJob({
  type: "accounting.deferrals",
  module: "accounting",
  everySeconds: 6 * 60 * 60,
  handler: async ({ tenantId }) => {
    await recogniseDeferrals(tenantId, new Date().toISOString().slice(0, 10));
  },
});

import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { check, decimal } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { assertCan, effectiveGroups, ForbiddenError, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const RULE = "approvals.rule";
/** How long an approval stays good before the action must be asked for again. */
export const APPROVAL_VALID_DAYS = 7;

export interface Rule { id: string; name: string; entity: string; action: string; min_amount: string; approver_group: string; approver_label: string | null; allow_self: boolean; is_active: boolean }
export interface Request {
  id: string; rule_id: string; entity: string; record_id: string; action: string; amount: string; summary: string; approver_group: string; status: "pending" | "approved" | "rejected" | "cancelled" | "consumed";
  requested_by: string; requester: string | null; requested_at: string; decided_by: string | null; decider: string | null; decided_at: string | null; note: string | null; can_decide: boolean;
}

/** The kinds of action that can be put behind approval, and where the record lives in the app. */
export const GUARDED: { entity: string; action: string; label: string; route: (id: string) => string }[] = [
  { entity: "purchase.order", action: "confirm", label: "Confirm a purchase order", route: (id) => `/purchase/${id}` },
  { entity: "sales.order", action: "confirm", label: "Confirm a sales order", route: (id) => `/sales/${id}` },
  { entity: "billing.invoice", action: "post", label: "Post an invoice or bill", route: (id) => `/billing/${id}` },
];

const ruleInput = z.object({
  name: z.string().trim().min(1, "Name the rule.").max(100),
  guard: z.string().min(1, "Choose what to guard."),
  minAmount: decimal({ int: 16, frac: 2, message: "Enter an amount (up to 2 decimals, not negative)." }).default("0"),
  approverGroup: z.string().min(1, "Choose who can approve."),
  allowSelf: z.boolean().default(false),
});

export async function groupChoices(ctx: Ctx): Promise<{ key: string; label: string }[]> {
  return withTenant(ctx.tenantId, async (tx) => (await tx.query("SELECT key, label FROM perm_group ORDER BY label")).rows);
}

/** Add a rule. For example: confirming a purchase order of 100,000 or more needs someone in "Purchasing: Manager". */
export async function createRule(ctx: Ctx, raw: z.input<typeof ruleInput>): Promise<Rule> {
  const d = check(ruleInput, raw, UserError);
  const g = GUARDED.find((x) => `${x.entity}:${x.action}` === d.guard);
  if (!g) throw new UserError("That action can't be put behind approval.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, RULE, "create");
    const grp = await tx.query("SELECT 1 FROM perm_group WHERE key = $1", [d.approverGroup]);
    if (!grp.rowCount) throw new UserError("That group doesn't exist.");
    const dup = await tx.query("SELECT 1 FROM approval_rule WHERE entity = $1 AND action = $2 AND min_amount = $3", [g.entity, g.action, d.minAmount]);
    if (dup.rowCount) throw new UserError("There is already a rule for this action starting at that amount.");
    const r = await tx.query("INSERT INTO approval_rule (tenant_id, name, entity, action, min_amount, approver_group, allow_self) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id", [ctx.tenantId, d.name, g.entity, g.action, d.minAmount, d.approverGroup, d.allowSelf]);
    return (await listRulesTx(tx)).find((x) => x.id === r.rows[0].id)!;
  });
}

export async function setRuleActive(ctx: Ctx, id: string, active: boolean): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, RULE, "write");
    await tx.query("UPDATE approval_rule SET is_active = $2 WHERE id = $1", [id, active]);
  });
}

async function listRulesTx(tx: Tx): Promise<Rule[]> {
  return (await tx.query("SELECT r.id, r.name, r.entity, r.action, r.min_amount::text AS min_amount, r.approver_group, g.label AS approver_label, r.allow_self, r.is_active FROM approval_rule r LEFT JOIN perm_group g ON g.key = r.approver_group ORDER BY r.entity, r.action, r.min_amount")).rows;
}
export async function listRules(ctx: Ctx): Promise<Rule[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, RULE, "read");
    return listRulesTx(tx);
  });
}

// ---------------------------------------------------------------- the gate

export interface CheckPayload { entity: string; recordId: string; action: string; amount: string; summary: string }

/** Raised to stop an action until it is approved. The message says who has to approve; the request has already been recorded. */
export class ApprovalRequired extends UserError {}

/**
 * Called by an action just before it goes ahead (through the "approval.check" event). With no rule that fits, nothing happens.
 * With one: a valid approval is used up and the action proceeds; otherwise a request is recorded (in its own transaction, so it
 * survives the action being refused) and the action stops with a message.
 */
export async function gate(tx: Tx, ctx: Ctx, p: CheckPayload): Promise<void> {
  const rule = (
    await tx.query(
      `SELECT r.id, r.name, r.min_amount::text AS min_amount, r.approver_group, g.label AS approver_label, r.allow_self FROM approval_rule r LEFT JOIN perm_group g ON g.key = r.approver_group
        WHERE r.entity = $1 AND r.action = $2 AND r.is_active AND r.min_amount <= $3::numeric ORDER BY r.min_amount DESC LIMIT 1`,
      [p.entity, p.action, p.amount],
    )
  ).rows[0];
  if (!rule) return;

  const ok = await tx.query(
    `UPDATE approval_request SET status = 'consumed' WHERE id = (
       SELECT id FROM approval_request WHERE entity = $1 AND record_id = $2 AND action = $3 AND status = 'approved' AND amount >= $4::numeric AND decided_at > now() - make_interval(days => $5)
        ORDER BY decided_at DESC LIMIT 1 FOR UPDATE)
     RETURNING id`,
    [p.entity, p.recordId, p.action, p.amount, APPROVAL_VALID_DAYS],
  );
  if (ok.rowCount) return;

  const last = (await tx.query("SELECT status, note FROM approval_request WHERE entity = $1 AND record_id = $2 AND action = $3 ORDER BY requested_at DESC LIMIT 1", [p.entity, p.recordId, p.action])).rows[0];
  // Its own transaction: the request must be saved even though this action is about to be refused and rolled back.
  await withTenant(ctx.tenantId, async (own) => {
    const pending = await own.query("SELECT 1 FROM approval_request WHERE entity = $1 AND record_id = $2 AND action = $3 AND status = 'pending'", [p.entity, p.recordId, p.action]);
    if (pending.rowCount) return;
    await own.query(
      "INSERT INTO approval_request (tenant_id, rule_id, entity, record_id, action, amount, summary, approver_group, requested_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [ctx.tenantId, rule.id, p.entity, p.recordId, p.action, p.amount, p.summary, rule.approver_group, ctx.userId],
    );
    await own.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'approval.requested',$3,$4,$5)", [ctx.tenantId, ctx.userId, p.entity, p.recordId, JSON.stringify({ action: p.action, amount: p.amount })]);
  });
  const who = rule.approver_label ?? rule.approver_group;
  const was = last?.status === "rejected" ? ` It was turned down before${last.note ? `: "${last.note}"` : ""}.` : "";
  throw new ApprovalRequired(`${p.summary} (${Number(p.amount).toLocaleString("en")}) needs approval from ${who} before this can go ahead. A request was sent.${was}`);
}

// ---------------------------------------------------------------- deciding

async function groupKeys(tx: Tx, userId: string): Promise<Set<string>> {
  return new Set((await effectiveGroups(tx, userId)).map((g) => g.key));
}

const SELECT = `SELECT q.id, q.rule_id, q.entity, q.record_id, q.action, q.amount::text AS amount, q.summary, q.approver_group, q.status, q.requested_by, ru.name AS requester, q.requested_at::text AS requested_at,
                       q.decided_by, du.name AS decider, q.decided_at::text AS decided_at, q.note
                  FROM approval_request q LEFT JOIN app_user ru ON ru.id = q.requested_by LEFT JOIN app_user du ON du.id = q.decided_by`;

/** Requests the person may decide, and requests they made. Managers see all. */
export async function listRequests(ctx: Ctx, f: { status?: Request["status"] } = {}): Promise<Request[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    const keys = await groupKeys(tx, ctx.userId);
    const manager = keys.has("approvals.manager");
    const rows = (await tx.query(`${SELECT} WHERE ($1::text IS NULL OR q.status = $1) AND ($2 OR q.requested_by = $3 OR q.approver_group = ANY($4::text[])) ORDER BY (q.status = 'pending') DESC, q.requested_at DESC LIMIT 200`, [f.status ?? null, manager, ctx.userId, [...keys]])).rows;
    const selfOk = new Map((await tx.query("SELECT id, allow_self FROM approval_rule")).rows.map((r) => [r.id as string, r.allow_self as boolean]));
    return rows.map((r) => ({ ...r, can_decide: r.status === "pending" && keys.has(r.approver_group) && (r.requested_by !== ctx.userId || selfOk.get(r.rule_id) === true) }));
  });
}

/** Approve or turn down a request. Only someone in the rule's approver group, and not the person who asked (unless the rule allows it). */
export async function decide(ctx: Ctx, id: string, decision: "approve" | "reject", note?: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const q = (await tx.query("SELECT q.*, r.allow_self FROM approval_request q JOIN approval_rule r ON r.id = q.rule_id WHERE q.id = $1 FOR UPDATE OF q", [id])).rows[0];
    if (!q) throw new UserError("That request doesn't exist.");
    if (q.status !== "pending") throw new UserError(`That request was already ${q.status === "consumed" ? "approved and used" : q.status}.`);
    if (!(await groupKeys(tx, ctx.userId)).has(q.approver_group)) throw new ForbiddenError("approvals.request", "decide");
    if (q.requested_by === ctx.userId && !q.allow_self) throw new UserError("You asked for this, so someone else has to decide.");
    if (decision === "reject" && !note?.trim()) throw new UserError("Say why you are turning it down, so the person knows what to change.");
    await tx.query("UPDATE approval_request SET status = $2, decided_by = $3, decided_at = now(), note = $4 WHERE id = $1", [id, decision === "approve" ? "approved" : "rejected", ctx.userId, note?.trim() || null]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,$3,$4,$5,$6)", [ctx.tenantId, ctx.userId, decision === "approve" ? "approval.approved" : "approval.rejected", q.entity, q.record_id, JSON.stringify({ action: q.action, amount: q.amount })]);
  });
}

/** Withdraw your own pending request. */
export async function cancelRequest(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const r = await tx.query("UPDATE approval_request SET status = 'cancelled' WHERE id = $1 AND requested_by = $2 AND status = 'pending' RETURNING id", [id, ctx.userId]);
    if (!r.rowCount) throw new UserError("Only your own pending requests can be withdrawn.");
  });
}

export async function pendingCountFor(ctx: Ctx): Promise<number> {
  return (await listRequests(ctx, { status: "pending" })).filter((r) => r.can_decide).length;
}


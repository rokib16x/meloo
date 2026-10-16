import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { check } from "@/platform/data/validate";
import { UserError, uniqueViolation } from "@/platform/errors";
import { assertCan, assertCanActAt, assertRowAccess, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { closeTicket, type Ticket } from "./service";

const CANNED = "helpdesk.canned";
const TICKET = "helpdesk.ticket";

export interface Canned { id: string; name: string; body: string; is_active: boolean }

export async function listCanned(ctx: Ctx, includeInactive = false): Promise<Canned[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, CANNED, "read");
    return (await tx.query("SELECT id, name, body, is_active FROM helpdesk_canned WHERE ($1::boolean OR is_active) ORDER BY name", [includeInactive])).rows as Canned[];
  });
}

const input = z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Give the reply a name.").max(80), body: z.string().trim().min(1, "Write the reply.").max(2000), isActive: z.boolean().optional() });
export async function saveCanned(ctx: Ctx, raw: z.input<typeof input>): Promise<Canned> {
  const d = check(input, raw, UserError);
  return withTenant(ctx.tenantId, (tx) => {
    const v = { name: d.name, body: d.body, ...(d.isActive !== undefined ? { is_active: d.isActive } : {}) };
    return d.id ? updateRow<Canned>(tx, ctx, catalogue, CANNED, d.id, v) : insertRow<Canned>(tx, ctx, catalogue, CANNED, v);
  }).catch((e) => { if (uniqueViolation(e) !== null) throw new UserError("A reply with that name already exists."); throw e; });
}
export const deleteCanned = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, CANNED, id));

/** The saved replies with {customer}, {agent}, {number} and {subject} filled in for one ticket, ready to drop into an answer. */
export async function cannedFor(ctx: Ctx, ticketId: string): Promise<{ id: string; name: string; text: string }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, CANNED, "read");
    await getRow(tx, ctx, catalogue, TICKET, ticketId);
    const t = (await tx.query(
      `SELECT t.number, t.subject, COALESCE(c.name, t.customer_email, '') AS customer, COALESCE((SELECT name FROM app_user WHERE id = $2), '') AS agent
         FROM helpdesk_ticket t LEFT JOIN party c ON c.id = t.customer_id WHERE t.id = $1`,
      [ticketId, ctx.userId],
    )).rows[0] as { number: string; subject: string; customer: string; agent: string } | undefined;
    if (!t) throw new UserError("That ticket doesn't exist.");
    const fill = (s: string) => s.replace(/\{customer\}/g, t.customer).replace(/\{agent\}/g, t.agent).replace(/\{number\}/g, t.number).replace(/\{subject\}/g, t.subject);
    return (await listCanned(ctx)).map((c) => ({ id: c.id, name: c.name, text: fill(c.body) }));
  });
}

/**
 * Merge duplicate tickets into one. Each merged ticket's conversation is copied onto the kept ticket under its number, the merged ticket is closed
 * and points to the kept one, and the kept ticket takes the earliest promised times. Closed tickets cannot be merged, nor can a ticket into itself.
 */
export async function mergeTickets(ctx: Ctx, keepId: string, mergeIds: string[]): Promise<void> {
  const ids = [...new Set(mergeIds)].filter((i) => i !== keepId);
  if (!ids.length) throw new UserError("Choose at least one other ticket to merge into this one.");
  const labels: string[] = [];
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, TICKET, "merge", null);
    await assertRowAccess(tx, ctx, catalogue, TICKET, "write", keepId);
    const keep = await getRow<Ticket & { closed_at: string | null }>(tx, ctx, catalogue, TICKET, keepId);
    if (keep.closed_at) throw new UserError("Only an open ticket can take others in.");
    for (const id of ids) {
      await assertRowAccess(tx, ctx, catalogue, TICKET, "write", id);
      const o = await getRow<Ticket & { closed_at: string | null; merged_into: string | null }>(tx, ctx, catalogue, TICKET, id);
      if (o.closed_at) throw new UserError(`${o.number} is already closed.`);
      await tx.query("INSERT INTO record_note (tenant_id, entity, record_id, body, author_id) SELECT tenant_id, entity, $1, '[' || $4::text || '] ' || body, author_id FROM record_note WHERE entity = $3 AND record_id = $2 ORDER BY created_at", [keepId, id, TICKET, o.number]);
      await tx.query(
        `UPDATE helpdesk_ticket k SET first_response_due = LEAST(k.first_response_due, o.first_response_due), resolution_due = LEAST(k.resolution_due, o.resolution_due),
                priority = greatest(k.priority, o.priority), customer_id = COALESCE(k.customer_id, o.customer_id), customer_email = COALESCE(k.customer_email, o.customer_email), updated_at = now()
           FROM helpdesk_ticket o WHERE k.id = $1 AND o.id = $2`,
        [keepId, id],
      );
      await tx.query("UPDATE helpdesk_ticket SET merged_into = $2 WHERE id = $1", [id, keepId]);
      await tx.query("INSERT INTO record_note (tenant_id, entity, record_id, body, author_id) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, TICKET, id, `Merged into ${keep.number}`, ctx.userId]);
      labels.push(o.number);
    }
    await tx.query("INSERT INTO record_note (tenant_id, entity, record_id, body, author_id) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, TICKET, keepId, `Merged: ${labels.join(", ")}`, ctx.userId]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'helpdesk.ticket.merge',$3,$4,$5)", [ctx.tenantId, ctx.userId, TICKET, keepId, JSON.stringify({ merged: labels })]);
  });
  for (const id of ids) await closeTicket(ctx, id);
}

import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { check } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { queueMail } from "@/platform/mail/outbox";
import { assertCan, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const TICKET = "helpdesk.ticket";
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A ticket has just been closed: ask the customer how it went. One request per ticket (reopening and closing again does not ask twice),
 * mailed to the customer when we have an address. Runs inside the closing transaction so the two stand or fall together.
 */
export async function requestRatingTx(tx: Tx, tenantId: string, ticketId: string): Promise<void> {
  const t = (await tx.query(
    `SELECT t.number, t.subject, t.team_id, t.assignee_id, COALESCE(t.customer_email, p.email) AS email, COALESCE(p.name, 'there') AS name, (SELECT name FROM tenant) AS company
       FROM helpdesk_ticket t LEFT JOIN party p ON p.id = t.customer_id WHERE t.id = $1`,
    [ticketId],
  )).rows[0];
  if (!t) return;
  const secret = randomBytes(24).toString("base64url");
  const made = await tx.query("INSERT INTO helpdesk_rating (tenant_id, ticket_id, token_hash, team_id, agent_id) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (tenant_id, ticket_id) DO NOTHING RETURNING ticket_id", [tenantId, ticketId, sha256(secret), t.team_id, t.assignee_id]);
  if (!made.rowCount || !t.email) return;
  const base = process.env.MELOO_BASE_URL ?? "http://localhost:3001";
  await queueMail(tx, tenantId, {
    to: t.email as string,
    subject: `How did we do? ${t.number}: ${t.subject}`,
    text: `Hello ${t.name},\n\nYour request "${t.subject}" (${t.number}) has been closed by ${t.company}.\nPlease tell us how it went. It takes a few seconds:\n\n${base}/rate/${tenantId}.${secret}\n\nThank you.\n`,
  });
}

export interface RatingView { company: string; number: string; subject: string; stars: number | null }

function split(token: string): [string, string] | null {
  const [t, s] = token.split(".");
  return t && s && UUID.test(t) ? [t, s] : null;
}

/** What the customer sees on the rating page. Nothing for a wrong link. */
export async function viewRating(token: string): Promise<RatingView | null> {
  const p = split(token);
  if (!p) return null;
  return withTenant(p[0], async (tx) => {
    const r = (await tx.query("SELECT (SELECT name FROM tenant) AS company, t.number, t.subject, r.stars FROM helpdesk_rating r JOIN helpdesk_ticket t ON t.id = r.ticket_id WHERE r.token_hash = $1", [sha256(p[1])])).rows[0];
    return (r as RatingView | undefined) ?? null;
  });
}

/** The customer rates their ticket. Once only: a second answer is refused so a forwarded link cannot change it. */
export async function submitRating(token: string, input: { stars: number; comment?: string }): Promise<void> {
  const d = check(z.object({ stars: z.coerce.number().int().min(1, "Choose from 1 to 5 stars.").max(5, "Choose from 1 to 5 stars."), comment: z.string().trim().max(1000).optional() }), input, UserError);
  const p = split(token);
  if (!p) throw new UserError("This rating link isn't valid.");
  await withTenant(p[0], async (tx) => {
    const r = await tx.query("UPDATE helpdesk_rating SET stars = $2, comment = $3, rated_at = now() WHERE token_hash = $1 AND stars IS NULL RETURNING ticket_id", [sha256(p[1]), d.stars, d.comment || null]);
    if (r.rowCount) return;
    const exists = await tx.query("SELECT 1 FROM helpdesk_rating WHERE token_hash = $1", [sha256(p[1])]);
    throw new UserError(exists.rowCount ? "You have already rated this. Thank you." : "This rating link isn't valid.");
  });
}

export interface RatingSummaryRow { key: string; label: string; ratings: number; average: string | null; good_pct: string | null; bad: number }
export type RatingBy = "agent" | "team";

/** Ratings added up per agent or per team: how many, the average, and the share that gave 4 or 5 stars. `days` limits to recent ratings. */
export async function ratingSummary(ctx: Ctx, f: { by: RatingBy; days?: number }): Promise<RatingSummaryRow[]> {
  const label = f.by === "agent" ? "COALESCE(u.name, '-')" : "tm.name";
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TICKET, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, TICKET, "read");
    const params: unknown[] = [...scope.params];
    const recent = f.days ? `AND r.rated_at > now() - make_interval(days => $${params.push(f.days)}::int)` : "";
    return (await tx.query(
      `SELECT ${label} AS key, ${label} AS label, count(*)::int AS ratings, round(avg(r.stars)::numeric, 2)::text AS average,
              round(100.0 * count(*) FILTER (WHERE r.stars >= 4) / count(*), 0)::text AS good_pct, count(*) FILTER (WHERE r.stars <= 2)::int AS bad
         FROM helpdesk_rating r JOIN (SELECT * FROM helpdesk_ticket WHERE ${scope.sql}) t ON t.id = r.ticket_id JOIN helpdesk_team tm ON tm.id = r.team_id LEFT JOIN app_user u ON u.id = r.agent_id
        WHERE r.stars IS NOT NULL ${recent} GROUP BY 1 ORDER BY avg(r.stars) DESC, count(*) DESC, 1`,
      params,
    )).rows as RatingSummaryRow[];
  });
}

/** The rating on one ticket, for the ticket screen. */
export async function ticketRating(ctx: Ctx, ticketId: string): Promise<{ stars: number | null; comment: string | null; requested: boolean } | null> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TICKET, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, TICKET, "read", 2);
    const r = (await tx.query(`SELECT r.stars, r.comment FROM helpdesk_rating r JOIN (SELECT * FROM helpdesk_ticket WHERE ${scope.sql}) t ON t.id = r.ticket_id WHERE r.ticket_id = $1`, [ticketId, ...scope.params])).rows[0];
    return r ? { stars: r.stars as number | null, comment: r.comment as string | null, requested: true } : null;
  });
}

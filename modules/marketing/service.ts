import { randomBytes } from "node:crypto";
import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { check } from "@/platform/data/validate";
import { UserError, uniqueViolation } from "@/platform/errors";
import { queueMail } from "@/platform/mail/outbox";
import { assertCan, assertCanActAt, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const LIST = "marketing.list";
const CAMPAIGN = "marketing.campaign";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface MailingList { id: string; name: string; subscribers: number; unsubscribed: number }
export interface Subscriber { id: string; email: string; name: string | null; unsubscribed_at: string | null; created_at: string }
export interface Campaign { id: string; name: string; subject: string; body: string; list_id: string; list_name: string; status: "draft" | "sent"; sent_at: string | null; created_at: string; sent: number; opened: number }

const friendly = (e: unknown): never => {
  if (uniqueViolation(e) !== null) throw new UserError("That name is already used.");
  throw e;
};

// ---------------------------------------------------------------- lists and subscribers

export async function listLists(ctx: Ctx): Promise<MailingList[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LIST, "read");
    return (await tx.query(
      `SELECT l.id, l.name, count(s.id) FILTER (WHERE s.unsubscribed_at IS NULL)::int AS subscribers, count(s.id) FILTER (WHERE s.unsubscribed_at IS NOT NULL)::int AS unsubscribed
         FROM mm_list l LEFT JOIN mm_subscriber s ON s.list_id = l.id GROUP BY l.id, l.name ORDER BY l.name`,
    )).rows as MailingList[];
  });
}

export async function saveList(ctx: Ctx, input: { id?: string; name: string }): Promise<{ id: string; name: string }> {
  const d = check(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Give the list a name.").max(80) }), input, UserError);
  return withTenant(ctx.tenantId, (tx) => (d.id ? updateRow<{ id: string; name: string }>(tx, ctx, catalogue, LIST, d.id, { name: d.name }) : insertRow<{ id: string; name: string }>(tx, ctx, catalogue, LIST, { name: d.name }))).catch(friendly);
}

export async function deleteList(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    if ((await tx.query("SELECT 1 FROM mm_campaign WHERE list_id = $1 LIMIT 1", [id])).rowCount) throw new UserError("Campaigns were sent to this list, so it can't be deleted.");
    await deleteRow(tx, ctx, catalogue, LIST, id);
  });
}

export async function listSubscribers(ctx: Ctx, listId: string): Promise<Subscriber[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getRow(tx, ctx, catalogue, LIST, listId);
    return (await tx.query("SELECT id, email, name, unsubscribed_at::text, created_at::text FROM mm_subscriber WHERE list_id = $1 ORDER BY email LIMIT 2000", [listId])).rows as Subscriber[];
  });
}

/**
 * Add people to a list, one "email" or "email, name" per line. Bad addresses are skipped and counted, people already on the list are left alone,
 * and someone who unsubscribed stays unsubscribed (adding them again does not turn mail back on).
 */
export async function addSubscribers(ctx: Ctx, listId: string, text: string): Promise<{ added: number; skipped: number; already: number }> {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 5000);
  if (!lines.length) throw new UserError("Enter at least one email address.");
  return withTenant(ctx.tenantId, async (tx) => {
    await updateRow(tx, ctx, catalogue, LIST, listId, {});
    let added = 0, skipped = 0, already = 0;
    for (const line of lines) {
      const [rawEmail = "", ...rest] = line.split(/[,;\t]/);
      const email = rawEmail.trim().toLowerCase();
      if (!EMAIL.test(email) || email.length > 200) { skipped++; continue; }
      const r = await tx.query("INSERT INTO mm_subscriber (tenant_id, list_id, email, name) VALUES ($1,$2,$3,$4) ON CONFLICT (list_id, email) DO NOTHING RETURNING 1", [ctx.tenantId, listId, email, rest.join(" ").trim().slice(0, 120) || null]);
      if (r.rowCount) added++; else already++;
    }
    return { added, skipped, already };
  });
}

/** Add every contact that has an email address (customers and suppliers alike), by their email. */
export async function addFromContacts(ctx: Ctx, listId: string, role: "customer" | "supplier" | "all" = "all"): Promise<{ added: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "contacts.party", "read");
    await updateRow(tx, ctx, catalogue, LIST, listId, {});
    const r = await tx.query(
      `INSERT INTO mm_subscriber (tenant_id, list_id, email, name)
       SELECT $1, $2, lower(btrim(email)), name FROM party WHERE email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' AND length(email) <= 200
          AND ($3 = 'all' OR ($3 = 'customer' AND is_customer) OR ($3 = 'supplier' AND is_supplier)) AND is_active
       ON CONFLICT (list_id, email) DO NOTHING`,
      [ctx.tenantId, listId, role],
    );
    return { added: r.rowCount ?? 0 };
  });
}

export async function removeSubscriber(ctx: Ctx, subscriberId: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const s = (await tx.query("SELECT list_id FROM mm_subscriber WHERE id = $1", [subscriberId])).rows[0];
    if (!s) throw new UserError("That subscriber doesn't exist.");
    await updateRow(tx, ctx, catalogue, LIST, s.list_id, {});
    await tx.query("DELETE FROM mm_subscriber WHERE id = $1", [subscriberId]);
  });
}

// ---------------------------------------------------------------- campaigns

const campaignInput = z.object({
  name: z.string().trim().min(1, "Name the campaign.").max(120),
  subject: z.string().trim().min(1, "Write a subject.").max(200),
  body: z.string().trim().min(1, "Write the message.").max(20000),
  listId: z.string().uuid("Choose a list."),
});

const SELECT = `SELECT c.id, c.name, c.subject, c.body, c.list_id, l.name AS list_name, c.status, c.sent_at::text, c.created_at::text,
       (SELECT count(*)::int FROM mm_delivery d WHERE d.campaign_id = c.id) AS sent,
       (SELECT count(*)::int FROM mm_delivery d WHERE d.campaign_id = c.id AND d.opened_at IS NOT NULL) AS opened
  FROM mm_campaign c JOIN mm_list l ON l.id = c.list_id`;

export async function listCampaigns(ctx: Ctx): Promise<Campaign[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, CAMPAIGN, "read");
    return (await tx.query(`${SELECT} ORDER BY c.created_at DESC`)).rows as Campaign[];
  });
}

export async function getCampaign(ctx: Ctx, id: string): Promise<Campaign> {
  const c = (await listCampaigns(ctx)).find((x) => x.id === id);
  if (!c) throw new UserError("That campaign doesn't exist.");
  return c;
}

export async function saveCampaign(ctx: Ctx, raw: z.input<typeof campaignInput> & { id?: string }): Promise<string> {
  const d = check(campaignInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    if (raw.id) {
      const cur = await getRow<{ status: string }>(tx, ctx, catalogue, CAMPAIGN, raw.id);
      if (cur.status !== "draft") throw new UserError("A campaign that was sent can't be changed.");
      await updateRow(tx, ctx, catalogue, CAMPAIGN, raw.id, { name: d.name, subject: d.subject, body: d.body, list_id: d.listId });
      return raw.id;
    }
    return (await insertRow<{ id: string }>(tx, ctx, catalogue, CAMPAIGN, { name: d.name, subject: d.subject, body: d.body, list_id: d.listId, created_by: ctx.userId })).id;
  });
}

export async function deleteCampaign(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, CAMPAIGN, id));
}

const fill = (s: string, name: string | null) => s.replace(/\{name\}/g, name ?? "").replace(/[ \t]+\n/g, "\n");

/**
 * Email the campaign to everyone currently subscribed on its list, once. Each message carries a link to unsubscribe and an invisible open marker
 * (as a link, since mail is plain text). Messages go into the outbox and leave when it is delivered. Needs the send permission.
 */
export async function sendCampaign(ctx: Ctx, id: string, baseUrl: string): Promise<{ queued: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, CAMPAIGN, "send", null);
    const c = await getRow<{ id: string; subject: string; body: string; list_id: string; status: string; name: string }>(tx, ctx, catalogue, CAMPAIGN, id);
    if (c.status !== "draft") throw new UserError("This campaign was already sent.");
    const subs = (await tx.query("SELECT id, email, name FROM mm_subscriber WHERE list_id = $1 AND unsubscribed_at IS NULL ORDER BY email", [c.list_id])).rows as { id: string; email: string; name: string | null }[];
    if (!subs.length) throw new UserError("Nobody is subscribed to this list yet.");
    const base = baseUrl.replace(/\/+$/, "");
    for (const s of subs) {
      const token = `${ctx.tenantId}.${randomBytes(18).toString("base64url")}`;
      await tx.query("INSERT INTO mm_delivery (tenant_id, campaign_id, subscriber_id, token) VALUES ($1,$2,$3,$4)", [ctx.tenantId, id, s.id, token]);
      await queueMail(tx, ctx.tenantId, { to: s.email, subject: c.subject, text: `${fill(c.body, s.name)}\n\n--\nRead this online: ${base}/m/v/${token}\nTo stop receiving these emails: ${base}/m/u/${token}\n` });
    }
    await tx.query("UPDATE mm_campaign SET status = 'sent', sent_at = now() WHERE id = $1", [id]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'marketing.send',$3,$4,$5)", [ctx.tenantId, ctx.userId, CAMPAIGN, id, JSON.stringify({ recipients: subs.length })]);
    return { queued: subs.length };
  });
}

// ---------------------------------------------------------------- opens and unsubscribing (no sign-in)

function split(token: string): [string, string] | null {
  const i = token.indexOf(".");
  const t = token.slice(0, i);
  return i > 0 && UUID.test(t) && token.length > i + 1 ? [t, token] : null;
}

/** Note that a message was opened (the first time only). Never says whether the token was real. */
export async function recordOpen(token: string): Promise<void> {
  const p = split(token);
  if (!p) return;
  await withTenant(p[0], (tx) => tx.query("UPDATE mm_delivery SET opened_at = now() WHERE token = $1 AND opened_at IS NULL", [p[1]])).catch(() => undefined);
}

/** The message as one subscriber got it, for the "read this online" page. Opening it counts as an open; a wrong link gives nothing. */
export async function viewMessage(token: string): Promise<{ subject: string; body: string } | null> {
  const p = split(token);
  if (!p) return null;
  return withTenant(p[0], async (tx) => {
    const r = (await tx.query("SELECT c.subject, c.body, s.name FROM mm_delivery d JOIN mm_campaign c ON c.id = d.campaign_id JOIN mm_subscriber s ON s.id = d.subscriber_id WHERE d.token = $1", [p[1]])).rows[0];
    if (!r) return null;
    await tx.query("UPDATE mm_delivery SET opened_at = now() WHERE token = $1 AND opened_at IS NULL", [p[1]]);
    return { subject: r.subject as string, body: fill(r.body as string, r.name as string | null) };
  });
}

/** Who a link belongs to, for the confirmation page: the list name, or null for a wrong link. */
export async function viewUnsubscribe(token: string): Promise<{ list: string; email: string; already: boolean } | null> {
  const p = split(token);
  if (!p) return null;
  return withTenant(p[0], async (tx) => {
    const r = (await tx.query("SELECT l.name AS list, s.email, s.unsubscribed_at IS NOT NULL AS already FROM mm_delivery d JOIN mm_subscriber s ON s.id = d.subscriber_id JOIN mm_list l ON l.id = s.list_id WHERE d.token = $1", [p[1]])).rows[0];
    return (r as { list: string; email: string; already: boolean } | undefined) ?? null;
  });
}

/** Stop mail to this person on this list. Done by a button on the page, not by opening the link, so mail scanners do not unsubscribe people. */
export async function unsubscribe(token: string): Promise<boolean> {
  const p = split(token);
  if (!p) return false;
  return withTenant(p[0], async (tx) => {
    const r = await tx.query("UPDATE mm_subscriber s SET unsubscribed_at = COALESCE(s.unsubscribed_at, now()) FROM mm_delivery d WHERE d.token = $1 AND s.id = d.subscriber_id RETURNING 1", [p[1]]);
    return (r.rowCount ?? 0) > 0;
  });
}

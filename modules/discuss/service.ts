import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { check, uuid } from "@/platform/data/validate";
import { UserError, uniqueViolation } from "@/platform/errors";
import { assertCan, canActAt, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const CHANNEL = "discuss.channel";
const MESSAGE = "discuss.message";

export interface ChannelRow { id: string; kind: "channel" | "direct"; name: string; is_private: boolean; member: boolean; unread: number; members: number; last_at: string | null }
export interface MessageRow { id: string; author_id: string; author_name: string; body: string; created_at: string; mine: boolean }

const friendly = (err: unknown): never => {
  if (uniqueViolation(err) !== null) throw new UserError("A channel with that name already exists.");
  throw err;
};

/**
 * Everything the person may see: public channels (joined or not), the private channels and conversations they are in. A direct conversation is
 * named after the other person. `unread` counts what others posted since the person last read it.
 */
export async function listChannels(ctx: Ctx): Promise<ChannelRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, CHANNEL, "read");
    return (await tx.query(
      `SELECT c.id, c.kind, c.is_private,
              CASE WHEN c.kind = 'direct' THEN COALESCE((SELECT u.name FROM disc_member m2 JOIN app_user u ON u.id = m2.user_id WHERE m2.channel_id = c.id AND m2.user_id <> $1 LIMIT 1), 'Just you') ELSE c.name END AS name,
              (me.user_id IS NOT NULL) AS member,
              CASE WHEN me.user_id IS NULL THEN 0 ELSE (SELECT count(*)::int FROM disc_message x WHERE x.channel_id = c.id AND x.created_at > me.last_read_at AND x.author_id <> $1) END AS unread,
              (SELECT count(*)::int FROM disc_member m3 WHERE m3.channel_id = c.id) AS members,
              (SELECT max(created_at)::text FROM disc_message y WHERE y.channel_id = c.id) AS last_at
         FROM disc_channel c LEFT JOIN disc_member me ON me.channel_id = c.id AND me.user_id = $1
        WHERE (NOT c.is_private) OR me.user_id IS NOT NULL
        ORDER BY (c.kind = 'direct'), (me.user_id IS NULL), lower(COALESCE(c.name, '')), 3`,
      [ctx.userId],
    )).rows as ChannelRow[];
  });
}

async function assertMemberOrPublicTx(tx: Tx, ctx: Ctx, channelId: string): Promise<{ id: string; kind: string; is_private: boolean; member: boolean; name: string | null }> {
  const c = (await tx.query("SELECT c.id, c.kind, c.is_private, c.name, EXISTS (SELECT 1 FROM disc_member m WHERE m.channel_id = c.id AND m.user_id = $2) AS member FROM disc_channel c WHERE c.id = $1", [channelId, ctx.userId])).rows[0];
  if (!c || (c.is_private && !c.member)) throw new UserError("That conversation isn't available.");
  return c;
}

const channelInput = z.object({
  name: z.string().trim().min(1, "Give the channel a name.").max(60),
  isPrivate: z.boolean().optional(),
  memberIds: z.array(uuid()).max(200).optional(),
});

/** Start a channel. The person who starts it is in it; a private one also takes the people invited. */
export async function createChannel(ctx: Ctx, raw: z.input<typeof channelInput>): Promise<string> {
  const d = check(channelInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, CHANNEL, "create");
    const id = (await tx.query("INSERT INTO disc_channel (tenant_id, kind, name, is_private, created_by) VALUES ($1,'channel',$2,$3,$4) RETURNING id", [ctx.tenantId, d.name, d.isPrivate ?? false, ctx.userId])).rows[0].id as string;
    const people = [...new Set([ctx.userId, ...(d.isPrivate ? d.memberIds ?? [] : [])])];
    const ok = (await tx.query("SELECT count(*)::int AS n FROM app_user WHERE id = ANY($1::uuid[]) AND is_active", [people])).rows[0].n as number;
    if (ok !== people.length) throw new UserError("One of the people invited isn't available.");
    for (const u of people) await tx.query("INSERT INTO disc_member (tenant_id, channel_id, user_id) VALUES ($1,$2,$3)", [ctx.tenantId, id, u]);
    return id;
  }).catch(friendly);
}

/** Join a public channel, or (if already in a private one) add someone to it. */
export async function joinChannel(ctx: Ctx, channelId: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, CHANNEL, "read");
    const c = await assertMemberOrPublicTx(tx, ctx, channelId);
    if (c.kind === "direct") throw new UserError("You can't join a conversation between other people.");
    if (c.member) return;
    await tx.query("INSERT INTO disc_member (tenant_id, channel_id, user_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [ctx.tenantId, channelId, ctx.userId]);
  });
}

export async function addToChannel(ctx: Ctx, channelId: string, userId: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, CHANNEL, "write");
    const c = await assertMemberOrPublicTx(tx, ctx, channelId);
    if (c.kind === "direct") throw new UserError("A conversation between two people stays between them.");
    if (!c.member) throw new UserError("Join the channel first.");
    if (!(await tx.query("SELECT 1 FROM app_user WHERE id = $1 AND is_active", [userId])).rowCount) throw new UserError("That person isn't available.");
    await tx.query("INSERT INTO disc_member (tenant_id, channel_id, user_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [ctx.tenantId, channelId, userId]);
  });
}

export async function leaveChannel(ctx: Ctx, channelId: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, CHANNEL, "read");
    const c = await assertMemberOrPublicTx(tx, ctx, channelId);
    if (c.kind === "direct") throw new UserError("You can't leave a direct conversation.");
    await tx.query("DELETE FROM disc_member WHERE channel_id = $1 AND user_id = $2", [channelId, ctx.userId]);
  });
}

/** The conversation between you and one other person: found if it exists, made if not. */
export async function openDirect(ctx: Ctx, otherUserId: string): Promise<string> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, CHANNEL, "create");
    if (!(await tx.query("SELECT 1 FROM app_user WHERE id = $1 AND is_active", [otherUserId])).rowCount) throw new UserError("That person isn't available.");
    const key = [ctx.userId, otherUserId].sort().join(":");
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`disc-dm:${key}`]);
    const found = (await tx.query(
      `SELECT c.id FROM disc_channel c WHERE c.kind = 'direct'
          AND (SELECT count(*) FROM disc_member m WHERE m.channel_id = c.id) = $3::int
          AND (SELECT count(*) FROM disc_member m WHERE m.channel_id = c.id AND m.user_id IN ($1, $2)) = $3::int LIMIT 1`,
      [ctx.userId, otherUserId, ctx.userId === otherUserId ? 1 : 2],
    )).rows[0];
    if (found) return found.id as string;
    const id = (await tx.query("INSERT INTO disc_channel (tenant_id, kind, is_private, created_by) VALUES ($1,'direct',true,$2) RETURNING id", [ctx.tenantId, ctx.userId])).rows[0].id as string;
    for (const u of new Set([ctx.userId, otherUserId])) await tx.query("INSERT INTO disc_member (tenant_id, channel_id, user_id) VALUES ($1,$2,$3)", [ctx.tenantId, id, u]);
    return id;
  });
}

/** Say something. You must be in the channel: join a public one first, so who is in it is always what people chose. */
export async function postMessage(ctx: Ctx, channelId: string, body: string): Promise<MessageRow> {
  const text = check(z.string().trim().min(1, "Write something first.").max(4000, "That message is too long (4000 letters at most)."), body, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, MESSAGE, "create");
    const c = await assertMemberOrPublicTx(tx, ctx, channelId);
    if (!c.member) throw new UserError("Join the channel to write in it.");
    const m = (await tx.query("INSERT INTO disc_message (tenant_id, channel_id, author_id, body) VALUES ($1,$2,$3,$4) RETURNING id, author_id, body, created_at::text", [ctx.tenantId, channelId, ctx.userId, text])).rows[0];
    // What you wrote yourself is already read.
    await tx.query("UPDATE disc_member SET last_read_at = now() WHERE channel_id = $1 AND user_id = $2", [channelId, ctx.userId]);
    const u = (await tx.query("SELECT name FROM app_user WHERE id = $1", [ctx.userId])).rows[0].name as string;
    return { ...m, author_name: u, mine: true } as MessageRow;
  });
}

/** The latest messages of a conversation, oldest first. Reading marks it read for the person (if they are in it). */
export async function readChannel(ctx: Ctx, channelId: string, opts: { limit?: number } = {}): Promise<{ channel: ChannelRow; messages: MessageRow[] }> {
  const channel = (await listChannels(ctx)).find((c) => c.id === channelId);
  if (!channel) throw new UserError("That conversation isn't available.");
  const messages = await withTenant(ctx.tenantId, async (tx) => {
    const rows = (await tx.query(
      `SELECT * FROM (SELECT m.id, m.author_id, u.name AS author_name, m.body, m.created_at::text, (m.author_id = $2) AS mine
                        FROM disc_message m JOIN app_user u ON u.id = m.author_id WHERE m.channel_id = $1 ORDER BY m.created_at DESC, m.id DESC LIMIT $3) x ORDER BY created_at, id`,
      [channelId, ctx.userId, Math.min(opts.limit ?? 100, 300)],
    )).rows as MessageRow[];
    if (channel.member) await tx.query("UPDATE disc_member SET last_read_at = now() WHERE channel_id = $1 AND user_id = $2", [channelId, ctx.userId]);
    return rows;
  });
  return { channel: { ...channel, unread: 0 }, messages };
}

/** All unread messages across the person's conversations, for a badge. */
export async function unreadTotal(ctx: Ctx): Promise<number> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, CHANNEL, "read");
    return (await tx.query("SELECT count(*)::int AS n FROM disc_message x JOIN disc_member me ON me.channel_id = x.channel_id AND me.user_id = $1 WHERE x.created_at > me.last_read_at AND x.author_id <> $1", [ctx.userId])).rows[0].n as number;
  });
}

/** Managers remove a message that should not be there. */
export async function removeMessage(ctx: Ctx, messageId: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    if (!(await canActAt(tx, ctx, catalogue, CHANNEL, "moderate", null))) throw new UserError("Only a manager can remove messages.");
    await tx.query("DELETE FROM disc_message WHERE id = $1", [messageId]);
  });
}

export async function listPeople(ctx: Ctx): Promise<{ id: string; name: string }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, CHANNEL, "read");
    return (await tx.query("SELECT id, name FROM app_user WHERE is_active ORDER BY name")).rows as { id: string; name: string }[];
  });
}

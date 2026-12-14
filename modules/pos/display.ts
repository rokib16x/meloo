import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, insertRow, listRows } from "@/platform/data/crud";
import { check } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { assertCan, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const SESSION = "pos.session";
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What the customer sees. Amounts are text already formatted by the till. */
const state = z.object({
  lines: z.array(z.object({ name: z.string().max(200), qty: z.number(), amount: z.string().max(40) })).max(200),
  subtotal: z.string().max(40), tax: z.string().max(40), total: z.string().max(40),
  paid: z.object({ number: z.string().max(40), change: z.string().max(40), receiptPath: z.string().max(400).optional() }).optional(),
});
export type DisplayPayload = z.infer<typeof state>;

/** Make a link for a screen facing the customer, valid for the rest of the day. Returned once; it stops working when the shift is closed. */
export async function createDisplayLink(ctx: Ctx, sessionId: string): Promise<{ path: string }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SESSION, "read");
    const s = await tx.query("SELECT 1 FROM pos_session WHERE id = $1 AND status = 'open'", [sessionId]);
    if (!s.rowCount) throw new UserError("This shift is closed.");
    const secret = randomBytes(18).toString("base64url");
    await tx.query("INSERT INTO pos_display (tenant_id, session_id, token_hash, expires_at) VALUES ($1,$2,$3, now() + interval '16 hours')", [ctx.tenantId, sessionId, sha256(secret)]);
    return { path: `/pos/screen/${ctx.tenantId}.${secret}` };
  });
}

/** The till's current basket, for every screen linked to this shift. */
export async function pushDisplay(ctx: Ctx, sessionId: string, raw: unknown): Promise<void> {
  const d = check(state, raw, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SESSION, "read");
    await tx.query("UPDATE pos_display SET state = $1, updated_at = now() WHERE session_id = $2 AND expires_at > now()", [JSON.stringify(d), sessionId]);
  });
}

/** What a linked screen shows. The same "nothing" for a wrong or expired link or a closed shift. */
export async function readDisplay(token: string): Promise<{ company: string; state: DisplayPayload | null; slides: Pick<Slide, "title" | "body" | "image_url">[] } | null> {
  const [t, secret] = token.split(".");
  if (!t || !secret || !UUID.test(t)) return null;
  return withTenant(t, async (tx) => {
    const r = await tx.query(
      `SELECT d.state, (SELECT name FROM tenant) AS company FROM pos_display d JOIN pos_session s ON s.id = d.session_id
        WHERE d.token_hash = $1 AND d.expires_at > now() AND s.status = 'open'`,
      [sha256(secret)],
    );
    const row = r.rows[0] as { state: DisplayPayload | Record<string, never>; company: string } | undefined;
    if (!row) return null;
    return { company: row.company, state: "lines" in row.state ? (row.state as DisplayPayload) : null, slides: (await tx.query("SELECT title, body, image_url FROM pos_slide WHERE is_active ORDER BY position LIMIT 20")).rows };
  });
}

// ---- idle-screen slides
const SLIDE = "pos.slide";
export interface Slide { id: string; title: string; body: string; image_url: string | null; position: number }

const slideInput = z.object({
  title: z.string().trim().min(1, "Enter a title.").max(80),
  body: z.string().trim().max(300).default(""),
  imageUrl: z.union([z.literal(""), z.string().trim().url("Enter a full web address.").startsWith("https://", "The picture address must start with https://")]).transform((v) => v || null).default(""),
});

export async function listSlides(ctx: Ctx): Promise<Slide[]> {
  return withTenant(ctx.tenantId, (tx) => listRows<Slide>(tx, ctx, catalogue, SLIDE, { orderBy: "position", limit: 50 })).then((r) => r.rows);
}
export async function addSlide(ctx: Ctx, raw: { title: string; body?: string; imageUrl?: string }): Promise<void> {
  const d = check(slideInput, raw, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    const next = (await tx.query("SELECT COALESCE(max(position), 0) + 1 AS n FROM pos_slide")).rows[0].n as number;
    await insertRow(tx, ctx, catalogue, SLIDE, { title: d.title, body: d.body, image_url: d.imageUrl, position: next });
  });
}
export async function removeSlide(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, SLIDE, id));
}
/** What the customer screen cycles through when idle. Read inside the company's own context, for the signed-in till and the linked screen alike. */
export async function activeSlides(tenantId: string): Promise<Pick<Slide, "title" | "body" | "image_url">[]> {
  return withTenant(tenantId, async (tx) => (await tx.query("SELECT title, body, image_url FROM pos_slide WHERE is_active ORDER BY position LIMIT 20")).rows as Pick<Slide, "title" | "body" | "image_url">[]);
}

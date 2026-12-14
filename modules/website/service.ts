import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, insertRow, updateRow } from "@/platform/data/crud";
import { check } from "@/platform/data/validate";
import { UserError, uniqueViolation } from "@/platform/errors";
import { emit } from "@/platform/events";
import { queueMail } from "@/platform/mail/outbox";
import { assertCan, assertCanActAt, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const PAGE = "website.page";
const POST = "website.post";
const MESSAGE = "website.message";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface Page { id: string; slug: string; title: string; body: string; is_published: boolean; in_menu: boolean; seq: number; updated_at: string }
export interface Post { id: string; slug: string; title: string; summary: string | null; body: string; author_id: string; author_name: string; published_at: string | null; created_at: string }
export type ContactDestination = "messages" | "lead" | "ticket" | "both";
export interface Settings { site_title: string; contact_email: string | null; is_live: boolean; contact_destination: ContactDestination }
export interface Message { id: string; name: string; email: string; message: string; created_at: string; handled_at: string | null }

/** A web address part from a title: lower case, letters and digits, single dashes. */
export function slugify(s: string): string {
  return s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}

const friendly = (e: unknown): never => {
  if (uniqueViolation(e) !== null) throw new UserError("Something already uses that web address. Choose another.");
  throw e;
};

// ---------------------------------------------------------------- settings

export async function getSettings(ctx: Ctx): Promise<Settings> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PAGE, "read");
    return ((await tx.query("SELECT site_title, contact_email, is_live, contact_destination FROM web_setting")).rows[0] ?? { site_title: "Our company", contact_email: null, is_live: false, contact_destination: "lead" }) as Settings;
  });
}

/** Name the site, say where messages are emailed, and switch it on or off. Needs the "live" permission. */
export async function saveSettings(ctx: Ctx, input: { siteTitle: string; contactEmail?: string; isLive: boolean; contactDestination?: ContactDestination }): Promise<void> {
  const d = check(z.object({ siteTitle: z.string().trim().min(1, "Give the site a name.").max(100), contactEmail: z.string().trim().max(200).optional().transform((v) => v || null).refine((v) => v === null || EMAIL.test(v), "Enter a valid email address."), isLive: z.boolean(), contactDestination: z.enum(["messages", "lead", "ticket", "both"]).optional() }), input, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, PAGE, "live", null);
    await tx.query(
      "INSERT INTO web_setting (tenant_id, site_title, contact_email, is_live, contact_destination) VALUES ($1,$2,$3,$4,COALESCE($5,'lead')) ON CONFLICT (tenant_id) DO UPDATE SET site_title = EXCLUDED.site_title, contact_email = EXCLUDED.contact_email, is_live = EXCLUDED.is_live, contact_destination = COALESCE($5, web_setting.contact_destination)",
      [ctx.tenantId, d.siteTitle, d.contactEmail ?? null, d.isLive, d.contactDestination ?? null],
    );
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'website.settings',$3,$4,$5)", [ctx.tenantId, ctx.userId, PAGE, ctx.tenantId, JSON.stringify({ live: d.isLive })]);
  });
}

// ---------------------------------------------------------------- pages

const pageInput = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(1, "Give the page a title.").max(160),
  slug: z.string().trim().optional(),
  body: z.string().max(100000, "That page is too long.").optional(),
  isPublished: z.boolean().optional(),
  inMenu: z.boolean().optional(),
  seq: z.coerce.number().int().min(0).max(10000).optional(),
});

export async function savePage(ctx: Ctx, raw: z.input<typeof pageInput>): Promise<Page> {
  const d = check(pageInput, raw, UserError);
  const slug = slugify(d.slug || d.title);
  if (!slug) throw new UserError("The web address needs letters or digits.");
  if (["blog", "contact"].includes(slug)) throw new UserError(`"${slug}" is used by the site itself. Choose another web address.`);
  const v = { slug, title: d.title, ...(d.body !== undefined ? { body: d.body } : {}), ...(d.isPublished !== undefined ? { is_published: d.isPublished } : {}), ...(d.inMenu !== undefined ? { in_menu: d.inMenu } : {}), ...(d.seq !== undefined ? { seq: d.seq } : {}) };
  return withTenant(ctx.tenantId, (tx) => (d.id ? updateRow<Page>(tx, ctx, catalogue, PAGE, d.id, v) : insertRow<Page>(tx, ctx, catalogue, PAGE, v))).catch(friendly);
}

export const deletePage = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, PAGE, id));

export async function listPages(ctx: Ctx): Promise<Page[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PAGE, "read");
    return (await tx.query("SELECT id, slug, title, body, is_published, in_menu, seq, updated_at::text FROM web_page ORDER BY seq, title")).rows as Page[];
  });
}

// ---------------------------------------------------------------- blog

const postInput = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(1, "Give the post a title.").max(160),
  slug: z.string().trim().optional(),
  summary: z.string().trim().max(400).optional().transform((v) => v || null),
  body: z.string().max(100000, "That post is too long.").optional(),
  publish: z.boolean().optional(),
});

/** Write or change a post. Publishing stamps the day it goes public (kept if it was already public); un-publishing makes it a draft again. */
export async function savePost(ctx: Ctx, raw: z.input<typeof postInput>): Promise<Post> {
  const d = check(postInput, raw, UserError);
  const slug = slugify(d.slug || d.title).slice(0, 80);
  if (!slug) throw new UserError("The web address needs letters or digits.");
  const id = await withTenant(ctx.tenantId, async (tx) => {
    const v: Record<string, unknown> = { slug, title: d.title, summary: d.summary ?? null, ...(d.body !== undefined ? { body: d.body } : {}) };
    // The database's clock, not this server's: the public pages compare with now(), and the two clocks can differ by a little.
    const dbNow = async () => (await tx.query("SELECT now() AS n")).rows[0].n as Date;
    if (d.id) {
      if (d.publish !== undefined) {
        const cur = (await tx.query("SELECT published_at FROM web_post WHERE id = $1", [d.id])).rows[0];
        v.published_at = d.publish ? (cur?.published_at ?? (await dbNow())) : null;
      }
      return (await updateRow<{ id: string }>(tx, ctx, catalogue, POST, d.id, v)).id;
    }
    return (await insertRow<{ id: string }>(tx, ctx, catalogue, POST, { ...v, author_id: ctx.userId, published_at: d.publish ? await dbNow() : null })).id;
  }).catch(friendly);
  return (await listPosts(ctx)).find((p) => p.id === id)!;
}

export const deletePost = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, POST, id));

export async function listPosts(ctx: Ctx): Promise<Post[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, POST, "read");
    return (await tx.query("SELECT p.id, p.slug, p.title, p.summary, p.body, p.author_id, u.name AS author_name, p.published_at::text, p.created_at::text FROM web_post p JOIN app_user u ON u.id = p.author_id ORDER BY COALESCE(p.published_at, p.created_at) DESC")).rows as Post[];
  });
}

// ---------------------------------------------------------------- messages

export async function listMessages(ctx: Ctx): Promise<Message[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, MESSAGE, "read");
    return (await tx.query("SELECT id, name, email, message, created_at::text, handled_at::text FROM web_message ORDER BY (handled_at IS NOT NULL), created_at DESC LIMIT 500")).rows as Message[];
  });
}

export async function markMessageHandled(ctx: Ctx, id: string, handled: boolean): Promise<void> {
  await withTenant(ctx.tenantId, (tx) => updateRow(tx, ctx, catalogue, MESSAGE, id, { handled_at: handled ? new Date().toISOString() : null }));
}

// ---------------------------------------------------------------- the public site (no sign-in)

export interface PublicSite { tenantId: string; title: string; menu: { slug: string; title: string }[] }

/** The site of the company with this web name, or null when it is not switched on (or there is no such company). */
export async function publicSite(tenantId: string | null): Promise<PublicSite | null> {
  if (!tenantId) return null;
  return withTenant(tenantId, async (tx) => {
    const s = (await tx.query("SELECT site_title FROM web_setting WHERE is_live")).rows[0];
    if (!s) return null;
    const menu = (await tx.query("SELECT slug, title FROM web_page WHERE is_published AND in_menu ORDER BY seq, title")).rows as { slug: string; title: string }[];
    return { tenantId, title: s.site_title as string, menu };
  }).catch(() => null);
}

export async function publicPage(tenantId: string, slug: string): Promise<{ title: string; body: string } | null> {
  return withTenant(tenantId, async (tx) => ((await tx.query("SELECT p.title, p.body FROM web_page p WHERE p.slug = $1 AND p.is_published AND EXISTS (SELECT 1 FROM web_setting WHERE is_live)", [slug])).rows[0] as { title: string; body: string } | undefined) ?? null);
}

/** The first published page in the menu order, shown as the home page. */
export async function publicHome(tenantId: string): Promise<{ slug: string; title: string; body: string } | null> {
  return withTenant(tenantId, async (tx) => ((await tx.query("SELECT slug, title, body FROM web_page WHERE is_published ORDER BY seq, title LIMIT 1")).rows[0] as { slug: string; title: string; body: string } | undefined) ?? null);
}

export async function publicPosts(tenantId: string): Promise<{ slug: string; title: string; summary: string | null; published_at: string }[]> {
  return withTenant(tenantId, async (tx) => (await tx.query("SELECT slug, title, summary, published_at::text FROM web_post WHERE published_at IS NOT NULL AND published_at <= now() AND EXISTS (SELECT 1 FROM web_setting WHERE is_live) ORDER BY published_at DESC LIMIT 100")).rows as { slug: string; title: string; summary: string | null; published_at: string }[]);
}

export async function publicPost(tenantId: string, slug: string): Promise<{ title: string; body: string; published_at: string; author: string } | null> {
  return withTenant(tenantId, async (tx) => ((await tx.query("SELECT p.title, p.body, p.published_at::text, u.name AS author FROM web_post p JOIN app_user u ON u.id = p.author_id WHERE p.slug = $1 AND p.published_at IS NOT NULL AND p.published_at <= now() AND EXISTS (SELECT 1 FROM web_setting WHERE is_live)", [slug])).rows[0] as { title: string; body: string; published_at: string; author: string } | undefined) ?? null);
}

/** A visitor's message from the contact form: kept in the app, and emailed to the contact address when one is set. */
export async function sendContactMessage(tenantId: string, input: { name: string; email: string; message: string }): Promise<void> {
  const d = check(z.object({ name: z.string().trim().min(1, "Enter your name.").max(120), email: z.string().trim().max(200).refine((v) => EMAIL.test(v), "Enter a valid email address."), message: z.string().trim().min(1, "Write your message.").max(4000) }), input, UserError);
  await withTenant(tenantId, async (tx) => {
    const s = (await tx.query("SELECT contact_email, contact_destination FROM web_setting WHERE is_live")).rows[0];
    if (!s) throw new UserError("This site isn't available.");
    const msg = (await tx.query("INSERT INTO web_message (tenant_id, name, email, message) VALUES ($1,$2,$3,$4) RETURNING id", [tenantId, d.name, d.email, d.message])).rows[0];
    // Nobody is signed in, so apps that react (a lead in the CRM) act as the company's first user.
    const first = (await tx.query("SELECT id FROM app_user WHERE is_active ORDER BY created_at, id LIMIT 1")).rows[0];
    if (first) await emit(tx, { tenantId, userId: first.id as string }, "website.message", { messageId: msg.id as string, name: d.name, email: d.email, message: d.message, destination: (s.contact_destination as ContactDestination | undefined) ?? "lead" });
    if (s.contact_email) await queueMail(tx, tenantId, { to: s.contact_email as string, subject: `Message from ${d.name} on your website`, text: `${d.name} (${d.email}) wrote:\n\n${d.message}\n` });
  });
}

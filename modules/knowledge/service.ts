import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { check, uuid } from "@/platform/data/validate";
import { UserError, pgCode } from "@/platform/errors";
import { assertCan, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const ART = "knowledge.article";

export interface Article { id: string; title: string; body: string; parent_id: string | null; seq: number; is_published: boolean; author_id: string; created_at: string; updated_at: string }
export interface ArticleRow extends Article { author_name: string | null; favourite: boolean; children: number }
export interface TreeNode { id: string; title: string; parent_id: string | null; is_published: boolean; depth: number; favourite: boolean }

const optId = z.union([uuid(), z.literal(""), z.null()]).transform((v) => v || null).optional();
const articleInput = z.object({
  title: z.string().trim().min(1, "Give the article a title.").max(200),
  body: z.string().max(100000, "That article is too long.").optional(),
  parentId: optId,
  seq: z.number().int().min(0).max(100000).optional(),
});
export type ArticleInput = z.input<typeof articleInput>;
const cols = (d: Partial<z.output<typeof articleInput>>) => {
  const c: Record<string, unknown> = {};
  const set = (k: string, v: unknown) => { if (v !== undefined) c[k] = v; };
  set("title", d.title); set("body", d.body); set("parent_id", d.parentId); set("seq", d.seq);
  return c;
};

export async function createArticle(ctx: Ctx, raw: ArticleInput): Promise<Article> {
  const d = check(articleInput, raw, UserError);
  return withTenant(ctx.tenantId, (tx) => insertRow<Article>(tx, ctx, catalogue, ART, { ...cols(d), author_id: ctx.userId }));
}

export async function updateArticle(ctx: Ctx, id: string, raw: Partial<ArticleInput>): Promise<Article> {
  const d = check(articleInput.partial(), raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    if (d.parentId) {
      const loop = await tx.query("WITH RECURSIVE below AS (SELECT id FROM kb_article WHERE id = $1 UNION ALL SELECT a.id FROM kb_article a JOIN below b ON a.parent_id = b.id) SELECT 1 FROM below WHERE id = $2", [id, d.parentId]);
      if (loop.rowCount) throw new UserError("An article can't be placed inside itself.");
    }
    const before = await getRow<Article>(tx, ctx, catalogue, ART, id);
    const next = await updateRow<Article>(tx, ctx, catalogue, ART, id, cols(d));
    // The version that was just replaced stays available, unless nothing about the text changed. Only the newest 50 are kept.
    if (next.title !== before.title || next.body !== before.body) {
      await tx.query("INSERT INTO kb_revision (tenant_id, article_id, title, body, saved_at, replaced_by) VALUES ($1,$2,$3,$4,$5,$6)", [ctx.tenantId, id, before.title, before.body, before.updated_at, ctx.userId]);
      await tx.query("DELETE FROM kb_revision WHERE article_id = $1 AND id NOT IN (SELECT id FROM kb_revision WHERE article_id = $1 ORDER BY replaced_at DESC, id LIMIT 50)", [id]);
    }
    return next;
  });
}

/** Publishing shows the article to every reader; unpublishing makes it a draft again. Authors only. */
export async function setPublished(ctx: Ctx, id: string, published: boolean): Promise<Article> {
  return withTenant(ctx.tenantId, (tx) => updateRow<Article>(tx, ctx, catalogue, ART, id, { is_published: published }));
}

export async function deleteArticle(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const n = Number((await tx.query("SELECT count(*) AS n FROM kb_article WHERE parent_id = $1", [id])).rows[0].n);
    if (n > 0) throw new UserError("This article has sub-articles. Move or delete them first.");
    await deleteRow(tx, ctx, catalogue, ART, id);
  }).catch((e) => {
    if (pgCode(e) === "23503") throw new UserError("That article is still in use.");
    throw e;
  });
}

export async function toggleFavourite(ctx: Ctx, id: string): Promise<boolean> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getRow<Article>(tx, ctx, catalogue, ART, id); // must be able to read it
    const del = await tx.query("DELETE FROM kb_favourite WHERE user_id = $1 AND article_id = $2", [ctx.userId, id]);
    if (del.rowCount) return false;
    await tx.query("INSERT INTO kb_favourite (tenant_id, user_id, article_id) VALUES ($1,$2,$3)", [ctx.tenantId, ctx.userId, id]);
    return true;
  });
}

/** Every article the person may read, as a flat list in tree order with its depth. */
export async function articleTree(ctx: Ctx): Promise<TreeNode[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ART, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ART, "read");
    const params = [...scope.params, ctx.userId];
    // An article whose parent is hidden from this person (a draft) is shown at the top so it isn't lost.
    return (await tx.query(
      `WITH RECURSIVE a AS (SELECT * FROM kb_article WHERE ${scope.sql}),
       t AS (
         SELECT id, title, parent_id, is_published, seq, 0 AS depth, ARRAY[lpad(seq::text, 6, '0') || lower(title)] AS ord FROM a WHERE parent_id IS NULL OR parent_id NOT IN (SELECT id FROM a)
         UNION ALL SELECT c.id, c.title, c.parent_id, c.is_published, c.seq, t.depth + 1, t.ord || (lpad(c.seq::text, 6, '0') || lower(c.title)) FROM a c JOIN t ON c.parent_id = t.id
       )
       SELECT t.id, t.title, t.parent_id, t.is_published, t.depth, EXISTS (SELECT 1 FROM kb_favourite f WHERE f.article_id = t.id AND f.user_id = $${params.length}) AS favourite FROM t ORDER BY t.ord`,
      params,
    )).rows as TreeNode[];
  });
}

export async function getArticle(ctx: Ctx, id: string): Promise<ArticleRow> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ART, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ART, "read");
    const r = await tx.query(
      `SELECT a.id, a.title, a.body, a.parent_id, a.seq, a.is_published, a.author_id, a.created_at::text, a.updated_at::text, u.name AS author_name,
              EXISTS (SELECT 1 FROM kb_favourite f WHERE f.article_id = a.id AND f.user_id = $${scope.params.length + 2}) AS favourite,
              (SELECT count(*)::int FROM kb_article c WHERE c.parent_id = a.id) AS children
         FROM (SELECT * FROM kb_article WHERE ${scope.sql}) a LEFT JOIN app_user u ON u.id = a.author_id WHERE a.id = $${scope.params.length + 1}`,
      [...scope.params, id, ctx.userId],
    );
    if (!r.rows[0]) throw new UserError("That article doesn't exist.");
    return r.rows[0] as ArticleRow;
  });
}

export async function searchArticles(ctx: Ctx, q: string): Promise<{ id: string; title: string; snippet: string; is_published: boolean }[]> {
  const term = q.trim();
  if (!term) return [];
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ART, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ART, "read");
    const p = `$${scope.params.length + 1}`;
    return (await tx.query(
      `SELECT id, title, is_published, CASE WHEN body ILIKE ${p} THEN substr(body, greatest(position(lower($${scope.params.length + 2}) in lower(body)) - 40, 1), 140) ELSE substr(body, 1, 140) END AS snippet
         FROM kb_article WHERE ${scope.sql} AND (title ILIKE ${p} OR body ILIKE ${p}) ORDER BY (title ILIKE ${p}) DESC, title LIMIT 30`,
      [...scope.params, `%${term.replace(/[\\%_]/g, "\\$&")}%`, term],
    )).rows;
  });
}

export async function favouriteArticles(ctx: Ctx): Promise<{ id: string; title: string }[]> {
  return (await articleTree(ctx)).filter((n) => n.favourite).map((n) => ({ id: n.id, title: n.title }));
}

// ---------------------------------------------------------------- light formatting

export type Block = { kind: "h2"; text: string } | { kind: "h3"; text: string } | { kind: "p"; text: string } | { kind: "ul"; items: string[] } | { kind: "ol"; items: string[] };

/** Turns article text into blocks: "# " and "## " headings, "- " bullets, "1. " numbered items, blank-line separated paragraphs. Nothing else is interpreted. */
export function parseBlocks(body: string): Block[] {
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) { out.push({ kind: "p", text: para.join(" ") }); para = []; } };
  for (const raw of body.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    const h = /^(#{1,2})\s+(.*)$/.exec(line);
    const ul = /^\s*[-*]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (!line.trim()) { flush(); continue; }
    if (h) { flush(); out.push({ kind: h[1] === "#" ? "h2" : "h3", text: h[2]!.trim() }); continue; }
    const item = ul ?? ol;
    if (item) {
      flush();
      const kind: "ul" | "ol" = ul ? "ul" : "ol";
      const last = out[out.length - 1];
      if (last && (last.kind === "ul" || last.kind === "ol") && last.kind === kind) last.items.push(item[1]!.trim());
      else out.push({ kind, items: [item[1]!.trim()] });
      continue;
    }
    para.push(line.trim());
  }
  flush();
  return out;
}

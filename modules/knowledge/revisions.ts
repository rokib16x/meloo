import { withTenant } from "@/platform/db/tx";
import { getRow } from "@/platform/data/crud";
import { UserError } from "@/platform/errors";
import type { Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { updateArticle, type Article } from "./service";

const ART = "knowledge.article";

export interface Revision { id: string; title: string; body: string; saved_at: string; replaced_by_name: string; replaced_at: string }

/** The earlier versions of an article, newest first. Anyone who may read the article may read its history. */
export async function listRevisions(ctx: Ctx, articleId: string): Promise<Revision[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getRow(tx, ctx, catalogue, ART, articleId);
    return (await tx.query(
      `SELECT r.id, r.title, r.body, r.saved_at::text, u.name AS replaced_by_name, r.replaced_at::text
         FROM kb_revision r JOIN app_user u ON u.id = r.replaced_by WHERE r.article_id = $1 ORDER BY r.replaced_at DESC, r.id`,
      [articleId],
    )).rows as Revision[];
  });
}

/** Put an earlier version back. The text being replaced becomes a version of its own, so a restore can itself be undone. */
export async function restoreRevision(ctx: Ctx, articleId: string, revisionId: string): Promise<Article> {
  const rev = await withTenant(ctx.tenantId, async (tx) => {
    await getRow(tx, ctx, catalogue, ART, articleId);
    return (await tx.query("SELECT title, body FROM kb_revision WHERE id = $1 AND article_id = $2", [revisionId, articleId])).rows[0] as { title: string; body: string } | undefined;
  });
  if (!rev) throw new UserError("That version doesn't exist.");
  return updateArticle(ctx, articleId, { title: rev.title, body: rev.body });
}

import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { getRow } from "@/platform/data/crud";
import { check } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { fileStore } from "@/platform/files/store";
import { assertCanActAt, assertRowAccess, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const DOC = "documents.document";
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ShareRow { id: string; expires_at: string; max_downloads: number | null; downloads: number; created_by_name: string; created_at: string; revoked_at: string | null; last_download_at: string | null; live: boolean }

const input = z.object({ days: z.coerce.number().int().min(1, "Choose at least one day.").max(90, "A link can last at most 90 days."), maxDownloads: z.union([z.coerce.number().int().min(1).max(10000), z.literal(""), z.null(), z.undefined()]).transform((v) => (v === "" || v === null || v === undefined ? null : v)).optional() });

/** Make a link anyone can use to download the document's newest file. Whoever may change the document and holds the share permission may do it. The link is returned once. */
export async function shareDocument(ctx: Ctx, docId: string, raw: { days: number | string; maxDownloads?: number | string | null }): Promise<{ path: string; days: number }> {
  const d = check(input, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, DOC, "share", null);
    await assertRowAccess(tx, ctx, catalogue, DOC, "write", docId);
    const doc = await getRow<{ trashed_at: string | null }>(tx, ctx, catalogue, DOC, docId);
    if (doc.trashed_at) throw new UserError("A document in the trash can't be shared.");
    const has = await tx.query("SELECT 1 FROM file WHERE entity = $1 AND record_id = $2 AND deleted_at IS NULL LIMIT 1", [DOC, docId]);
    if (!has.rowCount) throw new UserError("Attach a file to the document first.");
    const secret = randomBytes(24).toString("base64url");
    await tx.query("INSERT INTO doc_share (tenant_id, document_id, token_hash, expires_at, max_downloads, created_by) VALUES ($1,$2,$3, now() + make_interval(days => $4), $5, $6)", [ctx.tenantId, docId, sha256(secret), d.days, d.maxDownloads, ctx.userId]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'document.share',$3,$4,$5)", [ctx.tenantId, ctx.userId, DOC, docId, JSON.stringify({ days: d.days, maxDownloads: d.maxDownloads })]);
    return { path: `/d/${ctx.tenantId}.${secret}`, days: d.days };
  });
}

export async function listShares(ctx: Ctx, docId: string): Promise<ShareRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getRow(tx, ctx, catalogue, DOC, docId);
    return (await tx.query(
      `SELECT s.id, s.expires_at::text, s.max_downloads, s.downloads, u.name AS created_by_name, s.created_at::text, s.revoked_at::text, s.last_download_at::text,
              (s.revoked_at IS NULL AND s.expires_at > now() AND (s.max_downloads IS NULL OR s.downloads < s.max_downloads)) AS live
         FROM doc_share s JOIN app_user u ON u.id = s.created_by WHERE s.document_id = $1 ORDER BY s.created_at DESC`,
      [docId],
    )).rows as ShareRow[];
  });
}

export async function revokeShare(ctx: Ctx, shareId: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, DOC, "share", null);
    const s = (await tx.query("SELECT document_id FROM doc_share WHERE id = $1", [shareId])).rows[0];
    if (!s) throw new UserError("That link doesn't exist.");
    await assertRowAccess(tx, ctx, catalogue, DOC, "write", s.document_id);
    await tx.query("UPDATE doc_share SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL", [shareId]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id) VALUES ($1,$2,'document.share_revoke',$3,$4)", [ctx.tenantId, ctx.userId, DOC, s.document_id]);
  });
}

function split(token: string): [string, string] | null {
  const [t, s] = token.split(".");
  return t && s && UUID.test(t) ? [t, s] : null;
}

export interface SharedDocument { company: string; name: string; file_name: string; mime: string; size_bytes: number }

/** What a visitor sees before downloading. The same "nothing" for a wrong, expired, used-up or revoked link, or a trashed document. */
export async function viewSharedDocument(token: string): Promise<SharedDocument | null> {
  const p = split(token);
  if (!p) return null;
  return withTenant(p[0], async (tx) => {
    const r = await tx.query(
      `SELECT d.name, f.name AS file_name, f.mime, f.size_bytes, (SELECT name FROM tenant) AS company
         FROM doc_share s JOIN doc_document d ON d.id = s.document_id
         JOIN LATERAL (SELECT name, mime, size_bytes FROM file WHERE entity = 'documents.document' AND record_id = d.id AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1) f ON true
        WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now() AND (s.max_downloads IS NULL OR s.downloads < s.max_downloads) AND d.trashed_at IS NULL`,
      [sha256(p[1])],
    );
    return (r.rows[0] as SharedDocument | undefined) ?? null;
  });
}

/** Count one download and return the bytes, or null when the link is no good. The count is taken before the bytes are read, so a used-up link cannot be raced. */
export async function downloadSharedDocument(token: string): Promise<{ name: string; mime: string; data: Buffer } | null> {
  const p = split(token);
  if (!p) return null;
  const f = await withTenant(p[0], async (tx) => {
    const r = await tx.query(
      `UPDATE doc_share s SET downloads = s.downloads + 1, last_download_at = now() FROM doc_document d
        WHERE s.token_hash = $1 AND d.id = s.document_id AND s.revoked_at IS NULL AND s.expires_at > now() AND (s.max_downloads IS NULL OR s.downloads < s.max_downloads) AND d.trashed_at IS NULL
        RETURNING s.document_id`,
      [sha256(p[1])],
    );
    const docId = r.rows[0]?.document_id as string | undefined;
    if (!docId) return null;
    const file = (await tx.query("SELECT name, mime, storage_key FROM file WHERE entity = 'documents.document' AND record_id = $1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1", [docId])).rows[0];
    return (file as { name: string; mime: string; storage_key: string } | undefined) ?? null;
  });
  if (!f) return null;
  return { name: f.name, mime: f.mime, data: await fileStore().get(f.storage_key) };
}

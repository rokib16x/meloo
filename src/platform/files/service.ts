import { createHash, randomUUID } from "node:crypto";
import type { Catalogue } from "../modules/catalogue";
import { withTenant } from "../db/tx";
import type { Tx } from "../db/pool";
import { scanUpload } from "./scan";
import { assertCan, assertRowAccess, ForbiddenError, scopedWhere, type Ctx } from "../security/authorize";
import { fileStore } from "./store";
import { ALLOWED, contentMatches, extOf, sanitizeName } from "./types";

export class FileError extends Error {}

export interface FileRow { id: string; entity: string; record_id: string; name: string; mime: string; size_bytes: number; uploaded_by: string; uploader: string | null; created_at: string }

export const MAX_BYTES = (): number => Number(process.env.MELOO_MAX_UPLOAD_MB ?? 10) * 1024 * 1024;
export const QUOTA_BYTES = (): number => Number(process.env.MELOO_FILES_QUOTA_MB ?? 1000) * 1024 * 1024;

/** May this person see the record the file belongs to? (Reading a file is reading its record: same permission, same outlet scope, same record rules.) */
async function assertCanReadRecord(tx: Tx, ctx: Ctx, cat: Catalogue, entity: string, recordId: string): Promise<void> {
  const table = cat.entityTable(entity);
  if (!table) throw new FileError("That kind of record doesn't exist.");
  await assertCan(tx, ctx, cat, entity, "read");
  const where = await scopedWhere(tx, ctx, cat, entity, "read", 2);
  const r = await tx.query(`SELECT 1 FROM "${table}" WHERE id = $1 AND ${where.sql}`, [recordId, ...where.params]);
  if (r.rowCount !== 1) throw new ForbiddenError(entity, "read");
}

export async function listFiles(ctx: Ctx, cat: Catalogue, entity: string, recordId: string): Promise<FileRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanReadRecord(tx, ctx, cat, entity, recordId);
    const r = await tx.query(
      `SELECT f.id, f.entity, f.record_id, f.name, f.mime, f.size_bytes::int AS size_bytes, f.uploaded_by, u.name AS uploader, f.created_at::text AS created_at
         FROM file f LEFT JOIN app_user u ON u.id = f.uploaded_by WHERE f.entity = $1 AND f.record_id = $2 AND f.deleted_at IS NULL ORDER BY f.created_at DESC`,
      [entity, recordId],
    );
    return r.rows;
  });
}

/**
 * Attach a file to a record. Needs permission to change that record. The name is cleaned, the type must be on the allowed list
 * and the content must really be that type, the size and the company's total are limited. The bytes are stored first and
 * removed again if recording them fails, so no file is ever left without an index row (or the reverse).
 */
export async function attachFile(ctx: Ctx, cat: Catalogue, input: { entity: string; recordId: string; name: string; data: Buffer }): Promise<FileRow> {
  const name = sanitizeName(input.name);
  const ext = extOf(name);
  const type = ALLOWED.find((t) => t.ext === ext);
  if (!type) throw new FileError(`Files of this kind can't be uploaded. Allowed: ${[...new Set(ALLOWED.map((t) => t.ext))].join(", ")}.`);
  if (input.data.length === 0) throw new FileError("That file is empty.");
  if (input.data.length > MAX_BYTES()) throw new FileError(`That file is too big. The limit is ${MAX_BYTES() / 1024 / 1024} MB.`);
  if (!contentMatches(ext, input.data)) throw new FileError("The content doesn't match the file's type.");
  if ((await scanUpload(input.data)) === "infected") throw new FileError("That file was refused by the virus scan.");

  const key = `${ctx.tenantId}/${randomUUID()}`;
  let stored = false;
  try {
    return await withTenant(ctx.tenantId, async (tx) => {
      if (!cat.entityTable(input.entity)) throw new FileError("That kind of record doesn't exist.");
      await assertRowAccess(tx, ctx, cat, input.entity, "write", input.recordId);
      const used = Number((await tx.query("SELECT COALESCE(sum(size_bytes), 0)::bigint AS n FROM file WHERE deleted_at IS NULL")).rows[0].n);
      if (used + input.data.length > QUOTA_BYTES()) throw new FileError("Your company has used all its file storage. Remove old files first.");
      await fileStore().put(key, input.data);
      stored = true;
      const sha = createHash("sha256").update(input.data).digest("hex");
      const r = await tx.query(
        "INSERT INTO file (tenant_id, entity, record_id, name, mime, size_bytes, sha256, storage_key, uploaded_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id",
        [ctx.tenantId, input.entity, input.recordId, name, type.mime, input.data.length, sha, key, ctx.userId],
      );
      await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'file.attached',$3,$4,$5)", [ctx.tenantId, ctx.userId, input.entity, input.recordId, JSON.stringify({ name, size: input.data.length })]);
      const row = (await tx.query("SELECT f.id, f.entity, f.record_id, f.name, f.mime, f.size_bytes::int AS size_bytes, f.uploaded_by, u.name AS uploader, f.created_at::text AS created_at FROM file f LEFT JOIN app_user u ON u.id = f.uploaded_by WHERE f.id = $1", [r.rows[0].id])).rows[0];
      return row as FileRow;
    });
  } catch (err) {
    if (stored) await fileStore().remove(key).catch(() => undefined);
    throw err;
  }
}

export interface Download { name: string; mime: string; inline: boolean; data: Buffer }

/** The bytes of a file, if the person may read the record it is attached to. */
export async function readFile(ctx: Ctx, cat: Catalogue, id: string): Promise<Download> {
  const f = await withTenant(ctx.tenantId, async (tx) => {
    const r = (await tx.query("SELECT entity, record_id, name, mime, storage_key FROM file WHERE id = $1 AND deleted_at IS NULL", [id])).rows[0];
    if (!r) throw new FileError("That file doesn't exist.");
    await assertCanReadRecord(tx, ctx, cat, r.entity, r.record_id);
    return r as { name: string; mime: string; storage_key: string };
  });
  const type = ALLOWED.find((t) => t.mime === f.mime);
  return { name: f.name, mime: f.mime, inline: !!type?.inline, data: await fileStore().get(f.storage_key) };
}

/** Remove a file from view (needs permission to change the record). The bytes are deleted later by the clean-up job. */
export async function removeFile(ctx: Ctx, cat: Catalogue, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const r = (await tx.query("SELECT entity, record_id, name FROM file WHERE id = $1 AND deleted_at IS NULL", [id])).rows[0];
    if (!r) throw new FileError("That file doesn't exist.");
    await assertRowAccess(tx, ctx, cat, r.entity, "write", r.record_id);
    await tx.query("UPDATE file SET deleted_at = now() WHERE id = $1", [id]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'file.removed',$3,$4,$5)", [ctx.tenantId, ctx.userId, r.entity, r.record_id, JSON.stringify({ name: r.name })]);
  });
}

/** Delete the bytes of files removed more than a week ago. Run by the maintenance job. */
export async function purgeRemovedFiles(tenantId: string): Promise<number> {
  const rows = await withTenant(tenantId, async (tx) => (await tx.query("SELECT id, storage_key FROM file WHERE deleted_at < now() - interval '7 days'")).rows);
  for (const r of rows) {
    // A receipt copied onto the parts of a split claim shares its bytes: keep them while another row still points at them.
    const shared = await withTenant(tenantId, async (tx) => (await tx.query("SELECT 1 FROM file WHERE storage_key = $1 AND id <> $2 LIMIT 1", [r.storage_key, r.id])).rowCount);
    if (!shared) await fileStore().remove(r.storage_key);
    await withTenant(tenantId, (tx) => tx.query("DELETE FROM file WHERE id = $1", [r.id]));
  }
  return rows.length;
}

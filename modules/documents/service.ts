import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { check, uuid } from "@/platform/data/validate";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import { assertCan, assertCanActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const DOC = "documents.document";
const FOLDER = "documents.folder";

export interface Folder { id: string; name: string; parent_id: string | null }
export interface FolderRow extends Folder { path: string; depth: number; documents: number }
export interface Doc { id: string; name: string; folder_id: string | null; description: string | null; tags: string[]; owner_id: string; trashed_at: string | null; created_at: string; updated_at: string }
export interface DocRow extends Doc { folder_name: string | null; owner_name: string | null; file_id: string | null; file_name: string | null; file_mime: string | null; file_size: number | null; file_at: string | null; versions: number }

const friendly = (err: unknown): never => {
  if (uniqueViolation(err) !== null) throw new UserError("A folder with that name is already there.");
  if (pgCode(err) === "23503") throw new UserError("That is still in use.");
  throw err;
};

// ---------------------------------------------------------------- folders

export async function listFolders(ctx: Ctx): Promise<FolderRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, FOLDER, "read");
    return (await tx.query(
      `WITH RECURSIVE t AS (
         SELECT id, name, parent_id, name AS path, 0 AS depth FROM doc_folder WHERE parent_id IS NULL
         UNION ALL SELECT f.id, f.name, f.parent_id, t.path || ' / ' || f.name, t.depth + 1 FROM doc_folder f JOIN t ON f.parent_id = t.id
       )
       SELECT t.id, t.name, t.parent_id, t.path, t.depth, (SELECT count(*)::int FROM doc_document d WHERE d.folder_id = t.id AND d.trashed_at IS NULL) AS documents FROM t ORDER BY t.path`,
    )).rows as FolderRow[];
  });
}

export async function saveFolder(ctx: Ctx, input: { id?: string; name: string; parentId?: string | null }): Promise<Folder> {
  const d = check(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a folder name.").max(120), parentId: z.union([uuid(), z.literal(""), z.null()]).transform((v) => v || null).optional() }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    if (d.id && d.parentId) {
      // A folder can't be moved into itself or one of its own subfolders.
      const loop = await tx.query("WITH RECURSIVE below AS (SELECT id FROM doc_folder WHERE id = $1 UNION ALL SELECT f.id FROM doc_folder f JOIN below b ON f.parent_id = b.id) SELECT 1 FROM below WHERE id = $2", [d.id, d.parentId]);
      if (loop.rowCount) throw new UserError("A folder can't be placed inside itself.");
    }
    if (d.id) return updateRow<Folder>(tx, ctx, catalogue, FOLDER, d.id, { name: d.name, ...(d.parentId !== undefined ? { parent_id: d.parentId } : {}) });
    return insertRow<Folder>(tx, ctx, catalogue, FOLDER, { name: d.name, parent_id: d.parentId ?? null, created_by: ctx.userId });
  }).catch(friendly);
}

export async function deleteFolder(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const n = (await tx.query("SELECT (SELECT count(*) FROM doc_folder WHERE parent_id = $1) + (SELECT count(*) FROM doc_document WHERE folder_id = $1) AS n", [id])).rows[0].n;
    if (Number(n) > 0) throw new UserError("This folder isn't empty. Move or remove what is inside first.");
    await deleteRow(tx, ctx, catalogue, FOLDER, id);
  }).catch(friendly);
}

// ---------------------------------------------------------------- documents

const tagList = z.union([z.array(z.string()), z.string()]).transform((v) => [...new Set((Array.isArray(v) ? v : v.split(",")).map((x) => x.trim().toLowerCase()).filter(Boolean))].slice(0, 20)).optional();
const docInput = z.object({
  name: z.string().trim().min(1, "Give the document a name.").max(200),
  folderId: z.union([uuid(), z.literal(""), z.null()]).transform((v) => v || null).optional(),
  description: z.string().trim().max(2000).optional().transform((v) => (v === undefined ? undefined : v || null)),
  tags: tagList,
});
export type DocInput = z.input<typeof docInput>;

const docCols = (d: Partial<z.output<typeof docInput>>) => {
  const c: Record<string, unknown> = {};
  const set = (k: string, v: unknown) => { if (v !== undefined) c[k] = v; };
  set("name", d.name); set("folder_id", d.folderId); set("description", d.description); set("tags", d.tags);
  return c;
};

export async function createDocument(ctx: Ctx, raw: DocInput): Promise<Doc> {
  const d = check(docInput, raw, UserError);
  return withTenant(ctx.tenantId, (tx) => insertRow<Doc>(tx, ctx, catalogue, DOC, { ...docCols(d), owner_id: ctx.userId })).catch(friendly);
}
export async function updateDocument(ctx: Ctx, id: string, raw: Partial<DocInput>): Promise<Doc> {
  const d = check(docInput.partial(), raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Doc>(tx, ctx, catalogue, DOC, id);
    if (cur.trashed_at) throw new UserError("Restore this document from the trash before changing it.");
    return updateRow<Doc>(tx, ctx, catalogue, DOC, id, docCols(d));
  }).catch(friendly);
}

export async function trashDocument(ctx: Ctx, id: string): Promise<Doc> {
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Doc>(tx, ctx, catalogue, DOC, id);
    if (cur.trashed_at) throw new UserError("That document is already in the trash.");
    return updateRow<Doc>(tx, ctx, catalogue, DOC, id, { trashed_at: new Date().toISOString() });
  });
}
export async function restoreDocument(ctx: Ctx, id: string): Promise<Doc> {
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Doc>(tx, ctx, catalogue, DOC, id);
    if (!cur.trashed_at) throw new UserError("That document isn't in the trash.");
    // Its folder may have been removed since; it comes back to the top level then.
    return updateRow<Doc>(tx, ctx, catalogue, DOC, id, { trashed_at: null });
  });
}

/** Delete a document and its files for good. Only a manager, and only from the trash. */
export async function deleteDocument(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Doc>(tx, ctx, catalogue, DOC, id);
    if (!cur.trashed_at) throw new UserError("Move it to the trash first.");
    await tx.query("UPDATE file SET deleted_at = now() WHERE entity = $1 AND record_id = $2 AND deleted_at IS NULL", [DOC, id]);
    await deleteRow(tx, ctx, catalogue, DOC, id);
  });
}

export interface DocFilter { id?: string; q?: string; folderId?: string | "none"; tag?: string; trashed?: boolean; mine?: boolean; page?: number; pageSize?: number }

export async function listDocuments(ctx: Ctx, f: DocFilter = {}): Promise<{ rows: DocRow[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, DOC, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, DOC, "read");
    const params: unknown[] = [...scope.params];
    const w = [f.trashed ? "d.trashed_at IS NOT NULL" : "d.trashed_at IS NULL"];
    if (f.id) w.push(`d.id = $${params.push(f.id)}`);
    if (f.folderId === "none") w.push("d.folder_id IS NULL");
    else if (f.folderId) w.push(`d.folder_id = $${params.push(f.folderId)}`);
    if (f.tag) w.push(`$${params.push(f.tag.toLowerCase())} = ANY(d.tags)`);
    if (f.mine) w.push(`d.owner_id = $${params.push(ctx.userId)}`);
    if (f.q?.trim()) {
      const q = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      w.push(`(d.name ILIKE ${q} OR d.description ILIKE ${q} OR EXISTS (SELECT 1 FROM unnest(d.tags) x WHERE x ILIKE ${q}) OR EXISTS (SELECT 1 FROM file fl WHERE fl.entity = '${DOC}' AND fl.record_id = d.id AND fl.deleted_at IS NULL AND fl.name ILIKE ${q}))`);
    }
    const size = Math.min(f.pageSize ?? 25, 200);
    const src = `(SELECT * FROM doc_document WHERE ${scope.sql}) d LEFT JOIN doc_folder fo ON fo.id = d.folder_id LEFT JOIN app_user u ON u.id = d.owner_id
      LEFT JOIN LATERAL (SELECT id, name, mime, size_bytes, created_at FROM file fl WHERE fl.entity = '${DOC}' AND fl.record_id = d.id AND fl.deleted_at IS NULL ORDER BY fl.created_at DESC LIMIT 1) lf ON true`;
    const rows = await tx.query(
      `SELECT d.id, d.name, d.folder_id, d.description, d.tags, d.owner_id, d.trashed_at::text, d.created_at::text, d.updated_at::text, fo.name AS folder_name, u.name AS owner_name,
              lf.id AS file_id, lf.name AS file_name, lf.mime AS file_mime, lf.size_bytes::int AS file_size, lf.created_at::text AS file_at,
              (SELECT count(*)::int FROM file fl WHERE fl.entity = '${DOC}' AND fl.record_id = d.id AND fl.deleted_at IS NULL) AS versions
         FROM ${src} WHERE ${w.join(" AND ")} ORDER BY d.updated_at DESC, d.name LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      params,
    );
    const total = await tx.query(`SELECT count(*)::int AS n FROM ${src} WHERE ${w.join(" AND ")}`, params);
    return { rows: rows.rows as DocRow[], total: total.rows[0].n };
  });
}

export async function getDocument(ctx: Ctx, id: string): Promise<DocRow> {
  const r = (await listDocuments(ctx, { id, pageSize: 1 })).rows[0] ?? (await listDocuments(ctx, { id, trashed: true, pageSize: 1 })).rows[0];
  if (!r) throw new UserError("That document doesn't exist.");
  return r;
}

export async function documentTags(ctx: Ctx): Promise<{ tag: string; n: number }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, DOC, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, DOC, "read");
    return (await tx.query(`SELECT t AS tag, count(*)::int AS n FROM (SELECT unnest(tags) AS t FROM doc_document WHERE trashed_at IS NULL AND ${scope.sql}) x GROUP BY t ORDER BY n DESC, t LIMIT 40`, scope.params)).rows;
  });
}

// ---------------------------------------------------------------- trash settings and clean-up

export async function getTrashDays(ctx: Ctx): Promise<number> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, DOC, "read");
    return Number((await tx.query("SELECT COALESCE((SELECT trash_days FROM doc_setting LIMIT 1), 30) AS d")).rows[0].d);
  });
}
export async function setTrashDays(ctx: Ctx, days: number): Promise<void> {
  if (!Number.isInteger(days) || days < 1 || days > 3650) throw new UserError("Choose between 1 and 3650 days.");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, FOLDER, "write", null);
    await tx.query("UPDATE doc_setting SET trash_days = $1", [days]);
  });
}

/** Delete documents that have been in the trash longer than the company allows, with their files. Run daily. */
export async function purgeTrash(tenantId: string): Promise<number> {
  return withTenant(tenantId, async (tx) => {
    const old = (await tx.query("SELECT id FROM doc_document WHERE trashed_at < now() - make_interval(days => COALESCE((SELECT trash_days FROM doc_setting LIMIT 1), 30))")).rows.map((r) => r.id as string);
    for (const id of old) {
      await tx.query("UPDATE file SET deleted_at = now() WHERE entity = $1 AND record_id = $2 AND deleted_at IS NULL", [DOC, id]);
      await tx.query("DELETE FROM doc_document WHERE id = $1", [id]);
    }
    return old.length;
  });
}

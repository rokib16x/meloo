import { catalogue } from "@modules/index";
import { withTenant } from "../db/tx";
import { can, scopedWhere, type Ctx } from "../security/authorize";

export interface FeedEvent { id: number; type: string; entity: string; recordId: string; at: string; actorId: string | null; fields: string[] | null }
export interface Feed { data: FeedEvent[]; next: number; hasMore: boolean }

/** The first part of an entity name is its area: "sales.order" belongs to "sales". */
export const areaOf = (entity: string): string => entity.split(".")[0] ?? entity;

/**
 * What happened since event `after`: records created, changed or deleted, oldest first. Only what the token may see: its areas, the kinds of
 * record the person may read, and (for created and changed) records inside their outlet scope and record rules. `next` is where to continue from,
 * even when the events just scanned were all hidden from this reader.
 */
export async function readFeed(s: Ctx & { areas?: string[] }, q: { after: number | "latest"; limit?: number; type?: string }): Promise<Feed> {
  const limit = Math.min(Math.max(q.limit ?? 100, 1), 200);
  return withTenant(s.tenantId, async (tx) => {
    if (q.after === "latest") {
      const m = await tx.query("SELECT COALESCE(max(id), 0)::int AS n FROM api_event");
      return { data: [], next: m.rows[0].n, hasMore: false };
    }
    const type = q.type?.trim();
    const rows = (await tx.query(
      `SELECT id::int, type, entity, record_id, at::text, actor_id, fields FROM api_event WHERE id > $1 AND ($2::text IS NULL OR type LIKE $2 || '%') ORDER BY id LIMIT ${limit + 1}`,
      [q.after, type ? type.replace(/[\\%_]/g, "\\$&") : null],
    )).rows as { id: number; type: string; entity: string; record_id: string; at: string; actor_id: string | null; fields: string[] | null }[];
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const areas = s.areas ?? [];
    const allowedEntity = new Map<string, boolean>();
    for (const e of new Set(page.map((r) => r.entity))) {
      allowedEntity.set(e, (areas.length === 0 || areas.includes(areaOf(e))) && catalogue.entityTable(e) !== undefined && (await can(tx, s, catalogue, e, "read")));
    }
    // Which created or changed records the reader may see (their scope and record rules), checked once per kind of record.
    const visibleIds = new Map<string, Set<string>>();
    for (const [e, ok] of allowedEntity) {
      if (!ok) continue;
      const ids = [...new Set(page.filter((r) => r.entity === e && !r.type.endsWith(".deleted")).map((r) => r.record_id))];
      if (!ids.length) continue;
      const scope = await scopedWhere(tx, s, catalogue, e, "read");
      const seen = await tx.query(`SELECT id FROM "${catalogue.entityTable(e)}" WHERE id = ANY($${scope.params.length + 1}::uuid[]) AND ${scope.sql}`, [...scope.params, ids]);
      visibleIds.set(e, new Set(seen.rows.map((x) => x.id as string)));
    }
    const data = page
      .filter((r) => allowedEntity.get(r.entity) && (r.type.endsWith(".deleted") || visibleIds.get(r.entity)?.has(r.record_id)))
      .map((r) => ({ id: r.id, type: r.type, entity: r.entity, recordId: r.record_id, at: r.at, actorId: r.actor_id, fields: r.fields }));
    return { data, next: page.length ? page[page.length - 1]!.id : q.after, hasMore };
  });
}

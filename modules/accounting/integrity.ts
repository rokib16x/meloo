import { withTenant } from "@/platform/db/tx";
import { assertGroup, type Ctx } from "@/platform/security/authorize";

/** One journal's numbering for one series (a journal numbers its entries per year: SAL/2026-00001, SAL/2026-00002...). */
export interface JournalSeries {
  journal_id: string;
  journal_code: string;
  journal_name: string;
  /** The number without its counter, e.g. "SAL/2026". */
  series: string;
  entries: number;
  first_number: string;
  last_number: string;
  first_date: string;
  last_date: string;
  /** Counters missing between the first and last number. A posting that fails is rolled back with its number, so a gap means a posted entry is gone. */
  gaps: { from: number; to: number }[];
  /** Entries dated before the entry numbered just before them (allowed, but worth a look). */
  out_of_order: number;
}

/** Numbering checks per journal and series, for accounting managers. Reads every entry of the company, not only the person's outlets. */
export async function journalAudit(ctx: Ctx): Promise<{ series: JournalSeries[]; drafts: { journal_id: string; count: number }[] }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertGroup(tx, ctx.userId, "accounting.manager");
    const series = (await tx.query(
      `WITH m AS (
         SELECT m.journal_id, m.number, m.move_date, substring(m.number FROM '^(.*)-[0-9]+$') AS series, substring(m.number FROM '-([0-9]+)$')::bigint AS n
           FROM move m WHERE m.status = 'posted' AND m.number ~ '-[0-9]+$'
       ), o AS (
         SELECT m.*, lag(n) OVER w AS prev_n, lag(move_date) OVER w AS prev_date FROM m WINDOW w AS (PARTITION BY journal_id, series ORDER BY n)
       )
       SELECT o.journal_id, j.code AS journal_code, j.name AS journal_name, o.series, count(*)::int AS entries,
              (array_agg(o.number ORDER BY o.n))[1] AS first_number, (array_agg(o.number ORDER BY o.n DESC))[1] AS last_number,
              min(o.move_date)::text AS first_date, max(o.move_date)::text AS last_date,
              count(*) FILTER (WHERE o.move_date < o.prev_date)::int AS out_of_order,
              COALESCE(json_agg(json_build_object('from', o.prev_n + 1, 'to', o.n - 1) ORDER BY o.n) FILTER (WHERE o.n - o.prev_n > 1), '[]'::json) AS gaps,
              min(o.n) AS first_n, max(o.n) AS last_n,
              -- The counter that gave the numbers out: anything it gave beyond the last entry found is missing too.
              (SELECT s.next_value - 1 FROM doc_sequence s WHERE s.key = 'accounting.move.' || replace(o.series, '/', '.')) AS issued
         FROM o JOIN journal j ON j.id = o.journal_id
        GROUP BY o.journal_id, j.code, j.name, o.series
        ORDER BY j.code, o.series DESC`,
    )).rows as (JournalSeries & { first_n: string; last_n: string; issued: string | null })[];
    for (const s of series) {
      // A series that doesn't start at 1 is missing its first entries; one whose counter went further is missing its last.
      if (Number(s.first_n) > 1) s.gaps.unshift({ from: 1, to: Number(s.first_n) - 1 });
      if (s.issued !== null && Number(s.issued) > Number(s.last_n)) s.gaps.push({ from: Number(s.last_n) + 1, to: Number(s.issued) });
    }
    const drafts = (await tx.query("SELECT journal_id, count(*)::int AS count FROM move WHERE status = 'draft' GROUP BY journal_id")).rows;
    return { series: series.map(({ first_n: _f, last_n: _l, issued: _i, ...s }) => s), drafts };
  });
}

export interface ChainCheck {
  journal_id: string;
  journal_code: string;
  journal_name: string;
  /** Posted entries with a fingerprint. */
  secured: number;
  first_number: string | null;
  last_number: string | null;
  /** Posted entries with no fingerprint (only possible if entries were written behind the application's back). */
  unsecured: number;
  /** The entries where the chain doesn't hold, with why; empty when everything checks out. */
  broken: { number: string | null; problem: "changed" | "link" | "missing" }[];
}

/**
 * Recompute every fingerprint from the entries as they are now and compare. A changed entry shows as "changed", a removed
 * one as "missing" (a hole in the sequence), a rewritten chain as "link".
 */
export async function verifyChain(ctx: Ctx): Promise<ChainCheck[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertGroup(tx, ctx.userId, "accounting.manager");
    const rows = (await tx.query(
      `WITH h AS (
         SELECT h.journal_id, h.seq, h.hash, h.prev_hash, m.number,
                lag(h.hash) OVER w AS before_hash, lag(h.seq) OVER w AS before_seq,
                encode(sha256(convert_to(COALESCE(h.prev_hash, '') || '|' || COALESCE(move_digest(h.move_id), ''), 'UTF8')), 'hex') AS recomputed
           FROM move_hash h LEFT JOIN move m ON m.id = h.move_id
         WINDOW w AS (PARTITION BY h.journal_id ORDER BY h.seq)
       )
       SELECT j.id AS journal_id, j.code AS journal_code, j.name AS journal_name,
              count(h.seq)::int AS secured,
              (array_agg(h.number ORDER BY h.seq))[1] AS first_number, (array_agg(h.number ORDER BY h.seq DESC))[1] AS last_number,
              (SELECT count(*)::int FROM move m WHERE m.journal_id = j.id AND m.status = 'posted' AND NOT EXISTS (SELECT 1 FROM move_hash x WHERE x.move_id = m.id)) AS unsecured,
              COALESCE(json_agg(json_build_object('number', h.number, 'problem',
                  CASE WHEN h.seq <> COALESCE(h.before_seq, 0) + 1 THEN 'missing' WHEN h.prev_hash IS DISTINCT FROM h.before_hash THEN 'link' ELSE 'changed' END) ORDER BY h.seq)
                FILTER (WHERE h.hash <> h.recomputed OR h.prev_hash IS DISTINCT FROM h.before_hash OR h.seq <> COALESCE(h.before_seq, 0) + 1), '[]'::json) AS broken
         FROM journal j LEFT JOIN h ON h.journal_id = j.id
        GROUP BY j.id, j.code, j.name
        ORDER BY j.code`,
    )).rows as ChainCheck[];
    return rows.map((r) => ({ ...r, first_number: r.secured ? r.first_number : null, last_number: r.secured ? r.last_number : null, broken: r.broken.slice(0, 20) }));
  });
}

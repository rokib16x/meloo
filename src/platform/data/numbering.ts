import type { Tx } from "../db/pool";

/** Next number for a document type, e.g. nextNumber(tx, tenantId, "sales.order", "SO") -> "SO-00001". Gap-free. */
export async function nextNumber(tx: Tx, tenantId: string, key: string, prefix: string): Promise<string> {
  const r = await tx.query(
    `INSERT INTO doc_sequence (tenant_id, key, next_value) VALUES ($1, $2, 2)
     ON CONFLICT (tenant_id, key) DO UPDATE SET next_value = doc_sequence.next_value + 1
     RETURNING next_value - 1 AS n`,
    [tenantId, key],
  );
  return `${prefix}-${String(r.rows[0].n).padStart(5, "0")}`;
}

import type { Predicate } from "../modules/types";

const COLUMN = /^[a-z][a-z0-9_]*$/;

export interface Refs {
  "$user.id": string;
  "$tenant.id": string;
}

function resolve(value: unknown, refs: Refs): unknown {
  if (typeof value === "string" && value.startsWith("$")) {
    if (!(value in refs)) throw new Error(`Unknown reference ${value} in record rule`);
    return refs[value as keyof Refs];
  }
  return value;
}

/**
 * Turn a stored predicate into a parameterised SQL fragment. Column names are validated and every
 * value is a bind parameter, so a rule edited by an admin can never inject SQL.
 * `startIndex` is the next free `$n` placeholder.
 */
export function compilePredicate(p: Predicate, refs: Refs, startIndex: number): { sql: string; params: unknown[] } {
  const params: unknown[] = [];
  const parts: string[] = [];
  for (const c of p.all) {
    if (!COLUMN.test(c.field)) throw new Error(`Invalid column "${c.field}" in record rule`);
    const col = `"${c.field}"`;
    const bind = (v: unknown) => `$${startIndex + params.push(v) - 1}`;
    switch (c.op) {
      case "eq":
        parts.push(`${col} = ${bind(resolve(c.value, refs))}`);
        break;
      case "neq":
        parts.push(`${col} IS DISTINCT FROM ${bind(resolve(c.value, refs))}`);
        break;
      case "in": {
        if (!Array.isArray(c.value)) throw new Error(`"in" needs an array in record rule`);
        parts.push(`${col} = ANY(${bind(c.value.map((v) => resolve(v, refs)))})`);
        break;
      }
      case "is_null":
        parts.push(`${col} IS NULL`);
        break;
    }
  }
  return { sql: parts.length ? `(${parts.join(" AND ")})` : "TRUE", params };
}

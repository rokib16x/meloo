/** A problem the person can fix (bad input, duplicate, not allowed in this state). The message is safe to show. */
export class UserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserError";
  }
}

/** Postgres unique-violation helper: returns the violated constraint/index name, or null for any other error. */
export function uniqueViolation(err: unknown): string | null {
  const e = err as { code?: string; constraint?: string };
  return e?.code === "23505" ? (e.constraint ?? "") : null;
}

/** Postgres check/foreign-key helpers for friendly messages. */
export function pgCode(err: unknown): string | null {
  return (err as { code?: string })?.code ?? null;
}

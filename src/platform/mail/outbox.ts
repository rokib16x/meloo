import type { Tx } from "../db/pool";
import { withTenant } from "../db/tx";

export interface Mail { to: string; subject: string; text: string }
/** Something that can really send a message. Returns when the mail server has accepted it; throws if not. */
export type Transport = (mail: Mail) => Promise<void>;

export const MAX_ATTEMPTS = 5;

/** Put a message in the outbox, inside the caller's transaction, so it exists only if the thing that caused it committed. */
export async function queueMail(tx: Tx, tenantId: string, mail: Mail): Promise<string> {
  const r = await tx.query("INSERT INTO outbox (tenant_id, to_email, subject, body) VALUES ($1,$2,$3,$4) RETURNING id", [tenantId, mail.to, mail.subject, mail.text]);
  return r.rows[0].id as string;
}

/** The transport from the environment: SMTP when MELOO_SMTP_URL is set, otherwise none (messages wait in the outbox). */
export async function envTransport(): Promise<Transport | null> {
  const url = process.env.MELOO_SMTP_URL;
  if (!url) return null;
  const nodemailer = await import("nodemailer");
  const tx = nodemailer.createTransport(url);
  const from = process.env.MELOO_MAIL_FROM ?? "Meloo <no-reply@localhost>";
  return async (m) => {
    await tx.sendMail({ from, to: m.to, subject: m.subject, text: m.text });
  };
}

/**
 * Send what is waiting. A message that fails is retried on the next run, up to MAX_ATTEMPTS, then marked failed with the reason.
 * Without a transport nothing is sent and nothing is lost: it stays pending until one is configured.
 */
export async function deliverPending(tenantId: string, transport: Transport | null, limit = 50): Promise<{ sent: number; failed: number; waiting: number }> {
  if (!transport) {
    const n = await withTenant(tenantId, async (tx) => (await tx.query("SELECT count(*)::int AS n FROM outbox WHERE status = 'pending'")).rows[0].n as number);
    return { sent: 0, failed: 0, waiting: n };
  }
  const batch = await withTenant(tenantId, async (tx) => (await tx.query("SELECT id, to_email, subject, body FROM outbox WHERE status = 'pending' ORDER BY created_at LIMIT $1", [limit])).rows);
  let sent = 0, failed = 0;
  for (const m of batch) {
    try {
      await transport({ to: m.to_email, subject: m.subject, text: m.body });
      await withTenant(tenantId, (tx) => tx.query("UPDATE outbox SET status = 'sent', sent_at = now(), attempts = attempts + 1, last_error = NULL WHERE id = $1", [m.id]));
      sent++;
    } catch (err) {
      const msg = (err instanceof Error ? err.message : String(err)).slice(0, 300);
      await withTenant(tenantId, (tx) => tx.query("UPDATE outbox SET attempts = attempts + 1, last_error = $2, status = CASE WHEN attempts + 1 >= $3 THEN 'failed' ELSE 'pending' END WHERE id = $1", [m.id, msg, MAX_ATTEMPTS]));
      failed++;
    }
  }
  const waiting = await withTenant(tenantId, async (tx) => (await tx.query("SELECT count(*)::int AS n FROM outbox WHERE status = 'pending'")).rows[0].n as number);
  return { sent, failed, waiting };
}

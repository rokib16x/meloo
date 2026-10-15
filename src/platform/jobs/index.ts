import type { Tx } from "../db/pool";
import { withAdmin, withTenant } from "../db/tx";

export interface JobContext {
  tenantId: string;
  jobId: string;
  payload: Record<string, unknown>;
  /** 1 on the first run. */
  attempt: number;
}
export type JobHandler = (ctx: JobContext) => Promise<void>;

export interface JobDef {
  type: string;
  /** Only run for companies that have this app installed. */
  module?: string;
  handler: JobHandler;
  /** Run by itself every this many seconds for each company (that has the app). */
  everySeconds?: number;
}

const holder = globalThis as unknown as { __melooJobs?: Map<string, JobDef> };
const registry = (): Map<string, JobDef> => (holder.__melooJobs ??= new Map());

/** Declare a job type. Registering the same type again replaces it (the module graph can load twice in development). */
export function defineJob(def: JobDef): void {
  registry().set(def.type, def);
}
export const jobTypes = (): JobDef[] => [...registry().values()];

export interface EnqueueOptions {
  runAt?: Date;
  maxAttempts?: number;
  /** Queue it once per key. A second request with the same key does nothing. */
  uniqueKey?: string;
  createdBy?: string;
}

/**
 * Queue a job inside the caller's transaction: it exists only if the thing that asked for it committed.
 * Returns the job id, or null when the unique key was already queued.
 */
export async function enqueueTx(tx: Tx, tenantId: string, type: string, payload: Record<string, unknown> = {}, opts: EnqueueOptions = {}): Promise<string | null> {
  const r = await tx.query(
    `INSERT INTO job (tenant_id, type, payload, run_at, max_attempts, unique_key, created_by) VALUES ($1,$2,$3,COALESCE($4, now()),$5,$6,$7)
     ON CONFLICT (tenant_id, type, unique_key) WHERE unique_key IS NOT NULL DO NOTHING RETURNING id`,
    [tenantId, type, JSON.stringify(payload), opts.runAt ?? null, opts.maxAttempts ?? 5, opts.uniqueKey ?? null, opts.createdBy ?? null],
  );
  return (r.rows[0]?.id as string | undefined) ?? null;
}
export const enqueue = (tenantId: string, type: string, payload: Record<string, unknown> = {}, opts: EnqueueOptions = {}): Promise<string | null> =>
  withTenant(tenantId, (tx) => enqueueTx(tx, tenantId, type, payload, opts));

export const STALE_AFTER_MS = 10 * 60 * 1000;
/** Wait before attempt n+1: 30 seconds, doubling, at most an hour. */
export const backoffMs = (attempts: number): number => Math.min(60 * 60 * 1000, 30_000 * 2 ** Math.max(0, attempts - 1));

interface Claimed { id: string; type: string; payload: Record<string, unknown>; attempts: number; max_attempts: number }

/** Take due jobs for a company. Several workers can run at once: each job goes to exactly one of them. */
async function claim(tenantId: string, limit: number): Promise<Claimed[]> {
  return withTenant(tenantId, async (tx) => {
    // A worker that died mid-job leaves it "running"; after a while it is put back in the queue.
    await tx.query("UPDATE job SET status = 'queued', locked_at = NULL WHERE status = 'running' AND locked_at < now() - make_interval(secs => $1)", [STALE_AFTER_MS / 1000]);
    const r = await tx.query(
      `UPDATE job SET status = 'running', locked_at = now(), attempts = attempts + 1
        WHERE id IN (SELECT id FROM job WHERE status = 'queued' AND run_at <= now() ORDER BY run_at LIMIT $1 FOR UPDATE SKIP LOCKED)
        RETURNING id, type, payload, attempts, max_attempts`,
      [limit],
    );
    return r.rows;
  });
}

async function installedModules(tenantId: string): Promise<Set<string>> {
  return withTenant(tenantId, async (tx) => new Set((await tx.query("SELECT module FROM module_state WHERE state = 'installed'")).rows.map((r) => r.module as string)));
}

export interface RunSummary { ran: number; retried: number; dead: number }

/** Queue what the schedules say is due: each recurring job once per slot, for companies that have its app. */
export async function tickSchedules(tenantId: string): Promise<number> {
  const defs = jobTypes().filter((d) => d.everySeconds);
  if (!defs.length) return 0;
  const have = await installedModules(tenantId);
  let queued = 0;
  await withTenant(tenantId, async (tx) => {
    for (const d of defs) {
      if (d.module && !have.has(d.module)) continue;
      await tx.query("INSERT INTO job_schedule (tenant_id, type, next_run_at) VALUES ($1,$2,now()) ON CONFLICT DO NOTHING", [tenantId, d.type]);
      const due = await tx.query("UPDATE job_schedule SET next_run_at = now() + make_interval(secs => $3) WHERE tenant_id = $1 AND type = $2 AND next_run_at <= now() RETURNING next_run_at", [tenantId, d.type, d.everySeconds]);
      if (!due.rowCount) continue;
      const slot = Math.floor(Date.now() / 1000 / d.everySeconds!);
      if (await enqueueTx(tx, tenantId, d.type, {}, { uniqueKey: `schedule:${slot}` })) queued++;
    }
  });
  return queued;
}

/** Run the due jobs of one company. A job that throws is retried later with growing waits, and ends up "dead" after its last attempt. */
export async function runTenantJobs(tenantId: string, opts: { limit?: number } = {}): Promise<RunSummary> {
  await tickSchedules(tenantId);
  const jobs = await claim(tenantId, opts.limit ?? 20);
  const have = jobs.length ? await installedModules(tenantId) : new Set<string>();
  const out: RunSummary = { ran: 0, retried: 0, dead: 0 };
  for (const j of jobs) {
    const def = registry().get(j.type);
    try {
      if (!def) throw new Error(`No handler for "${j.type}".`);
      if (def.module && !have.has(def.module)) throw new Error(`The ${def.module} app isn't installed.`);
      await def.handler({ tenantId, jobId: j.id, payload: j.payload, attempt: j.attempts });
      await withTenant(tenantId, (tx) => tx.query("UPDATE job SET status = 'done', finished_at = now(), locked_at = NULL, last_error = NULL WHERE id = $1", [j.id]));
      out.ran++;
    } catch (err) {
      const msg = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      const last = j.attempts >= j.max_attempts || !def;
      await withTenant(tenantId, (tx) =>
        tx.query(
          `UPDATE job SET status = $2, last_error = $3, locked_at = NULL, finished_at = CASE WHEN $2 = 'dead' THEN now() END, run_at = now() + make_interval(secs => $4) WHERE id = $1`,
          [j.id, last ? "dead" : "queued", msg, backoffMs(j.attempts) / 1000],
        ),
      );
      if (last) out.dead++; else out.retried++;
    }
  }
  return out;
}

/** Run due jobs for every company. This is what the worker calls on a timer. */
export async function runAllJobs(opts: { limit?: number } = {}): Promise<RunSummary & { tenants: number }> {
  const tenants = await withAdmin(async (tx) => (await tx.query("SELECT id FROM tenant ORDER BY created_at")).rows.map((r) => r.id as string));
  const total = { ran: 0, retried: 0, dead: 0, tenants: tenants.length };
  for (const t of tenants) {
    const r = await runTenantJobs(t, opts);
    total.ran += r.ran; total.retried += r.retried; total.dead += r.dead;
  }
  return total;
}

export interface JobRow { id: string; type: string; status: string; attempts: number; max_attempts: number; run_at: string; last_error: string | null; created_at: string; finished_at: string | null }

export async function listJobs(tenantId: string, limit = 100): Promise<JobRow[]> {
  return withTenant(tenantId, async (tx) => (await tx.query("SELECT id, type, status, attempts, max_attempts, run_at::text AS run_at, last_error, created_at::text AS created_at, finished_at::text AS finished_at FROM job ORDER BY created_at DESC LIMIT $1", [limit])).rows);
}

/** Put a dead (or waiting) job back to run now, with a fresh set of attempts. */
export async function retryJob(tenantId: string, id: string): Promise<boolean> {
  return withTenant(tenantId, async (tx) => (await tx.query("UPDATE job SET status = 'queued', attempts = 0, run_at = now(), last_error = NULL, finished_at = NULL WHERE id = $1 AND status IN ('dead', 'queued')", [id])).rowCount === 1);
}

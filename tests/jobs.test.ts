import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { backoffMs, defineJob, enqueue, enqueueTx, listJobs, retryJob, runAllJobs, runTenantJobs, STALE_AFTER_MS, tickSchedules } from "../src/platform/jobs";
import "../src/platform/jobs/builtin";
import { installModules } from "../src/platform/modules/installer";
import { createUser, provisionTenant } from "../src/platform/tenants";
import { setPassword } from "../src/platform/auth/session";
import { catalogue, closePools, freshDb, withAdmin, withTenant } from "./helpers";

let a: string, b: string;
const log: string[] = [];
let failTimes = 0;

beforeAll(async () => {
  await freshDb();
  a = await provisionTenant(catalogue, { name: "Acme", slug: "acme" });
  b = await provisionTenant(catalogue, { name: "Beta", slug: "beta" });
  defineJob({ type: "test.ok", handler: async ({ tenantId, payload }) => { log.push(`${tenantId === a ? "a" : "b"}:${String(payload.n ?? "")}`); } });
  defineJob({ type: "test.flaky", handler: async () => { if (failTimes-- > 0) throw new Error("boom"); log.push("flaky ok"); } });
  defineJob({ type: "test.slow", handler: async () => { await new Promise((r) => setTimeout(r, 150)); log.push("slow"); } });
  defineJob({ type: "test.needs_coldstorage", module: "coldstorage", handler: async () => { log.push("cold"); } });
  defineJob({ type: "test.tick", module: undefined, everySeconds: 3600, handler: async ({ tenantId }) => { log.push(`tick:${tenantId === a ? "a" : "b"}`); } });
});
afterAll(closePools);

const job = async (t: string, type: string) => (await withTenant(t, (tx) => tx.query("SELECT status, attempts, last_error FROM job WHERE type = $1 ORDER BY created_at DESC LIMIT 1", [type]))).rows[0];

describe("running jobs", () => {
  it("runs a queued job with its payload, once", async () => {
    await enqueue(a, "test.ok", { n: 1 });
    // (a first run also queues and runs the recurring jobs that were due, so only the job we asked for is checked)
    expect(await runTenantJobs(a)).toMatchObject({ retried: 0, dead: 0 });
    expect(log).toContain("a:1");
    expect(await runTenantJobs(a)).toMatchObject({ ran: 0 });
    expect(await job(a, "test.ok")).toMatchObject({ status: "done", attempts: 1 });
  });

  it("waits for its time", async () => {
    await enqueue(a, "test.ok", { n: 2 }, { runAt: new Date(Date.now() + 3_600_000) });
    expect((await runTenantJobs(a)).ran).toBe(0);
    expect(log).not.toContain("a:2");
  });

  it("queues a unique key once; asking again does nothing", async () => {
    const first = await enqueue(a, "test.ok", { n: 3 }, { uniqueKey: "day-1" });
    const second = await enqueue(a, "test.ok", { n: 3 }, { uniqueKey: "day-1" });
    expect(first).toBeTruthy();
    expect(second).toBeNull();
    await runTenantJobs(a);
    expect(log.filter((x) => x === "a:3")).toHaveLength(1);
  });

  it("is queued inside the caller's transaction: rolled back with it", async () => {
    await expect(withTenant(a, async (tx) => { await enqueueTx(tx, a, "test.ok", { n: 4 }); throw new Error("the work failed"); })).rejects.toThrow();
    await runTenantJobs(a);
    expect(log).not.toContain("a:4");
  });

  it("one company's jobs never run for, or show to, another", async () => {
    await enqueue(b, "test.ok", { n: 5 });
    expect((await runTenantJobs(a)).ran).toBe(0);
    await runTenantJobs(b);
    expect(log).toContain("b:5");
    expect((await listJobs(a)).length).toBeGreaterThan(0);
    expect((await withTenant(a, (tx) => tx.query("SELECT 1 FROM job WHERE payload->>'n' = '5'"))).rowCount).toBe(0);
  });
});

describe("failures", () => {
  it("a failing job is retried later, then succeeds", async () => {
    failTimes = 1;
    await enqueue(a, "test.flaky");
    expect(await runTenantJobs(a)).toMatchObject({ retried: 1 });
    expect(await job(a, "test.flaky")).toMatchObject({ status: "queued", attempts: 1, last_error: "boom" });
    // not yet: it waits before trying again
    expect((await runTenantJobs(a)).ran).toBe(0);
    await withTenant(a, (tx) => tx.query("UPDATE job SET run_at = now() WHERE type = 'test.flaky'"));
    expect(await runTenantJobs(a)).toMatchObject({ ran: 1 });
    expect(await job(a, "test.flaky")).toMatchObject({ status: "done", attempts: 2 });
  });

  it("gives up after its attempts and can be retried by hand", async () => {
    failTimes = 99;
    const id = (await enqueue(a, "test.flaky", {}, { maxAttempts: 2 }))!;
    await runTenantJobs(a);
    await withTenant(a, (tx) => tx.query("UPDATE job SET run_at = now() WHERE id = $1", [id]));
    expect(await runTenantJobs(a)).toMatchObject({ dead: 1 });
    expect(await job(a, "test.flaky")).toMatchObject({ status: "dead", attempts: 2 });
    failTimes = 0;
    expect(await retryJob(a, id)).toBe(true);
    expect(await runTenantJobs(a)).toMatchObject({ ran: 1 });
    expect(await retryJob(a, id)).toBe(false); // done jobs can't be retried
  });

  it("waits longer after each failure, up to an hour", () => {
    expect([1, 2, 3, 4].map(backoffMs)).toEqual([30_000, 60_000, 120_000, 240_000]);
    expect(backoffMs(30)).toBe(3_600_000);
  });

  it("a job whose app isn't installed, or with no handler, ends dead with a clear reason", async () => {
    await enqueue(a, "test.needs_coldstorage", {}, { maxAttempts: 1 });
    await enqueue(a, "test.unknown_type");
    const r = await runTenantJobs(a);
    expect(r.dead).toBe(2);
    expect((await job(a, "test.needs_coldstorage"))!.last_error).toContain("coldstorage app isn't installed");
    expect((await job(a, "test.unknown_type"))!.last_error).toContain("No handler");
  });
});

describe("several workers at once", () => {
  it("each job runs exactly once", async () => {
    log.length = 0;
    for (let i = 0; i < 8; i++) await enqueue(a, "test.slow");
    // Recurring jobs that fall due share the worker slots, so keep three workers going until the queue is empty.
    const left = async () => (await withTenant(a, (tx) => tx.query("SELECT count(*)::int AS n FROM job WHERE type = 'test.slow' AND status <> 'done'"))).rows[0].n as number;
    for (let round = 0; round < 6 && (await left()) > 0; round++) await Promise.all([runTenantJobs(a, { limit: 3 }), runTenantJobs(a, { limit: 3 }), runTenantJobs(a, { limit: 3 })]);
    expect(await left()).toBe(0);
    expect(log.filter((x) => x === "slow")).toHaveLength(8); // each exactly once, never twice
  });

  it("puts a job back in the queue if its worker died", async () => {
    log.length = 0;
    const id = (await enqueue(a, "test.ok", { n: 9 }))!;
    await withTenant(a, (tx) => tx.query("UPDATE job SET status = 'running', locked_at = now() - make_interval(secs => $2), attempts = 1 WHERE id = $1", [id, STALE_AFTER_MS / 1000 + 5]));
    expect((await runTenantJobs(a)).ran).toBeGreaterThanOrEqual(1);
    expect(log).toContain("a:9");
  });
});

describe("schedules", () => {
  it("queues a recurring job once per slot, for every company", async () => {
    log.length = 0;
    await withAdmin((tx) => tx.query("DELETE FROM job WHERE type = 'test.tick'"));
    await withAdmin((tx) => tx.query("UPDATE job_schedule SET next_run_at = now() WHERE type = 'test.tick'"));
    expect(await tickSchedules(a)).toBeGreaterThanOrEqual(1);
    expect(await tickSchedules(a)).toBe(0); // not due again yet
    const r = await runAllJobs();
    expect(r.tenants).toBe(2);
    expect(log).toEqual(expect.arrayContaining(["tick:a", "tick:b"]));
    expect(log.filter((x) => x === "tick:a")).toHaveLength(1);
  });

  it("app-specific schedules run only where the app is installed", async () => {
    await withTenant(b, (tx) => tx.query("DELETE FROM job WHERE type = 'coldstorage.snapshot'"));
    expect((await listJobs(b)).some((j) => j.type === "coldstorage.snapshot")).toBe(false);
    await installModules(a, catalogue, ["coldstorage"]);
    await withTenant(a, (tx) => tx.query("UPDATE job_schedule SET next_run_at = now() WHERE type = 'coldstorage.snapshot'"));
    await tickSchedules(a);
    await tickSchedules(b);
    expect((await listJobs(a)).some((j) => j.type === "coldstorage.snapshot")).toBe(true);
    expect((await listJobs(b)).some((j) => j.type === "coldstorage.snapshot")).toBe(false);
  });
});

describe("maintenance", () => {
  it("clears expired sessions and old reset links", async () => {
    const u = await createUser(a, { email: "ann@example.test", name: "Ann" });
    await setPassword(a, u, "correct-horse-battery");
    await withTenant(a, async (tx) => {
      await tx.query("INSERT INTO session (tenant_id, user_id, token_hash, expires_at) VALUES ($1,$2,'dead-token', now() - interval '1 day')", [a, u]);
      await tx.query("INSERT INTO password_reset (tenant_id, user_id, token_hash, expires_at) VALUES ($1,$2,'old-link', now() - interval '3 days')", [a, u]);
    });
    await enqueue(a, "maintenance.purge");
    expect(await runTenantJobs(a)).toMatchObject({ ran: expect.any(Number) });
    expect((await withTenant(a, (tx) => tx.query("SELECT 1 FROM session WHERE token_hash = 'dead-token'"))).rowCount).toBe(0);
    expect((await withTenant(a, (tx) => tx.query("SELECT 1 FROM password_reset WHERE token_hash = 'old-link'"))).rowCount).toBe(0);
    void withAdmin;
  });
});

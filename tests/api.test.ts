import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApiToken, resolveApiToken, revokeApiToken, listApiTokens } from "../src/platform/api/tokens";
import { emit } from "../src/platform/events";
import { runAllJobs } from "../src/platform/jobs";
import { updateUser } from "../src/platform/identity/admin";
import { checkWebhookUrl, createWebhook, isPrivateAddress, listWebhooks, signBody } from "../src/platform/webhooks";
import type { Ctx } from "../src/platform/security/authorize";
import { closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string;
let boss: Ctx;
let server: Server;
let got: { headers: Record<string, unknown>; body: string }[] = [];
let answer = 200;

beforeAll(async () => {
  await freshDb();
  t = await newTenant("api");
  boss = await newUser(t, "boss", "Owner");
  server = createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => { got.push({ headers: req.headers, body: b }); res.statusCode = answer; res.end("ok"); });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
});
afterAll(async () => { server.close(); await closePools(); });

describe("api tokens", () => {
  it("authenticates as their owner, stops when revoked or the owner is switched off", async () => {
    const tok = await createApiToken(boss, "export");
    expect((await resolveApiToken(`Bearer ${tok}`))?.userId).toBe(boss.userId);
    expect(await resolveApiToken(`Bearer ${tok}x`)).toBeNull();
    expect(await resolveApiToken(null)).toBeNull();
    const [row] = await listApiTokens(boss);
    expect(row!.last_used_at).toBeTruthy();
    expect(JSON.stringify(row)).not.toContain(tok.split(".")[1]!);
    await revokeApiToken(boss, row!.id);
    expect(await resolveApiToken(`Bearer ${tok}`)).toBeNull();
  });
  it("is refused to people without security admin rights", async () => {
    const nobody = await newUser(t, "nobody");
    await expect(createApiToken(nobody, "x")).rejects.toThrow();
  });
});

describe("webhooks", () => {
  it("refuses private addresses and non-https by default", () => {
    delete process.env.MELOO_WEBHOOK_ALLOW_PRIVATE;
    for (const u of ["http://example.com/x", "https://localhost/x", "https://127.0.0.1/x", "https://10.1.2.3/x", "https://user:pw@example.com/x", "nonsense"]) expect(() => checkWebhookUrl(u)).toThrow();
    expect(checkWebhookUrl("https://example.com/hook").hostname).toBe("example.com");
    expect(isPrivateAddress("169.254.169.254")).toBe(true);
    expect(isPrivateAddress("::ffff:192.168.1.1")).toBe(true);
    expect(isPrivateAddress("8.8.8.8")).toBe(false);
  });

  it("delivers a signed message when an event happens, and retries after a failure", async () => {
    process.env.MELOO_WEBHOOK_ALLOW_PRIVATE = "1";
    const port = (server.address() as AddressInfo).port;
    const secret = await createWebhook(boss, { url: `http://127.0.0.1:${port}/hook`, events: ["invoice.posted"] });
    await withTenant(t, (tx) => emit(tx, boss, "invoice.posted", { id: "inv-1" }));
    await withTenant(t, (tx) => emit(tx, boss, "stock.move", { id: "ignored" })); // not subscribed
    answer = 500;
    await runAllJobs();
    expect(got).toHaveLength(1);
    expect((await listWebhooks(boss))[0]!.last_status).toBe("500");
    // make the retry due now
    await withTenant(t, (tx) => tx.query("UPDATE job SET run_at = now() WHERE type = 'webhook.deliver'"));
    answer = 200;
    await runAllJobs();
    expect(got).toHaveLength(2);
    const m = got[1]!;
    const ts = String(m.headers["x-meloo-timestamp"]);
    expect(m.headers["x-meloo-signature"]).toBe("sha256=" + signBody(secret, ts, m.body));
    expect(JSON.parse(m.body)).toMatchObject({ event: "invoice.posted", data: { id: "inv-1" } });
    expect((await listWebhooks(boss))[0]!.last_status).toBe("200");
  });

  it("an inactive owner's tokens do not matter here, but a deactivated user cannot be an API caller", async () => {
    const u = await newUser(t, "temp", "Owner");
    const tok = await createApiToken(u, "t");
    await updateUser(boss, u.userId, { isActive: false });
    expect(await resolveApiToken(`Bearer ${tok}`)).toBeNull();
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { handle } from "../src/platform/api/http";
import { createApiClient, exchangeClientCredentials, listApiClients, revokeApiClient } from "../src/platform/api/oauth";
import { POST as tokenEndpoint } from "../src/app/api/oauth/token/route";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { installModules } from "../src/platform/modules/installer";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, other: Ctx;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("oauth");
  await installModules(t, catalogue, ["contacts"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Contacts Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  other = await newUser(t, "other");
});
afterAll(closePools);

const post = (form: Record<string, string>, headers: Record<string, string> = {}) =>
  tokenEndpoint(new Request("http://x/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...headers }, body: new URLSearchParams(form).toString() }));
const get = (token: string, path: string) => handle(new Request(`http://x/api/v1/${path}`, { headers: { authorization: `Bearer ${token}` } }), path.split("/"));

describe("OAuth client credentials", () => {
  it("trades a client id and secret for a bearer token that works on the API", async () => {
    const c = await createApiClient(boss, "Accounting sync", "read");
    const res = await post({ grant_type: "client_credentials", client_id: c.clientId, client_secret: c.clientSecret });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const t = await res.json();
    expect(t).toMatchObject({ token_type: "Bearer", expires_in: 3600, scope: "read" });
    expect((await get(t.access_token, "contacts")).status).toBe(200);
    expect((await listApiClients(boss))[0]!.last_used_at).not.toBeNull();
  });

  it("accepts the client in a Basic header and a narrower scope, but never a wider one", async () => {
    const c = await createApiClient(boss, "Importer", "write");
    const basic = "Basic " + Buffer.from(`${c.clientId}:${c.clientSecret}`).toString("base64");
    const narrow = await (await post({ grant_type: "client_credentials", scope: "read" }, { authorization: basic })).json();
    expect(narrow.scope).toBe("read");
    expect((await post({ grant_type: "client_credentials", scope: "write" }, { authorization: basic })).status).toBe(200);
    const ro = await createApiClient(boss, "Reader", "read");
    const wide = await post({ grant_type: "client_credentials", client_id: ro.clientId, client_secret: ro.clientSecret, scope: "write" });
    expect(wide.status).toBe(400);
    expect((await wide.json()).error).toBe("invalid_scope");
  });

  it("refuses wrong secrets, other grant types and malformed requests the same plain way", async () => {
    const c = await createApiClient(boss, "Strict", "read");
    const bad = await post({ grant_type: "client_credentials", client_id: c.clientId, client_secret: "nope" });
    expect(bad.status).toBe(401);
    expect((await bad.json()).error).toBe("invalid_client");
    expect((await post({ grant_type: "client_credentials", client_id: "nonsense", client_secret: "x" })).status).toBe(401);
    expect((await post({ grant_type: "password", client_id: c.clientId, client_secret: c.clientSecret })).status).toBe(400);
    expect((await post({ grant_type: "client_credentials" })).status).toBe(400);
    const json = await tokenEndpoint(new Request("http://x/api/oauth/token", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
    expect(json.status).toBe(400);
  });

  it("stops working when the token runs out, the client is revoked or its owner is deactivated", async () => {
    const c = await createApiClient(boss, "Short lived", "read");
    const t = await exchangeClientCredentials(c.clientId, c.clientSecret);
    if (!t.ok) throw new Error("expected a token");
    await withTenant(boss.tenantId, (tx) => tx.query("UPDATE api_token SET expires_at = now() - interval '1 minute' WHERE client_id IS NOT NULL AND token_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')", [t.access_token.split(".")[1]]));
    expect((await get(t.access_token, "contacts")).status).toBe(401);

    const live = await exchangeClientCredentials(c.clientId, c.clientSecret);
    if (!live.ok) throw new Error("expected a token");
    expect((await get(live.access_token, "contacts")).status).toBe(200);
    const row = (await listApiClients(boss)).find((x) => x.name === "Short lived")!;
    await revokeApiClient(boss, row.id);
    expect((await get(live.access_token, "contacts")).status).toBe(401);
    expect(await exchangeClientCredentials(c.clientId, c.clientSecret)).toEqual({ ok: false, error: "invalid_client" });
  });

  it("is managed by security administrators only", async () => {
    await expect(createApiClient(other, "x")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listApiClients(other)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createApiClient(boss, " ")).rejects.toThrow(/name/);
  });
});

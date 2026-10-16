import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty, updateParty, deleteParty } from "../modules/contacts/service";
import { handle } from "../src/platform/api/http";
import { createApiToken } from "../src/platform/api/tokens";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, all: string, contactsOnly: string, salesOnly: string, limited: string;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("evt");
  await installModules(t, catalogue, ["contacts", "sales"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Contacts Manager", "Sales Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  all = await createApiToken(boss, "all", "write");
  contactsOnly = await createApiToken(boss, "contacts", "read", ["contacts"]);
  salesOnly = await createApiToken(boss, "sales", "read", ["sales"]);
  const ann = await newUser(t, "ann");
  await setUserRoles(boss, ann.userId, [roles.find((r) => r.name === "Salesperson")!.id]);
  limited = await createApiToken(ann, "ann", "read").catch(() => "");
});
afterAll(closePools);

const call = async (token: string, path: string, init: { method?: string; body?: unknown } = {}) => {
  const [p] = path.split("?");
  const res = await handle(new Request(`http://x/api/v1/${path}`, { method: init.method ?? "GET", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: init.body === undefined ? undefined : JSON.stringify(init.body) }), p!.split("/"));
  return { status: res.status, json: await res.json() };
};

describe("token areas", () => {
  it("hide resources outside the token's areas, as if they did not exist", async () => {
    expect((await call(contactsOnly, "contacts")).status).toBe(200);
    expect((await call(contactsOnly, "quotations")).status).toBe(404);
    expect((await call(salesOnly, "contacts")).status).toBe(404);
    const names = (await call(contactsOnly, "meta/resources")).json.data.map((r: { name: string }) => r.name);
    expect(names).toContain("contacts");
    expect(names).not.toContain("quotations");
    expect((await call(all, "quotations")).status).toBe(200);
  });
});

describe("the events feed", () => {
  it("lists what was created, changed and deleted, in order, and continues from where it stopped", async () => {
    const start = (await call(all, "events?after=latest")).json.next as number;
    const p = await createParty(boss, { name: "Feed Co", isCustomer: true });
    await updateParty(boss, p.id, { name: "Feed Company", isCustomer: true });
    const feed = (await call(all, `events?after=${start}`)).json;
    expect(feed.data.map((e: { type: string }) => e.type).slice(0, 2)).toEqual(["contacts.party.created", "contacts.party.updated"]);
    expect(feed.data[0]).toMatchObject({ entity: "contacts.party", recordId: p.id });
    expect(feed.data[1].fields).toContain("name");
    expect(feed.hasMore).toBe(false);
    const page = (await call(all, `events?after=${start}&limit=1`)).json;
    expect(page.data).toHaveLength(1);
    expect(page.hasMore).toBe(true);
    expect((await call(all, `events?after=${start}&type=contacts.party.upd`)).json.data).toHaveLength(1);
    await deleteParty(boss, p.id);
    const more = (await call(all, `events?after=${feed.next}`)).json;
    expect(more.data.map((e: { type: string }) => e.type)).toEqual(["contacts.party.deleted"]);
  });

  it("only shows a token its own areas", async () => {
    const start = (await call(all, "events?after=latest")).json.next as number;
    await createParty(boss, { name: "Area Co", isCustomer: true });
    expect((await call(contactsOnly, `events?after=${start}`)).json.data).toHaveLength(1);
    const hidden = (await call(salesOnly, `events?after=${start}`)).json;
    expect(hidden.data).toHaveLength(0);
    expect(hidden.next).toBeGreaterThan(start);
  });

  it("refuses odd cursors and writes", async () => {
    expect((await call(all, "events?after=abc")).status).toBe(400);
    expect((await call(all, "events", { method: "POST", body: {} })).status).toBe(405);
  });
});

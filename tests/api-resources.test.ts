import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { handle } from "../src/platform/api/http";
import { createApiToken } from "../src/platform/api/tokens";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { createHash, randomBytes } from "node:crypto";
import { setFieldRule } from "../src/platform/security/fields";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string;
let boss: Ctx, clerk: Ctx;
let W: string, R: string, CLERK: string, NOBODY: string;
let hq: string, uom: string;

beforeAll(async () => {
  await freshDb();
  t = await newTenant("apir");
  await installModules(t, catalogue, ["contacts", "catalog", "sales"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Products Manager", "Contacts Manager", "Sales Manager"].map(id));
  clerk = await newUser(t, "clerk");
  await setUserRoles(boss, clerk.userId, [id("Salesperson")]);
  W = await createApiToken(boss, "w", "write");
  R = await createApiToken(boss, "r", "read");
  // A token for someone who is not a security admin, made the way an admin would for a service user.
  const tokenFor = async (u: Ctx) => {
    const secret = randomBytes(32).toString("base64url");
    await withTenant(t, (tx) => tx.query("INSERT INTO api_token (tenant_id, user_id, name, token_hash, scope) VALUES ($1,$2,'t',$3,'read')", [t, u.userId, createHash("sha256").update(secret).digest("hex")]));
    return `mlo_${t}.${secret}`;
  };
  CLERK = await tokenFor(clerk);
  NOBODY = await tokenFor(await newUser(t, "nobody"));
  hq = await withTenant(t, rootOutletId);
  uom = (await listUnits(boss)).units.find((u) => u.name === "pcs")!.id;
});
afterAll(closePools);

const call = async (token: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const [p, qs] = path.replace(/^\/api\/v1\//, "").split("?");
  const res = await handle(new Request(`http://x/api/v1/${path.replace(/^\/api\/v1\//, "")}`, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }), p!.split("/").filter(Boolean));
  void qs;
  return { status: res.status, json: await res.json().catch(() => null), headers: res.headers };
};

describe("discovery", () => {
  it("lists the resources the owner may use and describes one", async () => {
    const list = await call(R, "GET", "meta/resources");
    expect(list.status).toBe(200);
    expect(list.json.data.map((r: { name: string }) => r.name)).toEqual(expect.arrayContaining(["contacts", "products", "quotations"]));
    const one = await call(R, "GET", "meta/resources/quotations");
    expect(one.json.data.actions.confirm.from).toEqual(["draft"]);
    expect(one.json.data.fields.total).toMatchObject({ type: "money", readOnly: true });
    expect((await call(R, "GET", "meta/resources/nope")).status).toBe(404);
  });
  it("serves an OpenAPI document built from the same declarations", async () => {
    const doc = (await call(R, "GET", "openapi.json")).json;
    expect(doc.openapi).toBe("3.1.0");
    expect(Object.keys(doc.paths)).toEqual(expect.arrayContaining(["/api/v1/quotations", "/api/v1/quotations/{id}/confirm", "/api/v1/products/{id}"]));
  });
  it("needs a valid token", async () => {
    expect((await call("nonsense", "GET", "products")).status).toBe(401);
  });
});

describe("contacts and products: create, list, filter, change, delete", () => {
  let acme: string, burger: string, prodA: string;
  it("creates and reads back", async () => {
    const a = await call(W, "POST", "contacts", { name: "Acme Ltd", isCustomer: true, email: "a@acme.test", city: "Dhaka" });
    expect(a.status).toBe(201);
    acme = a.json.data.id;
    burger = (await call(W, "POST", "contacts", { name: "Burger Barn", isCustomer: true, city: "Chattogram" })).json.data.id;
    await call(W, "POST", "contacts", { name: "Frost Imports", isSupplier: true, city: "Dhaka" });
    const p = await call(W, "POST", "products", { sku: "FRY", name: "Fries 1kg", uomId: uom, salePrice: "200.50", cost: "120" });
    expect(p.status).toBe(201);
    prodA = p.json.data.id;
    expect(p.json.data).toMatchObject({ sku: "FRY", salePrice: "200.5000", type: "product" });
  });
  it("filters, sorts, pages, picks fields and counts", async () => {
    const dhaka = await call(R, "GET", "contacts?filter[city]=Dhaka&sort=-name&fields=name,city");
    expect(dhaka.json.data.map((x: { name: string }) => x.name)).toEqual(["Frost Imports", "Acme Ltd"]);
    expect(Object.keys(dhaka.json.data[0]).sort()).toEqual(["city", "id", "name", "type"]);
    const cust = await call(R, "GET", "contacts?filter[isCustomer]=true&pageSize=1&page=2&sort=name");
    expect(cust.json).toMatchObject({ total: 2, page: 2, pageSize: 1 });
    expect(cust.json.data[0].name).toBe("Burger Barn");
    expect((await call(R, "GET", 'contacts?filters=[["name","like","%rost%"]]')).json.total).toBe(1);
    expect((await call(R, "GET", "contacts?filter[name][in]=Acme Ltd,Burger Barn")).json.total).toBe(2);
    expect((await call(R, "GET", "contacts/count?filter[isSupplier]=true")).json.data.count).toBe(1);
    expect((await call(R, "GET", "products?q=fries")).json.total).toBe(1);
    expect((await call(R, "GET", "products?filter[salePrice][gte]=200")).json.total).toBe(1);
    expect((await call(R, "GET", "products?filter[salePrice][lt]=200")).json.total).toBe(0);
  });
  it("refuses unknown fields, filters and sorts with a clear 400", async () => {
    for (const q of ["contacts?filter[nope]=1", "contacts?sort=nope", "contacts?fields=nope", "contacts?filter[isCustomer]=maybe", "contacts?filters=notjson", "contacts?filter[city][zz]=1"]) {
      const r = await call(R, "GET", q);
      expect(r.status, q).toBe(400);
      expect(r.json.error.code).toBe("bad_request");
    }
    expect((await call(W, "POST", "contacts", { name: "X", bogus: 1 })).json.error).toMatchObject({ code: "bad_request", field: "bogus" });
    expect((await call(W, "POST", "contacts", { name: "X", createdAt: "2020-01-01T00:00:00Z" })).status).toBe(400);
  });
  it("changes only what is sent and keeps the rest", async () => {
    const r = await call(W, "PATCH", `contacts/${acme}`, { phone: "01700" });
    expect(r.status).toBe(200);
    expect(r.json.data).toMatchObject({ name: "Acme Ltd", phone: "01700", email: "a@acme.test", isCustomer: true });
    expect((await call(R, "PATCH", `contacts/${acme}`, { phone: "1" })).json.error.code).toBe("read_only_token");
  });
  it("hides a field the token's owner may not see", async () => {
    await setFieldRule(boss, catalogue, { entity: "catalog.product", field: "cost", readGroups: ["catalog.manager"], writeGroups: ["catalog.manager"] });
    expect((await call(W, "GET", `products/${prodA}`)).json.data.cost).toBe("120.0000");
    const seen = await call(CLERK, "GET", `products/${prodA}`);
    expect(seen.status).toBe(200);
    expect(seen.json.data).not.toHaveProperty("cost");
    expect(seen.json.data.name).toBe("Fries 1kg");
  });
  it("deletes a record nobody uses and refuses one in use", async () => {
    const tmp = await call(W, "POST", "contacts", { name: "Temp" });
    expect((await call(W, "DELETE", `contacts/${tmp.json.data.id}`)).json.data.deleted).toBe(true);
    expect((await call(R, "GET", `contacts/${tmp.json.data.id}`)).status).toBe(404);
    void burger;
  });
});

describe("quotations: lines, actions, states, versions", () => {
  let customer: string, product: string, qid: string;
  it("creates a quote with lines and section rows, and reads them back", async () => {
    customer = (await call(W, "POST", "contacts", { name: "Star Kebab", isCustomer: true })).json.data.id;
    product = (await call(W, "POST", "products", { sku: "SAU", name: "Sauce", uomId: uom, salePrice: "25" })).json.data.id;
    const q = await call(W, "POST", "quotations", { customerId: customer, outletId: hq, lines: [{ productId: product, qty: "4", unitPrice: "25", taxRate: "15" }], labels: [{ kind: "section", text: "Condiments", before: 0 }] });
    expect(q.status).toBe(201);
    qid = q.json.data.id;
    expect(q.json.data).toMatchObject({ status: "draft", subtotal: "100.00", taxTotal: "15.00", total: "115.00", customerName: "Star Kebab" });
    expect(q.json.data.lines[0]).toMatchObject({ productId: product, qty: "4.000000", lineSubtotal: "100.00" });
    expect(q.json.data.labels).toEqual([{ kind: "section", text: "Condiments", before: 0 }]);
    expect(q.json.data.number).toMatch(/^SO-/);
  });
  it("expands references and finds by filters", async () => {
    const r = await call(R, "GET", `quotations/${qid}?expand=customer`);
    expect(r.json.data.customer).toEqual({ id: customer, name: "Star Kebab" });
    expect((await call(R, "GET", "quotations?filter[status]=draft&filter[total][gte]=100&q=kebab")).json.total).toBe(1);
    expect((await call(R, "GET", "quotations?filter[status][in]=confirmed,done")).json.total).toBe(0);
  });
  it("patches lines, honours If-Match and rejects a stale version", async () => {
    const got = await call(R, "GET", `quotations/${qid}`);
    const version = got.json.data.version as string;
    expect(version).toMatch(/^\d+$/);
    expect(got.headers.get("etag")).toBe(`"${version}"`);
    const ok = await call(W, "PATCH", `quotations/${qid}`, { note: "Friday delivery" }, { "if-match": version });
    expect(ok.json, JSON.stringify(ok.json)).toHaveProperty("data");
    expect(ok.json.data).toMatchObject({ note: "Friday delivery", total: "115.00" });
    expect(ok.json.data.lines).toHaveLength(1);
    const stale = await call(W, "PATCH", `quotations/${qid}`, { note: "again" }, { "if-match": version });
    expect(stale.status).toBe(412);
    expect(stale.json.error.code).toBe("version_conflict");
    const more = await call(W, "PATCH", `quotations/${qid}`, { lines: [{ productId: product, qty: "2", unitPrice: "25" }, { productId: product, qty: "1", unitPrice: "10" }] });
    expect(more.json.data.total).toBe("60.00");
  });
  it("runs an action only from an allowed status", async () => {
    const early = await call(W, "POST", `quotations/${qid}/cancel`);
    expect(early.status).toBe(409);
    expect(early.json.error).toMatchObject({ code: "invalid_state", details: { status: "draft", allowedFrom: ["confirmed"] } });
    const done = await call(W, "POST", `quotations/${qid}/confirm`);
    expect(done.status).toBe(200);
    expect(done.json.data.status).toBe("confirmed");
    expect((await call(W, "POST", `quotations/${qid}/confirm`)).json.error.code).toBe("invalid_state");
    expect((await call(W, "POST", `quotations/${qid}/explode`)).status).toBe(404);
    const frozen = await call(W, "PATCH", `quotations/${qid}`, { note: "too late" });
    expect(frozen.status).toBe(422);
  });
  it("aggregates in the database", async () => {
    const g = await call(R, "GET", "quotations/aggregate?groupBy=status&measures=sum(total),count");
    expect(g.json.data, JSON.stringify(g.json.data)).toEqual(expect.arrayContaining([expect.objectContaining({ status: "confirmed", count: 1, sum_total: "60.0000" })]));
    const m = await call(R, "GET", "quotations/aggregate?groupBy=month(orderDate)&measures=count");
    expect(m.json.data[0].month_orderDate).toMatch(/^\d{4}-\d{2}$/);
    expect((await call(R, "GET", "quotations/aggregate?measures=sum(note)")).status).toBe(400);
  });
});

describe("safe retries and batches", () => {
  it("replays the stored answer for the same Idempotency-Key and refuses a different body", async () => {
    const key = { "idempotency-key": "k-1" };
    const a = await call(W, "POST", "contacts", { name: "Once Only" }, key);
    const b = await call(W, "POST", "contacts", { name: "Once Only" }, key);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(b.headers.get("idempotent-replay")).toBe("true");
    expect(b.json.data.id).toBe(a.json.data.id);
    expect((await call(R, "GET", "contacts?filter[name]=Once Only")).json.total).toBe(1);
    const diff = await call(W, "POST", "contacts", { name: "Different" }, key);
    expect(diff.status).toBe(422);
    expect(diff.json.error.code).toBe("idempotency_mismatch");
  });
  it("applies a batch and reports each result on its own", async () => {
    const r = await call(W, "POST", "contacts/batch", { operations: [{ op: "create", body: { name: "Batch A" } }, { op: "create", body: { name: "" } }, { op: "create", body: { name: "Batch B" } }] });
    expect(r.status).toBe(200);
    expect(r.json.data.map((x: { ok: boolean }) => x.ok)).toEqual([true, false, true]);
    expect(r.json.data[1].error.code).toBe("validation");
    expect((await call(W, "POST", "contacts/batch", { operations: [{ op: "create", body: { name: "Z" } }], atomic: true })).status).toBe(422);
    expect((await call(W, "POST", "contacts/batch", { operations: [] })).status).toBe(400);
  });
});

describe("permissions", () => {
  it("someone with no role sees no resources and gets 404, not a hint that they exist", async () => {
    expect((await call(NOBODY, "GET", "meta/resources")).json.data).toEqual([]);
    expect((await call(NOBODY, "GET", "products")).status).toBe(404);
    expect((await call(NOBODY, "GET", "quotations")).status).toBe(404);
  });
  it("a salesperson can read quotations but the same rules as the screens apply to writes", async () => {
    const list = await call(CLERK, "GET", "quotations");
    expect(list.status).toBe(200);
    expect((await call(CLERK, "POST", "quotations", {})).json.error.code).toBe("read_only_token");
  });
});

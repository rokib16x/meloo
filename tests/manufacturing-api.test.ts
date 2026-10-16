import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProduct, listUnits } from "../modules/catalog/service";
import { listLocations, receiveStock } from "../modules/inventory/service";
import { handle } from "../src/platform/api/http";
import { createApiToken } from "../src/platform/api/tokens";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let W: string, flour: string, bread: string, main: string;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("mrpapi");
  await installModules(t, catalogue, ["manufacturing"]);
  const boss: Ctx = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Manufacturing Manager", "Inventory Manager", "Products Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  main = (await listLocations(boss)).find((l) => l.name === "Main stock")!.id;
  flour = (await createProduct(boss, { sku: "FL", name: "Flour", uomId: u.kg!, cost: "10" })).id;
  bread = (await createProduct(boss, { sku: "BR", name: "Bread", uomId: u.pcs!, cost: "0" })).id;
  await receiveStock(boss, { productId: flour, toLocationId: main, qty: "20", unitCost: "10" });
  W = await createApiToken(boss, "w", "write");
});
afterAll(closePools);

const call = async (method: string, path: string, body?: unknown) => {
  const [p] = path.split("?");
  const res = await handle(new Request(`http://x/api/v1/${path}`, { method, headers: { authorization: `Bearer ${W}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), p!.split("/"));
  return { status: res.status, json: await res.json() };
};

describe("manufacturing over the API", () => {
  it("makes a product from a bill of materials", async () => {
    const b = await call("POST", "boms", { productId: bread, qtyProduced: "10", lines: [{ productId: flour, qty: "5" }] });
    expect(b.status).toBe(201);
    expect(b.json.data).toMatchObject({ number: "BOM-00001", productName: "Bread", costEach: "5.0000" });
    expect(b.json.data.lines).toEqual([{ productId: flour, sku: "FL", productName: "Flour", qty: "5.000000", unitCost: "10.0000" }]);
    const o = await call("POST", "manufacturing-orders", { bomId: b.json.data.id, qty: "20", locationId: main });
    expect(o.json.data).toMatchObject({ number: "MO-00001", state: "draft", productName: "Bread" });
    expect((await call("POST", `manufacturing-orders/${o.json.data.id}/produce`)).json.error.code).toBe("invalid_state");
    expect((await call("POST", `manufacturing-orders/${o.json.data.id}/confirm`)).json.data.state).toBe("confirmed");
    const made = await call("POST", `manufacturing-orders/${o.json.data.id}/produce`);
    expect(made.status).toBe(200);
    expect(made.json.data.state).toBe("done");
    expect((await call("GET", "boms?filter[isActive]=true&expand=product")).json.data[0].product).toMatchObject({ name: "Bread" });
  });
});

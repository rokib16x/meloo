import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addTemplateValues, createTemplate, getTemplate, listProducts, listTemplates, listUnits } from "../modules/catalog/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, viewer: Ctx, unit: string;

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("var");
  await installModules(t, catalogue, ["catalog"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Products Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  viewer = await newUser(t, "vic");
  await setUserRoles(boss, viewer.userId, [roles.find((r) => r.name === "Products Viewer")!.id]);
  unit = (await listUnits(boss)).units.find((u) => u.name === "pcs")!.id;
});
afterAll(closePools);

describe("product variants", () => {
  it("makes one product for every combination, with its own code, name and price", async () => {
    const r = await createTemplate(boss, { name: "Tee", baseSku: "TEE", uomId: unit, salePrice: "500", cost: "300", attributes: { Size: ["S", "M", "L"], Colour: ["Red", "Dark Blue"] } });
    expect(r.variants).toBe(6);
    const { variants, template } = await getTemplate(boss, r.id);
    expect(variants.map((v) => v.sku)).toContain("TEE-M-DARKBL");
    expect(variants.find((v) => v.sku === "TEE-S-RED")).toMatchObject({ name: "Tee (S, Red)", sale_price: "500.0000" });
    expect(template.variants).toBe(6);
    expect((await listProducts(boss, { q: "Tee" })).total).toBe(6);
  });

  it("adds only the missing products when a value is added, and keeps the old ones", async () => {
    const t = (await listTemplates(boss))[0]!;
    expect(await addTemplateValues(boss, t.id, { Size: ["XL"] })).toBe(2); // XL in each of the two colours
    expect(await addTemplateValues(boss, t.id, { Size: ["XL"] })).toBe(0);
    expect((await getTemplate(boss, t.id)).variants).toHaveLength(8);
    await expect(addTemplateValues(boss, t.id, { Fabric: ["Cotton"] })).rejects.toThrow(/existing attributes/);
  });

  it("refuses duplicates, too many combinations and viewers", async () => {
    await expect(createTemplate(boss, { name: "Tee 2", baseSku: "TEE", uomId: unit, attributes: { Size: ["S"] } })).rejects.toThrow(/base code/);
    const big = Array.from({ length: 30 }, (_, i) => `v${i}`);
    await expect(createTemplate(boss, { name: "Huge", baseSku: "HUGE", uomId: unit, attributes: { A: big, B: big } })).rejects.toThrow(/limit is 200/);
    await expect(createTemplate(viewer, { name: "No", baseSku: "NO", uomId: unit, attributes: { Size: ["S"] } })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await listTemplates(viewer)).length).toBe(1);
  });
});

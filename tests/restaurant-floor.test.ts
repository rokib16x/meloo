import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { archiveTable, createTable, deleteFloor, listFloors, listTables, openTab, saveFloor, saveLayout, updateTable } from "../modules/restaurant/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, waiter: Ctx, hq: string;

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("floorplan");
  await installModules(t, catalogue, ["restaurant"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Restaurant Manager"].map(id));
  waiter = await newUser(t, "wanda");
  await setUserRoles(boss, waiter.userId, [id("Waiter")]);
  hq = await withTenant(t, rootOutletId);
});
afterAll(closePools);

describe("the floor plan", () => {
  it("keeps floors and puts new tables where they do not overlap", async () => {
    const main = await saveFloor(boss, { outletId: hq, name: "Main" });
    const patio = await saveFloor(boss, { outletId: hq, name: "Patio" });
    const a = await createTable(boss, { outletId: hq, name: "A1", seats: 4, floorId: main.id });
    const b = await createTable(boss, { outletId: hq, name: "A2", seats: 2, floorId: main.id });
    const c = await createTable(boss, { outletId: hq, name: "P1", seats: 6, floorId: patio.id });
    expect((await listFloors(boss)).map((f) => f.name)).toEqual(["Main", "Patio"]);
    expect(Math.abs(a.pos_x - b.pos_x) + Math.abs(a.pos_y - b.pos_y)).toBeGreaterThanOrEqual(100);
    expect(c.pos_x).toBe(a.pos_x); // another floor starts from the first spot again
  });

  it("saves where tables were dragged, their shape, size and colour", async () => {
    const [t1] = (await listTables(boss)).filter((x) => x.name === "A1");
    await saveLayout(boss, [{ id: t1!.id, x: 330, y: 140 }]);
    await updateTable(boss, t1!.id, { shape: "round", color: 3, width: 160, height: 160, name: "Window", seats: 5 });
    const now = (await listTables(boss)).find((x) => x.id === t1!.id)!;
    expect(now).toMatchObject({ pos_x: 330, pos_y: 140, shape: "round", color: 3, width: 160, height: 160, name: "Window", seats: 5 });
    await expect(updateTable(boss, t1!.id, { color: 9 })).rejects.toThrow();
    await expect(updateTable(boss, t1!.id, { width: 10 })).rejects.toThrow();
  });

  it("only managers change the layout", async () => {
    const [t1] = await listTables(waiter);
    await expect(saveLayout(waiter, [{ id: t1!.id, x: 10, y: 10 }])).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveFloor(waiter, { outletId: hq, name: "Nope" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("a table with a tab open can't be taken away, and a closed floor leaves its tables loose", async () => {
    const tb = (await listTables(boss)).find((x) => x.name === "P1")!;
    await openTab(boss, { outletId: hq, tableId: tb.id, guests: 2 });
    await expect(archiveTable(boss, tb.id)).rejects.toThrow("Close the tab");
    const patio = (await listFloors(boss)).find((f) => f.name === "Patio")!;
    await deleteFloor(boss, patio.id);
    expect((await listTables(boss)).find((x) => x.id === tb.id)?.floor_id).toBeNull();
  });
});

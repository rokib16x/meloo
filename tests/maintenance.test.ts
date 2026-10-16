import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRequest, deleteEquipment, deletePlan, listEquipment, listPlans, listRequests, maintenanceStats, moveRequest, runDuePlans, saveEquipment, savePlan } from "../modules/maintenance/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let t: string, boss: Ctx, tech: Ctx, reader: Ctx, nobody: Ctx, oven: string;
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

beforeAll(async () => {
  await freshDb();
  t = await newTenant("maint");
  await installModules(t, catalogue, ["maintenance"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Maintenance Manager"].map(id));
  tech = await newUser(t, "tom");
  reader = await newUser(t, "rae");
  nobody = await newUser(t, "nobody");
  await setUserRoles(boss, tech.userId, [id("Maintenance Technician")]);
  await setUserRoles(boss, reader.userId, [id("Maintenance Reader")]);
});
afterAll(closePools);

describe("equipment and requests", () => {
  it("are kept by managers, and requests are raised and worked by technicians", async () => {
    oven = (await saveEquipment(boss, { name: "Deck oven", serial: "OV-1", category: "Kitchen", place: "Bakery", responsibleId: tech.userId, warrantyUntil: day(30) })).id;
    await expect(saveEquipment(boss, { name: "Deck oven" })).rejects.toThrow(/already used/);
    await expect(saveEquipment(tech, { name: "Mine" })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await listEquipment(reader))[0]).toMatchObject({ name: "Deck oven", under_warranty: true, open_requests: 0, responsible_name: "tom" });
    const r = await createRequest(tech, { equipmentId: oven, title: "Door will not close", priority: 3 });
    expect(r.number).toBe("MR-00001");
    await expect(createRequest(reader, { equipmentId: oven, title: "x" })).rejects.toBeInstanceOf(ForbiddenError);
    await moveRequest(tech, r.id, "in_progress");
    expect((await listRequests(reader, { open: true }))[0]).toMatchObject({ stage: "in_progress", assignee_name: "tom", priority: 3 });
    await moveRequest(tech, r.id, "repaired", "2.5");
    const done = (await listRequests(boss, { stage: "repaired" }))[0]!;
    expect(done).toMatchObject({ hours: "2.50", closed_at: expect.any(String) });
    expect(await maintenanceStats(boss)).toMatchObject({ open: 0, doneThisMonth: 1, avgHours: "2.50" });
    await moveRequest(tech, r.id, "new"); // reopening clears the closing time
    expect((await listRequests(boss, { open: true })).map((x) => x.number)).toEqual(["MR-00001"]);
    await expect(moveRequest(tech, r.id, "repaired", "lots")).rejects.toThrow(/hours as a number/);
  });

  it("scrapping retires the equipment so nothing more is raised against it", async () => {
    const eq = (await saveEquipment(boss, { name: "Old mixer" })).id;
    const r = await createRequest(tech, { equipmentId: eq, title: "Seized" });
    await moveRequest(tech, r.id, "scrapped");
    expect((await listEquipment(boss)).some((e) => e.id === eq)).toBe(false);
    expect((await listEquipment(boss, true)).some((e) => e.id === eq)).toBe(true);
    await expect(createRequest(tech, { equipmentId: eq, title: "Again" })).rejects.toThrow(/not in use/);
    await expect(deleteEquipment(boss, eq)).rejects.toThrow(/still used/);
  });
});

describe("preventive plans", () => {
  it("raise a request on their date, then move on by the interval, and wait while one is still open", async () => {
    await savePlan(boss, { equipmentId: oven, title: "Clean and calibrate", everyDays: 30, nextDue: day(-1) });
    await expect(savePlan(tech, { equipmentId: oven, title: "x", everyDays: 5, nextDue: day(1) })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(savePlan(boss, { equipmentId: oven, title: "x", everyDays: 0, nextDue: day(1) })).rejects.toThrow(/At least 1/);
    expect(await runDuePlans(t)).toBe(1);
    const mine = (await listRequests(boss, { open: true })).find((r) => r.kind === "preventive")!;
    expect(mine).toMatchObject({ title: "Clean and calibrate", assignee_name: "tom", scheduled_for: day(-1) });
    const [plan] = await listPlans(boss, oven);
    expect(plan!.next_due).toBe(day(29)); // -1 + 30
    expect(await runDuePlans(t)).toBe(0);
    // Overdue by several periods: only one request, and the date lands in the future.
    await savePlan(boss, { id: plan!.id, equipmentId: oven, title: plan!.title, everyDays: 7, nextDue: day(-20) });
    await moveRequest(tech, mine.id, "repaired");
    expect(await runDuePlans(t)).toBe(1);
    expect((await listPlans(boss, oven))[0]!.next_due > day(0)).toBe(true);
    await deletePlan(boss, plan!.id);
    expect(await listPlans(boss, oven)).toEqual([]);
    await expect(listRequests(nobody)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

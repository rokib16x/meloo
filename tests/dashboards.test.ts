import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLead } from "../modules/crm/service";
import { addTile, createBoard, deleteBoard, getBoard, listBoards, listMetrics, moveTile, removeTile, updateBoard } from "../modules/dashboards/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, ann: Ctx, bob: Ctx, mgr: Ctx;

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("dash");
  await installModules(t, catalogue, ["dashboards", "crm"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "CRM Manager", "Dashboards Member"].map(id));
  ann = await newUser(t, "ann");
  bob = await newUser(t, "bob");
  mgr = await newUser(t, "mia");
  await setUserRoles(boss, ann.userId, [id("Dashboards Member")]); // can use dashboards but not read the CRM
  await setUserRoles(boss, bob.userId, [id("Dashboards Member"), id("CRM Manager")]);
  await setUserRoles(boss, mgr.userId, [id("Dashboards Manager")]);
  await createLead(boss, { name: "Hotel kitchen", kind: "opportunity", expectedRevenue: "260000" });
  await createLead(boss, { name: "Burger Barn", kind: "opportunity", expectedRevenue: "40000" });
});
afterAll(closePools);

describe("boards", () => {
  it("offer the measures apps provide, grouped by app", () => {
    const m = listMetrics();
    expect(m.length).toBeGreaterThan(10);
    expect(new Set(m.map((x) => x.group))).toContain("CRM");
    expect(m.find((x) => x.key === "sales.revenue_month")).toMatchObject({ shape: "series", period: true, unit: "money" });
  });

  it("belong to their owner, and shared ones are seen by everyone", async () => {
    const mine = await createBoard(boss, { name: "Morning check" });
    await expect(createBoard(boss, { name: "Morning check" })).rejects.toBeInstanceOf(UserError);
    expect((await listBoards(ann)).map((b) => b.name)).not.toContain("Morning check");
    await updateBoard(boss, mine.id, { shared: true });
    expect((await listBoards(ann)).find((b) => b.id === mine.id)).toMatchObject({ mine: false, owner_name: expect.any(String), is_shared: true });
    await expect(updateBoard(ann, mine.id, { name: "Hijacked" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(addTile(ann, mine.id, { metric: "crm.open_revenue" })).rejects.toBeInstanceOf(ForbiddenError);
    await updateBoard(mgr, mine.id, { name: "Morning check (shared)" }); // a manager may
    expect((await listBoards(boss)).find((b) => b.id === mine.id)!.name).toBe("Morning check (shared)");
  });

  it("show each viewer only what they may read, never the owner's figures", async () => {
    const board = (await listBoards(boss))[0]!;
    await addTile(boss, board.id, { metric: "crm.open_revenue", title: "Open deals" });
    await addTile(boss, board.id, { metric: "crm.pipeline_stage", view: "table" });
    const asBoss = await getBoard(boss, board.id);
    expect(asBoss.tiles[0]).toMatchObject({ label: "Expected revenue (open deals)", title: "Open deals", data: { status: "ok", result: { value: "300000.00" } } });
    const stage = asBoss.tiles[1]!;
    expect(stage.data.status).toBe("ok");
    if (stage.data.status === "ok") expect((stage.data.result as { rows: { label: string; value: string }[] }).rows.reduce((n, r) => n + Number(r.value), 0)).toBe(300000);
    const asAnn = await getBoard(ann, board.id);
    expect(asAnn.tiles.map((t) => t.data.status)).toEqual(["denied", "denied"]);
    expect((await getBoard(bob, board.id)).tiles[0]!.data.status).toBe("ok");
  });

  it("show 'unavailable' for an app that is not switched on here, and keep a period only where it means something", async () => {
    const board = (await listBoards(boss))[0]!;
    await addTile(boss, board.id, { metric: "helpdesk.open_tickets" });
    await addTile(boss, board.id, { metric: "sales.revenue_month", days: 30 });
    await addTile(boss, board.id, { metric: "crm.win_rate", days: 30 });
    const tiles = (await getBoard(boss, board.id)).tiles;
    expect(tiles.find((t) => t.metric === "helpdesk.open_tickets")!.data.status).not.toBe("ok");
    expect(tiles.find((t) => t.metric === "sales.revenue_month")!.days).toBe(30);
    expect(tiles.find((t) => t.metric === "crm.win_rate")!.days).toBeNull();
  });

  it("refuse an unknown measure and a silly period, move tiles, and remove them", async () => {
    const board = (await listBoards(boss))[0]!;
    await expect(addTile(boss, board.id, { metric: "nope.nothing" })).rejects.toThrow("isn't available");
    await expect(addTile(boss, board.id, { metric: "sales.revenue_month", days: 13 })).rejects.toBeInstanceOf(UserError);
    const before = (await getBoard(boss, board.id)).tiles.map((t) => t.id);
    await moveTile(boss, before[1]!, "up");
    expect((await getBoard(boss, board.id)).tiles.map((t) => t.id).slice(0, 2)).toEqual([before[1], before[0]]);
    await moveTile(boss, before[1]!, "up"); // already first: nothing changes
    await removeTile(boss, before[0]!);
    expect((await getBoard(boss, board.id)).tiles).toHaveLength(before.length - 1);
  });

  it("hold at most 24 tiles, and go with their tiles when deleted, by the owner or a manager only", async () => {
    const full = await createBoard(boss, { name: "Everything" });
    for (let i = 0; i < 24; i++) await addTile(boss, full.id, { metric: "crm.open_revenue" });
    await expect(addTile(boss, full.id, { metric: "crm.open_revenue" })).rejects.toThrow("at most 24");
    await expect(deleteBoard(ann, full.id)).rejects.toThrow();
    await deleteBoard(boss, full.id);
    expect((await listBoards(boss)).map((b) => b.name)).not.toContain("Everything");
    await expect(getBoard(boss, full.id)).rejects.toBeInstanceOf(UserError);
  });
});

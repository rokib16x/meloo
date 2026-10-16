import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addItem, deleteItem, dueCount, myList, setDone, updateItem } from "../modules/todo/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, ann: Ctx, bob: Ctx, nobody: Ctx;
const TODAY = "2030-06-10";
const day = (n: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("todo");
  await installModules(t, catalogue, ["todo"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "To-do Member"].map(id));
  ann = await newUser(t, "ann");
  bob = await newUser(t, "bob");
  nobody = await newUser(t, "nobody");
  for (const u of [ann, bob]) await setUserRoles(boss, u.userId, [id("To-do Member")]);
});
afterAll(closePools);

describe("to-do list", () => {
  it("is private: other people, even the owner of the company, see none of it", async () => {
    await addItem(ann, { title: "Call the supplier" });
    expect((await myList(ann, TODAY)).later.map((i) => i.title)).toEqual(["Call the supplier"]);
    expect(Object.values(await myList(bob, TODAY)).flat()).toHaveLength(0);
    expect(Object.values(await myList(boss, TODAY)).flat()).toHaveLength(0);
    await expect(myList(nobody, TODAY)).rejects.toThrow();
    const mine = (await myList(ann, TODAY)).later[0]!;
    await expect(setDone(bob, mine.id, true)).rejects.toBeDefined();
    await expect(deleteItem(bob, mine.id)).rejects.toBeDefined();
  });

  it("is sorted into late, today, this week, later and done", async () => {
    await addItem(bob, { title: "Late invoice", dueDate: day(-2) });
    await addItem(bob, { title: "Today", dueDate: day(0), priority: 2 });
    await addItem(bob, { title: "Today too", dueDate: day(0) });
    await addItem(bob, { title: "Friday", dueDate: day(4) });
    await addItem(bob, { title: "Next month", dueDate: day(30) });
    await addItem(bob, { title: "Someday" });
    const done = await addItem(bob, { title: "Finished" });
    await setDone(bob, done.id, true);
    const g = await myList(bob, TODAY);
    expect(g.overdue.map((i) => i.title)).toEqual(["Late invoice"]);
    expect(g.today.map((i) => i.title)).toEqual(["Today", "Today too"]); // higher priority first
    expect(g.upcoming.map((i) => i.title)).toEqual(["Friday"]);
    expect(g.later.map((i) => i.title)).toEqual(["Next month", "Someday"]);
    expect(g.done.map((i) => i.title)).toEqual(["Finished"]);
    expect(await dueCount(bob, TODAY)).toBe(3);
  });

  it("can be ticked off and put back, edited without losing what was not changed, and deleted", async () => {
    const it = await addItem(ann, { title: "Pay rent", note: "Transfer by the 5th", dueDate: day(1), priority: 1 });
    await updateItem(ann, it.id, { title: "Pay the rent" });
    expect((await myList(ann, TODAY)).upcoming.find((i) => i.id === it.id)).toMatchObject({ title: "Pay the rent", note: "Transfer by the 5th", due_date: day(1), priority: 1 });
    await setDone(ann, it.id, true);
    expect((await myList(ann, TODAY)).done.map((i) => i.id)).toContain(it.id);
    await setDone(ann, it.id, false);
    expect((await myList(ann, TODAY)).done.map((i) => i.id)).not.toContain(it.id);
    await updateItem(ann, it.id, { dueDate: "" });
    expect((await myList(ann, TODAY)).later.map((i) => i.id)).toContain(it.id);
    await deleteItem(ann, it.id);
    expect(Object.values(await myList(ann, TODAY)).flat().map((i) => i.id)).not.toContain(it.id);
  });

  it("refuses an empty title and a bad date or priority", async () => {
    await expect(addItem(ann, { title: "  " })).rejects.toBeInstanceOf(UserError);
    await expect(addItem(ann, { title: "x", dueDate: "tomorrow" })).rejects.toBeInstanceOf(UserError);
    await expect(addItem(ann, { title: "x", priority: 5 })).rejects.toBeInstanceOf(UserError);
  });
});

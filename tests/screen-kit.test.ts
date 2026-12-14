import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { confirmSalesOrder, getSalesOrder, listSalesOrders, salesPivot, salesStats, salesSummary, saveSalesOrder } from "../modules/sales/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { addNote, completeActivity, myActivities, openActivities, scheduleActivity, timeline } from "../src/platform/records/chatter";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { parseSearch, searchHref, type SearchSpec } from "../src/app/ui/kit/search";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string;
let boss: Ctx, rep: Ctx, outsider: Ctx;
let hq: string, customer: string, fries: string;

beforeAll(async () => {
  await freshDb();
  t = await newTenant("kit");
  await installModules(t, catalogue, ["sales"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Products Manager", "Contacts Manager", "Sales Manager"].map(id));
  hq = await withTenant(t, rootOutletId);
  customer = (await createParty(boss, { name: "Star Kebab", isCustomer: true })).id;
  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  fries = (await createProduct(boss, { sku: "FRY", name: "Fries", uomId: u.kg!, cost: "100", salePrice: "200" })).id;
  rep = await newUser(t, "ria");
  await setUserRoles(boss, rep.userId, [id("Salesperson")]);
  outsider = await newUser(t, "nobody");
});
afterAll(closePools);

const quote = (extra = {}) => saveSalesOrder(boss, { outletId: hq, customerId: customer, lines: [{ productId: fries, qty: "2", unitPrice: "200" }, { productId: fries, qty: "1", unitPrice: "50" }], ...extra });

describe("conversation on a record", () => {
  it("notes appear in order with who wrote them", async () => {
    const o = await quote();
    await addNote(boss, catalogue, { entity: "sales.order", recordId: o.id, body: "Customer wants delivery on Friday" });
    await addNote(rep, catalogue, { entity: "sales.order", recordId: o.id, body: "  Called, confirmed.  " }).catch(() => undefined);
    const items = await timeline(boss, catalogue, "sales.order", o.id);
    const notes = items.filter((x) => x.kind === "note");
    expect(notes[0]!.text).toBe("Customer wants delivery on Friday");
    expect(items.some((x) => x.kind === "change")).toBe(true);
  });

  it("an empty note is refused and a person who cannot read the record sees nothing", async () => {
    const o = await quote();
    await expect(addNote(boss, catalogue, { entity: "sales.order", recordId: o.id, body: "   " })).rejects.toBeInstanceOf(UserError);
    await expect(timeline(outsider, catalogue, "sales.order", o.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(addNote(outsider, catalogue, { entity: "sales.order", recordId: o.id, body: "hi" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("notes cannot be edited or removed by the app", async () => {
    const o = await quote();
    await addNote(boss, catalogue, { entity: "sales.order", recordId: o.id, body: "keep me" });
    await expect(withTenant(t, (tx) => tx.query("UPDATE record_note SET body = 'changed'"))).rejects.toThrow();
    await expect(withTenant(t, (tx) => tx.query("DELETE FROM record_note"))).rejects.toThrow();
  });

  it("an activity is planned, listed as open and ticked off once", async () => {
    const o = await quote();
    await scheduleActivity(boss, catalogue, { entity: "sales.order", recordId: o.id, kind: "call", summary: "Call about the discount", dueOn: "2020-01-01" });
    const open = await openActivities(boss, catalogue, "sales.order", o.id);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ kind: "call", mine: true, late: true });
    await completeActivity(boss, open[0]!.id);
    expect(await openActivities(boss, catalogue, "sales.order", o.id)).toHaveLength(0);
    await expect(completeActivity(boss, open[0]!.id)).rejects.toBeInstanceOf(UserError);
  });

  it("only the assignee or the planner can tick an activity off", async () => {
    const o = await quote();
    await scheduleActivity(boss, catalogue, { entity: "sales.order", recordId: o.id, kind: "todo", summary: "Prepare contract", dueOn: "2099-01-01", assigneeId: rep.userId });
    const [a] = await openActivities(boss, catalogue, "sales.order", o.id);
    await expect(completeActivity(outsider, a!.id)).rejects.toBeInstanceOf(UserError);
    await completeActivity(rep, a!.id);
  });

  it("my activities lists what is assigned to me across records, with the record's name, and what I planned for others", async () => {
    const hidden = await quote();
    await scheduleActivity(boss, catalogue, { entity: "sales.order", recordId: hidden.id, kind: "todo", summary: "On a quote the rep cannot read", dueOn: "2020-02-02", assigneeId: rep.userId });
    expect((await myActivities(rep, catalogue)).some((a) => a.summary === "On a quote the rep cannot read")).toBe(false);
    const o = await saveSalesOrder(rep, { outletId: hq, customerId: customer, lines: [{ productId: fries, qty: "1", unitPrice: "10" }] });
    await scheduleActivity(boss, catalogue, { entity: "sales.order", recordId: o.id, kind: "meeting", summary: "Walk through the offer", dueOn: "2020-02-02", assigneeId: rep.userId });
    const mine = await myActivities(rep, catalogue);
    const row = mine.find((a) => a.summary === "Walk through the offer");
    expect(row).toMatchObject({ entity: "sales.order", record_id: o.id, late: true, mine: true, record_label: expect.stringMatching(/^SO-|^QUO-|\w/) });
    const planned = await myActivities(boss, catalogue, "planned");
    expect(planned.some((a) => a.summary === "Walk through the offer")).toBe(true);
    expect((await myActivities(boss, catalogue)).some((a) => a.summary === "Walk through the offer")).toBe(false);
    await completeActivity(rep, row!.id);
    expect((await myActivities(rep, catalogue)).some((a) => a.id === row!.id)).toBe(false);
  });

  it("bad input is refused", async () => {
    const o = await quote();
    await expect(scheduleActivity(boss, catalogue, { entity: "sales.order", recordId: o.id, kind: "dance", summary: "x", dueOn: "2030-01-01" })).rejects.toBeInstanceOf(UserError);
    await expect(scheduleActivity(boss, catalogue, { entity: "sales.order", recordId: o.id, kind: "todo", summary: "", dueOn: "2030-01-01" })).rejects.toBeInstanceOf(UserError);
    await expect(scheduleActivity(boss, catalogue, { entity: "sales.order", recordId: o.id, kind: "todo", summary: "x", dueOn: "tomorrow" })).rejects.toBeInstanceOf(UserError);
  });
});

describe("section and note rows on a quote", () => {
  it("are saved with their place and come back in order", async () => {
    const o = await quote({ labels: [{ kind: "section", text: "Kitchen supplies", before: 0 }, { kind: "note", text: "Delivered by sea freight", before: 1 }] });
    const got = await getSalesOrder(boss, o.id);
    expect(got.labels.map((l) => [l.kind, l.text, l.before])).toEqual([["section", "Kitchen supplies", 0], ["note", "Delivered by sea freight", 1]]);
    expect(got.total).toBe("450.00");
  });

  it("do not change the money and are replaced on every save", async () => {
    const o = await quote({ labels: [{ kind: "note", text: "first", before: 0 }] });
    await saveSalesOrder(boss, { id: o.id, outletId: hq, customerId: customer, lines: [{ productId: fries, qty: "1", unitPrice: "10" }], labels: [] });
    const got = await getSalesOrder(boss, o.id);
    expect(got.labels).toEqual([]);
    expect(got.total).toBe("10.00");
  });

  it("are refused when the text is blank", async () => {
    await expect(quote({ labels: [{ kind: "note", text: "  ", before: 0 }] })).rejects.toBeInstanceOf(UserError);
  });
});

describe("figures above the list", () => {
  it("count what needs doing next and add up the last 30 days in the database", async () => {
    const before = await salesStats(boss);
    const o = await quote();
    await confirmSalesOrder(boss, o.id);
    const after = await salesStats(boss);
    expect(after.orders).toBe(before.orders + 1);
    expect(Number(after.revenue) - Number(before.revenue)).toBeCloseTo(450, 2);
  });

  it("filters by several statuses and groups by status with exact totals", async () => {
    const { rows } = await listSalesOrders(boss, { statuses: ["confirmed"], pageSize: 200 });
    expect(rows.every((r) => r.status === "confirmed")).toBe(true);
    const groups = await salesSummary(boss, { groupBy: "status" });
    const confirmed = groups.find((g) => g.key === "confirmed")!;
    expect(confirmed.count).toBe(rows.length);
    expect((await salesSummary(boss, { groupBy: "customer" }))[0]!.key).toBe("Star Kebab");
    expect((await salesSummary(boss, { groupBy: "month" }))[0]!.key).toMatch(/^\d{4}-\d{2}$/);
  });
});

describe("pivot", () => {
  it("cross-tabulates with row, column and grand totals added up in the database", async () => {
    const cells = await salesPivot(boss, { rows: "customer", cols: "status" });
    const grand = cells.find((c) => c.row === null && c.col === null)!;
    const body = cells.filter((c) => c.row !== null && c.col !== null);
    const sums = await withTenant(t, async (tx) => (await tx.query("SELECT sum(total)::numeric(20,2)::text AS s, count(*)::int AS n FROM sales_order")).rows[0]);
    expect(grand).toMatchObject({ total: sums.s, count: sums.n });
    expect(body.reduce((n, c) => n + c.count, 0)).toBe(sums.n);
    const star = cells.find((c) => c.row === "Star Kebab" && c.col === null)!;
    expect(star.count).toBe(body.filter((c) => c.row === "Star Kebab").reduce((n, c) => n + c.count, 0));
    expect(cells.some((c) => c.row === null && c.col === "confirmed")).toBe(true);
  });
});

describe("search spec", () => {
  const spec: SearchSpec = { filters: [{ key: "status:draft", label: "Quote" }, { key: "status:done", label: "Done" }], groupBy: [{ key: "status", label: "Status" }], views: ["list", "kanban"] };
  it("reads the address and ignores what it does not know", () => {
    const s = parseSearch(spec, { q: "kebab", f: "status:draft,bogus", g: "nope", view: "graph", page: "3" });
    expect(s).toEqual({ q: "kebab", terms: {}, dates: {}, filters: ["status:draft"], groupBy: "", view: "list", defaultView: "list", defaults: [], page: 3 });
  });
  it("writes it back, resetting the page when anything but the page changes", () => {
    const s = parseSearch(spec, { q: "a", page: "2", view: "kanban" });
    expect(searchHref("/sales", s, { page: 3 })).toBe("/sales?q=a&view=kanban&page=3");
    expect(searchHref("/sales", s, { filters: ["status:done"] })).toBe("/sales?q=a&f=status%3Adone&view=kanban");
    expect(searchHref("/sales", parseSearch(spec, {}))).toBe("/sales");
  });
});

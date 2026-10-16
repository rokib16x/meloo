import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cancelInvoice, deleteDraftInvoice, getInvoice, postInvoice } from "../modules/billing/service";
import { createParty } from "../modules/contacts/service";
import { createProject, createTask, listTime, logTime, projectStats, updateTime, deleteTime } from "../modules/projects/service";
import { invoiceProjectTime } from "../modules/projects_billing/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { getStates, installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, ann: Ctx, project: string, build: string, design: string;
const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  await freshDb();
  t = await newTenant("pbill");
  await installModules(t, catalogue, ["projects", "billing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Projects Manager", "Contacts Manager", "Billing Manager", "Chief Accountant"].map(id));
  ann = await newUser(t, "ann");
  await setUserRoles(boss, ann.userId, [id("Projects Team Member")]);
  const customer = (await createParty(boss, { name: "Star Kebab", isCustomer: true })).id;
  project = (await createProject(boss, { name: "Menu redesign", customerId: customer, billable: true, hourlyRate: "1200" })).id;
  build = (await createTask(boss, { projectId: project, title: "Build" })).id;
  design = (await createTask(boss, { projectId: project, title: "Design" })).id;
  await logTime(ann, { projectId: project, taskId: build, workDate: day(-3), hours: "5" });
  await logTime(ann, { projectId: project, taskId: build, workDate: day(-2), hours: "2.5" });
  await logTime(ann, { projectId: project, taskId: design, workDate: day(-2), hours: "3" });
  await logTime(ann, { projectId: project, workDate: day(-1), hours: "1", billable: false });
});
afterAll(closePools);

describe("invoicing project hours", () => {
  it("switches on by itself with Projects and Invoicing", async () => {
    expect((await withTenant(t, getStates)).get("projects_billing")).toBe("installed");
  });

  it("drafts one line per task at the hourly rate, and marks those hours as billed", async () => {
    const inv = await invoiceProjectTime(boss, project, { taxRate: "15" });
    const full = await getInvoice(boss, inv.id);
    expect(full).toMatchObject({ status: "draft", kind: "out_invoice", subtotal: "12600.00", tax_total: "1890.00", total: "14490.00", ref: expect.stringMatching(/^PRJ-/) });
    expect(full.lines.map((l) => [l.description, l.qty, l.line_subtotal])).toEqual([
      ["Menu redesign: Build (hours)", "7.500000", "9000.00"],
      ["Menu redesign: Design (hours)", "3.000000", "3600.00"],
    ]);
    const s = await projectStats(boss, project);
    expect(s).toMatchObject({ hours_logged: "11.50", billable_hours: "10.50", unbilled_hours: "0.00", unbilled_amount: "0.00" });
    const billed = (await listTime(boss, { projectId: project })).rows.filter((r) => r.invoice_id === inv.id);
    expect(billed).toHaveLength(3);
    await expect(updateTime(ann, billed[0]!.id, { hours: "1" })).rejects.toThrow("already invoiced");
    await expect(deleteTime(ann, billed[0]!.id)).rejects.toThrow("already invoiced");
    await expect(invoiceProjectTime(boss, project)).rejects.toThrow("no unbilled");
    await deleteDraftInvoice(boss, inv.id); // freeing the hours again
    expect((await projectStats(boss, project)).unbilled_hours).toBe("10.50");
  });

  it("frees the hours when a posted invoice is cancelled", async () => {
    const inv = await invoiceProjectTime(boss, project);
    const posted = await postInvoice(boss, inv.id);
    expect((await projectStats(boss, project)).unbilled_hours).toBe("0.00");
    await cancelInvoice(boss, posted.id);
    expect((await projectStats(boss, project)).unbilled_hours).toBe("10.50");
  });

  it("only bills hours up to the date asked, and needs a customer, a rate and the right to manage", async () => {
    const early = await invoiceProjectTime(boss, project, { through: day(-3) });
    expect((await getInvoice(boss, early.id)).lines.map((l) => l.qty)).toEqual(["5.000000"]);
    await expect(invoiceProjectTime(ann, project)).rejects.toBeInstanceOf(ForbiddenError);
    const noCustomer = (await createProject(boss, { name: "Internal", billable: true, hourlyRate: "100" })).id;
    await expect(invoiceProjectTime(boss, noCustomer)).rejects.toThrow("customer");
    const noRate = (await createProject(boss, { name: "Free", customerId: (await createParty(boss, { name: "Rose Mart", isCustomer: true })).id })).id;
    await expect(invoiceProjectTime(boss, noRate)).rejects.toBeInstanceOf(UserError);
  });
});

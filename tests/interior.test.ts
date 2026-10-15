import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listDimensions } from "../modules/accounting/service";
import { getInvoice, postInvoice } from "../modules/billing/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { createParty } from "../modules/contacts/service";
import { listLocations, receiveStock } from "../modules/inventory/service";
import {
  acceptQuote, addCost, createProject, dueInstallments, getProject, getQuote, listProjects, portfolio, quotePipeline, rejectQuote, reverseCost, reviseQuote, saveQuote, sendQuote,
  setPhaseProgress, setProjectStatus,
} from "../modules/interior/service";
import { collections, invoiceInstallment } from "../modules/interior_billing/service";
import { issueToProject } from "../modules/interior_stock/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string;
let boss: Ctx, sales: Ctx, site: Ctx, reader: Ctx;
let hq: string, client: string, supplier: string, project: string, mainStock: string, tiles: string;
let q1: string;
const TODAY = new Date().toISOString().slice(0, 10);

const quote = (projectId: string, extra: Record<string, unknown> = {}) => ({
  projectId, discountPct: "5", taxRate: "15", validUntil: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
  phases: [
    { name: "Design", days: 10, lines: [{ description: "Concept design", unit: "lot", qty: "1", unitPrice: "20000", unitCost: "8000" }] },
    { name: "Civil works", days: 20, lines: [{ description: "Partition walls", unit: "sqm", qty: "30", unitPrice: "1500", unitCost: "900" }, { description: "Flooring", unit: "sqm", qty: "50", unitPrice: "1000", unitCost: "600" }] },
    { name: "Carpentry", days: 30, lines: [{ description: "Wardrobe", unit: "lot", qty: "1", unitPrice: "120000", unitCost: "80000" }] },
  ],
  ...extra,
});

beforeAll(async () => {
  await freshDb();
  t = await newTenant("interior");
  await installModules(t, catalogue, ["interior", "inventory", "accounting", "billing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Products Manager", "Contacts Manager", "Billing Manager", "Inventory Manager", "Project Manager"].map(id));
  sales = await newUser(t, "sam");
  site = await newUser(t, "sia");
  reader = await newUser(t, "rae");
  await setUserRoles(boss, sales.userId, [id("Interior Sales")]);
  await setUserRoles(boss, site.userId, [id("Site Engineer (stock)")]);
  await setUserRoles(boss, reader.userId, [id("Interior Reader")]);
  hq = await withTenant(t, rootOutletId);
  client = (await createParty(boss, { name: "Ayesha Rahman", isCustomer: true })).id;
  supplier = (await createParty(boss, { name: "Tile House", isSupplier: true })).id;
  const u = (await listUnits(boss)).units;
  tiles = (await createProduct(boss, { sku: "TILE", name: "Floor tile", uomId: u.find((x) => x.name === "pcs")?.id ?? u[0]!.id, cost: "100", salePrice: "150" })).id;
  mainStock = (await listLocations(boss)).find((l) => l.name === "Main stock")!.id;
  await receiveStock(boss, { productId: tiles, toLocationId: mainStock, qty: "20", unitCost: "100" });
});
afterAll(closePools);

describe("projects", () => {
  it("opens with its own project tag; clients must be customers", async () => {
    const p = await createProject(sales, { outletId: hq, name: "Gulshan apartment", clientId: client, siteAddress: "House 5, Road 12, Gulshan" });
    project = p.id;
    expect(p).toMatchObject({ number: "PRJ-00001", status: "lead" });
    const dim = (await listDimensions(boss)).find((d) => d.key === "project")!;
    expect(dim.values.map((v) => v.name)).toEqual(["PRJ-00001 · Gulshan apartment"]);
    await expect(createProject(sales, { outletId: hq, name: "x", clientId: supplier })).rejects.toThrow("isn't marked as a customer");
    await expect(createProject(reader, { outletId: hq, name: "x", clientId: client })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("quotations with phases", () => {
  it("totals per phase, discount, tax and expected margin", async () => {
    const q = await saveQuote(sales, quote(project));
    q1 = q.id;
    expect(q).toMatchObject({ status: "draft", version: 1, gross: "235000.00", subtotal: "223250.00", tax_total: "33487.50", total: "256737.50", est_cost: "145000.00" });
    const v = await getQuote(sales, q.id);
    expect(v.phases.map((p) => [p.name, p.total, p.cost])).toEqual([["Design", "20000.00", "8000.00"], ["Civil works", "95000.00", "57000.00"], ["Carpentry", "120000.00", "80000.00"]]);
    expect(v.margin).toBe("78250.00");
    expect(v.margin_pct).toBe("35.1");
  });

  it("a draft can be rewritten; a sent quotation is frozen", async () => {
    const edited = await saveQuote(sales, quote(project, { quoteId: q1, discountPct: "0" }));
    expect(edited.subtotal).toBe("235000.00");
    await saveQuote(sales, quote(project, { quoteId: q1 }));
    await sendQuote(sales, q1);
    await expect(saveQuote(sales, quote(project, { quoteId: q1 }))).rejects.toThrow("Only drafts");
    expect((await getProject(sales, project)).status).toBe("quoted");
    await expect(sendQuote(sales, q1)).rejects.toThrow("Only a draft");
  });

  it("only a project manager accepts, and installments must add up to 100%", async () => {
    await expect(acceptQuote(sales, { quoteId: q1 })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(acceptQuote(boss, { quoteId: q1, installments: [{ label: "A", pct: "50", trigger: "acceptance" }] })).rejects.toThrow("add up to 50%");
    await expect(acceptQuote(boss, { quoteId: q1, installments: [{ label: "A", pct: "50", trigger: "acceptance" }, { label: "B", pct: "50", trigger: "phase_done" }] })).rejects.toThrow("Choose the phase");
  });

  it("accepting makes the phases, the contract and the installments", async () => {
    const p = await acceptQuote(boss, {
      quoteId: q1, startOn: "2026-11-01",
      installments: [{ label: "Advance", pct: "30", trigger: "acceptance" }, { label: "After civil works", pct: "40", trigger: "phase_done", phaseSeq: 2 }, { label: "At handover", pct: "30", trigger: "handover" }],
    });
    expect(p).toMatchObject({ status: "active", contract_subtotal: "223250.00", contract_tax: "33487.50", accepted_quote_id: q1 });
    expect(p.phases.map((f) => [f.name, f.contract_value, f.budget_cost, f.planned_start, f.planned_end])).toEqual([
      ["Design", "19000.00", "8000.00", "2026-11-01", "2026-11-11"],
      ["Civil works", "90250.00", "57000.00", "2026-11-11", "2026-12-01"],
      ["Carpentry", "114000.00", "80000.00", "2026-12-01", "2026-12-31"],
    ]);
    expect(p.installments.map((i) => [i.label, i.amount, i.due])).toEqual([["Advance", "66975.00", true], ["After civil works", "89300.00", false], ["At handover", "66975.00", false]]);
    await expect(acceptQuote(boss, { quoteId: q1 })).rejects.toThrow("Only a quotation that was sent");
    await expect(saveQuote(sales, quote(project))).rejects.toThrow("already has an accepted quotation");
  });

  it("revising makes a new version; sending it supersedes the old; rejecting is recorded", async () => {
    const p2 = (await createProject(sales, { outletId: hq, name: "Banani office", clientId: client })).id;
    const v1 = await saveQuote(sales, quote(p2));
    await sendQuote(sales, v1.id);
    const v2 = await reviseQuote(sales, v1.id);
    expect(v2).toMatchObject({ version: 2, status: "draft", subtotal: v1.subtotal });
    await sendQuote(sales, v2.id);
    expect((await getQuote(sales, v1.id)).status).toBe("superseded");
    await rejectQuote(sales, v2.id);
    expect((await getQuote(sales, v2.id)).status).toBe("rejected");
    const pipe = await quotePipeline(boss);
    expect(pipe.rows.find((r) => r.status === "accepted")).toMatchObject({ quotes: 1, subtotal: "223250.00" });
    expect(Number(pipe.win_rate)).toBeGreaterThan(0);
    await setProjectStatus(boss, p2, "cancelled");
  });
});

describe("site costs", () => {
  let civil: string;
  it("are booked to the ledger with the project's tag", async () => {
    civil = (await getProject(site, project)).phases[1]!.id;
    const c = await addCost(site, { projectId: project, phaseId: civil, costDate: TODAY, kind: "material", description: "Cement and sand", amount: "10000", partyId: supplier, paidVia: "cash" });
    expect(c).toMatchObject({ amount: "10000.00", kind: "material", phase_name: "Civil works", party_name: "Tile House" });
    await addCost(site, { projectId: project, costDate: TODAY, kind: "labour", description: "Mason crew, week 1", amount: "5000", paidVia: "bank" });
    const row = (await portfolio(boss)).find((r) => r.project_id === project)!;
    expect(row.spent).toBe("15000.00");
    const v = await getProject(boss, project);
    expect(v.cost_total).toBe("15000.00");
    expect(v.phases[1]!.actual_cost).toBe("10000.00");
  });

  it("only a manager reverses a cost; it drops out of the project", async () => {
    const c = (await getProject(site, project)).costs.find((x) => x.description === "Cement and sand")!;
    await expect(reverseCost(site, c.id)).rejects.toBeInstanceOf(ForbiddenError);
    await reverseCost(boss, c.id);
    await expect(reverseCost(boss, c.id)).rejects.toThrow("already reversed");
    expect((await portfolio(boss)).find((r) => r.project_id === project)!.spent).toBe("5000.00");
  });

  it("need an active project and a valid phase; readers can't add", async () => {
    await expect(addCost(reader, { projectId: project, costDate: TODAY, kind: "other", description: "x", amount: "1" })).rejects.toBeInstanceOf(ForbiddenError);
    const lead = (await createProject(sales, { outletId: hq, name: "Lead only", clientId: client })).id;
    await expect(addCost(boss, { projectId: lead, costDate: TODAY, kind: "other", description: "x", amount: "1" })).rejects.toThrow("active project");
  });

  it("materials taken from stock carry the project's tag too", async () => {
    await issueToProject(site, { projectId: project, productId: tiles, fromLocationId: mainStock, qty: "4" });
    expect((await portfolio(boss)).find((r) => r.project_id === project)!.spent).toBe("5400.00"); // 5000 + 4 tiles x 100
  });
});

describe("progress and installments", () => {
  it("finishing a phase makes its installment due; invoices carry the project tag", async () => {
    const v = await getProject(boss, project);
    const [advance, afterCivil, handover] = v.installments;
    expect((await dueInstallments(boss)).map((i) => i.label)).toEqual(["Advance"]);
    await expect(invoiceInstallment(boss, afterCivil!.id)).rejects.toThrow("isn't due yet");
    await expect(invoiceInstallment(sales, advance!.id)).rejects.toBeInstanceOf(ForbiddenError);

    const inv = await invoiceInstallment(boss, advance!.id);
    expect(inv).toMatchObject({ kind: "out_invoice", status: "draft", party_id: client });
    expect(inv.total).toBe("77021.25"); // 66975 + 15% tax
    await expect(invoiceInstallment(boss, advance!.id)).rejects.toThrow("already invoiced");
    await postInvoice(boss, inv.id);
    expect((await getInvoice(boss, inv.id)).status).toBe("posted");
    const row = (await portfolio(boss)).find((r) => r.project_id === project)!;
    expect(row.invoiced).toBe("66975.00"); // income by the project's tag
    expect(Number(row.margin_now)).toBeCloseTo(66975 - 5400, 2);

    await expect(setPhaseProgress(sales, v.phases[1]!.id, 100)).rejects.toBeInstanceOf(ForbiddenError);
    await setPhaseProgress(site, v.phases[0]!.id, 100);
    await setPhaseProgress(site, v.phases[1]!.id, 60);
    expect((await dueInstallments(boss)).length).toBe(0);
    await setPhaseProgress(site, v.phases[1]!.id, 100);
    expect((await dueInstallments(boss)).map((i) => i.label)).toEqual(["After civil works"]);
    await setPhaseProgress(site, v.phases[1]!.id, 80); // reopened
    expect((await dueInstallments(boss)).length).toBe(0);
    await setPhaseProgress(site, v.phases[1]!.id, 100);

    const cols = await collections(boss, project);
    expect(cols[0]).toMatchObject({ label: "Advance", invoice_status: "posted", residual: "77021.25", paid: false });
    expect(cols[1]).toMatchObject({ invoice_id: null });
    expect(handover!.due).toBe(false);
  });

  it("a variation adds its phases, amount and an installment due at once", async () => {
    const v = await saveQuote(boss, { projectId: project, kind: "variation", taxRate: "15", phases: [{ name: "Extra shelving", lines: [{ description: "Shelves", qty: "1", unitPrice: "10000", unitCost: "6000" }] }] });
    await sendQuote(boss, v.id);
    const p = await acceptQuote(boss, { quoteId: v.id });
    expect(p.contract_subtotal).toBe("233250.00");
    expect(p.phases.at(-1)).toMatchObject({ name: "Extra shelving", seq: 4, contract_value: "10000.00", budget_cost: "6000.00" });
    expect(p.installments.at(-1)).toMatchObject({ amount: "10000.00", trigger: "acceptance" });
    const row = (await portfolio(boss)).find((r) => r.project_id === project)!;
    expect(row.contract).toBe("233250.00");
    expect(row.budget).toBe("151000.00");
  });

  it("a project can't close with unfinished phases or uninvoiced installments", async () => {
    await expect(setProjectStatus(sales, project, "handover")).rejects.toBeInstanceOf(ForbiddenError);
    await setProjectStatus(boss, project, "handover");
    await expect(setProjectStatus(boss, project, "closed")).rejects.toThrow("installment(s) haven't been invoiced");
    expect((await listProjects(reader)).map((p) => p.number)).toContain("PRJ-00001");
  });
});

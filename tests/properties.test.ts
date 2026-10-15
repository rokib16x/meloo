import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { trialBalance } from "../modules/accounting/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { acceptQuote, createProject, saveQuote, sendQuote } from "../modules/interior/service";
import { checkout, closeSession, createRegister, getOrder, openSession, refundOrder } from "../modules/pos/service";
import { createParty } from "../modules/contacts/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

// A small seeded random generator so a failure can be reproduced.
let seed = 20261015;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]!;
const money = (max: number, dp = 2) => (Math.floor(rnd() * max * 10 ** dp) / 10 ** dp).toFixed(dp);

let t: string;
let boss: Ctx;
let hq: string, shift: string, items: string[];

beforeAll(async () => {
  await freshDb();
  t = await newTenant("props");
  await installModules(t, catalogue, ["pos", "accounting", "interior"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Products Manager", "Contacts Manager", "POS Manager", "Project Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  hq = await withTenant(t, rootOutletId);
  const unit = (await listUnits(boss)).units[0]!.id;
  items = [];
  for (let i = 0; i < 6; i++) items.push((await createProduct(boss, { sku: `P${i}`, name: `Item ${i}`, uomId: unit, kind: "service", salePrice: money(900) })).id);
  const reg = (await createRegister(boss, { outletId: hq, name: "Till", defaultTaxRate: "15" })).id;
  shift = (await openSession(boss, { registerId: reg, openingCash: "0" })).id;
});
afterAll(closePools);

describe("money properties at the till", () => {
  it("every random sale: payments equal the total, lines add up, and the books balance", async () => {
    for (let n = 0; n < 40; n++) {
      const lines = Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => ({ productId: pick(items), qty: pick(["1", "2", "3", "0.5", "1.25", "7"]), unitPrice: money(500, 4), discountPct: pick(["0", "0", "5", "12.5", "33.3333"]), taxRate: pick(["0", "5", "15", "7.5"]) }));
      const o = await checkout(boss, { sessionId: shift, lines, payments: [{ method: "cash", amount: "999999" }] });
      const [row] = (await withTenant(t, (tx) => tx.query("SELECT (SELECT COALESCE(sum(line_subtotal), 0) FROM pos_line WHERE order_id = $1)::text AS sub, (SELECT COALESCE(sum(tax_amount), 0) FROM pos_line WHERE order_id = $1)::text AS tax, (SELECT COALESCE(sum(amount), 0) FROM pos_payment WHERE order_id = $1)::text AS paid, total::text, change_given::text FROM pos_order WHERE id = $1", [o.id]))).rows;
      expect(Number(row.sub) + Number(row.tax)).toBeCloseTo(Number(row.total), 2);
      expect(Number(row.paid) + Number(row.change_given)).toBeGreaterThan(0);
      expect(Number(row.paid)).toBeCloseTo(Number(row.total), 2); // cash recorded is what stayed in the drawer
    }
    const tb = await trialBalance(boss);
    expect(tb.total_debit).toBe(tb.total_credit);
  });

  it("refunding a sale piece by piece never pays back more than was taken, and never leaves a cent behind", async () => {
    const bad: string[] = [];
    for (let n = 0; n < 40; n++) {
      const qty = pick(["2", "3", "4", "7"]);
      const o = await checkout(boss, { sessionId: shift, lines: [{ productId: pick(items), qty, unitPrice: money(300, 4), discountPct: pick(["0", "10", "33.3333"]), taxRate: pick(["5", "15", "7.5"]) }], payments: [{ method: "cash", amount: "999999" }] });
      const full = await getOrder(boss, o.id);
      const line = full.lines[0]!;
      let refunded = 0;
      for (let i = 0; i < Number(qty); i++) {
        const r = await refundOrder(boss, { orderId: o.id, sessionId: shift, lines: [{ lineId: line.id, qty: "1" }] });
        refunded += Number(r.total);
      }
      const diff = Math.round((refunded - Number(full.total)) * 100);
      if (diff !== 0) bad.push(`sale ${o.number}: ${qty} x one-by-one refunds = ${refunded.toFixed(2)} vs sold ${full.total} (${diff > 0 ? "+" : ""}${diff} cents)`);
    }
    // Report every mismatch at once, so the size of the problem is visible.
    expect(bad).toEqual([]);
  });

  it("closing the shift: the books still balance after all of that", async () => {
    const sum = await closeSession(boss, { sessionId: shift, countedCash: "0" });
    expect(Number(sum.difference)).toBeLessThanOrEqual(0);
    const tb = await trialBalance(boss);
    expect(tb.total_debit).toBe(tb.total_credit);
  });
});

describe("money properties in quotations", () => {
  it("random installments always add up to exactly the contract value, and phase values to the quotation", async () => {
    const client = (await createParty(boss, { name: "Client", isCustomer: true })).id;
    for (let n = 0; n < 15; n++) {
      const p = await createProject(boss, { outletId: hq, name: `P${n}`, clientId: client });
      const phases = Array.from({ length: 1 + Math.floor(rnd() * 4) }, (_, i) => ({ name: `Phase ${i}`, days: 5, lines: Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => ({ description: "work", unit: "lot", qty: pick(["1", "3", "2.5"]), unitPrice: money(90000, 3), unitCost: "0" })) }));
      const q = await saveQuote(boss, { projectId: p.id, discountPct: pick(["0", "5", "7.5", "12.3456"]), taxRate: "15", phases });
      await sendQuote(boss, q.id);
      const cuts = [pick(["33.33", "33.34", "20", "10"]), pick(["33.33", "40", "25"])];
      const rest = (100 - Number(cuts[0]) - Number(cuts[1])).toFixed(2);
      const done = await acceptQuote(boss, { quoteId: q.id, installments: [{ label: "A", pct: cuts[0]!, trigger: "acceptance" }, { label: "B", pct: cuts[1]!, trigger: "handover" }, { label: "C", pct: rest, trigger: "handover" }] });
      const sumInst = done.installments.reduce((s, i) => s + Math.round(Number(i.amount) * 100), 0);
      const sumPhases = done.phases.reduce((s, f) => s + Math.round(Number(f.contract_value) * 100), 0);
      expect(sumInst, `installments of ${q.number}`).toBe(Math.round(Number(q.subtotal) * 100));
      expect(sumPhases, `phases of ${q.number}`).toBe(Math.round(Number(q.subtotal) * 100));
    }
  });
});

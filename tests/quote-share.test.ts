import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProduct, listUnits } from "../modules/catalog/service";
import { createParty } from "../modules/contacts/service";
import { confirmSalesOrder, getSalesOrder, saveSalesOrder } from "../modules/sales/service";
import { acceptSharedQuote, acceptanceFor, shareQuote, viewSharedQuote } from "../modules/sales/share";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, hq: string, cust: string, desk: string, chair: string;
let boss: Ctx, seller: Ctx, reader: Ctx;
const tokenOf = (path: string) => path.replace("/q/", "");

beforeAll(async () => {
  await freshDb();
  t = await newTenant("share");
  await installModules(t, catalogue, ["sales"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Products Manager", "Contacts Manager", "Sales Manager"].map(id));
  seller = await newUser(t, "sam");
  await setUserRoles(boss, seller.userId, [id("Salesperson")]);
  reader = await newUser(t, "rae");
  await setUserRoles(boss, reader.userId, [id("Sales Reader")]);
  hq = await withTenant(t, rootOutletId);
  const unit = (await listUnits(boss)).units[0]!.id;
  desk = (await createProduct(boss, { sku: "D", name: "Desk", uomId: unit, kind: "service", salePrice: "1000" })).id;
  chair = (await createProduct(boss, { sku: "C", name: "Chair", uomId: unit, kind: "service", salePrice: "200" })).id;
  cust = (await createParty(boss, { name: "Office Co", isCustomer: true })).id;
});
afterAll(closePools);

describe("sharing a quote", () => {
  it("shows the customer the quote without signing in, and accepts it with their name and chosen extras", async () => {
    const q = await saveSalesOrder(seller, { outletId: hq, customerId: cust, lines: [{ productId: desk, qty: "1", unitPrice: "1000" }, { productId: chair, qty: "2", unitPrice: "200", optional: true }] });
    await expect(shareQuote(reader, q.id)).rejects.toBeInstanceOf(ForbiddenError);
    const link = await shareQuote(seller, q.id);
    const view = (await viewSharedQuote(tokenOf(link.path)))!;
    expect(view).toMatchObject({ number: q.number, customer: "Office Co", state: "open" });
    expect(view.currency_total.total).toBe("1000.00");
    const extra = view.lines.find((l) => l.is_optional)!;
    await expect(acceptSharedQuote(tokenOf(link.path), { name: "X", chosenLineIds: [], from: "1.2.3.4" })).rejects.toThrow(/full name/);
    await acceptSharedQuote(tokenOf(link.path), { name: "Rina Rahman", chosenLineIds: [extra.id], from: "1.2.3.4" });
    expect((await getSalesOrder(seller, q.id)).total).toBe("1400.00"); // the extra they chose now counts
    expect(await acceptanceFor(seller, q.id)).toMatchObject({ name: "Rina Rahman" });
    expect((await viewSharedQuote(tokenOf(link.path)))!.state).toBe("accepted");
    await expect(acceptSharedQuote(tokenOf(link.path), { name: "Rina Rahman", chosenLineIds: [], from: "x" })).rejects.toThrow(/already accepted/);
    const mail = (await withTenant(t, (tx) => tx.query("SELECT to_email, subject FROM outbox"))).rows;
    expect(mail.map((m) => m.subject)).toEqual([`Quote ${q.number} accepted by Rina Rahman`]);
    expect(mail[0].to_email).toBeTruthy();
    // a person still confirms it
    expect((await confirmSalesOrder(boss, q.id)).status).toBe("delivered"); // services count as delivered at once
  });

  it("refuses wrong or other companies' links, expired links, and quotes that are no longer open", async () => {
    expect(await viewSharedQuote("not-a-token")).toBeNull();
    expect(await viewSharedQuote(`${t}.nonsense`)).toBeNull();
    const q = await saveSalesOrder(seller, { outletId: hq, customerId: cust, lines: [{ productId: desk, qty: "1", unitPrice: "10" }] });
    const link = await shareQuote(seller, q.id);
    await withTenant(t, (tx) => tx.query("UPDATE quote_share SET expires_at = now() - interval '1 day' WHERE order_id = $1", [q.id]));
    expect((await viewSharedQuote(tokenOf(link.path)))!.state).toBe("closed");
    await expect(acceptSharedQuote(tokenOf(link.path), { name: "Rina Rahman", chosenLineIds: [], from: "x" })).rejects.toThrow(/isn't valid/);
    const q3 = await saveSalesOrder(seller, { outletId: hq, customerId: cust, lines: [{ productId: desk, qty: "1", unitPrice: "10" }] });
    const l3 = await shareQuote(seller, q3.id);
    await confirmSalesOrder(boss, q3.id);
    await expect(acceptSharedQuote(tokenOf(l3.path), { name: "Rina Rahman", chosenLineIds: [], from: "x" })).rejects.toThrow(/no longer open/);
    await expect(shareQuote(seller, q3.id)).rejects.toThrow(/Only open quotes/);
  });
});

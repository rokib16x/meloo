import { createParty } from "../../../modules/contacts/service";
import { applyPricePush, assignMenu, createGroup, createMenu, createPricePush, setGroupMembers, setOutletTerms } from "../../../modules/chain/service";
import { checkout, createRegister, openSession } from "../../../modules/pos/service";
import { createOutlet } from "@/platform/org/outlets";
import type { Ctx } from "@/platform/security/authorize";
import { day, product, rootOutlet, units } from "./helpers";

/** A fast-food chain: two regions and four outlets (three franchised), a central menu, a price push, and a few days of sales to report on. */
export async function chainDemo(ctx: Ctx): Promise<void> {
  const root = await rootOutlet(ctx);
  const u = await units(ctx);
  const dhaka = await createOutlet(ctx, { parentId: root, kind: "region", name: "Dhaka" });
  const ctg = await createOutlet(ctx, { parentId: root, kind: "region", name: "Chattogram" });
  const gulshan = await createOutlet(ctx, { parentId: dhaka, kind: "outlet", name: "Gulshan", code: "GUL" });
  const dhanmondi = await createOutlet(ctx, { parentId: dhaka, kind: "outlet", name: "Dhanmondi", code: "DHA" });
  const airport = await createOutlet(ctx, { parentId: dhaka, kind: "outlet", name: "Airport", code: "AIR" });
  const agrabad = await createOutlet(ctx, { parentId: ctg, kind: "outlet", name: "Agrabad", code: "AGR" });

  const item = async (sku: string, name: string, price: string) => (await product(ctx, { sku, name, kind: "service", salePrice: price }, u)).id;
  const burger = await item("CH-BURGER", "Zinger burger", "290");
  const bucket = await item("CH-BUCKET", "Chicken bucket (8 pc)", "980");
  const fries = await item("CH-FRIES", "Fries", "120");
  const shake = await item("CH-SHAKE", "Shake", "180");

  const rahman = await createParty(ctx, { name: "Rahman Foods Ltd", isCustomer: true, phone: "+8801711000201" });
  const ctgEats = await createParty(ctx, { name: "Chattogram Eats", isCustomer: true, phone: "+8801711000202" });
  await setOutletTerms(ctx, { outletId: gulshan, ownership: "franchise", franchiseeId: rahman.id, royaltyPct: "5", marketingPct: "2", openedOn: day(-400) });
  await setOutletTerms(ctx, { outletId: dhanmondi, ownership: "franchise", franchiseeId: rahman.id, royaltyPct: "5", marketingPct: "2", openedOn: day(-300) });
  await setOutletTerms(ctx, { outletId: agrabad, ownership: "franchise", franchiseeId: ctgEats.id, royaltyPct: "4", marketingPct: "1", openedOn: day(-200) });
  const partners = await createGroup(ctx, { name: "Franchise partners" });
  await setGroupMembers(ctx, partners.id, [gulshan, dhanmondi, agrabad]);
  const airportMenu = await createMenu(ctx, { name: "Airport menu", productIds: [burger, fries, shake] });
  await assignMenu(ctx, airportMenu.id, [airport]);
  await applyPricePush(ctx, (await createPricePush(ctx, { name: "Dhaka bucket price", effectiveFrom: day(0), outletIds: [gulshan, dhanmondi], lines: [{ productId: bucket, price: "1050" }] })).id);
  await createPricePush(ctx, { name: "Winter prices (draft)", effectiveFrom: day(14), groupIds: [partners.id], lines: [{ productId: burger, price: "310" }, { productId: shake, price: "190" }] });

  for (const [outlet, name, n] of [[gulshan, "Gulshan till", 7], [dhanmondi, "Dhanmondi till", 5], [agrabad, "Agrabad till", 6], [airport, "Airport till", 4]] as const) {
    const reg = await createRegister(ctx, { outletId: outlet, name, defaultTaxRate: "15" });
    const shift = await openSession(ctx, { registerId: reg.id, openingCash: "0" });
    for (let i = 0; i < n; i++) {
      const lines = [{ productId: i % 2 ? burger : bucket, qty: String(1 + (i % 3)) }, { productId: fries, qty: "2" }];
      await checkout(ctx, { sessionId: shift.id, lines: outlet === airport ? [{ productId: burger, qty: "2" }, { productId: fries, qty: "1" }] : lines, payments: [{ method: "cash", amount: "20000" }] });
    }
  }
}

import { createParty } from "../../../modules/contacts/service";
import { createRegister } from "../../../modules/pos/service";
import { addModifier, attachGroup, createModifierGroup, createTable, saveRecipe, setStation } from "../../../modules/restaurant/service";
import type { Ctx } from "@/platform/security/authorize";
import { product, rootOutlet, stock, units } from "./helpers";

/** A burger place: ingredients on the shelf, a menu made from them, sauce and extras, six tables and a counter. */
export async function restaurantDemo(ctx: Ctx): Promise<void> {
  const root = await rootOutlet(ctx);
  const u = await units(ctx);
  const ing = async (sku: string, name: string, cost: string, uom = "kg") => (await product(ctx, { sku, name, uom, cost, salePrice: "0" }, u)).id;
  const patty = await ing("RS-PATTY", "Beef patty", "95", "pcs");
  const bun = await ing("RS-BUN", "Burger bun", "14", "pcs");
  const cheese = await ing("RS-CHEESE", "Cheese slice", "18", "pcs");
  const potato = await ing("RS-POTATO", "Potato", "55");
  const chicken = await ing("RS-CHICKEN", "Chicken", "260");
  await stock(ctx, [{ productId: patty, qty: "200", cost: "95" }, { productId: bun, qty: "250", cost: "14" }, { productId: cheese, qty: "300", cost: "18" }, { productId: potato, qty: "80", cost: "55" }, { productId: chicken, qty: "60", cost: "260" }]);
  const dish = async (sku: string, name: string, price: string) => (await product(ctx, { sku, name, kind: "service", salePrice: price }, u)).id;
  const burger = await dish("RS-BURGER", "Classic burger", "320");
  const cheeseBurger = await dish("RS-CBURGER", "Cheese burger", "370");
  const fries = await dish("RS-FRIES", "Fries", "140");
  const wings = await dish("RS-WINGS", "Chicken wings (6)", "380");
  const cola = await dish("RS-COLA", "Cola", "70");
  await saveRecipe(ctx, { productId: burger, lines: [{ productId: patty, qty: "1" }, { productId: bun, qty: "1" }] });
  await saveRecipe(ctx, { productId: cheeseBurger, lines: [{ productId: patty, qty: "1" }, { productId: bun, qty: "1" }, { productId: cheese, qty: "1" }] });
  await saveRecipe(ctx, { productId: fries, lines: [{ productId: potato, qty: "0.25" }] });
  await saveRecipe(ctx, { productId: wings, lines: [{ productId: chicken, qty: "0.4" }] });
  await setStation(ctx, cola, "bar");
  const sauce = (await createModifierGroup(ctx, { name: "Sauce", minSelect: 1, maxSelect: 1 })).id;
  for (const [n, x] of [["BBQ", "0"], ["Hot", "10"], ["Garlic mayo", "10"]] as const) await addModifier(ctx, { groupId: sauce, name: n, extraPrice: x });
  const extras = (await createModifierGroup(ctx, { name: "Extras", minSelect: 0, maxSelect: 3 })).id;
  await addModifier(ctx, { groupId: extras, name: "Extra cheese", extraPrice: "25", ingredients: [{ productId: cheese, qty: "1" }] });
  await addModifier(ctx, { groupId: extras, name: "Extra patty", extraPrice: "90", ingredients: [{ productId: patty, qty: "1" }] });
  await attachGroup(ctx, wings, sauce);
  await attachGroup(ctx, burger, extras);
  await attachGroup(ctx, cheeseBurger, extras);
  for (let i = 1; i <= 6; i++) await createTable(ctx, { outletId: root, name: `T${i}`, seats: i <= 4 ? 4 : 6 });
  await createRegister(ctx, { outletId: root, name: "Counter", defaultTaxRate: "15" });
  await createParty(ctx, { name: "Fresh Produce Supplier", isSupplier: true, phone: "+8801700000001" });
}

import { createRegister } from "../../../modules/pos/service";
import { addModifier, attachGroup, createModifierGroup, createTable, saveRecipe, setStation } from "../../../modules/restaurant/service";
import type { Ctx } from "@/platform/security/authorize";
import { product, rootOutlet, stock, units } from "./helpers";

/** A coffee shop: beans and milk on the shelf, a drinks menu made from them with size and milk choices, and a small pastry case. */
export async function cafeDemo(ctx: Ctx): Promise<void> {
  const root = await rootOutlet(ctx);
  const u = await units(ctx);
  const ing = async (sku: string, name: string, cost: string, uom = "kg") => (await product(ctx, { sku, name, uom, cost, salePrice: "0" }, u)).id;
  const beans = await ing("CF-BEANS", "Coffee beans", "1800");
  const milk = await ing("CF-MILK", "Milk", "95", "l");
  const oat = await ing("CF-OAT", "Oat milk", "260", "l");
  const choc = await ing("CF-CHOC", "Chocolate powder", "900");
  await stock(ctx, [{ productId: beans, qty: "20", cost: "1800" }, { productId: milk, qty: "60", cost: "95" }, { productId: oat, qty: "20", cost: "260" }, { productId: choc, qty: "5", cost: "900" }]);
  const drink = async (sku: string, name: string, price: string) => (await product(ctx, { sku, name, kind: "service", salePrice: price }, u)).id;
  const espresso = await drink("CF-ESP", "Espresso", "130");
  const latte = await drink("CF-LAT", "Latte", "220");
  const cappuccino = await drink("CF-CAP", "Cappuccino", "230");
  const mocha = await drink("CF-MOC", "Mocha", "260");
  await saveRecipe(ctx, { productId: espresso, lines: [{ productId: beans, qty: "0.018" }] });
  await saveRecipe(ctx, { productId: latte, lines: [{ productId: beans, qty: "0.018" }, { productId: milk, qty: "0.25" }] });
  await saveRecipe(ctx, { productId: cappuccino, lines: [{ productId: beans, qty: "0.018" }, { productId: milk, qty: "0.18" }] });
  await saveRecipe(ctx, { productId: mocha, lines: [{ productId: beans, qty: "0.018" }, { productId: milk, qty: "0.22" }, { productId: choc, qty: "0.03" }] });
  for (const p of [espresso, latte, cappuccino, mocha]) await setStation(ctx, p, "bar");
  const size = (await createModifierGroup(ctx, { name: "Size", minSelect: 1, maxSelect: 1 })).id;
  await addModifier(ctx, { groupId: size, name: "Regular" });
  await addModifier(ctx, { groupId: size, name: "Large", extraPrice: "40", ingredients: [{ productId: milk, qty: "0.1" }] });
  const milkType = (await createModifierGroup(ctx, { name: "Milk", minSelect: 0, maxSelect: 1 })).id;
  await addModifier(ctx, { groupId: milkType, name: "Oat milk", extraPrice: "50", ingredients: [{ productId: oat, qty: "0.25" }] });
  const extra = (await createModifierGroup(ctx, { name: "Extras", minSelect: 0, maxSelect: 2 })).id;
  await addModifier(ctx, { groupId: extra, name: "Extra shot", extraPrice: "45", ingredients: [{ productId: beans, qty: "0.018" }] });
  for (const p of [latte, cappuccino, mocha]) { await attachGroup(ctx, p, size); await attachGroup(ctx, p, milkType); await attachGroup(ctx, p, extra); }
  await attachGroup(ctx, espresso, extra);
  const croissant = await product(ctx, { sku: "CF-CRS", name: "Butter croissant", salePrice: "150", cost: "70" }, u);
  await product(ctx, { sku: "CF-BRW", name: "Brownie", salePrice: "180", cost: "85" }, u).then((p) => stock(ctx, [{ productId: p.id, qty: "24", cost: "85" }]));
  await stock(ctx, [{ productId: croissant.id, qty: "30", cost: "70" }]);
  for (let i = 1; i <= 4; i++) await createTable(ctx, { outletId: root, name: `C${i}`, seats: 2 });
  await createRegister(ctx, { outletId: root, name: "Bar", defaultTaxRate: "15" });
}

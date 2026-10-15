import { createParty } from "../../../modules/contacts/service";
import { createContract, createRoom } from "../../../modules/coldstorage/service";
import { createVehicle } from "../../../modules/fleet/service";
import type { Ctx } from "@/platform/security/authorize";
import { day, product, rootOutlet, stock, units } from "./helpers";

/** A frozen-food business: imported stock in batches, a cold room let to two clients (one by rent, one by weight), and a freezer van with a purchase cost. */
export async function coldchainDemo(ctx: Ctx): Promise<void> {
  const root = await rootOutlet(ctx);
  const u = await units(ctx);
  const fries = await product(ctx, { sku: "CC-FRIES", name: "Crinkle fries 2.5kg", uom: "kg", salePrice: "1250", cost: "980", tracking: "lot_expiry" }, u);
  const wings = await product(ctx, { sku: "CC-WINGS", name: "Chicken wings 1kg", uom: "kg", salePrice: "480", cost: "390", tracking: "lot_expiry" }, u);
  await product(ctx, { sku: "CC-TRANSPORT", name: "Freezer transport (per trip)", kind: "service", salePrice: "20000" }, u);
  await stock(ctx, [{ productId: fries.id, qty: "200", cost: "980", lot: "FR-2610", expiryInDays: 120 }, { productId: wings.id, qty: "150", cost: "390", lot: "WN-2609", expiryInDays: 60 }]);
  await createParty(ctx, { name: "Frost Imports Ltd", isSupplier: true, phone: "+8801700000040", city: "Dhaka" });
  const burgerBarn = await createParty(ctx, { name: "Burger Barn", isCustomer: true, phone: "+8801711000002", city: "Chattogram" });
  const starKebab = await createParty(ctx, { name: "Star Kebab House", isCustomer: true, phone: "+8801711000001", city: "Dhaka" });
  const room = await createRoom(ctx, { outletId: root, name: "Cold room 1", capacityKg: "20000" });
  await createContract(ctx, { outletId: root, clientId: burgerBarn.id, roomId: room.id, mode: "both", monthlyRent: "27000", ratePerKgDay: "0.5", taxRate: "15", startDate: day(-30) });
  await createContract(ctx, { outletId: root, clientId: starKebab.id, mode: "weight", ratePerKgDay: "0.6", taxRate: "15", startDate: day(-10) });
  await createVehicle(ctx, { outletId: root, regNo: "DHAKA-METRO-11", name: "Freezer van 1", capacityKg: "3000", purchaseCost: "2500000", purchasedOn: day(-300) });
}

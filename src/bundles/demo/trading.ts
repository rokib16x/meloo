import { createParty } from "../../../modules/contacts/service";
import { confirmPurchaseOrder, savePurchaseOrder } from "../../../modules/purchase/service";
import { convertLead, createLead, moveStage, listStages } from "../../../modules/crm/service";
import { confirmSalesOrder, saveSalesOrder } from "../../../modules/sales/service";
import type { Ctx } from "@/platform/security/authorize";
import { day, product, rootOutlet, stock, units } from "./helpers";

/** A trading and distribution business: a small catalogue, stock on hand, a supplier order on its way and a customer order to deliver. */
export async function tradingDemo(ctx: Ctx): Promise<void> {
  const root = await rootOutlet(ctx);
  const u = await units(ctx);
  const items: [string, string, string, string][] = [["TR-FLOUR", "Wheat flour 50kg", "2600", "2300"], ["TR-SUGAR", "Sugar 50kg", "6200", "5700"], ["TR-OIL", "Cooking oil 5L", "980", "860"], ["TR-RICE", "Rice 25kg", "1950", "1700"]];
  const made: Record<string, string> = {};
  for (const [sku, name, price, cost] of items) made[sku] = (await product(ctx, { sku, name, salePrice: price, cost }, u)).id;
  await stock(ctx, items.map(([sku, , , cost]) => ({ productId: made[sku]!, qty: "80", cost })));
  const supplier = await createParty(ctx, { name: "Millers Association", isSupplier: true, phone: "+8801700000050", city: "Narayanganj", taxId: "3001" });
  const customer = await createParty(ctx, { name: "Hasan Stores", isCustomer: true, phone: "+8801711000300", city: "Dhaka", taxId: "4001" });
  await createParty(ctx, { name: "Rose Mart", isCustomer: true, phone: "+8801711000301", city: "Gazipur" });
  const po = await savePurchaseOrder(ctx, { outletId: root, supplierId: supplier.id, expectedDate: day(7), lines: [{ productId: made["TR-FLOUR"]!, qty: "100", unitCost: "2300", taxRate: "15" }, { productId: made["TR-SUGAR"]!, qty: "40", unitCost: "5700", taxRate: "15" }] });
  await confirmPurchaseOrder(ctx, po.id);
  const so = await saveSalesOrder(ctx, { outletId: root, customerId: customer.id, lines: [{ productId: made["TR-FLOUR"]!, qty: "20", unitPrice: "2600", taxRate: "15" }, { productId: made["TR-OIL"]!, qty: "30", unitPrice: "980", taxRate: "15" }] });
  await confirmSalesOrder(ctx, so.id);
  // A small pipeline: one new enquiry, and two deals at different stages.
  const stages = await listStages(ctx);
  await createLead(ctx, { name: "Green Valley Grocers", companyName: "Green Valley Grocers", email: "buyer@greenvalley.example", expectedRevenue: "180000", source: "website", expectedClose: day(30) });
  const deal = await createLead(ctx, { name: "Rose Mart monthly supply", kind: "opportunity", contactName: "Rose Mart", expectedRevenue: "420000", priority: 2, expectedClose: day(14), source: "referral" });
  await moveStage(ctx, deal.id, stages[2]!.id);
  const second = await createLead(ctx, { name: "Hotel Lakeview kitchen order", companyName: "Hotel Lakeview", expectedRevenue: "260000", expectedClose: day(45), source: "event" });
  await convertLead(ctx, second.id);
}

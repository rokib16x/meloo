import { createCategory } from "../../../modules/catalog/service";
import { createParty } from "../../../modules/contacts/service";
import { createRegister } from "../../../modules/pos/service";
import { addBarcode, createPriceList, setPrice } from "../../../modules/retail/service";
import type { Ctx } from "@/platform/security/authorize";
import { product, rootOutlet, stock, units } from "./helpers";

/** A neighbourhood supershop: grocery lines with barcodes in categories, a carton barcode, a quantity-break price list, two checkouts. */
export async function supershopDemo(ctx: Ctx): Promise<void> {
  const root = await rootOutlet(ctx);
  const u = await units(ctx);
  const cats = { groceries: (await createCategory(ctx, "Groceries")).id, drinks: (await createCategory(ctx, "Beverages")).id, home: (await createCategory(ctx, "Household")).id };
  const items: [string, string, string, string, string, keyof typeof cats][] = [
    ["SS-RICE", "Miniket rice 5kg", "8901000100015", "620", "540", "groceries"], ["SS-OIL", "Soybean oil 1L", "8901000100022", "205", "180", "groceries"],
    ["SS-SUGAR", "Sugar 1kg", "8901000100039", "135", "118", "groceries"], ["SS-LENTIL", "Red lentil 1kg", "8901000100046", "150", "128", "groceries"],
    ["SS-NOODLE", "Instant noodles", "8901000100053", "30", "24", "groceries"], ["SS-TEA", "Tea leaf 400g", "8901000100060", "240", "205", "groceries"],
    ["SS-WATER", "Drinking water 1.5L", "8901000100077", "30", "22", "drinks"], ["SS-COLA", "Cola 500ml", "8901000100084", "45", "36", "drinks"],
    ["SS-JUICE", "Mango juice 1L", "8901000100091", "110", "88", "drinks"], ["SS-SOAP", "Bath soap", "8901000100107", "55", "42", "home"],
    ["SS-DETERGENT", "Detergent 1kg", "8901000100114", "190", "160", "home"], ["SS-TISSUE", "Tissue box", "8901000100121", "70", "52", "home"],
  ];
  const made: Record<string, string> = {};
  for (const [sku, name, barcode, price, cost, cat] of items) {
    const p = await product(ctx, { sku, name, barcode, salePrice: price, cost, categoryId: cats[cat] }, u);
    made[sku] = p.id;
  }
  await stock(ctx, items.map(([sku, , , , cost]) => ({ productId: made[sku]!, qty: "120", cost })));
  await addBarcode(ctx, { productId: made["SS-WATER"]!, code: "8901000200017", packQty: "12", label: "Carton of 12" });
  await addBarcode(ctx, { productId: made["SS-NOODLE"]!, code: "8901000200024", packQty: "24", label: "Carton of 24" });
  const everyday = await createPriceList(ctx, { name: "Everyday", isDefault: true });
  await setPrice(ctx, { listId: everyday.id, productId: made["SS-WATER"]!, minQty: "12", price: "26" });
  await setPrice(ctx, { listId: everyday.id, productId: made["SS-NOODLE"]!, minQty: "24", price: "26" });
  await createPriceList(ctx, { name: "Staff" });
  await createRegister(ctx, { outletId: root, name: "Checkout 1", defaultTaxRate: "5" });
  await createRegister(ctx, { outletId: root, name: "Checkout 2", defaultTaxRate: "5" });
  await createParty(ctx, { name: "City Wholesale Traders", isSupplier: true, phone: "+8801700000010", city: "Dhaka" });
}

import { defineResource } from "@/platform/api/resource";
import { getRecord } from "@/platform/api/engine";
import { createProduct, deleteProduct, updateProduct, type ProductInput } from "./service";

const WRITABLE = ["sku", "barcode", "name", "description", "kind", "categoryId", "uomId", "salePrice", "cost", "tracking", "isActive"] as const;

export const products = defineResource({
  name: "products", singular: "product", title: "Products", entity: "catalog.product", table: "product", label: "name",
  fields: {
    sku: { type: "text", required: true, description: "Product code, unique" },
    barcode: { type: "text" },
    name: { type: "text", required: true },
    description: { type: "text" },
    kind: { type: "enum", enum: ["goods", "service"] },
    categoryId: { type: "ref", column: "category_id", ref: "product-categories" },
    uomId: { type: "ref", column: "uom_id", ref: "units", required: true },
    salePrice: { type: "money", column: "sale_price" },
    cost: { type: "money", description: "Hidden unless the token's owner may see cost" },
    tracking: { type: "enum", enum: ["none", "lot", "lot_expiry", "serial"] },
    isActive: { type: "boolean", column: "is_active" },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["r.name", "r.sku", "r.barcode"],
  defaultSort: "name",
  activeField: "is_active",
  events: ["created", "updated", "deleted"],
  create: (ctx, body) => createProduct(ctx, body as ProductInput),
  update: async (ctx, id, body) => {
    const cur = await getRecord(ctx, products, id);
    const merged: Record<string, unknown> = {};
    for (const k of WRITABLE) if (cur[k] !== undefined) merged[k] = cur[k];
    return updateProduct(ctx, id, { ...merged, ...body } as ProductInput);
  },
  remove: (ctx, id) => deleteProduct(ctx, id),
});

export const productCategories = defineResource({
  name: "product-categories", singular: "product-category", title: "Product categories", entity: "catalog.category", table: "product_category", label: "name",
  fields: { name: { type: "text", required: true } },
  search: ["r.name"], defaultSort: "name",
});

export const units = defineResource({
  name: "units", singular: "unit", title: "Units of measure", entity: "catalog.uom", table: "uom", label: "name",
  fields: { name: { type: "text", required: true }, ratio: { type: "decimal" }, categoryId: { type: "ref", column: "category_id" } },
  search: ["r.name"], defaultSort: "name",
});

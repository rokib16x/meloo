import { defineResource } from "@/platform/api/resource";
import { cancelSalesOrder, confirmSalesOrder, deleteSalesOrder, getSalesOrder, saveSalesOrder, type SalesOrderInput } from "./service";

/** The lines and section rows of an order, in the shape the service takes them. */
async function view(ctx: Parameters<typeof getSalesOrder>[0], id: string) {
  const o = await getSalesOrder(ctx, id);
  return {
    o,
    lines: o.lines.map((l) => ({ id: l.id, productId: l.product_id, sku: l.sku, productName: l.product_name, description: l.description, qty: l.qty, unitPrice: l.unit_price, discountPct: l.discount_pct, taxRate: l.tax_rate, lineSubtotal: l.line_subtotal, taxAmount: l.tax_amount, qtyDelivered: l.qty_delivered, qtyInvoiced: l.qty_invoiced, optional: l.is_optional })),
    labels: o.labels.map((l) => ({ kind: l.kind, text: l.text, before: l.before })),
  };
}

export const quotations = defineResource({
  name: "quotations", singular: "quotation", title: "Quotations and sales orders", entity: "sales.order", table: "sales_order", label: "number",
  joins: "JOIN party c ON c.id = r.customer_id",
  fields: {
    number: { type: "text", readOnly: true },
    customerId: { type: "ref", column: "customer_id", ref: "contacts", required: true },
    customerName: { type: "text", expr: "c.name", filterable: true, sortable: true },
    outletId: { type: "ref", column: "outlet_id", required: true },
    status: { type: "enum", enum: ["draft", "confirmed", "delivered", "done", "cancelled"], readOnly: true, description: "A quote is draft; a firm order is confirmed" },
    orderDate: { type: "date", column: "order_date", readOnly: true },
    validUntil: { type: "date", column: "valid_until" },
    note: { type: "text" },
    subtotal: { type: "money", readOnly: true },
    taxTotal: { type: "money", column: "tax_total", readOnly: true },
    total: { type: "money", readOnly: true },
    confirmedAt: { type: "datetime", column: "confirmed_at", readOnly: true },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["r.number", "c.name"],
  defaultSort: "-createdAt",
  statusField: "status",
  versionField: "updated_at",
  events: ["created", "updated", "deleted", "confirmed", "cancelled"],
  create: async (ctx, body) => saveSalesOrder(ctx, body as SalesOrderInput),
  update: async (ctx, id, body) => {
    const { o, lines, labels } = await view(ctx, id);
    const cur: Record<string, unknown> = { id, outletId: o.outlet_id, customerId: o.customer_id, validUntil: o.valid_until ?? undefined, note: o.note ?? undefined, tags: o.tags, lines: lines.map(({ id: _i, sku: _s, productName: _n, lineSubtotal: _l, taxAmount: _t, qtyDelivered: _d, qtyInvoiced: _v, ...l }) => ({ ...l, description: l.description ?? undefined })), labels };
    return saveSalesOrder(ctx, { ...cur, ...body, id } as SalesOrderInput);
  },
  remove: (ctx, id) => deleteSalesOrder(ctx, id),
  detail: async (ctx, id) => {
    const { lines, labels } = await view(ctx, id);
    return { lines, labels };
  },
  actions: {
    confirm: { description: "Customer said yes: the quote becomes an order", from: ["draft"], run: (ctx, id) => confirmSalesOrder(ctx, id) },
    cancel: { description: "Cancel a confirmed order that has not been delivered", from: ["confirmed"], run: (ctx, id) => cancelSalesOrder(ctx, id) },
  },
});

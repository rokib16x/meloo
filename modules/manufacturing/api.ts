import { defineResource } from "@/platform/api/resource";
import { finishWorkOrder, saveWorkCenter, deleteWorkCenter, startWorkOrder } from "./routing";
import { cancelOrder, confirmOrder, createBom, createOrder, deleteBom, deleteOrder, getBom, produceOrder, setBomActive, updateBom, updateOrder, type BomInput, type OrderInput } from "./service";

export const boms = defineResource({
  name: "boms", singular: "bom", title: "Bills of materials", entity: "manufacturing.bom", table: "mrp_bom", label: "name",
  joins: "JOIN product p ON p.id = r.product_id",
  fields: {
    number: { type: "text", readOnly: true },
    name: { type: "text" },
    productId: { type: "ref", column: "product_id", ref: "products", required: true, description: "What it makes" },
    productName: { type: "text", expr: "p.name" },
    qtyProduced: { type: "decimal", column: "qty_produced", description: "How many units these parts make" },
    note: { type: "text" },
    isActive: { type: "boolean", column: "is_active" },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["r.name", "r.number", "p.name"], defaultSort: "name", activeField: "is_active", versionField: "updated_at",
  events: ["created", "updated", "deleted"],
  create: (ctx, b) => createBom(ctx, { ...(b as object), lines: ((b as { lines?: BomInput["lines"] }).lines ?? []) } as BomInput),
  update: (ctx, id, b) => updateBom(ctx, id, b as Partial<BomInput>),
  remove: (ctx, id) => deleteBom(ctx, id),
  detail: async (ctx, id) => {
    const v = await getBom(ctx, id);
    return { lines: v.lines_detail.map((l) => ({ productId: l.product_id, sku: l.sku, productName: l.product_name, qty: l.qty, ...(l.unit_cost !== null ? { unitCost: l.unit_cost } : {}) })), ...(v.cost !== null ? { costEach: v.cost } : {}) };
  },
  actions: {
    deactivate: { description: "Switch the bill of materials off", run: (ctx, id) => setBomActive(ctx, id, false) },
    activate: { description: "Switch it on again", run: (ctx, id) => setBomActive(ctx, id, true) },
  },
});

export const manufacturingOrders = defineResource({
  name: "manufacturing-orders", singular: "manufacturing-order", title: "Manufacturing orders", entity: "manufacturing.order", table: "mrp_order", label: "number",
  joins: "JOIN product p ON p.id = r.product_id",
  fields: {
    number: { type: "text", readOnly: true },
    bomId: { type: "ref", column: "bom_id", ref: "boms", required: true },
    productId: { type: "ref", column: "product_id", ref: "products", readOnly: true },
    productName: { type: "text", expr: "p.name" },
    qty: { type: "decimal", required: true },
    locationId: { type: "ref", column: "location_id", required: true },
    state: { type: "enum", enum: ["draft", "confirmed", "done", "cancelled"], readOnly: true },
    scheduledDate: { type: "date", column: "scheduled_date" },
    deadline: { type: "date" },
    note: { type: "text" },
    lotCode: { type: "text", column: "lot_code" },
    expiryDate: { type: "date", column: "expiry_date" },
    doneAt: { type: "datetime", column: "done_at", readOnly: true },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["r.number", "p.name"], defaultSort: "-createdAt", statusField: "state", versionField: "updated_at",
  events: ["created", "updated", "confirmed", "produced", "cancelled", "deleted"],
  create: (ctx, b) => createOrder(ctx, b as unknown as OrderInput),
  update: (ctx, id, b) => updateOrder(ctx, id, b as Parameters<typeof updateOrder>[2]),
  remove: (ctx, id) => deleteOrder(ctx, id),
  actions: {
    confirm: { description: "Fix the parts list", from: ["draft"], run: (ctx, id) => confirmOrder(ctx, id) },
    produce: { description: "Make it: use up the parts and add the product to stock", from: ["confirmed"], input: { lotCode: { type: "text" }, expiryDate: { type: "date" } }, run: (ctx, id, b) => produceOrder(ctx, id, { lotCode: typeof b.lotCode === "string" ? b.lotCode : undefined, expiryDate: typeof b.expiryDate === "string" ? b.expiryDate : undefined }) },
    cancel: { description: "Cancel the order", from: ["draft", "confirmed"], run: (ctx, id) => cancelOrder(ctx, id) },
  },
});

export const workCenters = defineResource({
  name: "work-centers", singular: "work-center", title: "Work centers", entity: "manufacturing.work_center", table: "mrp_work_center", label: "name",
  fields: {
    name: { type: "text", required: true },
    code: { type: "text" },
    costPerHour: { type: "decimal", column: "cost_per_hour", description: "What an hour here costs" },
    isActive: { type: "boolean", column: "is_active" },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["r.name", "r.code"], defaultSort: "name", activeField: "is_active",
  events: ["created", "updated", "deleted"],
  create: (ctx, b) => saveWorkCenter(ctx, b as Parameters<typeof saveWorkCenter>[1]),
  update: (ctx, id, b) => saveWorkCenter(ctx, { ...(b as Parameters<typeof saveWorkCenter>[1]), id }),
  remove: (ctx, id) => deleteWorkCenter(ctx, id),
});

export const workOrders = defineResource({
  name: "work-orders", singular: "work-order", title: "Work orders", entity: "manufacturing.work_order", table: "mrp_work_order", label: "name",
  joins: "JOIN mrp_order o ON o.id = r.order_id JOIN mrp_work_center w ON w.id = r.work_center_id",
  fields: {
    orderId: { type: "ref", column: "order_id", ref: "manufacturing-orders", readOnly: true },
    orderNumber: { type: "text", expr: "o.number" },
    seq: { type: "integer", readOnly: true },
    name: { type: "text", readOnly: true },
    workCenterId: { type: "ref", column: "work_center_id", ref: "work-centers", readOnly: true },
    workCenterName: { type: "text", expr: "w.name" },
    plannedMinutes: { type: "decimal", column: "planned_minutes", readOnly: true },
    actualMinutes: { type: "decimal", column: "actual_minutes", readOnly: true },
    state: { type: "enum", enum: ["pending", "in_progress", "done"], readOnly: true },
    startedAt: { type: "datetime", column: "started_at", readOnly: true },
    finishedAt: { type: "datetime", column: "finished_at", readOnly: true },
  },
  search: ["r.name", "o.number"], defaultSort: "orderNumber", statusField: "state",
  events: ["started", "finished"],
  actions: {
    start: { description: "Start the step", from: ["pending"], run: (ctx, id) => startWorkOrder(ctx, id) },
    finish: { description: "Finish the step; minutes default to the time since it started", from: ["in_progress"], input: { minutes: { type: "text" } }, run: (ctx, id, b) => finishWorkOrder(ctx, id, typeof b.minutes === "string" ? b.minutes : undefined) },
  },
});

import { defineResource } from "@/platform/api/resource";
import { acceptFailed, deletePoint, performCheck, savePoint } from "./service";

export const qualityPoints = defineResource({
  name: "quality-points", singular: "quality-point", title: "Quality check points", entity: "quality.point", table: "q_point", label: "name",
  fields: {
    name: { type: "text", required: true },
    productId: { type: "ref", column: "product_id", ref: "products" }, categoryId: { type: "ref", column: "category_id", ref: "product-categories" },
    kind: { type: "enum", enum: ["pass_fail", "measure"] },
    normMin: { type: "decimal", column: "norm_min" }, normMax: { type: "decimal", column: "norm_max" }, unit: { type: "text" }, instructions: { type: "text" },
    isActive: { type: "boolean", column: "is_active" },
  },
  search: ["r.name"], defaultSort: "name", activeField: "is_active",
  create: (ctx, b) => savePoint(ctx, b as Parameters<typeof savePoint>[1]),
  update: (ctx, id, b) => savePoint(ctx, { ...(b as object), id } as Parameters<typeof savePoint>[1]),
  remove: (ctx, id) => deletePoint(ctx, id),
});

export const qualityChecks = defineResource({
  name: "quality-checks", singular: "quality-check", title: "Quality checks", entity: "quality.check", table: "q_check", label: "ref_label",
  joins: "JOIN q_point q ON q.id = r.point_id JOIN product p ON p.id = r.product_id",
  fields: {
    pointId: { type: "ref", column: "point_id", ref: "quality-points", readOnly: true }, pointName: { type: "text", expr: "q.name" },
    productId: { type: "ref", column: "product_id", ref: "products", readOnly: true }, productName: { type: "text", expr: "p.name" },
    refType: { type: "text", column: "ref_type", readOnly: true }, refId: { type: "ref", column: "ref_id", readOnly: true }, refLabel: { type: "text", column: "ref_label", readOnly: true },
    state: { type: "enum", enum: ["todo", "pass", "fail"], readOnly: true },
    measured: { type: "decimal", readOnly: true }, note: { type: "text", readOnly: true }, accepted: { type: "boolean", readOnly: true },
    checkedAt: { type: "datetime", column: "checked_at", readOnly: true }, createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["r.ref_label", "q.name", "p.name"], defaultSort: "-createdAt", statusField: "state",
  events: ["checked", "accepted"],
  actions: {
    perform: { description: "Record the result (a reading for measured checks, pass or fail otherwise)", input: { result: { type: "text", description: "pass or fail" }, measured: { type: "decimal" }, note: { type: "text" } }, run: (ctx, id, b) => performCheck(ctx, id, { result: b.result === "pass" || b.result === "fail" ? b.result : undefined, measured: typeof b.measured === "string" || typeof b.measured === "number" ? String(b.measured) : undefined, note: typeof b.note === "string" ? b.note : undefined }) },
    accept: { description: "Accept failed goods anyway, with a reason", from: ["fail"], input: { note: { type: "text", required: true } }, run: (ctx, id, b) => acceptFailed(ctx, id, String(b.note ?? "")) },
  },
});

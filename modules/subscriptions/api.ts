import { defineResource } from "@/platform/api/resource";
import { getRecord } from "@/platform/api/engine";
import { billSubscriptionNow, closeSubscription, createSubscription, deletePlan, getSubscription, deleteSubscription, pauseSubscription, resumeSubscription, savePlan, startSubscription, updateSubscription, type SubscriptionInput } from "./service";

export const subscriptionPlans = defineResource({
  name: "subscription-plans", singular: "subscription-plan", title: "Subscription plans", entity: "subscriptions.plan", table: "sub_plan", label: "name",
  fields: { name: { type: "text", required: true }, intervalCount: { type: "integer", column: "interval_count" }, intervalUnit: { type: "enum", column: "interval_unit", enum: ["week", "month", "year"] }, isActive: { type: "boolean", column: "is_active" } },
  search: ["r.name"], defaultSort: "name", activeField: "is_active",
  create: (ctx, b) => savePlan(ctx, b as Parameters<typeof savePlan>[1]),
  update: async (ctx, id, b) => savePlan(ctx, { ...(b as object), id, name: String((b as { name?: string }).name ?? (await getRecord(ctx, subscriptionPlans, id)).name) }),
  remove: (ctx, id) => deletePlan(ctx, id),
});

export const subscriptions = defineResource({
  name: "subscriptions", singular: "subscription", title: "Subscriptions", entity: "subscriptions.subscription", table: "sub_subscription", label: "number",
  joins: "JOIN party c ON c.id = r.customer_id JOIN sub_plan p ON p.id = r.plan_id",
  fields: {
    number: { type: "text", readOnly: true },
    customerId: { type: "ref", column: "customer_id", ref: "contacts", required: true },
    customerName: { type: "text", expr: "c.name" },
    planId: { type: "ref", column: "plan_id", ref: "subscription-plans", required: true },
    planName: { type: "text", expr: "p.name" },
    state: { type: "enum", enum: ["draft", "active", "paused", "closed"], readOnly: true },
    startDate: { type: "date", column: "start_date", required: true },
    nextInvoiceDate: { type: "date", column: "next_invoice_date", readOnly: true },
    endDate: { type: "date", column: "end_date" },
    autoPost: { type: "boolean", column: "auto_post" },
    termsDays: { type: "integer", column: "terms_days" },
    lastError: { type: "text", column: "last_error", readOnly: true },
    amount: { type: "decimal", expr: "COALESCE((SELECT sum(l.line_total) FROM sub_line l WHERE l.subscription_id = r.id), 0)", readOnly: true },
  },
  search: ["r.number", "c.name", "p.name"], defaultSort: "-createdAt", statusField: "state", versionField: "updated_at",
  events: ["created", "updated", "started", "paused", "resumed", "closed", "billed", "deleted"],
  create: (ctx, b) => createSubscription(ctx, b as SubscriptionInput),
  update: (ctx, id, b) => updateSubscription(ctx, id, b as Partial<SubscriptionInput>),
  remove: (ctx, id) => deleteSubscription(ctx, id),
  detail: async (ctx, id) => {
    const { lines, billed } = await getSubscription(ctx, id);
    return { lines, invoices: billed };
  },
  actions: {
    start: { description: "Start billing", from: ["draft"], run: (ctx, id) => startSubscription(ctx, id) },
    pause: { description: "Stop billing for now", from: ["active"], run: (ctx, id) => pauseSubscription(ctx, id) },
    resume: { description: "Carry on billing", from: ["paused"], run: (ctx, id) => resumeSubscription(ctx, id) },
    close: { description: "End the subscription", from: ["draft", "active", "paused"], input: { reason: { type: "text" } }, run: (ctx, id, b) => closeSubscription(ctx, id, typeof b.reason === "string" ? b.reason : undefined) },
    bill: { description: "Invoice the next period now", from: ["active"], run: (ctx, id) => billSubscriptionNow(ctx, id) },
  },
});

import type { Ctx } from "@/platform/security/authorize";
import { financeDashboard } from "../billing/dashboard";
import { crmStats, leadSummary } from "../crm/service";
import { ticketReport } from "../helpdesk/service";
import { headcountReport } from "../hr/reports";
import { timeReport } from "../projects/service";
import { purchaseReport } from "../purchase/service";
import { salesReport } from "../sales/service";
import { subscriptionStats } from "../subscriptions/service";

/**
 * What a tile can show. Each measure belongs to an app and is read through that app's own service, so what a person sees on a board is
 * exactly what they could open in the app, no more. Adding a measure means adding one entry here.
 */
export type Unit = "money" | "count" | "hours" | "percent";
export interface Series { rows: { label: string; value: string }[] }
export interface Single { value: string }
export interface Metric {
  key: string;
  label: string;
  /** Which app it comes from, for the picker. */
  group: string;
  unit: Unit;
  shape: "series" | "single";
  /** The measure can be limited to the most recent days. */
  period?: boolean;
  run(ctx: Ctx, p: { days?: number }): Promise<Series | Single>;
}

const series = (rows: { label: string; value: string }[]): Series => ({ rows });

export const METRICS: Metric[] = [
  { key: "sales.revenue_month", label: "Sales by month", group: "Sales", unit: "money", shape: "series", period: true, run: async (c, p) => series((await salesReport(c, { by: "month", days: p.days })).map((r) => ({ label: r.label, value: r.net }))) },
  { key: "sales.revenue_salesperson", label: "Sales by salesperson", group: "Sales", unit: "money", shape: "series", period: true, run: async (c, p) => series((await salesReport(c, { by: "salesperson", days: p.days })).map((r) => ({ label: r.label, value: r.net }))) },
  { key: "sales.revenue_product", label: "Sales by product", group: "Sales", unit: "money", shape: "series", period: true, run: async (c, p) => series((await salesReport(c, { by: "product", days: p.days })).slice(0, 10).map((r) => ({ label: r.label, value: r.net }))) },
  { key: "sales.revenue_customer", label: "Sales by customer", group: "Sales", unit: "money", shape: "series", period: true, run: async (c, p) => series((await salesReport(c, { by: "customer", days: p.days })).slice(0, 10).map((r) => ({ label: r.label, value: r.net }))) },
  { key: "crm.pipeline_stage", label: "Open pipeline by stage", group: "CRM", unit: "money", shape: "series", run: async (c) => series((await leadSummary(c, "stage", { kind: "opportunity", states: ["open"] })).map((r) => ({ label: r.label, value: r.revenue }))) },
  { key: "crm.pipeline_owner", label: "Open pipeline by salesperson", group: "CRM", unit: "money", shape: "series", run: async (c) => series((await leadSummary(c, "owner", { kind: "opportunity", states: ["open"] })).map((r) => ({ label: r.label, value: r.revenue }))) },
  { key: "crm.open_revenue", label: "Expected revenue (open deals)", group: "CRM", unit: "money", shape: "single", run: async (c) => ({ value: (await crmStats(c)).openRevenue }) },
  { key: "crm.forecast", label: "Forecast (weighted)", group: "CRM", unit: "money", shape: "single", run: async (c) => ({ value: (await crmStats(c)).forecast }) },
  { key: "crm.won_month", label: "Won this month", group: "CRM", unit: "money", shape: "single", run: async (c) => ({ value: (await crmStats(c)).wonRevenueThisMonth }) },
  { key: "crm.win_rate", label: "Win rate", group: "CRM", unit: "percent", shape: "single", run: async (c) => ({ value: (await crmStats(c)).winRate ?? "0" }) },
  { key: "billing.receivable", label: "Owed to us", group: "Invoicing", unit: "money", shape: "single", run: async (c) => ({ value: (await financeDashboard(c)).receivable }) },
  { key: "billing.payable", label: "We owe", group: "Invoicing", unit: "money", shape: "single", run: async (c) => ({ value: (await financeDashboard(c)).payable }) },
  { key: "billing.invoiced_month", label: "Invoiced per month (last six)", group: "Invoicing", unit: "money", shape: "series", run: async (c) => series((await financeDashboard(c)).sales.months.map((m) => ({ label: m.label, value: String(m.value) }))) },
  { key: "purchase.spend_supplier", label: "Purchases by supplier", group: "Purchasing", unit: "money", shape: "series", period: true, run: async (c, p) => series((await purchaseReport(c, { by: "supplier", days: p.days })).slice(0, 10).map((r) => ({ label: r.label, value: r.net }))) },
  { key: "helpdesk.tickets_team", label: "Tickets by team", group: "Helpdesk", unit: "count", shape: "series", period: true, run: async (c, p) => series((await ticketReport(c, { by: "team", days: p.days })).map((r) => ({ label: r.label, value: String(r.tickets) }))) },
  { key: "helpdesk.open_tickets", label: "Open tickets", group: "Helpdesk", unit: "count", shape: "single", run: async (c) => ({ value: String((await ticketReport(c, { by: "team" })).reduce((n, r) => n + r.open, 0)) }) },
  { key: "projects.hours_project", label: "Hours by project", group: "Projects", unit: "hours", shape: "series", period: true, run: async (c, p) => series((await timeReport(c, { by: "project", days: p.days })).map((r) => ({ label: r.label, value: r.hours }))) },
  { key: "subscriptions.mrr", label: "Monthly recurring revenue", group: "Subscriptions", unit: "money", shape: "single", run: async (c) => ({ value: (await subscriptionStats(c)).mrr }) },
  { key: "hr.headcount_department", label: "People by department", group: "People", unit: "count", shape: "series", run: async (c) => series((await headcountReport(c, "department")).map((r) => ({ label: r.label, value: String(r.active) }))) },
];

export const metricByKey = (key: string): Metric | undefined => METRICS.find((m) => m.key === key);

import { getStates } from "@/platform/modules/installer";
import { requireSession } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { getT } from "@/i18n/server";
import { reorderReport, stockReport } from "@modules/inventory/service";
import { receiptSummary } from "@modules/purchase_stock/service";
import { deliverySummary } from "@modules/sales_stock/service";
import { ForbiddenError } from "@/platform/security/authorize";
import { orNotFound } from "../ui/can";

/** A card the person may not see is left out instead of failing the whole page. */
const soft = <T,>(work: Promise<T>): Promise<T | null> => work.catch((e) => { if (e instanceof ForbiddenError) return null; throw e; });
import { ControlPanel } from "../ui/kit/control-panel";
import { DashboardCard, DashboardGrid } from "../ui/kit/dashboard";

export const dynamic = "force-dynamic";

/** Inventory overview: one card per kind of operation, each with the count to process and the figures that need attention. */
export default async function InventoryOverview() {
  const s = await requireSession();
  const t = await getT();
  const states = await withTenant(s.tenantId, (tx) => getStates(tx));
  const on = (m: string) => states.get(m) === "installed";
  const [receipts, deliveries, below, expiring, stock] = await orNotFound(Promise.all([
    on("purchase_stock") ? soft(receiptSummary(s)) : null,
    on("sales_stock") ? soft(deliverySummary(s)) : null,
    reorderReport(s),
    stockReport(s, { expiringWithinDays: 30 }),
    stockReport(s),
  ]));
  const needing = below.length;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Inventory overview") }]} />
      <DashboardGrid>
        {receipts && (
          <DashboardCard title={t("Receipts")} primary={{ label: t("{n} To receive", { n: receipts.toReceive }), href: "/inventory/receipts?status=draft" }}
            figures={[
              { label: t("Late"), value: String(receipts.late), href: "/inventory/receipts?status=draft", tone: receipts.late ? "bad" : undefined },
              { label: t("Orders waiting"), value: String(receipts.waitingOrders), href: "/purchase" },
              { label: t("Done this month"), value: String(receipts.doneThisMonth), href: "/inventory/receipts?status=done" },
            ]}
            bars={[{ label: t("To receive"), value: receipts.toReceive }, { label: t("Late"), value: receipts.late }, { label: t("Orders waiting"), value: receipts.waitingOrders }, { label: t("Done this month"), value: receipts.doneThisMonth }]} />
        )}
        {deliveries && (
          <DashboardCard title={t("Delivery orders")} primary={{ label: t("{n} To deliver", { n: deliveries.toDeliver }), href: "/inventory/deliveries?status=draft" }}
            figures={[
              { label: t("Orders waiting"), value: String(deliveries.waitingOrders), href: "/sales" },
              { label: t("Done this month"), value: String(deliveries.doneThisMonth), href: "/inventory/deliveries?status=done" },
            ]}
            bars={[{ label: t("To deliver"), value: deliveries.toDeliver }, { label: t("Orders waiting"), value: deliveries.waitingOrders }, { label: t("Done this month"), value: deliveries.doneThisMonth }]} />
        )}
        <DashboardCard title={t("Replenishment")} primary={{ label: t("{n} To reorder", { n: needing }), href: "/inventory/reorder" }}
          figures={[{ label: t("Below minimum"), value: String(needing), href: "/inventory/reorder", tone: needing ? "warn" : undefined }]} />
        <DashboardCard title={t("Stock")} primary={{ label: t("{n} Lines on hand", { n: stock.length }), href: "/inventory/stock" }}
          figures={[
            { label: t("Expiring in 30 days"), value: String(expiring.length), href: "/inventory/expiry", tone: expiring.length ? "warn" : undefined },
            { label: t("Physical inventory"), value: t("Open"), href: "/inventory/counts" },
          ]} />
      </DashboardGrid>
    </main>
  );
}

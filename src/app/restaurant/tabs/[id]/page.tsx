import Link from "next/link";
import { getOrder, listSessions } from "@modules/pos/service";
import { getServiceCharge, getTab, listTables, menu } from "@modules/restaurant/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { PageHeader, StatusBar } from "../../../ui/page-header";
import { orNotFound, userCan } from "../../../ui/can";
import { TabBoard } from "./tab-board";

export const dynamic = "force-dynamic";

export default async function TabPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const tab = await orNotFound(getTab(s, id));
  const open = tab.status === "open";
  const items = open ? await orNotFound(menu(s)) : [];
  const shifts = open ? (await listSessions(s, { limit: 50 }).catch(() => [])).filter((x) => x.status === "open" && x.outlet_id === tab.outlet_id && x.opened_by === s.userId) : [];
  const tables = open ? (await listTables(s).catch(() => [])).filter((t) => !t.tab_id && t.outlet_id === tab.outlet_id) : [];
  const taxRate = open
    ? (await withTenant(s.tenantId, (tx) => tx.query("SELECT r.default_tax_rate::text AS r FROM pos_register r WHERE r.outlet_id = $1 AND r.is_active ORDER BY r.name LIMIT 1", [tab.outlet_id]))).rows[0]?.r ?? "0"
    : "0";
  const order = tab.pos_order_id ? await getOrder(s, tab.pos_order_id).catch(() => null) : null;
  const canVoidSent = await userCan(s, "restaurant.tab", "void_sent");
  const svc = open ? await getServiceCharge(s).catch(() => null) : null;
  return (
    <main>
      <PageHeader back={{ href: "/restaurant", label: t("Floor") }} title={<>{tab.table_name ?? t("Takeaway")} <span className="muted">{tab.number}</span></>}
        sub={<>{t("{n} guests", { n: tab.guests })}{tab.pos_order_id && <> · <Link href={`/pos/orders/${tab.pos_order_id}`}>{t("receipt")}</Link></>}</>}
        status={<StatusBar steps={[{ key: "open", label: t("Open") }, { key: "paid", label: t("Paid") }]} current={tab.status} cancelled={tab.status === "void"} />} />
      <TabBoard tabId={id} open={open} taxRate={String(Number(taxRate))} servicePct={svc?.product_id ? String(Number(svc.pct)) : "0"} canVoidSent={canVoidSent} final={order ? { tax: order.tax_total, total: order.total } : undefined} subtotal={open ? tab.due : tab.subtotal}
        items={items.map((i) => ({ id: i.id, name: i.name, price: i.price, station: i.station, groups: i.groups }))}
        lines={tab.lines.map((l) => ({ id: l.id, pid: l.product_id, name: l.product_name, qty: l.qty, unit: l.unit_price, total: l.line_total, options: l.modifiers.map((m) => m.name).join(", "), note: l.note, status: l.status, paid: !!l.paid_order_id }))}
        shifts={shifts.map((x) => ({ id: x.id, label: `${x.number} · ${x.register_name}` }))} freeTables={tables.map((t) => ({ id: t.id, name: t.name }))} />
    </main>
  );
}

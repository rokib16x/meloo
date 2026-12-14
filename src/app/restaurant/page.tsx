import Link from "next/link";
import { listFloors, listOpenTabs, listTables } from "@modules/restaurant/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { rootOutletId } from "@/platform/org/outlets";
import { withTenant } from "@/platform/db/tx";
import { orNotFound, userCan } from "../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";
import { ListBanner } from "../ui/kit/dashboard";
import { FloorPlan, type PlanTable } from "./floor-plan";

export const dynamic = "force-dynamic";

export default async function Floor() {
  const s = await requireSession();
  const t = await getT();
  const [tables, tabs, floors] = await orNotFound(Promise.all([listTables(s), listOpenTabs(s), listFloors(s).catch(() => [])]));
  const canSetup = await userCan(s, "restaurant.table", "create");
  const outletId = tables[0]?.outlet_id ?? floors[0]?.outlet_id ?? (await withTenant(s.tenantId, rootOutletId));
  const byTab = new Map(tabs.map((x) => [x.id, x]));
  const plan: PlanTable[] = tables.map((tb) => {
    const tab = tb.tab_id ? byTab.get(tb.tab_id) : undefined;
    return {
      id: tb.id, name: tb.name, seats: tb.seats, shape: tb.shape, color: tb.color, x: tb.pos_x, y: tb.pos_y, w: tb.width, h: tb.height, floorId: tb.floor_id,
      tab: tab ? { id: tab.id, items: tab.lines, total: tab.subtotal, openedAt: tab.opened_at, guests: tab.guests } : null,
    };
  });
  const takeaways = tabs.filter((x) => !x.table_id).map((x) => ({ id: x.id, number: x.number, total: x.subtotal }));
  const busy = tables.filter((x) => x.tab_id).length;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Floor") }]} />
      <ListBanner tiles={[
        { label: t("Open tabs"), count: tabs.length, href: "/restaurant", tone: "info" },
        { label: t("Tables in use"), count: busy, href: "/restaurant", tone: "warn" },
        { label: t("Free tables"), count: tables.length - busy, href: "/restaurant", tone: "ok" },
      ]} />
      {tables.length === 0 && (
        <p className="note">{t("No tables yet.")}{canSetup ? <> {t("Open")} <b>{t("Edit floor")}</b> {t("below to add some, or use")} <Link href="/restaurant/menu">{t("Menu setup")}</Link>.</> : " " + t("Ask a manager to add them.")}</p>
      )}
      <FloorPlan floors={floors.map((f) => ({ id: f.id, name: f.name }))} tables={plan} takeaways={takeaways} outletId={outletId} canEdit={canSetup} />
    </main>
  );
}

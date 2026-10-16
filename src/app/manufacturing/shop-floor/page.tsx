import Link from "next/link";
import { listWorkCenters, listWorkOrders } from "@modules/manufacturing/routing";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { Elapsed } from "../../ui/kit/elapsed";
import { finishWorkOrderAction, startWorkOrderAction } from "../actions";

export const dynamic = "force-dynamic";

/** The screen for the person at a machine: the steps waiting at one work centre, with a clock on the one in progress. */
export default async function ShopFloorPage({ searchParams }: { searchParams: Promise<{ wc?: string }> }) {
  const { wc } = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const [centers, canWork] = await Promise.all([orNotFound(listWorkCenters(s)), userCan(s, "manufacturing.work_order", "write")]);
  const center = centers.find((c) => c.id === wc);
  const rows = await orNotFound(listWorkOrders(s, { centerId: center?.id, states: ["pending", "in_progress"] }));
  // A step can start only when the order is confirmed and the earlier steps of that order are done.
  const waiting = new Set(rows.filter((r) => r.state === "pending").map((r) => r.id));
  const ready = rows.filter((r) => r.state === "in_progress" || (r.order_state === "confirmed" && !rows.some((x) => x.order_id === r.order_id && x.seq < r.seq)));
  const readyIds = new Set(ready.map((r) => r.id));
  const blocked = rows.filter((r) => waiting.has(r.id) && !readyIds.has(r.id));
  const card = (w: (typeof rows)[number], canStart: boolean) => (
    <article className={`shop-card${w.state === "in_progress" ? " live" : ""}`} key={w.id}>
      <header><b>{w.product_name}</b><Link href={`/manufacturing/orders/${w.order_id}`} className="mono">{w.order_number}</Link></header>
      <p>{w.seq}. {w.name} · {w.work_center_name}</p>
      <p className="muted">{t("Planned minutes")}: {Number(w.planned_minutes)}</p>
      {w.state === "in_progress" && w.started_at && <p className="shop-clock"><Elapsed since={w.started_at} /></p>}
      {canWork && w.state === "pending" && canStart && <Form action={startWorkOrderAction} submit={t("Start")} className="shop-form"><input type="hidden" name="id" value={w.id} /></Form>}
      {canWork && w.state === "in_progress" && <Form action={finishWorkOrderAction} submit={t("Finish")} className="shop-form"><input type="hidden" name="id" value={w.id} /><input name="minutes" inputMode="decimal" placeholder={t("Minutes worked")} aria-label={t("Minutes worked")} /></Form>}
    </article>
  );
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Manufacturing orders"), href: "/manufacturing" }, { label: t("Shop floor") }]} />
      <p className="toolbar">
        <Link href="/manufacturing/shop-floor" className={`chip${center ? "" : " on"}`}>{t("All work centers")}</Link>
        {centers.map((c) => <Link key={c.id} href={`/manufacturing/shop-floor?wc=${c.id}`} className={`chip${center?.id === c.id ? " on" : ""}`}>{c.name}</Link>)}
      </p>
      <div className="shop-grid">
        {ready.map((w) => card(w, true))}
        {ready.length === 0 && <p className="muted">{t("Nothing to do here right now.")}</p>}
      </div>
      {blocked.length > 0 && (
        <>
          <h3>{t("Waiting for an earlier step")}</h3>
          <div className="shop-grid dim">{blocked.map((w) => card(w, false))}</div>
        </>
      )}
    </main>
  );
}

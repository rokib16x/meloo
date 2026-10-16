import Link from "next/link";
import { listWorkOrders, type WorkOrder } from "@modules/manufacturing/routing";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { finishWorkOrderAction, startWorkOrderAction } from "../actions";

export const dynamic = "force-dynamic";
const STATES: WorkOrder["state"][] = ["pending", "in_progress", "done"];

export default async function WorkOrdersPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  const { state } = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const st = STATES.find((x) => x === state);
  const rows = await orNotFound(listWorkOrders(s, { states: st ? [st] : undefined }));
  const canWork = await userCan(s, "manufacturing.work_order", "write");
  const label = { pending: t("To do"), in_progress: t("In progress"), done: t("Done") };
  const tone = { pending: "info", in_progress: "warn", done: "ok" };
  const right = { textAlign: "right" } as const;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Manufacturing orders"), href: "/manufacturing" }, { label: t("Work orders") }]} />
      <p className="toolbar">
        <Link href="/manufacturing/work-orders" className={`chip${st ? "" : " on"}`}>{t("All")}</Link>
        {STATES.map((x) => <Link key={x} href={`/manufacturing/work-orders?state=${x}`} className={`chip${st === x ? " on" : ""}`}>{label[x]}</Link>)}
      </p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Order")}</th><th>{t("Product")}</th><th>{t("Operation")}</th><th>{t("Work center")}</th><th style={right}>{t("Planned minutes")}</th><th style={right}>{t("Minutes worked")}</th><th>{t("Status")}</th><th /></tr></thead>
        <tbody>
          {rows.map((w) => (
            <tr key={w.id}>
              <td className="mono"><Link href={`/manufacturing/orders/${w.order_id}`}>{w.order_number}</Link></td>
              <td>{w.product_name}</td><td>{w.seq}. {w.name}</td><td>{w.work_center_name}</td>
              <td className="num" style={right}>{Number(w.planned_minutes)}</td><td className="num" style={right}>{w.state === "done" ? Number(w.actual_minutes) : ""}</td>
              <td><span className={`badge ${tone[w.state]}`}>{label[w.state]}</span></td>
              <td>
                {canWork && w.state === "pending" && w.order_state === "confirmed" && <Form action={startWorkOrderAction} submit={t("Start")} className=""><input type="hidden" name="id" value={w.id} /></Form>}
                {canWork && w.state === "in_progress" && <Form action={finishWorkOrderAction} submit={t("Finish")} className="inline-row"><input type="hidden" name="id" value={w.id} /><input name="minutes" placeholder={t("Minutes worked")} aria-label={t("Minutes worked")} style={{ width: 90 }} /></Form>}
              </td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={8} className="muted">{t("No work orders yet. They appear when an order for a product with operations is confirmed.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}

import { notFound } from "next/navigation";
import { getOrder, orderNeeds } from "@modules/manufacturing/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { StatusBar } from "../../../ui/page-header";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { Chatter } from "../../../ui/kit/chatter";
import { StatButtons } from "../../../ui/kit/stat-buttons";
import { cancelOrderAction, confirmOrderAction, deleteOrderAction, produceOrderAction } from "../../actions";

export const dynamic = "force-dynamic";

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const o = await getOrder(s, id).catch(() => notFound());
  const [needs, canMake, canDelete] = await Promise.all([orderNeeds(s, id), userCan(s, "manufacturing.order", "produce"), userCan(s, "manufacturing.order", "delete")]);
  const short = needs.some((n) => Number(n.short) > 0);
  const idField = <input type="hidden" name="id" value={o.id} />;
  const right = { textAlign: "right" } as const;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Manufacturing orders"), href: "/manufacturing" }, { label: o.number }]}>
        <div className="rec-head no-print"><div className="toolbar">
          {canMake && o.state === "draft" && <Form action={confirmOrderAction} submit={t("Confirm")} className="">{idField}</Form>}
          {canMake && o.state === "confirmed" && !short && (
            <Form action={produceOrderAction} submit={t("Make it")} className="">{idField}
              <input name="lotCode" placeholder={t("Batch number (if tracked)")} defaultValue={o.lot_code ?? ""} style={{ width: 170 }} /><input name="expiryDate" type="date" aria-label={t("Expiry date")} defaultValue={o.expiry_date ?? ""} />
            </Form>
          )}
          {canMake && (o.state === "draft" || o.state === "confirmed") && <Form action={cancelOrderAction} submit={t("Cancel order")} className="">{idField}</Form>}
          {canDelete && (o.state === "draft" || o.state === "cancelled") && <Form action={deleteOrderAction} submit={t("Delete")} className="">{idField}</Form>}
        </div><StatusBar steps={[{ key: "draft", label: t("Draft") }, { key: "confirmed", label: t("Confirmed") }, { key: "done", label: t("Done") }]} current={o.state === "cancelled" ? "draft" : o.state} cancelled={o.state === "cancelled"} /></div>
      </ControlPanel>
      <StatButtons always stats={[{ label: t("To make"), count: Number(o.qty), href: "#" }, ...(o.total_cost ? [{ label: t("Cost of the parts"), count: o.total_cost, href: "#" }] : [])]} />
      <p className="lead">{o.product_name} ({o.sku}) · {o.bom_name} · {o.location_name}{o.scheduled_date ? ` · ${t("planned {date}", { date: o.scheduled_date })}` : ""}{o.deadline ? ` · ${t("deadline {date}", { date: o.deadline })}` : ""}</p>
      <div className="rec">
        <div>
          <h2>{t("Parts")}</h2>
          <div className="scroll"><table className="data">
            <thead><tr><th>{t("Part")}</th><th style={right}>{t("Needed")}</th>{o.state !== "done" && <><th style={right}>{t("On the shelf")}</th><th style={right}>{t("Short")}</th></>}</tr></thead>
            <tbody>{needs.map((n) => <tr key={n.product_id}><td>{n.product_name} <span className="muted">{n.sku}</span></td><td className="num" style={right}>{Number(n.qty_needed)}</td>{o.state !== "done" && <><td className="num" style={right}>{Number(n.on_hand)}</td><td className="num" style={right}>{Number(n.short) > 0 ? <span className="badge bad">{Number(n.short)}</span> : ""}</td></>}</tr>)}</tbody>
          </table></div>
          {o.state === "confirmed" && short && <p className="note">{t("Something is short on the shelf. Receive it in Inventory, then come back to make the order.")}</p>}
          {o.note && <p className="muted">{o.note}</p>}
        </div>
        <Chatter session={s} entity="manufacturing.order" recordId={id} />
      </div>
    </main>
  );
}

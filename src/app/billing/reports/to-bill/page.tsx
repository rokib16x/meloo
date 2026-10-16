import Link from "next/link";
import { purchaseToBill } from "@modules/purchase_billing/review";
import { getStates } from "@/platform/modules/installer";
import { requireSession } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function ToBillPage() {
  const s = await requireSession();
  const t = await getT();
  const on = (await withTenant(s.tenantId, getStates)).get("purchase_billing") === "installed";
  const r = on ? await orNotFound(purchaseToBill(s)) : { rows: [], total: "0.00" };
  const right = { textAlign: "right" } as const;
  return (
    <main style={{ maxWidth: 900 }}>
      <ControlPanel crumbs={[{ label: t("Invoicing"), href: "/billing" }, { label: t("Received, not billed") }]} />
      <p className="muted">{t("Confirmed purchase orders with goods received that have not been billed yet. Amounts are before tax: the bills still to come.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Order")}</th><th>{t("Supplier")}</th><th>{t("Date")}</th><th style={right}>{t("To bill")}</th><th style={right}>{t("Billed ahead of receipt")}</th></tr></thead>
        <tbody>
          {r.rows.map((x) => <tr key={x.order_id}><td><Link href={`/purchase/${x.order_id}`}>{x.number}</Link></td><td>{x.party_name}</td><td>{x.order_date}</td><td className="num" style={right}>{x.to_bill}</td><td className="num" style={right}>{Number(x.billed_early) ? x.billed_early : ""}</td></tr>)}
          {r.rows.length === 0 && <tr><td colSpan={5} className="muted">{t("Nothing waiting to be billed.")}</td></tr>}
        </tbody>
        {r.rows.length > 0 && <tfoot><tr><td colSpan={3}><b>{t("Total")}</b></td><td className="num" style={right}><b>{r.total}</b></td><td /></tr></tfoot>}
      </table></div>
    </main>
  );
}

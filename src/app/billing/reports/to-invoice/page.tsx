import Link from "next/link";
import { salesToInvoice } from "@modules/sales_billing/review";
import { getStates } from "@/platform/modules/installer";
import { requireSession } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function ToInvoicePage() {
  const s = await requireSession();
  const t = await getT();
  const on = (await withTenant(s.tenantId, getStates)).get("sales_billing") === "installed";
  const r = on ? await orNotFound(salesToInvoice(s)) : { rows: [], total: "0.00" };
  const right = { textAlign: "right" } as const;
  return (
    <main style={{ maxWidth: 900 }}>
      <ControlPanel crumbs={[{ label: t("Invoicing"), href: "/billing" }, { label: t("Delivered, not invoiced") }]} />
      <p className="muted">{t("Confirmed sales orders with goods delivered that have not been invoiced yet. Amounts are before tax: what could be invoiced today.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Order")}</th><th>{t("Customer")}</th><th>{t("Date")}</th><th style={right}>{t("To invoice")}</th><th style={right}>{t("Invoiced ahead of delivery")}</th></tr></thead>
        <tbody>
          {r.rows.map((x) => <tr key={x.order_id}><td><Link href={`/sales/${x.order_id}`}>{x.number}</Link></td><td>{x.party_name}</td><td>{x.order_date}</td><td className="num" style={right}>{x.to_bill}</td><td className="num" style={right}>{Number(x.billed_early) ? x.billed_early : ""}</td></tr>)}
          {r.rows.length === 0 && <tr><td colSpan={5} className="muted">{t("Nothing waiting to be invoiced.")}</td></tr>}
        </tbody>
        {r.rows.length > 0 && <tfoot><tr><td colSpan={3}><b>{t("Total")}</b></td><td className="num" style={right}><b>{r.total}</b></td><td /></tr></tfoot>}
      </table></div>
    </main>
  );
}

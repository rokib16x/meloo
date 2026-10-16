import { commissionReport } from "@modules/sales/commission";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function CommissionsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : new Date().toISOString().slice(0, 7);
  const { rows, total } = await orNotFound(commissionReport(s, month));
  const right = { textAlign: "right" } as const;
  return (
    <main style={{ maxWidth: 900 }}>
      <ControlPanel crumbs={[{ label: t("Sales"), href: "/sales" }, { label: t("Commissions") }]} />
      <form className="toolbar" method="get"><label className="inline">{t("Month")} <input type="month" name="month" defaultValue={month} /></label><button className="btn" type="submit">{t("Show")}</button></form>
      <p className="muted">{t("Commission is the plan's percentage of the order totals before tax, for orders dated in the month.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Salesperson")}</th><th>{t("Plan")}</th><th style={right}>{t("Rate %")}</th><th>{t("Earned when")}</th><th style={right}>{t("Orders")}</th><th style={right}>{t("Net sales")}</th><th style={right}>{t("Commission")}</th></tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.user_id}><td>{r.user_name}</td><td>{r.plan_name}</td><td className="num" style={right}>{Number(r.rate)}</td><td>{r.basis === "ordered" ? t("Order confirmed") : t("Order delivered")}</td><td className="num" style={right}>{r.orders}</td><td className="num" style={right}>{r.net}</td><td className="num" style={right}><b>{r.commission}</b></td></tr>)}
          {rows.length === 0 && <tr><td colSpan={7} className="muted">{t("Nobody is on a commission plan yet.")}</td></tr>}
        </tbody>
        {rows.length > 0 && <tfoot><tr><td colSpan={6}><b>{t("Total")}</b></td><td className="num" style={right}><b>{total}</b></td></tr></tfoot>}
      </table></div>
    </main>
  );
}

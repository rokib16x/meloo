import { notFound } from "next/navigation";
import { listSlips } from "@modules/payroll/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { PrintButton } from "../../../ui/print-button";

export const dynamic = "force-dynamic";

export default async function SlipPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const slip = (await listSlips(s, { id }).catch(() => []))[0];
  if (!slip) notFound();
  return (
    <main style={{ maxWidth: 640 }}>
      <ControlPanel crumbs={[{ label: t("Payroll"), href: "/payroll" }, { label: `${slip.month.slice(0, 7)} · ${slip.employee_name}` }]}><div className="rec-head no-print"><div className="toolbar"><PrintButton /></div></div></ControlPanel>
      <div className="card">
        <h2>{t("Payslip")} {slip.month.slice(0, 7)}{slip.number ? ` · ${slip.number}` : ""}</h2>
        <p><strong>{slip.employee_name}</strong></p>
        <table className="data">
          <thead><tr><th>{t("Item")}</th><th className="num">{t("Earnings")}</th><th className="num">{t("Deductions")}</th></tr></thead>
          <tbody>
            {slip.lines.map((l, i) => <tr key={i}><td>{l.name}</td><td className="num">{l.kind === "earning" ? l.amount : ""}</td><td className="num">{l.kind === "deduction" ? l.amount : ""}</td></tr>)}
          </tbody>
          <tfoot><tr><th>{t("Net pay")}</th><td colSpan={2} className="num"><b>{slip.net}</b></td></tr></tfoot>
        </table>
      </div>
    </main>
  );
}

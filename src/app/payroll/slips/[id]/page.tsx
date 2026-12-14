import Link from "next/link";
import { notFound } from "next/navigation";
import { listAdjustments, listSlips } from "@modules/payroll/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { userCan } from "../../../ui/can";
import { StatusBar } from "../../../ui/page-header";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { StatButtons } from "../../../ui/kit/stat-buttons";
import { PrintButton } from "../../../ui/print-button";

export const dynamic = "force-dynamic";

/** A payslip as in the reference: who and which month, net pay and worked days at the top, the days, then how each amount was worked out. */
export default async function SlipPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const slip = (await listSlips(s, { id }).catch(() => []))[0];
  if (!slip) notFound();
  const officer = await userCan(s, "payroll.adjustment", "read");
  const [others, adjustments] = await Promise.all([
    listSlips(s, { employeeId: slip.employee_id }).catch(() => []),
    officer ? listAdjustments(s, { employeeId: slip.employee_id }).catch(() => []) : Promise.resolve([]),
  ]);
  const end = new Date(Date.UTC(Number(slip.month.slice(0, 4)), Number(slip.month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const fmt = (v: string | null) => (v === null ? "" : String(Number(v)));
  // Gross is earnings less unpaid leave (the line with days and no rate), so that line sits above the Gross row; other deductions come after.
  const isUnpaid = (l: (typeof slip.lines)[number]) => l.kind === "deduction" && l.quantity !== null && l.rate === null && !l.adjustment_id;
  const earnings = slip.lines.filter((l) => l.kind === "earning" || isUnpaid(l));
  const deductions = slip.lines.filter((l) => l.kind === "deduction" && !isUnpaid(l));
  const row = (l: (typeof slip.lines)[number], i: number) => (
    <tr key={`${l.kind}-${i}`}>
      <td>{l.adjustment_id && officer ? <Link href={`/payroll/adjustments?s=${encodeURIComponent(`employee:${slip.employee_name}`)}`}>{l.name}</Link> : l.name}</td>
      <td className="num">{fmt(l.quantity)}</td><td className="num">{fmt(l.rate)}</td><td className="num">{l.base ?? ""}</td>
      <td className="num">{l.kind === "deduction" ? `-${l.amount}` : l.amount}</td>
    </tr>
  );
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Payslips"), href: "/payroll" }, { label: `${slip.employee_name} · ${slip.month.slice(0, 7)}` }]}>
        <div className="rec-head no-print">
          <div className="toolbar"><PrintButton /><Link className="btn ghost" href={`/payroll/runs/${slip.run_id}`}>{t("Pay run")}</Link></div>
          <StatusBar steps={[{ key: "draft", label: t("Draft") }, { key: "confirmed", label: t("Confirmed") }, { key: "paid", label: t("Paid") }]} current={slip.status} />
        </div>
      </ControlPanel>
      <div className="rsheet slip-sheet">
        <StatButtons stats={[
          { label: t("Payslips"), count: others.length, href: `/payroll?employee=${slip.employee_id}` },
          ...(officer ? [{ label: t("Adjustments"), count: adjustments.filter((a) => a.state === "running").length, href: `/payroll/adjustments?s=${encodeURIComponent(`employee:${slip.employee_name}`)}` }] : []),
        ]} />
        <div className="slip-top">
          <h1 className="sheet-title"><small>{slip.number ?? t("Draft")}{slip.department_name ? ` · ${slip.department_name}` : ""}</small>{slip.employee_name}
            <span className="slip-period">{slip.month.slice(0, 10)} → {end}</span></h1>
          <div className="slip-figures">
            <div><strong className="num">{slip.net}</strong><span>{t("Net pay")}</span></div>
            <div><strong className="num">{t("{n} days", { n: Number(slip.paid_days) })}</strong><span>{t("of {n} working days", { n: slip.work_days })}</span></div>
          </div>
        </div>
        <div className="slip-days">
          <div className="slip-day"><b>{t("Work")}</b><span className="num">{slip.basic}</span><small>{t("{n} days", { n: Number(slip.paid_days) })}</small></div>
          {Number(slip.unpaid_days) > 0 && <div className="slip-day warn"><b>{t("Unpaid leave")}</b><span className="num">-{slip.unpaid_deduction}</span><small>{t("{n} days", { n: Number(slip.unpaid_days) })}</small></div>}
          {Number(slip.overtime_hours) > 0 && <div className="slip-day"><b>{t("Overtime")}</b><span className="num">{slip.overtime_pay}</span><small>{t("{n} h", { n: Number(slip.overtime_hours) })}</small></div>}
        </div>
        <h2>{t("Salary computation")}</h2>
        <div className="scroll"><table className="data">
          <thead><tr><th>{t("Name")}</th><th className="num">{t("Quantity")}</th><th className="num">{t("Rate (%)")}</th><th className="num">{t("Base")}</th><th className="num">{t("Total")}</th></tr></thead>
          <tbody>
            {earnings.map(row)}
            <tr className="ghead"><td colSpan={4}>{t("Gross")}</td><td className="num">{slip.gross}</td></tr>
            {deductions.map(row)}
          </tbody>
          <tfoot><tr><th colSpan={4}>{t("Net pay")}</th><td className="num"><b>{slip.net}</b></td></tr></tfoot>
        </table></div>
      </div>
    </main>
  );
}

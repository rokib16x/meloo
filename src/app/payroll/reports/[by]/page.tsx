import { notFound } from "next/navigation";
import { payslipReport, type PayslipBy } from "@modules/payroll/reports";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";

export const dynamic = "force-dynamic";
const BY = ["month", "employee", "department", "component"];

/** Payroll Reporting: confirmed and paid payslips for this year by month, employee, department or pay component. */
export default async function PayrollReport({ params }: { params: Promise<{ by: string }> }) {
  const { by } = await params;
  if (!BY.includes(by)) notFound();
  const s = await requireSession();
  const t = await getT();
  const rows = await orNotFound(payslipReport(s, { by: by as PayslipBy }));
  const names: Record<string, string> = { month: t("Month"), employee: t("Employee"), department: t("Department"), component: t("Pay component") };
  const right = { textAlign: "right" } as const;
  const show = (k: string) => (k === "-" ? t("Not set") : k);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Payslips"), href: "/payroll" }, { label: `${t("Payslip analysis")}: ${names[by]}` }]} />
      <div className="scroll"><table className="data">
        <thead><tr><th>{names[by]}</th>{by === "component" && <th>{t("Kind")}</th>}<th style={right}>{t("Payslips")}</th>{by === "component" ? <th style={right}>{t("Amount")}</th> : <><th style={right}>{t("Gross")}</th><th style={right}>{t("Deductions")}</th><th style={right}>{t("Net pay")}</th></>}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}><td>{show(r.label)}</td>{by === "component" && <td>{r.kind === "earning" ? t("Earning") : t("Deduction")}</td>}<td className="num" style={right}>{r.slips}</td>{by === "component" ? <td className="num" style={right}>{r.net}</td> : <><td className="num" style={right}>{r.gross}</td><td className="num" style={right}>{r.deductions}</td><td className="num" style={right}><b>{r.net}</b></td></>}</tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={5} className="muted">{t("Nothing matches.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}

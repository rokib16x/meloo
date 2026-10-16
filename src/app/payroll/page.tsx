import Link from "next/link";
import { listSlips } from "@modules/payroll/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../ui/can";
import { ControlPanel } from "../ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function PayslipsPage() {
  const s = await requireSession();
  const t = await getT();
  const slips = await orNotFound(listSlips(s));
  return (
    <main style={{ maxWidth: 900 }}>
      <ControlPanel crumbs={[{ label: t("Payroll") }]} />
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Month")}</th><th>{t("Employee")}</th><th className="num">{t("Gross")}</th><th className="num">{t("Deductions")}</th><th className="num">{t("Net pay")}</th><th>{t("Status")}</th></tr></thead>
        <tbody>
          {slips.map((x) => (
            <tr key={x.id}><td><Link href={`/payroll/slips/${x.id}`}>{x.month.slice(0, 7)}</Link></td><td>{x.employee_name}</td><td className="num">{x.gross}</td><td className="num">{x.deductions}</td><td className="num"><b>{x.net}</b></td>
              <td><span className={`badge ${x.status === "paid" ? "ok" : x.status === "confirmed" ? "warn" : ""}`}>{x.status === "paid" ? t("Paid") : x.status === "confirmed" ? t("Confirmed") : t("Draft")}</span></td></tr>
          ))}
          {slips.length === 0 && <tr><td colSpan={6} className="muted">{t("No payslips yet.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}

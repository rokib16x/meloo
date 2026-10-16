import Link from "next/link";
import { listRuns } from "@modules/payroll/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function RunsPage() {
  const s = await requireSession();
  const t = await getT();
  const [runs, canAdd] = await orNotFound(Promise.all([listRuns(s), userCan(s, "payroll.run", "create")]));
  return (
    <main style={{ maxWidth: 900 }}>
      <ControlPanel crumbs={[{ label: t("Payroll"), href: "/payroll" }, { label: t("Pay runs") }]} actions={canAdd && <Link className="btn" href="/payroll/runs/new">{t("New pay run")}</Link>} />
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Month")}</th><th>{t("Number")}</th><th className="num">{t("Payslips")}</th><th className="num">{t("Gross")}</th><th className="num">{t("Net pay")}</th><th>{t("Status")}</th></tr></thead>
        <tbody>
          {runs.map((r) => (
            <tr key={r.id}><td><Link href={`/payroll/runs/${r.id}`}>{r.month.slice(0, 7)}</Link></td><td>{r.number ?? ""}</td><td className="num">{r.slips}</td><td className="num">{r.gross}</td><td className="num">{r.net}</td>
              <td><span className={`badge ${r.status === "paid" ? "ok" : r.status === "confirmed" ? "warn" : ""}`}>{r.status === "paid" ? t("Paid") : r.status === "confirmed" ? t("Confirmed") : t("Draft")}</span></td></tr>
          ))}
          {runs.length === 0 && <tr><td colSpan={6} className="muted">{t("No pay runs yet.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}

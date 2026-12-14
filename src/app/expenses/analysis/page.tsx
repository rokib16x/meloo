import Link from "next/link";
import { expenseAnalysis, type AnalysisBy, type AnalysisRow } from "@modules/expenses/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";

export const dynamic = "force-dynamic";
const BY: AnalysisBy[] = ["category", "employee", "department", "month", "payer"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Expenses analysis: amounts by kind, person, department, month or payer, split by step. Refused claims are left out. */
export default async function ExpensesAnalysis({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const by = BY.includes(sp.by as AnalysisBy) ? (sp.by as AnalysisBy) : "category";
  const from = sp.from && DATE.test(sp.from) ? sp.from : undefined;
  const to = sp.to && DATE.test(sp.to) ? sp.to : undefined;
  const { rows, total } = await orNotFound(expenseAnalysis(s, by, { from, to }));
  const LABEL: Record<AnalysisBy, string> = { category: t("Category"), employee: t("Employee"), department: t("Department"), month: t("Expense month"), payer: t("Paid by") };
  const name = (r: AnalysisRow) => (by === "payer" ? (r.label === "company" ? t("Company") : t("Employee")) : r.label || t("No department"));
  const max = Math.max(...rows.map((r) => Number(r.total)), 0);
  const href = (b: AnalysisBy) => `/expenses/analysis?${new URLSearchParams({ by: b, ...(from ? { from } : {}), ...(to ? { to } : {}) })}`;
  const cells = (r: AnalysisRow) => <><td className="num">{r.count}</td><td className="num">{r.to_submit}</td><td className="num">{r.waiting}</td><td className="num">{r.approved}</td><td className="num">{r.paid}</td><td className="num"><strong>{r.total}</strong></td></>;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Expenses"), href: "/expenses" }, { label: t("Expenses analysis") }]} />
      <div className="toolbar an-bar">
        <div className="seg" role="tablist" aria-label={t("Group by")}>
          {BY.map((b) => <Link key={b} role="tab" aria-selected={b === by} className={b === by ? "on" : undefined} href={href(b)}>{LABEL[b]}</Link>)}
        </div>
        <form className="inline-row" method="get">
          <input type="hidden" name="by" value={by} />
          <label className="inline">{t("From")}<input type="date" name="from" defaultValue={from} /></label>
          <label className="inline">{t("To")}<input type="date" name="to" defaultValue={to} /></label>
          <button className="btn ghost" type="submit">{t("Apply")}</button>
        </form>
      </div>
      {rows.length === 0 ? (
        <div className="empty-teach"><h3>{t("No expenses in this period")}</h3><p className="muted">{t("Claims show here once people make them. Refused claims are left out.")}</p></div>
      ) : (
        <div className="scroll"><table className="data">
          <thead><tr><th>{LABEL[by]}</th><th className="an-bar-col" aria-hidden /><th className="num">{t("Claims")}</th><th className="num">{t("To submit")}</th><th className="num">{t("Waiting approval")}</th><th className="num">{t("Waiting reimbursement")}</th><th className="num">{t("Paid")}</th><th className="num">{t("Total")}</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <td>{name(r)}</td>
                <td className="an-bar-col"><span className="an-meter" style={{ width: `${max ? (Number(r.total) / max) * 100 : 0}%` }} /></td>
                {cells(r)}
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td><strong>{t("Total")}</strong></td><td />{cells(total)}</tr></tfoot>
        </table></div>
      )}
    </main>
  );
}

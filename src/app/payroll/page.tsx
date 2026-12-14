import Link from "next/link";
import { listSlips, slipTotals, type SlipGroup, type SlipRow, type SlipStatus } from "@modules/payroll/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../ui/can";
import { ControlPanel } from "../ui/kit/control-panel";
import { parseSearch, termValues, type SearchSpec } from "../ui/kit/search";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES: SlipStatus[] = ["draft", "confirmed", "paid"];

/** Payslips: everyone's for payroll officers, your own confirmed ones for everyone else. Smart search, grouping and the totals of what is shown. */
export default async function PayslipsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const label: Record<SlipStatus, string> = { draft: t("Draft"), confirmed: t("Confirmed"), paid: t("Paid") };
  const spec: SearchSpec = {
    filters: STATUSES.map((k) => ({ key: k, label: label[k], group: "status" })),
    fields: [{ key: "employee", label: t("Employee") }, { key: "department", label: t("Department") }, { key: "month", label: t("Month") }],
    groupBy: [{ key: "month", label: t("Month") }, { key: "employee", label: t("Employee") }, { key: "department", label: t("Department") }, { key: "status", label: t("Status") }],
    views: ["list"],
  };
  const state = parseSearch(spec, raw);
  const employeeId = typeof raw.employee === "string" && UUID.test(raw.employee) ? raw.employee : undefined;
  const filter = {
    employeeId, statuses: STATUSES.filter((k) => state.filters.includes(k)),
    employees: termValues(state, "employee"), departments: termValues(state, "department"), months: termValues(state, "month"),
  };
  const by = state.groupBy as SlipGroup | undefined;
  const [slips, totals, groupTotals] = await orNotFound(Promise.all([listSlips(s, filter), slipTotals(s, filter), by ? slipTotals(s, filter, by) : Promise.resolve([])]));
  const total = totals[0] ?? { gross: "0.00", deductions: "0.00", net: "0.00" };
  // The group key matches slipTotals' key, so each group header shows the database's sums.
  const keyOf = (x: SlipRow): string | null => (by === "month" ? x.month.slice(0, 7) : by === "employee" ? x.employee_name : by === "department" ? x.department_name : by === "status" ? x.status : null);
  const groups = by ? [...new Set(slips.map(keyOf))].map((k) => ({ key: k, rows: slips.filter((x) => keyOf(x) === k), sums: groupTotals.find((g) => g.key === k) })) : [{ key: null, rows: slips, sums: undefined }];
  const groupName = (k: string | null) => (k === null ? t("No department") : by === "status" ? label[k as SlipStatus] : k);
  const badge = (x: SlipRow) => <span className={`badge ${x.status === "paid" ? "ok" : x.status === "confirmed" ? "info" : ""}`}>{label[x.status]}</span>;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Payslips"), href: employeeId ? "/payroll" : undefined }, ...(employeeId && slips[0] ? [{ label: slips[0].employee_name }] : [])]}
        search={{ base: "/payroll", spec, state, placeholder: t("Search payslips") }} />
      {slips.length === 0 ? (
        <div className="empty-teach">
          <h3>{t("No payslips match")}</h3>
          <p className="muted">{t("Payslips come from a pay run: start one for a month and everyone with a contract gets a payslip.")}</p>
          <Link className="btn" href="/payroll/runs/new">{t("New pay run")}</Link>
        </div>
      ) : (
        <div className="scroll"><table className="data">
          <thead><tr><th>{t("Employee")}</th><th>{t("Month")}</th><th>{t("Pay run")}</th><th>{t("Department")}</th><th className="num">{t("Worked days")}</th><th className="num">{t("Gross")}</th><th className="num">{t("Deductions")}</th><th className="num">{t("Net pay")}</th><th>{t("Status")}</th></tr></thead>
          <tbody>
            {groups.flatMap((g) => [
              ...(by ? [<tr className="ghead" key={`g-${g.key}`}><td colSpan={5}>{groupName(g.key)} ({g.rows.length})</td><td className="num">{g.sums?.gross}</td><td className="num">{g.sums?.deductions}</td><td className="num">{g.sums?.net}</td><td /></tr>] : []),
              ...g.rows.map((x) => (
                <tr key={x.id}>
                  <td><Link href={`/payroll/slips/${x.id}`}>{x.employee_name}</Link></td><td>{x.month.slice(0, 7)}</td>
                  <td><Link className="muted" href={`/payroll/runs/${x.run_id}`}>{x.number ?? t("Draft")}</Link></td><td>{x.department_name ?? ""}</td>
                  <td className="num">{Number(x.paid_days)}</td><td className="num">{x.gross}</td><td className="num">{x.deductions}</td><td className="num"><b>{x.net}</b></td><td>{badge(x)}</td>
                </tr>
              )),
            ])}
          </tbody>
          <tfoot><tr><th colSpan={5}>{t("Total")}</th><td className="num">{total.gross}</td><td className="num">{total.deductions}</td><td className="num"><b>{total.net}</b></td><td /></tr></tfoot>
        </table></div>
      )}
    </main>
  );
}

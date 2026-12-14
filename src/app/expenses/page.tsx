import Link from "next/link";
import { listCategories, listExpenses, myExpenseTotals, type ExpenseRow } from "@modules/expenses/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { ControlPanel } from "../ui/kit/control-panel";
import { AllCheck, RowCheck, Selectable } from "../ui/kit/list-selection";
import { filterValues, parseSearch, termValues, type SearchSpec } from "../ui/kit/search";
import { approveExpenseBulk, payExpenseBulk, submitExpenseBulk } from "./actions";

export const dynamic = "force-dynamic";
const PAGE = 40;
type State = ExpenseRow["state"];

/** My expenses, and the claims to process: the amounts at each step on top, smart search, grouping and actions on ticked rows. */
export default async function ExpensesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const [cats, canDecide, canPay, totals] = await orNotFound(Promise.all([
    listCategories(s, true), userCan(s, "expenses.expense", "approve"), userCan(s, "expenses.expense", "pay"), myExpenseTotals(s),
  ]));
  const STATE: Record<State, string> = { draft: t("To submit"), submitted: t("Waiting approval"), approved: t("Waiting reimbursement"), paid: t("Paid"), refused: t("Refused") };
  const TONE: Record<State, string> = { draft: "info", submitted: "warn", approved: "ok", paid: "ok", refused: "bad" };
  const PAYER = { employee: t("Employee"), company: t("Company") };
  const spec: SearchSpec = {
    filters: [
      { key: "mine", label: t("My expenses"), group: "who" }, { key: "team", label: t("My team"), group: "who" },
      ...(canDecide ? [{ key: "decide", label: t("Waiting for my decision"), group: "who" }] : []),
      { key: "open", label: t("Action required"), group: "open" },
      { key: "payer:company", label: t("Paid by the company"), group: "payer" }, { key: "payer:employee", label: t("Paid by the employee"), group: "payer" },
      ...(Object.keys(STATE) as State[]).map((k) => ({ key: `state:${k}`, label: STATE[k], group: "state" })),
      ...cats.map((c) => ({ key: `cat:${c.id}`, label: c.name, group: "cat" })),
    ],
    fields: [{ key: "description", label: t("Expense") }, { key: "employee", label: t("Employee") }, { key: "department", label: t("Department") }, { key: "category", label: t("Category") }],
    groupBy: [{ key: "employee", label: t("Employee") }, { key: "category", label: t("Category") }, { key: "state", label: t("Status") }, { key: "payer", label: t("Paid by") }, { key: "month", label: t("Expense month") }, { key: "department", label: t("Department") }],
    views: ["list"],
    defaults: ["mine", "open"],
  };
  const state = parseSearch(spec, raw);
  const has = (k: string) => state.filters.includes(k);
  const grouped = !!state.groupBy;
  const payers = filterValues(state, "payer");
  const list = await orNotFound(listExpenses(s, {
    q: state.q, mine: has("mine"), team: has("team"), toDecide: has("decide"), open: has("open"),
    payer: payers.length === 1 ? (payers[0] as ExpenseRow["payer"]) : undefined,
    states: filterValues(state, "state") as State[], categoryIds: filterValues(state, "cat"),
    descriptions: termValues(state, "description"), employees: termValues(state, "employee"), departments: termValues(state, "department"), categories: termValues(state, "category"),
    page: grouped ? 1 : state.page, pageSize: grouped ? 200 : PAGE,
  }));
  const groupOf = (x: ExpenseRow) => ({ employee: x.employee_name, category: x.category_name, state: STATE[x.state], payer: PAYER[x.payer], month: x.expense_date.slice(0, 7), department: x.department_name ?? t("No department") } as Record<string, string>)[state.groupBy ?? ""] ?? "";
  const groups = grouped ? [...new Set(list.rows.map(groupOf))].sort().map((g) => ({ name: g, rows: list.rows.filter((x) => groupOf(x) === g) })) : [{ name: "", rows: list.rows }];
  const base = "/expenses";
  const step = (label: string, amount: string, f: string) => (
    <Link className="exp-step" href={`/expenses?f=${f}`}><strong className="num">{amount}</strong><span>{label}</span></Link>
  );
  const actions = [
    { label: t("Send for approval"), run: submitExpenseBulk },
    ...(canDecide ? [{ label: t("Approve"), run: approveExpenseBulk }] : []),
    ...(canPay ? [{ label: t("Pay back"), run: payExpenseBulk }] : []),
  ];
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Expenses") }]} actions={<Link className="btn" href="/expenses/new">{t("New")}</Link>}
        search={{ base, spec, state, placeholder: t("Search expenses") }} pager={grouped ? undefined : { base, state, total: list.total, pageSize: PAGE }} />
      <nav className="exp-steps" aria-label={t("My expenses")}>
        {step(t("To submit"), totals.toSubmit, "mine,state:draft")}<i aria-hidden>›</i>
        {step(t("Waiting approval"), totals.waiting, "mine,state:submitted")}<i aria-hidden>›</i>
        {step(t("Waiting reimbursement"), totals.toReimburse, "mine,state:approved")}
      </nav>
      {list.rows.length === 0 ? (
        <div className="empty-teach">
          <h3>{t("No expenses match this search.")}</h3>
          <p className="muted">{t("Make a claim for anything you paid for the company: say what it was, attach the receipt and send it. Your approver decides, then it is paid back.")}</p>
          <Link className="btn" href="/expenses/new">{t("New claim")}</Link>
        </div>
      ) : (
        <Selectable ids={list.rows.map((x) => x.id)} actions={actions}>
          <div className="scroll"><table className="data">
            <thead><tr><AllCheck /><th>{t("Employee")}</th><th>{t("Description")}</th><th>{t("Date")}</th><th>{t("Category")}</th><th>{t("Paid by")}</th><th className="num">{t("Total")}</th><th>{t("Status")}</th></tr></thead>
            <tbody>
              {groups.flatMap((g) => [
                ...(grouped ? [<tr className="ghead" key={`g-${g.name}`}><td colSpan={8}>{g.name} ({g.rows.length})</td></tr>] : []),
                ...g.rows.map((x) => (
                  <tr key={x.id} data-id={x.id}>
                    <RowCheck id={x.id} />
                    <td>{x.employee_name}</td>
                    <td><Link href={`/expenses/${x.id}`}>{x.description}</Link>{!x.has_receipt && x.state === "draft" && <span className="badge warn" style={{ marginLeft: 6 }}>{t("No receipt")}</span>}</td>
                    <td>{x.expense_date}</td>
                    <td>{x.category_name}{x.unit_price ? <span className="muted"> · {Number(x.quantity)} {x.unit_label ?? ""}</span> : null}</td>
                    <td>{PAYER[x.payer]}</td>
                    <td className="num">{x.amount}</td>
                    <td><span className={`badge ${TONE[x.state]}`}>{STATE[x.state]}</span></td>
                  </tr>
                )),
              ])}
            </tbody>
            <tfoot><tr><td colSpan={6} /><td className="num"><strong>{list.amount}</strong></td><td /></tr></tfoot>
          </table></div>
        </Selectable>
      )}
      {grouped && list.total > list.rows.length && <p className="muted">{t("Showing the first {n} of {total}. Narrow the search to see the rest.", { n: list.rows.length, total: list.total })}</p>}
    </main>
  );
}

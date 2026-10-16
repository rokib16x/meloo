import Link from "next/link";
import { listCategories, listExpenses, type ExpenseFilter, type ExpenseRow } from "@modules/expenses/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { Form } from "../ui/form";
import { ControlPanel } from "../ui/kit/control-panel";
import { ListBanner } from "../ui/kit/dashboard";
import { parseSearch, type SearchSpec } from "../ui/kit/search";
import { saveCategoryAction } from "./actions";

export const dynamic = "force-dynamic";
const PAGE = 25;

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const cats = await orNotFound(listCategories(s));
  const spec: SearchSpec = {
    filters: [
      { key: "mine", label: t("My claims"), group: "who" }, { key: "decide", label: t("To decide"), group: "who" }, { key: "pay", label: t("To pay back"), group: "who" },
      ...(["draft", "submitted", "approved", "refused", "paid"] as const).map((k) => ({ key: `state:${k}`, label: { draft: t("Draft"), submitted: t("Waiting"), approved: t("Approved"), refused: t("Refused"), paid: t("Paid back") }[k], group: "state" })),
      ...cats.map((c) => ({ key: `cat:${c.id}`, label: c.name, group: "cat" })),
    ],
    groupBy: [],
    views: ["list"],
  };
  const state = parseSearch(spec, raw);
  const has = (k: string) => state.filters.includes(k);
  const states = (["draft", "submitted", "approved", "refused", "paid"] as const).filter((k) => has(`state:${k}`));
  const cat = state.filters.find((f) => f.startsWith("cat:"))?.slice(4);
  const filter: ExpenseFilter = { q: state.q, mine: has("mine"), toDecide: has("decide"), toPay: has("pay"), states: states.length ? [...states] : undefined, categoryId: cat };
  const [list, decide, pay, canPay, canCats] = await Promise.all([
    orNotFound(listExpenses(s, { ...filter, page: state.page, pageSize: PAGE })),
    listExpenses(s, { toDecide: true, pageSize: 1 }).catch(() => ({ total: 0 })),
    listExpenses(s, { toPay: true, pageSize: 1 }).catch(() => ({ total: 0 })),
    userCan(s, "expenses.expense", "pay"), userCan(s, "expenses.category", "create"),
  ]);
  const base = "/expenses";
  const name = (x: ExpenseRow["state"]) => ({ draft: t("Draft"), submitted: t("Waiting"), approved: t("Approved"), refused: t("Refused"), paid: t("Paid back") })[x];
  const tone = (x: ExpenseRow["state"]) => (x === "paid" || x === "approved" ? "ok" : x === "submitted" ? "warn" : x === "refused" ? "bad" : "info");
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Expenses") }]} actions={<Link className="btn" href="/expenses/new">{t("New claim")}</Link>}
        search={{ base, spec, state, placeholder: t("Search claims") }} pager={{ base, state, total: list.total, pageSize: PAGE }} />
      <ListBanner tiles={[
        { label: t("To decide"), count: decide.total, href: "/expenses?f=decide", tone: "warn" },
        ...(canPay ? [{ label: t("To pay back"), count: pay.total, href: "/expenses?f=pay", tone: "info" as const }] : []),
      ]} kpis={[{ label: t("Total shown"), value: list.amount }]} />
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Claim")}</th><th>{t("Who")}</th><th>{t("Date")}</th><th>{t("Category")}</th><th>{t("Description")}</th><th style={{ textAlign: "right" }}>{t("Amount")}</th><th>{t("Status")}</th></tr></thead>
        <tbody>
          {list.rows.map((x) => <tr key={x.id}><td><Link href={`/expenses/${x.id}`}>{x.number}</Link></td><td>{x.employee_name}</td><td>{x.expense_date}</td><td>{x.category_name}</td><td>{x.description}</td><td className="num" style={{ textAlign: "right" }}>{x.amount}</td><td><span className={`badge ${tone(x.state)}`}>{name(x.state)}</span></td></tr>)}
          {list.rows.length === 0 && <tr><td colSpan={7} className="muted">{t("No claims match.")}</td></tr>}
        </tbody>
      </table></div>
      {canCats && <div className="card" style={{ maxWidth: 420, marginTop: 16 }}><Form action={saveCategoryAction} submit={t("Add a kind of expense")}><label>{t("Name")}<input name="name" required /></label></Form></div>}
    </main>
  );
}

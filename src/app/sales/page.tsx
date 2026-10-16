import Link from "next/link";
import { listSalesOrders, salesPivot, salesStats, salesSummary, type SalesGroup, type SalesListRow, type SalesStatus } from "@modules/sales/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { Pivot } from "../ui/kit/pivot";
import { ControlPanel } from "../ui/kit/control-panel";
import { ListBanner } from "../ui/kit/dashboard";
import { filterValues, parseSearch, searchHref, type SearchSpec } from "../ui/kit/search";

export const dynamic = "force-dynamic";

const STATUSES: SalesStatus[] = ["draft", "confirmed", "delivered", "done", "cancelled"];
const TONE: Record<SalesStatus, string> = { draft: "info", confirmed: "warn", delivered: "ok", done: "ok", cancelled: "bad" };
const PAGE = 25;

export default async function SalesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const s = await requireSession();
  const t = await getT();
  const LABEL: Record<SalesStatus, string> = { draft: t("Quote"), confirmed: t("Order"), delivered: t("Delivered"), done: t("Done"), cancelled: t("Cancelled") };
  const spec: SearchSpec = {
    filters: STATUSES.map((x) => ({ key: `status:${x}`, label: LABEL[x], group: "status" })),
    groupBy: [{ key: "status", label: t("Status") }, { key: "customer", label: t("Customer") }, { key: "month", label: t("Month") }],
    views: ["list", "kanban", "graph", "pivot"],
  };
  const state = parseSearch(spec, await searchParams);
  const statuses = filterValues(state, "status").filter((x): x is SalesStatus => (STATUSES as string[]).includes(x));
  const canAdd = await userCan(s, "sales.order", "create");
  const stats = await orNotFound(salesStats(s));
  const base = "/sales";

  // The list, the board and the graph read the same filtered orders; the board shows more per screen because it is not paged.
  const pageSize = state.view === "kanban" ? 200 : PAGE;
  const { rows, total } = await orNotFound(listSalesOrders(s, { q: state.q, statuses, page: state.view === "list" ? state.page : 1, pageSize }));
  const groupBy = state.view === "graph" && !state.groupBy ? "status" : state.groupBy;
  const pivotRows = (state.groupBy || "customer") as SalesGroup;
  const pivotCells = state.view === "pivot" ? await orNotFound(salesPivot(s, { rows: pivotRows, cols: pivotRows === "month" ? "status" : "month", statuses, q: state.q })) : [];
  const summary = groupBy ? await orNotFound(salesSummary(s, { groupBy: groupBy as SalesGroup, statuses, q: state.q })) : [];
  const nameOf = (g: string, key: string) => (g === "status" ? LABEL[key as SalesStatus] ?? key : key);
  const statusHref = (st: SalesStatus) => searchHref(base, state, { filters: [`status:${st}`], view: "list" });

  const row = (o: SalesListRow) => (
    <tr key={o.id}>
      <td><Link href={`/sales/${o.id}`}>{o.number}</Link></td>
      <td>{o.customer_name}</td>
      <td>{o.order_date}</td>
      <td><span className={`badge ${TONE[o.status]}`}>{LABEL[o.status]}</span></td>
      <td className="num" style={{ textAlign: "right" }}>{o.total}</td>
    </tr>
  );
  const keyOf = (o: SalesListRow) => (groupBy === "status" ? o.status : groupBy === "customer" ? o.customer_name : o.order_date.slice(0, 7));

  return (
    <main>
      <ControlPanel
        crumbs={[{ label: t("Quotes and orders") }]}
        actions={canAdd && <><Link className="btn" href="/sales/new">{t("New quote")}</Link><Link href="/sales/templates">{t("From a template")}</Link></>}
        search={{ base, spec, state, placeholder: t("Search number or customer") }}
        pager={state.view === "list" ? { base, state, total, pageSize: PAGE } : undefined}
        views={{ base, spec, state }}
      />
      <ListBanner
        tiles={[
          { label: t("To confirm"), count: stats.toConfirm, href: statusHref("draft"), tone: "warn" },
          { label: t("To deliver"), count: stats.toDeliver, href: statusHref("confirmed"), tone: "info" },
          { label: t("To invoice"), count: stats.toInvoice, href: statusHref("delivered"), tone: "ok" },
        ]}
        kpis={[
          { label: t("Orders, last 30 days"), value: String(stats.orders), change: stats.ordersBefore > 0 ? String(Math.round(((stats.orders - stats.ordersBefore) * 1000) / stats.ordersBefore) / 10) : null },
          { label: t("Sales, last 30 days"), value: stats.revenue, change: stats.revenueChange },
        ]}
      />

      {state.view === "kanban" && (
        <div className="kanban">
          {STATUSES.filter((st) => statuses.length === 0 || statuses.includes(st)).map((st) => {
            const col = rows.filter((o) => o.status === st);
            const sum = summary.find((x) => x.key === st);
            return (
              <section className="kcol" key={st} aria-label={LABEL[st]}>
                <header><b>{LABEL[st]}</b><span>{col.length}</span></header>
                {col.map((o) => (
                  <Link key={o.id} href={`/sales/${o.id}`} className="kcard">
                    <b>{o.number}</b><span>{o.customer_name}</span><span className="muted">{o.order_date}</span><span className="amt">{o.total}</span>
                  </Link>
                ))}
                {col.length === 0 && <p className="muted">{t("Nothing here.")}</p>}
                {sum && <span className="muted">{t("Total")}: {sum.total}</span>}
              </section>
            );
          })}
        </div>
      )}

      {state.view === "graph" && (
        <div className="card">
          <h3>{t("Sales by {group}", { group: spec.groupBy.find((g) => g.key === groupBy)?.label.toLowerCase() ?? "" })}</h3>
          <div className="bars">
            {summary.map((x) => {
              const max = Math.max(...summary.map((y) => Number(y.total)), 1);
              return (
                <div className="brow" key={x.key}>
                  <span>{nameOf(groupBy, x.key)}</span>
                  <span className="bar" style={{ width: `${(Number(x.total) / max) * 100}%` }} />
                  <span className="num" style={{ textAlign: "right" }}>{x.total} · {x.count}</span>
                </div>
              );
            })}
            {summary.length === 0 && <p className="muted">{t("Nothing matches.")}</p>}
          </div>
        </div>
      )}

      {state.view === "pivot" && (
        <div className="card">
          <Pivot cells={pivotCells} rowLabel={spec.groupBy.find((g) => g.key === pivotRows)?.label ?? ""} colLabel={pivotRows === "month" ? t("Status") : t("Month")} nameOf={(axis, k) => ((axis === "row" ? pivotRows : pivotRows === "month" ? "status" : "month") === "status" ? LABEL[k as SalesStatus] ?? k : k)} />
        </div>
      )}

      {state.view === "list" && (
        <div className="scroll">
          <table className="data">
            <thead><tr><th>{t("Number")}</th><th>{t("Customer")}</th><th>{t("Date")}</th><th>{t("Status")}</th><th style={{ textAlign: "right" }}>{t("Total")}</th></tr></thead>
            <tbody>
              {groupBy
                ? [...new Set(rows.map(keyOf))].flatMap((k) => {
                    const sum = summary.find((x) => x.key === k);
                    return [
                      <tr className="ghead" key={`h-${k}`}><td colSpan={4}>{nameOf(groupBy, k)} ({sum?.count ?? rows.filter((o) => keyOf(o) === k).length})</td><td className="num" style={{ textAlign: "right" }}>{sum?.total ?? ""}</td></tr>,
                      ...rows.filter((o) => keyOf(o) === k).map(row),
                    ];
                  })
                : rows.map(row)}
              {rows.length === 0 && <tr><td colSpan={5} className="muted">{t("Nothing matches.")}</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}

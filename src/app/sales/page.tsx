import Link from "next/link";
import { listSalesOrders, type SalesStatus } from "@modules/sales/service";
import { requireSession } from "@/platform/auth/next";
import { orNotFound, userCan } from "../ui/can";

export const dynamic = "force-dynamic";

const STATUSES: SalesStatus[] = ["draft", "confirmed", "delivered", "done", "cancelled"];
const LABEL: Record<SalesStatus, string> = { draft: "Quote", confirmed: "Order", delivered: "Delivered", done: "Done", cancelled: "Cancelled" };
const TONE: Record<SalesStatus, string> = { draft: "info", confirmed: "warn", delivered: "ok", done: "ok", cancelled: "bad" };

export default async function SalesPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const status = STATUSES.find((x) => x === sp.status);
  const page = Math.max(Number(sp.page) || 1, 1);
  const { rows, total } = await orNotFound(listSalesOrders(s, { q: sp.q, status, page }));
  const canAdd = await userCan(s, "sales.order", "create");
  const pages = Math.max(Math.ceil(total / 25), 1);
  const link = (p: number) => `/sales?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(status ? { status } : {}), page: String(p) })}`;
  return (
    <main>
      <h1>Quotes and orders</h1>
      <form className="toolbar" action="/sales">
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Search number or customer" aria-label="Search" style={{ minWidth: 240 }} />
        <select name="status" defaultValue={status ?? ""} aria-label="Status">
          <option value="">All</option>
          {STATUSES.map((x) => (
            <option key={x} value={x}>{LABEL[x]}</option>
          ))}
        </select>
        <button className="btn ghost" type="submit">Search</button>
        {canAdd && <Link className="btn" href="/sales/new">New quote</Link>}
        {canAdd && <Link href="/sales/templates">From a template</Link>}
      </form>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>Number</th><th>Customer</th><th>Date</th><th>Status</th><th style={{ textAlign: "right" }}>Total</th></tr></thead>
          <tbody>
            {rows.map((o) => (
              <tr key={o.id}>
                <td><Link href={`/sales/${o.id}`}>{o.number}</Link></td>
                <td>{o.customer_name}</td>
                <td>{o.order_date}</td>
                <td><span className={`badge ${TONE[o.status]}`}>{LABEL[o.status]}</span></td>
                <td className="num" style={{ textAlign: "right" }}>{o.total}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={5} className="muted">Nothing matches.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="muted">
        {total} · page {page} of {pages} {page > 1 && <Link href={link(page - 1)}>← Previous</Link>} {page < pages && <Link href={link(page + 1)}>Next →</Link>}
      </p>
    </main>
  );
}

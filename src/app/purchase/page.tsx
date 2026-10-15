import Link from "next/link";
import { listPurchaseOrders, type PurchaseStatus } from "@modules/purchase/service";
import { requireSession } from "@/platform/auth/next";
import { orNotFound, userCan } from "../ui/can";

export const dynamic = "force-dynamic";

const STATUSES: PurchaseStatus[] = ["draft", "confirmed", "received", "done", "cancelled"];
const TONE: Record<PurchaseStatus, string> = { draft: "info", confirmed: "warn", received: "ok", done: "ok", cancelled: "bad" };

export default async function PurchasePage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const status = STATUSES.find((x) => x === sp.status);
  const page = Math.max(Number(sp.page) || 1, 1);
  const { rows, total } = await orNotFound(listPurchaseOrders(s, { q: sp.q, status, page }));
  const canAdd = await userCan(s, "purchase.order", "create");
  const pages = Math.max(Math.ceil(total / 25), 1);
  const link = (p: number) => `/purchase?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(status ? { status } : {}), page: String(p) })}`;
  return (
    <main>
      <h1>Purchase orders</h1>
      <form className="toolbar" action="/purchase">
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Search number or supplier" aria-label="Search" style={{ minWidth: 240 }} />
        <select name="status" defaultValue={status ?? ""} aria-label="Status">
          <option value="">All statuses</option>
          {STATUSES.map((x) => (
            <option key={x} value={x}>{x[0]!.toUpperCase() + x.slice(1)}</option>
          ))}
        </select>
        <button className="btn ghost" type="submit">Search</button>
        {canAdd && <Link className="btn" href="/purchase/new">New order</Link>}
      </form>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>Number</th><th>Supplier</th><th>Date</th><th>Status</th><th style={{ textAlign: "right" }}>Total</th></tr></thead>
          <tbody>
            {rows.map((o) => (
              <tr key={o.id}>
                <td><Link href={`/purchase/${o.id}`}>{o.number}</Link></td>
                <td>{o.supplier_name}</td>
                <td>{o.order_date}</td>
                <td><span className={`badge ${TONE[o.status]}`}>{o.status}</span></td>
                <td className="num" style={{ textAlign: "right" }}>{o.total}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={5} className="muted">No orders match.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="muted">
        {total} order{total === 1 ? "" : "s"} · page {page} of {pages} {page > 1 && <Link href={link(page - 1)}>← Previous</Link>} {page < pages && <Link href={link(page + 1)}>Next →</Link>}
      </p>
    </main>
  );
}

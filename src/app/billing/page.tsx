import Link from "next/link";
import { listInvoices, type InvoiceKind } from "@modules/billing/service";
import { requireSession } from "@/platform/auth/next";
import { orNotFound, userCan } from "../ui/can";

export const dynamic = "force-dynamic";

const KIND: Record<InvoiceKind, string> = { out_invoice: "Invoice", out_refund: "Credit note", in_bill: "Bill", in_refund: "Debit note" };

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ type?: string; q?: string; unpaid?: string; page?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const supplier = sp.type === "supplier";
  const kinds: InvoiceKind[] = supplier ? ["in_bill", "in_refund"] : ["out_invoice", "out_refund"];
  const page = Math.max(Number(sp.page) || 1, 1);
  const { rows, total } = await orNotFound(listInvoices(s, { kinds, q: sp.q, unpaidOnly: sp.unpaid === "1", page }));
  const canAdd = await userCan(s, "billing.invoice", "create");
  const pages = Math.max(Math.ceil(total / 25), 1);
  const today = new Date().toISOString().slice(0, 10);
  const link = (p: number) => `/billing?${new URLSearchParams({ type: supplier ? "supplier" : "customer", ...(sp.q ? { q: sp.q } : {}), ...(sp.unpaid ? { unpaid: "1" } : {}), page: String(p) })}`;
  return (
    <main>
      <h1>{supplier ? "Supplier bills" : "Customer invoices"}</h1>
      <form className="toolbar" action="/billing">
        <input type="hidden" name="type" value={supplier ? "supplier" : "customer"} />
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Search number, reference or name" aria-label="Search" style={{ minWidth: 260 }} />
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" name="unpaid" value="1" defaultChecked={sp.unpaid === "1"} /> Unpaid only</label>
        <button className="btn ghost" type="submit">Search</button>
        {canAdd && <Link className="btn" href={`/billing/new?kind=${supplier ? "in_bill" : "out_invoice"}`}>{supplier ? "New bill" : "New invoice"}</Link>}
      </form>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>Number</th><th>{supplier ? "Supplier" : "Customer"}</th><th>Date</th><th>Due</th><th>Status</th><th style={{ textAlign: "right" }}>Total</th><th style={{ textAlign: "right" }}>Owed</th></tr></thead>
          <tbody>
            {rows.map((i) => (
              <tr key={i.id}>
                <td><Link href={`/billing/${i.id}`}>{i.number ?? "Draft"}</Link> <span className="muted">{KIND[i.kind]}</span></td>
                <td>{i.party_name}</td><td>{i.invoice_date}</td>
                <td>{i.status === "posted" && Number(i.residual) > 0 && i.due_date < today ? <span className="badge bad">{i.due_date}</span> : i.due_date}</td>
                <td><span className={`badge ${i.status === "posted" ? (Number(i.residual) === 0 ? "ok" : "warn") : i.status === "draft" ? "info" : "bad"}`}>{i.status === "posted" && Number(i.residual) === 0 ? "paid" : i.status}</span></td>
                <td className="num" style={{ textAlign: "right" }}>{i.total}</td>
                <td className="num" style={{ textAlign: "right" }}>{i.status === "posted" ? i.residual : ""}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={7} className="muted">Nothing here yet.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="muted">{total} · page {page} of {pages} {page > 1 && <Link href={link(page - 1)}>← Previous</Link>} {page < pages && <Link href={link(page + 1)}>Next →</Link>}</p>
    </main>
  );
}

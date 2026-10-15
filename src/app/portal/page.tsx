import Link from "next/link";
import { portalAccount } from "@modules/billing/portal";
import { requireSession } from "@/platform/auth/next";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Portal() {
  const s = await requireSession();
  const a = await portalAccount(s);
  return (
    <main>
      <h1>{a.party.name}</h1>
      <p className="lead">{a.owed.length ? `You owe ${a.owed.map((o) => `${o.currency ?? ""} ${o.amount}`.trim()).join(" and ")}.` : "You owe nothing. Thank you."}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>Invoice</th><th>Date</th><th>Due</th><th style={right}>Total</th><th style={right}>Still owed</th><th /></tr></thead>
        <tbody>
          {a.invoices.map((i) => (
            <tr key={i.id}>
              <td><Link href={`/portal/invoices/${i.id}`}>{i.number}</Link> {i.kind === "out_refund" && <span className="chip">credit note</span>}</td>
              <td>{i.invoice_date}</td><td>{i.kind === "out_invoice" ? i.due_date : ""}</td>
              <td className="num" style={right}>{i.currency ?? ""} {i.total}</td>
              <td className="num" style={right}>{i.kind === "out_invoice" ? `${i.currency ?? ""} ${i.residual}` : ""}</td>
              <td>{i.overdue ? <span className="badge bad">Overdue</span> : Number(i.residual) <= 0 ? <span className="badge ok">Paid</span> : null}</td>
            </tr>
          ))}
          {a.invoices.length === 0 && <tr><td colSpan={6} className="muted">No invoices yet.</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}

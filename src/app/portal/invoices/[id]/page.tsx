import Link from "next/link";
import { notFound } from "next/navigation";
import { portalInvoice } from "@modules/billing/portal";
import { requireSession } from "@/platform/auth/next";
import { PageHeader } from "../../../ui/page-header";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function PortalInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const inv = await portalInvoice(s, id).catch(() => notFound());
  const cur = inv.currency ? `${inv.currency} ` : "";
  return (
    <main style={{ maxWidth: 760 }}>
      <PageHeader printable back={{ href: "/portal", label: "My account" }} title={`${inv.kind === "out_refund" ? "Credit note" : "Invoice"} ${inv.number}`} sub={<>{inv.company} · {inv.invoice_date}{inv.kind === "out_invoice" && <>, due {inv.due_date}</>}</>} />
      <div className="scroll"><table className="data">
        <thead><tr><th>Item</th><th style={right}>Qty</th><th style={right}>Price</th><th style={right}>Amount</th></tr></thead>
        <tbody>{inv.lines.map((l, i) => <tr key={i}><td>{l.description}</td><td className="num" style={right}>{Number(l.qty)}</td><td className="num" style={right}>{Number(l.unit_price)}</td><td className="num" style={right}>{l.line_subtotal}</td></tr>)}</tbody>
        <tfoot>
          <tr><td colSpan={3}>Subtotal</td><td className="num" style={right}>{cur}{inv.subtotal}</td></tr>
          <tr><td colSpan={3}>VAT</td><td className="num" style={right}>{cur}{inv.tax_total}</td></tr>
          <tr><td colSpan={3}><strong>Total</strong></td><td className="num" style={right}><strong>{cur}{inv.total}</strong></td></tr>
          {inv.kind === "out_invoice" && <tr><td colSpan={3}>Still owed</td><td className="num" style={right}>{cur}{inv.residual}</td></tr>}
        </tfoot>
      </table></div>
      {inv.payments.length > 0 && (
        <>
          <h2>Payments</h2>
          <ul>{inv.payments.map((p, i) => <li key={i}>{p.on}: {cur}{p.amount}{p.from ? ` (${p.from})` : ""}</li>)}</ul>
        </>
      )}
      <p className="no-print"><Link href="/portal">← Back to my account</Link></p>
    </main>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { portalInvoice } from "@modules/billing/portal";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { PageHeader } from "../../../ui/page-header";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function PortalInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const inv = await portalInvoice(s, id).catch(() => notFound());
  const cur = inv.currency ? `${inv.currency} ` : "";
  return (
    <main>
      <PageHeader printable back={{ href: "/portal", label: t("My account") }} title={inv.kind === "out_refund" ? t("Credit note {number}", { number: inv.number }) : t("Invoice {number}", { number: inv.number })} sub={<>{inv.company} · {inv.invoice_date}{inv.kind === "out_invoice" && <>, {t("due {date}", { date: inv.due_date })}</>}</>} />
      {(inv.delivery_address || inv.incoterm) && (
        <p className="muted">
          {inv.delivery_address && t("Deliver to: {address}", { address: inv.delivery_address })}
          {inv.delivery_address && inv.incoterm && " · "}
          {inv.incoterm && t("Incoterm: {code} {place}", { code: inv.incoterm, place: inv.incoterm_place ?? "" }).trim()}
        </p>
      )}
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Item")}</th><th style={right}>{t("Qty")}</th><th style={right}>{t("Price")}</th><th style={right}>{t("Amount")}</th></tr></thead>
        <tbody>{inv.lines.map((l, i) => <tr key={i}><td>{l.description}</td><td className="num" style={right}>{Number(l.qty)}</td><td className="num" style={right}>{Number(l.unit_price)}</td><td className="num" style={right}>{l.line_subtotal}</td></tr>)}</tbody>
        <tfoot>
          <tr><td colSpan={3}>{t("Subtotal")}</td><td className="num" style={right}>{cur}{inv.subtotal}</td></tr>
          <tr><td colSpan={3}>{t("VAT")}</td><td className="num" style={right}>{cur}{inv.tax_total}</td></tr>
          {Number(inv.rounding) !== 0 && <tr><td colSpan={3}>{t("Cash rounding")}</td><td className="num" style={right}>{cur}{inv.rounding}</td></tr>}
          <tr><td colSpan={3}><strong>{t("Total")}</strong></td><td className="num" style={right}><strong>{cur}{inv.total}</strong></td></tr>
          {inv.kind === "out_invoice" && <tr><td colSpan={3}>{t("Still owed")}</td><td className="num" style={right}>{cur}{inv.residual}</td></tr>}
        </tfoot>
      </table></div>
      {inv.payments.length > 0 && (
        <>
          <h2>{t("Payments")}</h2>
          <ul>{inv.payments.map((p, i) => <li key={i}>{p.on}: {cur}{p.amount}{p.from ? ` (${p.from})` : ""}</li>)}</ul>
        </>
      )}
      <p className="no-print"><Link href="/portal">← {t("Back to my account")}</Link></p>
    </main>
  );
}

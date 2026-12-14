import Link from "next/link";
import { notFound } from "next/navigation";
import { mushak63 } from "@modules/billing/mushak";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { PrintButton } from "../../../ui/print-button";

export const dynamic = "force-dynamic";

/** The VAT challan as the tax authority's Mushak 6.3 form lays it out, ready to print or save as PDF. Headings are in Bangla and English. */
export default async function MushakPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const m = await mushak63(s, id).catch(() => notFound());
  const right = { textAlign: "right" } as const;
  return (
    <main className="mushak" style={{ maxWidth: 980 }}>
      <p className="no-print"><Link href={`/billing/${id}`}>← {m.number}</Link> <PrintButton /></p>
      {m.missing.length > 0 && <p className="badge warn msg no-print" role="status">{t("To print a complete challan, add {what} in Invoicing → Taxes and terms → Your company.", { what: m.missing.join(` ${t("and")} `) })}</p>}
      <header style={{ textAlign: "center", marginBottom: 12 }}>
        <div>গণপ্রজাতন্ত্রী বাংলাদেশ সরকার · জাতীয় রাজস্ব বোর্ড</div>
        <h1 style={{ margin: "4px 0" }}>কর চালানপত্র</h1>
        <div>[{t("Mushak")} - ৬.৩] · {t("VAT challan")}</div>
      </header>
      <div className="grid" style={{ marginBottom: 12 }}>
        <div className="card">
          <p><b>{t("Registered person (seller)")}</b></p>
          <p>{m.seller.legal_name ?? m.seller.trade_name}</p>
          <p>BIN: {m.seller.bin ?? "—"}</p>
          <p>{m.seller.address ?? "—"}</p>
        </div>
        <div className="card">
          <p><b>{t("Buyer")}</b></p>
          <p>{m.buyer.legal_name ?? m.buyer.name}</p>
          <p>BIN / NID: {m.buyer.bin ?? "—"}</p>
          <p>{m.buyer.address ?? "—"}</p>
        </div>
      </div>
      <p>{t("Challan number")}: <b>{m.number}</b> · {t("Issued")}: {m.issued_at.slice(0, 16).replace("T", " ")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("No.")}</th><th>{t("Description of goods or services")}</th><th style={right}>{t("Quantity")}</th><th style={right}>{t("Unit price")}</th><th style={right}>{t("Value without VAT")}</th><th style={right}>{t("VAT rate")}</th><th style={right}>{t("VAT")}</th><th style={right}>{t("Total with VAT")}</th></tr></thead>
        <tbody>
          {m.lines.map((l) => (
            <tr key={l.seq}><td>{l.seq}</td><td>{l.description}{Number(l.discount_pct) > 0 ? <span className="muted"> ({t("discount {pct}%", { pct: Number(l.discount_pct) })})</span> : null}</td>
              <td className="num" style={right}>{Number(l.qty)}{l.unit ? ` ${l.unit}` : ""}</td><td className="num" style={right}>{Number(l.unit_price).toFixed(2)}</td><td className="num" style={right}>{l.value}</td><td className="num" style={right}>{Number(l.vat_rate)}%</td><td className="num" style={right}>{l.vat}</td><td className="num" style={right}>{l.total}</td></tr>
          ))}
          <tr className="ghead"><td colSpan={4}>{t("Total")}</td><td className="num" style={right}>{m.totals.value}</td><td /><td className="num" style={right}>{m.totals.vat}</td><td className="num" style={right}>{m.totals.total}</td></tr>
          {Number(m.rounding) !== 0 && (
            <>
              <tr><td colSpan={7}>{t("Rounding")}</td><td className="num" style={right}>{m.rounding}</td></tr>
              <tr className="ghead"><td colSpan={7}>{t("Amount payable")}</td><td className="num" style={right}>{m.payable}</td></tr>
            </>
          )}
        </tbody>
      </table></div>
      <p className="muted">{t("Name and signature of the person in charge")}: ______________________</p>
    </main>
  );
}

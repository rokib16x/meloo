import { notFound } from "next/navigation";
import { receiptFromToken } from "@modules/pos/receipt-link";
import { getT } from "@/i18n/server";
import { clientAddress } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

/** A customer's own copy of a receipt, opened from the QR code on the customer screen. */
export default async function PublicReceipt({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await getT();
  const v = await rateLimit(rateKey("pos-receipt", await clientAddress()), { limit: 60, windowSec: 60 });
  if (!v.ok) notFound();
  const o = await receiptFromToken(token).catch(() => null);
  if (!o) notFound();
  return (
    <main style={{ maxWidth: 560 }}>
      <h1>{o.company}</h1>
      <p className="lead">{t("Receipt {number}", { number: o.number })} · {o.created_at.slice(0, 16).replace("T", " ")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Item")}</th><th style={right}>{t("Qty")}</th><th style={right}>{t("Amount")}</th></tr></thead>
        <tbody>{o.lines.map((l) => <tr key={l.id}><td>{l.product_name}</td><td className="num" style={right}>{l.qty}</td><td className="num" style={right}>{l.line_subtotal}</td></tr>)}</tbody>
        <tfoot>
          <tr><td colSpan={2}>{t("VAT")}</td><td className="num" style={right}>{o.tax_total}</td></tr>
          <tr><td colSpan={2}>{t("Total")}</td><td className="num" style={right}>{o.total}</td></tr>
          {Number(o.tip) > 0 && <tr><td colSpan={2}>{t("Tip")}</td><td className="num" style={right}>{o.tip}</td></tr>}
        </tfoot>
      </table></div>
      <p className="muted">{t("Thank you!")}</p>
    </main>
  );
}

import { notFound } from "next/navigation";
import { viewSharedQuote } from "@modules/sales/share";
import { getT } from "@/i18n/server";
import { clientAddress } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import { PrintButton } from "../../ui/print-button";
import { AcceptForm } from "./accept-form";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function SharedQuotePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await getT();
  // Guessing links gets nowhere: a few looks per minute per address.
  const v = await rateLimit(rateKey("quote-view", await clientAddress()), { limit: 60, windowSec: 60 });
  if (!v.ok) notFound();
  const q = await viewSharedQuote(token).catch(() => null);
  if (!q) notFound();
  const extras = q.lines.filter((l) => l.is_optional);
  return (
    <main style={{ maxWidth: 760 }}>
      <h1>{t("Quote {number}", { number: q.number })}</h1>
      <p className="lead">{t("{company} · for {customer}", { company: q.company, customer: q.customer })}{q.valid_until ? ` · ${t("valid until {date}", { date: q.valid_until })}` : ""}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Item")}</th><th style={right}>{t("Qty")}</th><th style={right}>{t("Price")}</th><th style={right}>{t("Amount")}</th></tr></thead>
        <tbody>
          {q.lines.map((l) => (
            <tr key={l.id}>
              <td>{l.description} {l.is_optional && <span className="chip">{t("optional")}</span>}</td>
              <td className="num" style={right}>{Number(l.qty)}</td><td className="num" style={right}>{Number(l.unit_price)}</td><td className="num" style={right}>{l.is_optional ? "" : l.line_subtotal}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr><td colSpan={3}>{t("Subtotal")}</td><td className="num" style={right}>{q.currency_total.subtotal}</td></tr>
          <tr><td colSpan={3}>{t("VAT")}</td><td className="num" style={right}>{q.currency_total.tax_total}</td></tr>
          <tr><td colSpan={3}><strong>{t("Total")}</strong></td><td className="num" style={right}><strong>{q.currency_total.total}</strong></td></tr>
        </tfoot>
      </table></div>
      {q.note && <p className="muted">{q.note}</p>}
      <p className="no-print"><PrintButton /></p>
      {q.state === "accepted" && <p role="status" className="badge ok msg">{t("Accepted by {name} on {date}.", { name: q.accepted_name ?? "", date: q.accepted_at?.slice(0, 10) ?? "" })}</p>}
      {q.state === "closed" && <p role="status" className="badge warn msg">{t("This quote is no longer open for acceptance. Please ask for a new one.")}</p>}
      {q.state === "open" && <AcceptForm token={token} extras={extras.map((l) => ({ id: l.id, label: t("{product} × {qty} at {price}", { product: l.description, qty: Number(l.qty), price: Number(l.unit_price) }) }))} />}
    </main>
  );
}

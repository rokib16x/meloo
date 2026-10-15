import { getOrder } from "@modules/pos/service";
import { requireSession } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { PrintButton } from "../../../../ui/print-button";
import { orNotFound } from "../../../../ui/can";

export const dynamic = "force-dynamic";

const METHOD: Record<string, string> = { cash: "Cash", card: "Card", mobile: "Mobile", other: "Other", gift_card: "Gift card", loyalty: "Points" };

/** The receipt for a roll printer: narrow, plain, monospace. Opens ready to print. */
export default async function ThermalReceipt({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const o = await orNotFound(getOrder(s, id));
  const info = await withTenant(s.tenantId, async (tx) => ({
    company: (await tx.query("SELECT name FROM tenant")).rows[0]?.name as string,
    outlet: (await tx.query("SELECT name FROM outlet WHERE id = $1", [o.outlet_id])).rows[0]?.name as string,
  }));
  return (
    <main className="roll">
      <p className="no-print"><PrintButton /></p>
      <h1>{info.company}</h1>
      <p className="center">{info.outlet}</p>
      <p className="center">{o.kind === "refund" ? "REFUND" : "RECEIPT"} {o.number}<br />{o.created_at.slice(0, 16).replace("T", " ")}</p>
      <hr />
      {o.lines.map((l) => (
        <div key={l.id} className="row"><span>{Number(l.qty)} × {l.product_name}</span><span>{l.line_subtotal}</span></div>
      ))}
      <hr />
      <div className="row"><span>Subtotal</span><span>{o.subtotal}</span></div>
      <div className="row"><span>VAT</span><span>{o.tax_total}</span></div>
      <div className="row total"><span>TOTAL</span><span>{o.total}</span></div>
      <hr />
      {o.payments.map((p) => <div key={p.id} className="row"><span>{METHOD[p.method] ?? p.method}</span><span>{p.amount}</span></div>)}
      {Number(o.change_given) > 0 && <div className="row"><span>Change</span><span>{o.change_given}</span></div>}
      <p className="center">Thank you!</p>
    </main>
  );
}

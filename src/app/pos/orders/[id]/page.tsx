import Link from "next/link";
import { getOrder, listSessions } from "@modules/pos/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../../ui/form";
import { PageHeader } from "../../../ui/page-header";
import { orNotFound, userCan } from "../../../ui/can";
import { when } from "../../../ui/time";
import { refundAction } from "../../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const o = await orNotFound(getOrder(s, id));
  const canRefund = o.kind === "sale" && (await userCan(s, "pos.order", "refund"));
  const sessions = canRefund ? (await listSessions(s, { limit: 50 })).filter((x) => x.status === "open" && x.outlet_id === o.outlet_id) : [];
  const refundable = o.lines.filter((l) => Number(l.qty) - Number(l.refunded_qty) > 0);
  return (
    <main style={{ maxWidth: 760 }}>
      <PageHeader printable back={{ href: `/pos/shifts/${o.session_id}`, label: "Shift" }} title={`${o.kind === "refund" ? "Refund" : "Receipt"} ${o.number}`} sub={<>{when(o.created_at)}{o.refund_of && <> · refund of <Link href={`/pos/orders/${o.refund_of}`}>the sale</Link></>}</>} />
      <div className="scroll"><table className="data">
        <thead><tr><th>Item</th><th style={right}>Qty</th><th style={right}>Price</th><th style={right}>Disc %</th><th style={right}>Amount</th></tr></thead>
        <tbody>{o.lines.map((l) => <tr key={l.id}><td>{l.product_name}{Number(l.refunded_qty) > 0 && <span className="badge warn" style={{ marginLeft: 8 }}>{Number(l.refunded_qty)} refunded</span>}</td><td className="num" style={right}>{Number(l.qty)}</td><td className="num" style={right}>{l.unit_price}</td><td className="num" style={right}>{Number(l.discount_pct)}</td><td className="num" style={right}>{l.line_subtotal}</td></tr>)}</tbody>
        <tfoot>
          <tr><td colSpan={4}>Subtotal</td><td className="num" style={right}>{o.subtotal}</td></tr>
          <tr><td colSpan={4}>VAT</td><td className="num" style={right}>{o.tax_total}</td></tr>
          <tr><td colSpan={4}>Total</td><td className="num" style={right}>{o.total}</td></tr>
        </tfoot>
      </table></div>
      <p className="no-print"><Link href={`/pos/orders/${o.id}/receipt`}>Print on a receipt printer (80 mm)</Link></p>
      <p className="muted">{o.payments.map((p) => `${p.method} ${p.amount}`).join(" · ")}{Number(o.change_given) > 0 && ` · change ${o.change_given}`}</p>

      {canRefund && refundable.length > 0 && (
        <>
          <h2>Refund</h2>
          {sessions.length === 0 ? <p className="note">Open a shift at this outlet to refund.</p> : (
            <div className="card">
              <Form action={refundAction} submit="Refund">
                <input type="hidden" name="orderId" value={o.id} />
                <label>Pay back from shift<select name="sessionId">{sessions.map((x) => <option key={x.id} value={x.id}>{x.number} · {x.register_name}</option>)}</select></label>
                <label>Paid back by<select name="method"><option value="cash">Cash</option><option value="card">Card</option><option value="mobile">Mobile</option></select></label>
                {refundable.map((l) => (
                  <div key={l.id} className="refund-row">
                    <span>{l.product_name} <span className="muted">(up to {Number(l.qty) - Number(l.refunded_qty)})</span></span>
                    <input name={`qty_${l.id}`} inputMode="decimal" placeholder="0" style={{ width: 90 }} />
                    <label className="checks"><span><input type="checkbox" name={`restock_${l.id}`} /> back in stock</span></label>
                  </div>
                ))}
              </Form>
            </div>
          )}
        </>
      )}
    </main>
  );
}

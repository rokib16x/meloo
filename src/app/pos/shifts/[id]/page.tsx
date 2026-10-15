import Link from "next/link";
import { listOrders, shiftSummary } from "@modules/pos/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../../ui/form";
import { PageHeader, StatusBar } from "../../../ui/page-header";
import { orNotFound } from "../../../ui/can";
import { hhmm, when } from "../../../ui/time";
import { closeShiftAction } from "../../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function ShiftPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const sum = await orNotFound(shiftSummary(s, id));
  const orders = await orNotFound(listOrders(s, { sessionId: id, limit: 200 }));
  const open = sum.session.status === "open";
  return (
    <main>
      <PageHeader back={{ href: "/pos", label: "Registers" }} title={`Shift ${sum.session.number}`}
        sub={<>Opened {when(sum.session.opened_at)} with {sum.session.opening_cash}{open && <> · <Link href={`/pos/register/${sum.session.register_id}`}>Back to the till</Link></>}</>}
        status={<StatusBar steps={[{ key: "open", label: "Open" }, { key: "closed", label: "Closed" }]} current={sum.session.status} />} />
      <div className="grid">
        <section className="card"><h3>Sales</h3><p className="num big-number">{sum.sales}</p><p className="muted">Refunds {sum.refunds} · VAT {sum.tax}</p></section>
        {sum.by_method.map((m) => <section className="card" key={m.method}><h3>{m.method[0]!.toUpperCase() + m.method.slice(1)}</h3><p className="num big-number">{m.net}</p></section>)}
        <section className="card"><h3>Cash expected</h3><p className="num big-number">{sum.expected_cash}</p>{!open && <p className="muted">Counted {sum.session.counted_cash}</p>}</section>
      </div>

      {open && (
        <>
          <h2>Close the shift</h2>
          <div className="card" style={{ maxWidth: 420 }}>
            <Form action={closeShiftAction} submit="Close shift">
              <input type="hidden" name="sessionId" value={id} />
              <label>Cash counted in the drawer<input name="countedCash" inputMode="decimal" required /></label>
              <label>Note<input name="note" /></label>
              <p className="muted">Expected {sum.expected_cash}. Any difference is booked as cash over or short.</p>
            </Form>
          </div>
        </>
      )}

      <h2>Receipts</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>Receipt</th><th>Time</th><th>Type</th><th style={right}>Total</th></tr></thead>
        <tbody>
          {orders.map((o) => <tr key={o.id}><td><Link href={`/pos/orders/${o.id}`}>{o.number}</Link></td><td>{hhmm(o.created_at)}</td><td>{o.kind === "refund" ? <span className="badge warn">refund</span> : "sale"}</td><td className="num" style={right}>{o.kind === "refund" ? "−" : ""}{o.total}</td></tr>)}
          {orders.length === 0 && <tr><td colSpan={4} className="muted">No sales yet.</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}

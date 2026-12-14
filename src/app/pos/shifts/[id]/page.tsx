import Link from "next/link";
import { listCashMoves, listOrders, shiftSummary } from "@modules/pos/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../../ui/form";
import { PageHeader, StatusBar } from "../../../ui/page-header";
import { orNotFound } from "../../../ui/can";
import { hhmm, when } from "../../../ui/time";
import { closeShiftAction } from "../../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;
const METHOD = (t: (s: string) => string, m: string) => (m === "cash" ? t("Cash") : m === "card" ? t("Card") : m === "mobile" ? t("Mobile") : m === "gift_card" ? t("Gift card") : m === "loyalty" ? t("Points") : m === "other" ? t("Other") : m[0]!.toUpperCase() + m.slice(1));

export default async function ShiftPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const sum = await orNotFound(shiftSummary(s, id));
  const orders = await orNotFound(listOrders(s, { sessionId: id, limit: 200 }));
  const moves = await orNotFound(listCashMoves(s, id));
  const open = sum.session.status === "open";
  return (
    <main>
      <PageHeader back={{ href: "/pos", label: t("Registers") }} title={t("Shift {number}", { number: sum.session.number })}
        sub={<>{t("Opened {when} with {amount}", { when: when(sum.session.opened_at), amount: sum.session.opening_cash })}{open && <> · <Link href={`/pos/register/${sum.session.register_id}`}>{t("Back to the till")}</Link></>}</>}
        status={<StatusBar steps={[{ key: "open", label: t("Open") }, { key: "closed", label: t("Closed") }]} current={sum.session.status} />} />
      <div className="grid">
        <section className="card"><h3>{t("Sales")}</h3><p className="num big-number">{sum.sales}</p><p className="muted">{t("Refunds {refunds} · VAT {tax}", { refunds: sum.refunds, tax: sum.tax })}</p></section>
        {sum.by_method.map((m) => <section className="card" key={m.method}><h3>{METHOD(t, m.method)}</h3><p className="num big-number">{m.net}</p></section>)}
        <section className="card"><h3>{t("Cash expected")}</h3><p className="num big-number">{sum.expected_cash}</p>{!open && <p className="muted">{t("Counted {amount}", { amount: sum.session.counted_cash ?? "" })}</p>}</section>
      </div>

      {open && (
        <>
          <h2>{t("Close the shift")}</h2>
          <div className="card" style={{ maxWidth: 420 }}>
            <Form action={closeShiftAction} submit={t("Close shift")}>
              <input type="hidden" name="sessionId" value={id} />
              <label>{t("Cash counted in the drawer")}<input name="countedCash" inputMode="decimal" required /></label>
              <label>{t("Note")}<input name="note" /></label>
              <p className="muted">{t("Expected {amount}. Any difference is booked as cash over or short.", { amount: sum.expected_cash })}</p>
            </Form>
          </div>
        </>
      )}

      {moves.length > 0 && (
        <>
          <h2>{t("Cash in / out")}</h2>
          <div className="scroll"><table className="data">
            <thead><tr><th>{t("Time")}</th><th>{t("Type")}</th><th>{t("Reason")}</th><th>{t("By")}</th><th style={right}>{t("Amount")}</th></tr></thead>
            <tbody>{moves.map((m) => <tr key={m.id}><td>{hhmm(m.created_at)}</td><td>{m.kind === "in" ? t("Cash in") : t("Cash out")}</td><td>{m.reason}</td><td>{m.by}</td><td className="num" style={right}>{m.kind === "in" ? "" : "−"}{m.amount}</td></tr>)}</tbody>
          </table></div>
        </>
      )}

      <h2>{t("Receipts")}</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Receipt")}</th><th>{t("Time")}</th><th>{t("Type")}</th><th style={right}>{t("Total")}</th></tr></thead>
        <tbody>
          {orders.map((o) => <tr key={o.id}><td><Link href={`/pos/orders/${o.id}`}>{o.number}</Link></td><td>{hhmm(o.created_at)}</td><td>{o.kind === "refund" ? <span className="badge warn">{t("refund")}</span> : t("sale")}</td><td className="num" style={right}>{o.kind === "refund" ? "−" : ""}{o.total}</td></tr>)}
          {orders.length === 0 && <tr><td colSpan={4} className="muted">{t("No sales yet.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}

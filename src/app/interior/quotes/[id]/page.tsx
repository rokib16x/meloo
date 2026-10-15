import Link from "next/link";
import { getProject, getQuote } from "@modules/interior/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../../ui/form";
import { PageHeader, StatusBar } from "../../../ui/page-header";
import { orNotFound, userCan } from "../../../ui/can";
import { acceptAction, quoteSaveAction, rejectAction, reviseAction, sendAction } from "../../actions";
import { QuoteEditor } from "../quote-editor";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function QuotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const q = await orNotFound(getQuote(s, id));
  const project = await getProject(s, q.project_id).catch(() => null);
  const draft = q.status === "draft";
  const canSend = await userCan(s, "interior.quote", "send");
  const canAccept = await userCan(s, "interior.quote", "accept");
  const canWrite = await userCan(s, "interior.quote", "write");
  const editorPhases = q.phases.map((f) => ({ name: f.name, days: f.days ? String(f.days) : "", lines: f.lines.map((l) => ({ description: l.description, unit: l.unit, qty: String(Number(l.qty)), unitPrice: String(Number(l.unit_price)), unitCost: String(Number(l.unit_cost)) })) }));
  const showCost = canWrite || canAccept;
  return (
    <main style={{ maxWidth: 980 }}>
      <PageHeader printable back={{ href: `/interior/projects/${q.project_id}`, label: q.project_name }} title={<>{q.number} <span className="muted">v{q.version} · {q.kind}</span></>} sub={<>{q.project_number} · {project?.client_name}{q.valid_until && ` · valid until ${q.valid_until}`}</>}
        status={<StatusBar steps={[{ key: "draft", label: "Draft" }, { key: "sent", label: "Sent" }, { key: "accepted", label: "Accepted" }]} current={q.status === "superseded" ? "sent" : q.status === "rejected" ? "sent" : q.status} cancelled={q.status === "rejected"} />}>
        {draft && canSend && <Form action={sendAction} submit="Send to client" className=""><input type="hidden" name="id" value={id} /></Form>}
        {q.status === "sent" && canSend && <Form action={rejectAction} submit="Mark rejected" className=""><input type="hidden" name="id" value={id} /></Form>}
        {["sent", "rejected", "superseded"].includes(q.status) && canWrite && <Form action={reviseAction} submit="Revise (new version)" className=""><input type="hidden" name="id" value={id} /></Form>}
      </PageHeader>
      <div className="grid">
        <section className="card"><h3>Before tax</h3><p className="num big-number">{q.subtotal}</p><p className="muted">{Number(q.discount_pct) > 0 ? `after ${Number(q.discount_pct)}% discount · ` : ""}tax {q.tax_total} · total {q.total}</p></section>
        {showCost && <section className="card"><h3>Expected margin</h3><p className="num big-number">{q.margin}</p><p className="muted">{q.margin_pct}% · our cost {q.est_cost}</p></section>}
      </div>

      {draft ? (
        <Form action={quoteSaveAction} submit="Save changes">
          <input type="hidden" name="quoteId" value={id} /><input type="hidden" name="projectId" value={q.project_id} /><input type="hidden" name="kind" value={q.kind} />
          <div className="grid">
            <label>Valid until<input type="date" name="validUntil" defaultValue={q.valid_until ?? ""} /></label>
            <label>Discount %<input name="discountPct" inputMode="decimal" defaultValue={Number(q.discount_pct)} /></label>
            <label>VAT %<input name="taxRate" inputMode="decimal" defaultValue={Number(q.tax_rate)} /></label>
          </div>
          <QuoteEditor initial={editorPhases} discountPct={String(Number(q.discount_pct))} />
          <label>Note to the client<textarea name="note" rows={2} defaultValue={q.note ?? ""} /></label>
        </Form>
      ) : (
        q.phases.map((f) => (
          <section key={f.id} className="card" style={{ marginTop: 12 }}>
            <h3>{f.seq}. {f.name} {f.days && <span className="muted">{f.days} days</span>} <span className="num" style={{ float: "right" }}>{f.total}</span></h3>
            <div className="scroll"><table className="data">
              <thead><tr><th>Work</th><th style={right}>Qty</th><th>Unit</th><th style={right}>Price</th><th style={right}>Amount</th></tr></thead>
              <tbody>{f.lines.map((l) => <tr key={l.id}><td>{l.description}</td><td className="num" style={right}>{Number(l.qty)}</td><td>{l.unit}</td><td className="num" style={right}>{Number(l.unit_price)}</td><td className="num" style={right}>{l.line_total}</td></tr>)}</tbody>
            </table></div>
          </section>
        ))
      )}

      {q.status === "sent" && canAccept && (
        <>
          <h2>The client accepted</h2>
          <div className="card" style={{ maxWidth: 760 }}>
            <p className="muted">Set when the client pays. Amounts are shares of {q.subtotal}; they must add up to 100%. Phase numbers refer to the phases above.</p>
            <Form action={acceptAction} submit="Accept quotation">
              <input type="hidden" name="id" value={id} />
              <label>Work starts<input type="date" name="startOn" defaultValue={new Date().toISOString().slice(0, 10)} /></label>
              {[0, 1, 2, 3].map((i) => (
                <div className="refund-row" key={i}>
                  <input name={`label${i}`} placeholder={["Advance", "After phase…", "At handover", "Other"][i]} defaultValue={["Advance", "Midway", "At handover", ""][i]} aria-label={`Installment ${i + 1}`} />
                  <input name={`pct${i}`} inputMode="decimal" placeholder="%" defaultValue={["30", "40", "30", ""][i]} style={{ width: 70 }} aria-label="Percent" />
                  <select name={`trigger${i}`} defaultValue={["acceptance", "phase_done", "handover", "date"][i]} aria-label="When"><option value="acceptance">On acceptance</option><option value="phase_done">When a phase is done</option><option value="date">On a date</option><option value="handover">At handover</option></select>
                  <input name={`phase${i}`} inputMode="numeric" placeholder="Phase #" defaultValue={i === 1 ? String(Math.max(1, Math.ceil(q.phases.length / 2))) : ""} style={{ width: 80 }} aria-label="Phase number" />
                  <input type="date" name={`due${i}`} aria-label="Due date" />
                </div>
              ))}
            </Form>
          </div>
        </>
      )}
      {q.status === "accepted" && <p className="note">Accepted. See the <Link href={`/interior/projects/${q.project_id}`}>project</Link> for its phases and installments.</p>}
    </main>
  );
}

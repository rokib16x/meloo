import Link from "next/link";
import { getProject, getQuote } from "@modules/interior/service";
import { getT } from "@/i18n/server";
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
  const t = await getT();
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
      <PageHeader printable back={{ href: `/interior/projects/${q.project_id}`, label: q.project_name }} title={<>{q.number} <span className="muted">{t("v{n}", { n: q.version })} · {q.kind === "variation" ? t("Variation") : t("Original")}</span></>} sub={<>{q.project_number} · {project?.client_name}{q.valid_until && " · " + t("valid until {date}", { date: q.valid_until })}</>}
        status={<StatusBar steps={[{ key: "draft", label: t("Draft") }, { key: "sent", label: t("Sent") }, { key: "accepted", label: t("Accepted") }]} current={q.status === "superseded" ? "sent" : q.status === "rejected" ? "sent" : q.status} cancelled={q.status === "rejected"} />}>
        {draft && canSend && <Form action={sendAction} submit={t("Send to client")} className=""><input type="hidden" name="id" value={id} /></Form>}
        {q.status === "sent" && canSend && <Form action={rejectAction} submit={t("Mark rejected")} className=""><input type="hidden" name="id" value={id} /></Form>}
        {["sent", "rejected", "superseded"].includes(q.status) && canWrite && <Form action={reviseAction} submit={t("Revise (new version)")} className=""><input type="hidden" name="id" value={id} /></Form>}
      </PageHeader>
      <div className="grid">
        <section className="card"><h3>{t("Before tax")}</h3><p className="num big-number">{q.subtotal}</p><p className="muted">{Number(q.discount_pct) > 0 ? t("after {pct}% discount", { pct: Number(q.discount_pct) }) + " · " : ""}{t("tax {tax} · total {total}", { tax: q.tax_total, total: q.total })}</p></section>
        {showCost && <section className="card"><h3>{t("Expected margin")}</h3><p className="num big-number">{q.margin}</p><p className="muted">{t("{pct}% · our cost {cost}", { pct: q.margin_pct, cost: q.est_cost })}</p></section>}
      </div>

      {draft ? (
        <Form action={quoteSaveAction} submit={t("Save changes")}>
          <input type="hidden" name="quoteId" value={id} /><input type="hidden" name="projectId" value={q.project_id} /><input type="hidden" name="kind" value={q.kind} />
          <div className="grid">
            <label>{t("Valid until")}<input type="date" name="validUntil" defaultValue={q.valid_until ?? ""} /></label>
            <label>{t("Discount %")}<input name="discountPct" inputMode="decimal" defaultValue={Number(q.discount_pct)} /></label>
            <label>{t("VAT %")}<input name="taxRate" inputMode="decimal" defaultValue={Number(q.tax_rate)} /></label>
          </div>
          <QuoteEditor initial={editorPhases} discountPct={String(Number(q.discount_pct))} />
          <label>{t("Note to the client")}<textarea name="note" rows={2} defaultValue={q.note ?? ""} /></label>
        </Form>
      ) : (
        q.phases.map((f) => (
          <section key={f.id} className="card" style={{ marginTop: 12 }}>
            <h3>{f.seq}. {f.name} {f.days && <span className="muted">{t("{n} days", { n: f.days })}</span>} <span className="num" style={{ float: "right" }}>{f.total}</span></h3>
            <div className="scroll"><table className="data">
              <thead><tr><th>{t("Work")}</th><th style={right}>{t("Qty")}</th><th>{t("Unit")}</th><th style={right}>{t("Price")}</th><th style={right}>{t("Amount")}</th></tr></thead>
              <tbody>{f.lines.map((l) => <tr key={l.id}><td>{l.description}</td><td className="num" style={right}>{Number(l.qty)}</td><td>{l.unit}</td><td className="num" style={right}>{Number(l.unit_price)}</td><td className="num" style={right}>{l.line_total}</td></tr>)}</tbody>
            </table></div>
          </section>
        ))
      )}

      {q.status === "sent" && canAccept && (
        <>
          <h2>{t("The client accepted")}</h2>
          <div className="card" style={{ maxWidth: 760 }}>
            <p className="muted">{t("Set when the client pays. Amounts are shares of {amount}; they must add up to 100%. Phase numbers refer to the phases above.", { amount: q.subtotal })}</p>
            <Form action={acceptAction} submit={t("Accept quotation")}>
              <input type="hidden" name="id" value={id} />
              <label>{t("Work starts")}<input type="date" name="startOn" defaultValue={new Date().toISOString().slice(0, 10)} /></label>
              {[0, 1, 2, 3].map((i) => (
                <div className="refund-row" key={i}>
                  <input name={`label${i}`} placeholder={[t("Advance"), t("After phase…"), t("At handover"), t("Other")][i]} defaultValue={[t("Advance"), t("Midway"), t("At handover"), ""][i]} aria-label={t("Installment {n}", { n: i + 1 })} />
                  <input name={`pct${i}`} inputMode="decimal" placeholder="%" defaultValue={["30", "40", "30", ""][i]} style={{ width: 70 }} aria-label={t("Percent")} />
                  <select name={`trigger${i}`} defaultValue={["acceptance", "phase_done", "handover", "date"][i]} aria-label={t("When")}><option value="acceptance">{t("On acceptance")}</option><option value="phase_done">{t("When a phase is done")}</option><option value="date">{t("On a date")}</option><option value="handover">{t("At handover")}</option></select>
                  <input name={`phase${i}`} inputMode="numeric" placeholder={t("Phase #")} defaultValue={i === 1 ? String(Math.max(1, Math.ceil(q.phases.length / 2))) : ""} style={{ width: 80 }} aria-label={t("Phase number")} />
                  <input type="date" name={`due${i}`} aria-label={t("Due date")} />
                </div>
              ))}
            </Form>
          </div>
        </>
      )}
      {q.status === "accepted" && <p className="note">{t("Accepted. The phases and installments are on the project.")} <Link href={`/interior/projects/${q.project_id}`}>{t("Go to the project")}</Link></p>}
    </main>
  );
}

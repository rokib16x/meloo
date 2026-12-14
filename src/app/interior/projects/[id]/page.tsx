import Link from "next/link";
import { RecordExtras } from "../../../ui/record-extras";
import { listLocations } from "@modules/inventory/service";
import { listProducts } from "@modules/catalog/service";
import { getProject, type ProjectStatus } from "@modules/interior/service";
import { collections } from "@modules/interior_billing/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../../ui/form";
import { PageHeader, StatusBar } from "../../../ui/page-header";
import { orNotFound, userCan } from "../../../ui/can";
import { costAction, invoiceAction, issueAction, progressAction, reverseCostAction, statusAction } from "../../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;
const NEXT: Partial<Record<ProjectStatus, { to: ProjectStatus }[]>> = { active: [{ to: "handover" }], handover: [{ to: "active" }, { to: "closed" }] };

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const p = await orNotFound(getProject(s, id));
  const cols = new Map((await collections(s, id).catch(() => [])).map((c) => [c.installment_id, c]));
  const canManage = await userCan(s, "interior.project", "manage");
  const canProgress = await userCan(s, "interior.project", "progress");
  const canCost = await userCan(s, "interior.cost", "create");
  const canReverse = await userCan(s, "interior.cost", "reverse");
  const canQuote = await userCan(s, "interior.quote", "create");
  const working = ["active", "handover"].includes(p.status);
  const [products, locations] = working && canCost ? await Promise.all([listProducts(s, { pageSize: 500 }).catch(() => ({ rows: [] })), listLocations(s).catch(() => [])]) : [{ rows: [] }, []];
  const goods = products.rows.filter((x) => x.kind === "goods");
  const stockLocations = locations.filter((l) => (l as { kind?: string }).kind === "internal");
  return (
    <main>
      <PageHeader back={{ href: "/interior", label: t("Projects") }} title={<>{p.name} <span className="muted">{p.number}</span></>} sub={<>{p.client_name}{p.site_address ? ` · ${p.site_address}` : ""}{p.manager_name ? " · " + t("managed by {name}", { name: p.manager_name }) : ""}</>}
        status={<StatusBar steps={[{ key: "lead", label: t("Lead") }, { key: "quoted", label: t("Quoted") }, { key: "active", label: t("Active") }, { key: "handover", label: t("Handover") }, { key: "closed", label: t("Closed") }]} current={p.status} cancelled={p.status === "cancelled"} />}>
        {canManage && (NEXT[p.status] ?? []).map((n) => <Form key={n.to} action={statusAction} submit={n.to === "handover" ? t("Move to handover") : n.to === "active" ? t("Back to active") : t("Close project")} className="" tone="ghost"><input type="hidden" name="id" value={id} /><input type="hidden" name="to" value={n.to} /></Form>)}
        {canManage && !["closed", "cancelled"].includes(p.status) && <Form action={statusAction} submit={t("Cancel project")} className="" tone="ghost"><input type="hidden" name="id" value={id} /><input type="hidden" name="to" value="cancelled" /></Form>}
        {canQuote && !["closed", "cancelled"].includes(p.status) && <Link className="btn ghost" href={`/interior/quotes/new?project=${id}${p.accepted_quote_id ? "&kind=variation" : ""}`}>{p.accepted_quote_id ? t("New variation") : t("New quotation")}</Link>}
      </PageHeader>

      <div className="grid">
        <section className="card"><h3>{t("Contract")}</h3><p className="num big-number">{p.contract_subtotal}</p><p className="muted">{t("before tax")}{Number(p.contract_tax) > 0 ? " · " + t("tax {tax}", { tax: p.contract_tax }) : ""}</p></section>
        <section className="card"><h3>{t("Budget")}</h3><p className="num big-number">{p.budget_total}</p><p className="muted">{t("expected cost from the quotations")}</p></section>
        <section className="card"><h3>{t("Site costs")}</h3><p className="num big-number">{p.cost_total}</p><p className="muted">{t("entered on site (supplier bills and issued stock are in the ledger too)")}</p></section>
      </div>

      <h2>{t("Phases")}</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Phase")}</th><th>{t("Planned")}</th><th>{t("Progress")}</th><th style={right}>{t("Contract")}</th><th style={right}>{t("Budget")}</th><th style={right}>{t("Spent")}</th><th /></tr></thead>
        <tbody>
          {p.phases.map((f) => (
            <tr key={f.id}>
              <td>{f.seq}. {f.name} {f.status === "done" && <span className="badge ok">{t("done {date}", { date: f.done_on ?? "" })}</span>}</td><td>{f.planned_start ? t("{from} to {to}", { from: f.planned_start, to: f.planned_end ?? "" }) : "—"}</td>
              <td><div className={`progress ${f.status === "done" ? "done" : ""}`} role="progressbar" aria-valuenow={f.progress_pct}><span style={{ width: `${f.progress_pct}%` }} /></div></td>
              <td className="num" style={right}>{f.contract_value}</td><td className="num" style={right}>{f.budget_cost}</td><td className="num" style={right}>{f.actual_cost}</td>
              <td>{canProgress && working && <Form action={progressAction} submit={t("Set")} className="floor-inline"><input type="hidden" name="phaseId" value={f.id} /><input name="pct" inputMode="numeric" defaultValue={f.progress_pct} style={{ width: 64 }} aria-label={t("Progress %")} /></Form>}</td>
            </tr>
          ))}
          {p.phases.length === 0 && <tr><td colSpan={7} className="muted">{t("Phases appear when a quotation is accepted.")}</td></tr>}
        </tbody>
      </table></div>

      <h2>{t("Quotations")}</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Quotation")}</th><th>{t("Type")}</th><th>{t("Status")}</th><th style={right}>{t("Before tax")}</th><th style={right}>{t("Total")}</th></tr></thead>
        <tbody>
          {p.quotes.map((q) => <tr key={q.id}><td><Link href={`/interior/quotes/${q.id}`}>{q.number}</Link> <span className="muted">{t("v{n}", { n: q.version })}</span></td><td>{q.kind === "variation" ? t("Variation") : t("Original")}</td><td><span className={`badge ${q.status === "accepted" ? "ok" : q.status === "rejected" ? "bad" : q.status === "sent" ? "info" : ""}`}>{q.status === "draft" ? t("Draft") : q.status === "sent" ? t("Sent") : q.status === "accepted" ? t("Accepted") : q.status === "rejected" ? t("Rejected") : t("Superseded")}</span></td><td className="num" style={right}>{q.subtotal}</td><td className="num" style={right}>{q.total}</td></tr>)}
          {p.quotes.length === 0 && <tr><td colSpan={5} className="muted">{t("No quotations yet.")}</td></tr>}
        </tbody>
      </table></div>

      <h2>{t("Installments")}</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Installment")}</th><th>{t("When")}</th><th style={right}>{t("Amount (before tax)")}</th><th>{t("Status")}</th><th /></tr></thead>
        <tbody>
          {p.installments.map((i) => {
            const c = cols.get(i.id);
            return (
              <tr key={i.id}>
                <td>{i.seq}. {i.label}</td>
                <td>{i.trigger === "acceptance" ? t("On acceptance") : i.trigger === "phase_done" ? t("When {phase} is done", { phase: i.phase_name ?? "" }) : i.trigger === "date" ? i.due_on : t("At handover")}</td>
                <td className="num" style={right}>{i.amount}</td>
                <td>{c?.paid ? <span className="badge ok">{t("paid")}</span> : i.status === "invoiced" ? <><span className="badge info">{t("invoiced")}</span> {c?.invoice_id && <Link href={`/billing/${c.invoice_id}`}>{c.invoice_number ?? t("draft")}</Link>}{c?.residual && <span className="muted"> · {t("owed {amount}", { amount: c.residual })}</span>}</> : i.due ? <span className="badge warn">{t("due now")}</span> : <span className="badge">{t("waiting")}</span>}</td>
                <td>{canManage && i.due && <Form action={invoiceAction} submit={t("Draft invoice")} className=""><input type="hidden" name="id" value={i.id} /></Form>}</td>
              </tr>
            );
          })}
          {p.installments.length === 0 && <tr><td colSpan={5} className="muted">{t("Installments are set when a quotation is accepted.")}</td></tr>}
        </tbody>
      </table></div>

      <h2>{t("Site costs")}</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Date")}</th><th>{t("What")}</th><th>{t("Phase")}</th><th>{t("Kind")}</th><th style={right}>{t("Amount")}</th><th /></tr></thead>
        <tbody>
          {p.costs.map((c) => (
            <tr key={c.id} className={c.reversed_at ? "voided" : ""}>
              <td>{c.cost_date}</td><td>{c.description}{c.party_name && <span className="muted"> · {c.party_name}</span>}{c.reversed_at && <span className="badge bad" style={{ marginLeft: 6 }}>{t("reversed")}</span>}</td><td>{c.phase_name ?? "—"}</td><td>{c.kind === "material" ? t("Material") : c.kind === "labour" ? t("Labour") : c.kind === "subcontract" ? t("Subcontractor") : t("Other")}</td><td className="num" style={right}>{c.amount}</td>
              <td>{canReverse && !c.reversed_at && <Form action={reverseCostAction} submit={t("Reverse")} className=""><input type="hidden" name="id" value={c.id} /></Form>}</td>
            </tr>
          ))}
          {p.costs.length === 0 && <tr><td colSpan={6} className="muted">{t("No costs recorded.")}</td></tr>}
        </tbody>
      </table></div>
      {working && canCost && (
        <div className="grid" style={{ marginTop: 16 }}>
          <div className="card">
            <h3>{t("Record a cost")}</h3>
            <Form action={costAction} submit={t("Record cost")}>
              <input type="hidden" name="projectId" value={id} />
              <label>{t("What")}<input name="description" required placeholder={t("Cement and sand")} /></label>
              <label>{t("Kind")}<select name="kind"><option value="material">{t("Material")}</option><option value="labour">{t("Labour")}</option><option value="subcontract">{t("Subcontractor")}</option><option value="other">{t("Other")}</option></select></label>
              <label>{t("Amount")}<input name="amount" inputMode="decimal" required /></label>
              <label>{t("Date")}<input type="date" name="costDate" defaultValue={new Date().toISOString().slice(0, 10)} /></label>
              <label>{t("Phase")}<select name="phaseId"><option value="">{t("Whole project")}</option>{p.phases.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
              <label>{t("Paid from")}<select name="paidVia"><option value="cash">{t("Cash")}</option><option value="bank">{t("Bank")}</option></select></label>
            </Form>
          </div>
          {goods.length > 0 && stockLocations.length > 0 && (
            <div className="card">
              <h3>{t("Take materials from stock")}</h3>
              <Form action={issueAction} submit={t("Issue to project")}>
                <input type="hidden" name="projectId" value={id} />
                <label>{t("Material")}<select name="productId">{goods.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
                <label>{t("From")}<select name="fromLocationId">{stockLocations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
                <label>{t("Quantity")}<input name="qty" inputMode="decimal" required /></label>
              </Form>
            </div>
          )}
        </div>
      )}
          <RecordExtras session={s} entity="interior.project" recordId={id} />
    </main>
  );
}

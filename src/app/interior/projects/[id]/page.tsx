import Link from "next/link";
import { RecordExtras } from "../../../ui/record-extras";
import { listLocations } from "@modules/inventory/service";
import { listProducts } from "@modules/catalog/service";
import { getProject, type ProjectStatus } from "@modules/interior/service";
import { collections } from "@modules/interior_billing/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../../ui/form";
import { PageHeader, StatusBar } from "../../../ui/page-header";
import { orNotFound, userCan } from "../../../ui/can";
import { costAction, invoiceAction, issueAction, progressAction, reverseCostAction, statusAction } from "../../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;
const NEXT: Partial<Record<ProjectStatus, { to: ProjectStatus; label: string }[]>> = { active: [{ to: "handover", label: "Move to handover" }], handover: [{ to: "active", label: "Back to active" }, { to: "closed", label: "Close project" }] };

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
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
      <PageHeader back={{ href: "/interior", label: "Projects" }} title={<>{p.name} <span className="muted">{p.number}</span></>} sub={<>{p.client_name}{p.site_address ? ` · ${p.site_address}` : ""}{p.manager_name ? ` · managed by ${p.manager_name}` : ""}</>}
        status={<StatusBar steps={[{ key: "lead", label: "Lead" }, { key: "quoted", label: "Quoted" }, { key: "active", label: "Active" }, { key: "handover", label: "Handover" }, { key: "closed", label: "Closed" }]} current={p.status} cancelled={p.status === "cancelled"} />}>
        {canManage && (NEXT[p.status] ?? []).map((n) => <Form key={n.to} action={statusAction} submit={n.label} className=""><input type="hidden" name="id" value={id} /><input type="hidden" name="to" value={n.to} /></Form>)}
        {canManage && !["closed", "cancelled"].includes(p.status) && <Form action={statusAction} submit="Cancel project" className=""><input type="hidden" name="id" value={id} /><input type="hidden" name="to" value="cancelled" /></Form>}
        {canQuote && !["closed", "cancelled"].includes(p.status) && <Link className="btn ghost" href={`/interior/quotes/new?project=${id}${p.accepted_quote_id ? "&kind=variation" : ""}`}>{p.accepted_quote_id ? "New variation" : "New quotation"}</Link>}
      </PageHeader>

      <div className="grid">
        <section className="card"><h3>Contract</h3><p className="num big-number">{p.contract_subtotal}</p><p className="muted">before tax{Number(p.contract_tax) > 0 ? ` · tax ${p.contract_tax}` : ""}</p></section>
        <section className="card"><h3>Budget</h3><p className="num big-number">{p.budget_total}</p><p className="muted">expected cost from the quotations</p></section>
        <section className="card"><h3>Site costs</h3><p className="num big-number">{p.cost_total}</p><p className="muted">entered on site (supplier bills and issued stock are in the ledger too)</p></section>
      </div>

      <h2>Phases</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>Phase</th><th>Planned</th><th>Progress</th><th style={right}>Contract</th><th style={right}>Budget</th><th style={right}>Spent</th><th /></tr></thead>
        <tbody>
          {p.phases.map((f) => (
            <tr key={f.id}>
              <td>{f.seq}. {f.name} {f.status === "done" && <span className="badge ok">done {f.done_on}</span>}</td><td>{f.planned_start ? `${f.planned_start} to ${f.planned_end}` : "—"}</td>
              <td><div className={`progress ${f.status === "done" ? "done" : ""}`} role="progressbar" aria-valuenow={f.progress_pct}><span style={{ width: `${f.progress_pct}%` }} /></div></td>
              <td className="num" style={right}>{f.contract_value}</td><td className="num" style={right}>{f.budget_cost}</td><td className="num" style={right}>{f.actual_cost}</td>
              <td>{canProgress && working && <Form action={progressAction} submit="Set" className="floor-inline"><input type="hidden" name="phaseId" value={f.id} /><input name="pct" inputMode="numeric" defaultValue={f.progress_pct} style={{ width: 64 }} aria-label="Progress %" /></Form>}</td>
            </tr>
          ))}
          {p.phases.length === 0 && <tr><td colSpan={7} className="muted">Phases appear when a quotation is accepted.</td></tr>}
        </tbody>
      </table></div>

      <h2>Quotations</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>Quotation</th><th>Type</th><th>Status</th><th style={right}>Before tax</th><th style={right}>Total</th></tr></thead>
        <tbody>
          {p.quotes.map((q) => <tr key={q.id}><td><Link href={`/interior/quotes/${q.id}`}>{q.number}</Link> <span className="muted">v{q.version}</span></td><td>{q.kind}</td><td><span className={`badge ${q.status === "accepted" ? "ok" : q.status === "rejected" ? "bad" : q.status === "sent" ? "info" : ""}`}>{q.status}</span></td><td className="num" style={right}>{q.subtotal}</td><td className="num" style={right}>{q.total}</td></tr>)}
          {p.quotes.length === 0 && <tr><td colSpan={5} className="muted">No quotations yet.</td></tr>}
        </tbody>
      </table></div>

      <h2>Installments</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>Installment</th><th>When</th><th style={right}>Amount (before tax)</th><th>Status</th><th /></tr></thead>
        <tbody>
          {p.installments.map((i) => {
            const c = cols.get(i.id);
            return (
              <tr key={i.id}>
                <td>{i.seq}. {i.label}</td>
                <td>{i.trigger === "acceptance" ? "On acceptance" : i.trigger === "phase_done" ? `When ${i.phase_name} is done` : i.trigger === "date" ? i.due_on : "At handover"}</td>
                <td className="num" style={right}>{i.amount}</td>
                <td>{c?.paid ? <span className="badge ok">paid</span> : i.status === "invoiced" ? <><span className="badge info">invoiced</span> {c?.invoice_id && <Link href={`/billing/${c.invoice_id}`}>{c.invoice_number ?? "draft"}</Link>}{c?.residual && <span className="muted"> · owed {c.residual}</span>}</> : i.due ? <span className="badge warn">due now</span> : <span className="badge">waiting</span>}</td>
                <td>{canManage && i.due && <Form action={invoiceAction} submit="Draft invoice" className=""><input type="hidden" name="id" value={i.id} /></Form>}</td>
              </tr>
            );
          })}
          {p.installments.length === 0 && <tr><td colSpan={5} className="muted">Installments are set when a quotation is accepted.</td></tr>}
        </tbody>
      </table></div>

      <h2>Site costs</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>Date</th><th>What</th><th>Phase</th><th>Kind</th><th style={right}>Amount</th><th /></tr></thead>
        <tbody>
          {p.costs.map((c) => (
            <tr key={c.id} className={c.reversed_at ? "voided" : ""}>
              <td>{c.cost_date}</td><td>{c.description}{c.party_name && <span className="muted"> · {c.party_name}</span>}{c.reversed_at && <span className="badge bad" style={{ marginLeft: 6 }}>reversed</span>}</td><td>{c.phase_name ?? "—"}</td><td>{c.kind}</td><td className="num" style={right}>{c.amount}</td>
              <td>{canReverse && !c.reversed_at && <Form action={reverseCostAction} submit="Reverse" className=""><input type="hidden" name="id" value={c.id} /></Form>}</td>
            </tr>
          ))}
          {p.costs.length === 0 && <tr><td colSpan={6} className="muted">No costs recorded.</td></tr>}
        </tbody>
      </table></div>
      {working && canCost && (
        <div className="grid" style={{ marginTop: 16 }}>
          <div className="card">
            <h3>Record a cost</h3>
            <Form action={costAction} submit="Record cost">
              <input type="hidden" name="projectId" value={id} />
              <label>What<input name="description" required placeholder="Cement and sand" /></label>
              <label>Kind<select name="kind"><option value="material">Material</option><option value="labour">Labour</option><option value="subcontract">Subcontractor</option><option value="other">Other</option></select></label>
              <label>Amount<input name="amount" inputMode="decimal" required /></label>
              <label>Date<input type="date" name="costDate" defaultValue={new Date().toISOString().slice(0, 10)} /></label>
              <label>Phase<select name="phaseId"><option value="">Whole project</option>{p.phases.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
              <label>Paid from<select name="paidVia"><option value="cash">Cash</option><option value="bank">Bank</option></select></label>
            </Form>
          </div>
          {goods.length > 0 && stockLocations.length > 0 && (
            <div className="card">
              <h3>Take materials from stock</h3>
              <Form action={issueAction} submit="Issue to project">
                <input type="hidden" name="projectId" value={id} />
                <label>Material<select name="productId">{goods.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
                <label>From<select name="fromLocationId">{stockLocations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
                <label>Quantity<input name="qty" inputMode="decimal" required /></label>
              </Form>
            </div>
          )}
        </div>
      )}
          <RecordExtras session={s} entity="interior.project" recordId={id} />
    </main>
  );
}

import Link from "next/link";
import { catalogue } from "@modules/index";
import { listParties } from "@modules/contacts/service";
import { listSalesTemplates } from "@modules/sales/service";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { orNotFound, userCan } from "../../ui/can";
import { deleteTemplateAction, quoteFromTemplateAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function Templates({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const templates = await orNotFound(listSalesTemplates(s));
  const canDelete = await userCan(s, "sales.template", "delete");
  const [{ rows: customers }, outlets] = await Promise.all([listParties(s, { role: "customer", pageSize: 300 }), outletChoices(s, catalogue, "sales.order", "create")]);
  return (
    <main style={{ maxWidth: 760 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/sales">← Quotes and orders</Link></nav>
      <h1>Quotation templates</h1>
      <p className="lead">Start a quote from a saved one. The lines are priced today for the customer you choose. Save a template from any quote with &quot;Save this quote as a template&quot;.</p>
      {sp.error && <p role="alert" className="badge bad msg">{sp.error}</p>}
      {templates.map((t) => (
        <div className="card" key={t.id} style={{ marginBottom: 12 }}>
          <h3>{t.name} <span className="muted">· {t.lines.length} line{t.lines.length === 1 ? "" : "s"}{t.validity_days ? `, valid ${t.validity_days} days` : ""}</span></h3>
          <form action={quoteFromTemplateAction} className="toolbar">
            <input type="hidden" name="templateId" value={t.id} />
            <select name="customerId" aria-label="Customer">{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            <select name="outletId" aria-label="Outlet">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
            <button className="btn" type="submit">New quote</button>
          </form>
          {canDelete && <form action={deleteTemplateAction}><input type="hidden" name="id" value={t.id} /><button className="btn ghost small" type="submit">Delete template</button></form>}
        </div>
      ))}
      {templates.length === 0 && <p className="muted">No templates yet.</p>}
    </main>
  );
}

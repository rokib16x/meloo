import Link from "next/link";
import { catalogue } from "@modules/index";
import { listParties } from "@modules/contacts/service";
import { listSalesTemplates } from "@modules/sales/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { outletChoices } from "@/platform/org/outlets";
import { orNotFound, userCan } from "../../ui/can";
import { deleteTemplateAction, quoteFromTemplateAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function Templates({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const templates = await orNotFound(listSalesTemplates(s));
  const canDelete = await userCan(s, "sales.template", "delete");
  const [{ rows: customers }, outlets] = await Promise.all([listParties(s, { role: "customer", pageSize: 300 }), outletChoices(s, catalogue, "sales.order", "create")]);
  return (
    <main style={{ maxWidth: 760 }}>
      <nav className="crumbs" aria-label={t("Breadcrumb")}><Link href="/sales">← {t("Quotes and orders")}</Link></nav>
      <h1>{t("Quotation templates")}</h1>
      <p className="lead">{t("Start a quote from a saved one. The lines are priced today for the customer you choose. Save a template from any quote with \"Save this quote as a template\".")}</p>
      {sp.error && <p role="alert" className="badge bad msg">{sp.error}</p>}
      {templates.map((x) => (
        <div className="card" key={x.id} style={{ marginBottom: 12 }}>
          <h3>{x.name} <span className="muted">· {x.lines.length === 1 ? t("1 line") : t("{n} lines", { n: x.lines.length })}{x.validity_days ? `, ${t("valid {n} days", { n: x.validity_days })}` : ""}</span></h3>
          <form action={quoteFromTemplateAction} className="toolbar">
            <input type="hidden" name="templateId" value={x.id} />
            <select name="customerId" aria-label={t("Customer")}>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            <select name="outletId" aria-label={t("Outlet")}>{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
            <button className="btn" type="submit">{t("New quote")}</button>
          </form>
          {canDelete && <form action={deleteTemplateAction}><input type="hidden" name="id" value={x.id} /><button className="btn ghost small" type="submit">{t("Delete template")}</button></form>}
        </div>
      ))}
      {templates.length === 0 && <p className="muted">{t("No templates yet.")}</p>}
    </main>
  );
}

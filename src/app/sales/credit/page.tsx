import { creditOverview, getCreditSettings } from "@modules/sales/credit";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { setCreditLimitAction, setCreditSettingsAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function CreditPage() {
  const s = await requireSession();
  const t = await getT();
  const [rows, settings, { rows: customers }] = await orNotFound(Promise.all([creditOverview(s), getCreditSettings(s), listParties(s, { role: "customer", pageSize: 300 })]));
  return (
    <main style={{ maxWidth: 900 }}>
      <ControlPanel crumbs={[{ label: t("Sales"), href: "/sales" }, { label: t("Credit") }]} />
      <p className="muted">{t("A customer's credit is what they have ordered and not been invoiced for, plus their unpaid invoices. Confirming an order that would go over the limit is refused (block) or goes through with a note (warn).")}</p>
      <div className="card" style={{ maxWidth: 520 }}>
        <h3>{t("For every customer without their own limit")}</h3>
        <Form action={setCreditSettingsAction} submit={t("Save")}>
          <label>{t("Limit (empty for none)")}<input name="defaultLimit" inputMode="decimal" defaultValue={settings.defaultLimit ?? ""} /></label>
          <label>{t("When over the limit")}<select name="mode" defaultValue={settings.mode}><option value="block">{t("Refuse the order")}</option><option value="warn">{t("Allow it, with a note")}</option></select></label>
        </Form>
      </div>
      <div className="scroll"><table className="data" style={{ marginTop: 16 }}>
        <thead><tr><th>{t("Customer")}</th><th className="num">{t("Limit")}</th><th className="num">{t("Ordered, not invoiced")}</th><th className="num">{t("Unpaid invoices")}</th><th className="num">{t("Owes")}</th><th className="num">{t("Available")}</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.customerId}><td>{r.customer_name}{r.own && <span className="badge">{t("own limit")}</span>}</td><td className="num">{r.limit ?? "—"}</td><td className="num">{r.orders}</td><td className="num">{r.receivables}</td><td className="num">{r.exposure}</td>
              <td className="num">{r.available === null ? "—" : <span className={`badge ${Number(r.available) < 0 ? "bad" : ""}`}>{r.available}</span>}</td></tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">{t("No customers with open orders or a limit yet.")}</td></tr>}
        </tbody>
      </table></div>
      <div className="card" style={{ maxWidth: 520, marginTop: 16 }}>
        <h3>{t("Set a customer's limit")}</h3>
        <Form action={setCreditLimitAction} submit={t("Save")}>
          <label>{t("Customer")}<select name="customerId" required>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>{t("Limit (empty to follow the company setting)")}<input name="limit" inputMode="decimal" /></label>
          <label>{t("When over the limit")}<select name="mode"><option value="">{t("Follow the company setting")}</option><option value="block">{t("Refuse the order")}</option><option value="warn">{t("Allow it, with a note")}</option></select></label>
        </Form>
      </div>
    </main>
  );
}

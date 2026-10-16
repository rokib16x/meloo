import { listJournals } from "@modules/accounting/service";
import { catalogue } from "@modules/index";
import { listProviders, listTransactions } from "@modules/payments_online/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { outletChoices } from "@/platform/org/outlets";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { bookPaidAction, saveProviderAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function PaymentServicesPage() {
  const s = await requireSession();
  const t = await getT();
  const [providers, txs, journals, outlets, canEdit, canBook] = await orNotFound(Promise.all([
    listProviders(s), listTransactions(s, { limit: 50 }), listJournals(s), outletChoices(s, catalogue, "billing.payment", "pay"),
    userCan(s, "payments_online.provider", "write"), userCan(s, "billing.payment", "create"),
  ]));
  const banks = journals.filter((j) => j.kind === "bank" || j.kind === "cash");
  const state = { pending: t("Waiting"), paid: t("Received, not booked"), done: t("Booked"), failed: t("Failed"), cancelled: t("Cancelled") } as Record<string, string>;
  const tone = { pending: "info", paid: "warn", done: "ok", failed: "bad", cancelled: "" } as Record<string, string>;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Invoicing"), href: "/billing" }, { label: t("Payment services") }]} />
      <p className="lead">{t("Let customers pay an invoice online from a link. Money received is booked to the journal you choose, as the person who saves the settings.")}</p>
      <div className="grid">
        {providers.map((p) => (
          <div className="card" key={p.code}>
            <h3>{p.label} {p.enabled ? <span className="badge ok">{t("on")}</span> : <span className="badge">{t("off")}</span>}</h3>
            {p.code === "test" && <p className="muted">{t("For trying the flow. No real money moves.")}</p>}
            {canEdit ? (
              <Form action={saveProviderAction} submit={t("Save")}>
                <input type="hidden" name="code" value={p.code} />
                <label className="inline"><input type="checkbox" name="enabled" defaultChecked={p.enabled} /> {t("Switched on")}</label>
                <label>{t("Mode")}<select name="mode" defaultValue={p.mode}><option value="test">{t("Test")}</option><option value="live">{t("Live")}</option></select></label>
                {p.fields.map((f) => (
                  <label key={f.key}>{f.label}{f.secret && f.set ? ` (${t("saved; leave blank to keep")})` : ""}
                    <input name={`cfg:${f.key}`} type={f.secret ? "password" : "text"} defaultValue={f.value} placeholder={f.hint} autoComplete="off" />
                  </label>
                ))}
                <label>{t("Money goes to")}<select name="journalId" defaultValue={p.journal_id ?? banks[0]?.id}>{banks.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></label>
                <label>{t("Outlet")}<select name="outletId" defaultValue={p.outlet_id ?? outlets[0]?.id}>{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
              </Form>
            ) : <p className="muted">{t("You can see this but not change it.")}</p>}
          </div>
        ))}
      </div>
      <h2>{t("Recent attempts")}</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Date")}</th><th>{t("Invoice")}</th><th>{t("Customer")}</th><th>{t("Service")}</th><th style={{ textAlign: "right" }}>{t("Amount")}</th><th>{t("Status")}</th><th /></tr></thead>
        <tbody>
          {txs.map((x) => (
            <tr key={x.id}>
              <td>{x.created_at.slice(0, 16)}</td><td><a href={`/billing/${x.invoice_id}`}>{x.invoice_number}</a></td><td>{x.party_name}</td><td>{x.provider}</td>
              <td className="num" style={{ textAlign: "right" }}>{x.currency ? `${x.currency} ` : ""}{x.amount}</td>
              <td><span className={`badge ${tone[x.state]}`}>{state[x.state]}</span>{x.error && <div className="muted">{x.error}</div>}</td>
              <td>{canBook && x.state === "paid" && <Form action={bookPaidAction} submit={t("Book it")} className=""><input type="hidden" name="id" value={x.id} /></Form>}</td>
            </tr>
          ))}
          {txs.length === 0 && <tr><td colSpan={7} className="muted">{t("No attempts yet.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}

import Link from "next/link";
import { listRoyaltyRuns } from "@modules/chain_billing/service";
import { franchiseReport } from "@modules/chain/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound } from "../../ui/can";
import { royaltyAction } from "../actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Royalty() {
  const s = await requireSession();
  const t = await getT();
  const runs = await orNotFound(listRoyaltyRuns(s));
  const today = new Date();
  const first = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
  const last = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)).toISOString().slice(0, 10);
  const franchisees = (await franchiseReport(s, { from: first, to: last, ownership: "franchise" })).by_franchisee;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Royalty invoices") }]} />
      <p className="lead">{t("Draft a franchisee's invoice for royalty and marketing fees from their net till sales. It opens as a draft in Invoicing. A period is billed once per franchisee.")}</p>
      <div className="card" style={{ maxWidth: 440 }}>
        <Form action={royaltyAction} submit={t("Draft invoice")}>
          <label>{t("Franchisee")}<select name="franchiseeId">{franchisees.map((f) => <option key={f.franchisee_id} value={f.franchisee_id}>{f.franchisee_name}</option>)}</select></label>
          <label>{t("From")}<input type="date" name="from" defaultValue={first} /></label>
          <label>{t("To")}<input type="date" name="to" defaultValue={last} /></label>
        </Form>
      </div>
      <h2>{t("Billed so far")}</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Franchisee")}</th><th>{t("Period")}</th><th style={right}>{t("Fees")}</th><th>{t("Invoice")}</th></tr></thead>
        <tbody>
          {runs.map((r) => <tr key={r.invoice_id}><td>{r.franchisee_name}</td><td>{t("{from} to {to}", { from: r.period_start, to: r.period_end })}</td><td className="num" style={right}>{r.fees}</td><td><Link href={`/billing/${r.invoice_id}`}>{r.number ?? t("draft")}</Link></td></tr>)}
          {runs.length === 0 && <tr><td colSpan={4} className="muted">{t("Nothing billed yet.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}

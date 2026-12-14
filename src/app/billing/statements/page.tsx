import Link from "next/link";
import { statementCandidates } from "@modules/billing/statement";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { sendAllStatementsAction } from "../actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function Statements({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const now = new Date();
  const from = sp.from || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
  const to = sp.to || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0)).toISOString().slice(0, 10);
  const rows = await orNotFound(statementCandidates(s));
  const canSend = await userCan(s, "billing.invoice", "write");
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Customer statements") }]} />
      <p className="lead">{t("A statement shows what a customer owed at the start of a period, every invoice, credit note and payment, and what they owe at the end. Send them to customers who owe something.")}</p>
      <form className="toolbar" action="/billing/statements">
        <label>{t("From")} <input type="date" name="from" defaultValue={from} /></label>
        <label>{t("To")} <input type="date" name="to" defaultValue={to} /></label>
        <button className="btn ghost" type="submit">{t("Show")}</button>
      </form>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Customer")}</th><th>{t("Email")}</th><th style={{ textAlign: "right" }}>{t("Balance now")}</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.party_id}><td>{r.party_name}</td><td>{r.email ?? <span className="muted">{t("no email")}</span>}</td><td className="num" style={{ textAlign: "right" }}>{r.total}</td><td><Link href={`/billing/statements/${r.party_id}?from=${from}&to=${to}`}>{t("Open")}</Link></td></tr>)}
          {rows.length === 0 && <tr><td colSpan={4} className="muted">{t("No customer owes anything.")}</td></tr>}
        </tbody>
      </table></div>
      {canSend && rows.length > 0 && (
        <div className="card" style={{ maxWidth: 520, marginTop: 12 }}>
          <Form action={sendAllStatementsAction} submit={t("Email every customer who owes something")}>
            <input type="hidden" name="from" value={from} /><input type="hidden" name="to" value={to} />
            <p className="muted">{t("Customers with no email address are skipped.")}</p>
          </Form>
        </div>
      )}
    </main>
  );
}

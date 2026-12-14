import Link from "next/link";
import { generalLedger, listAccounts } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function LedgerPage({ searchParams }: { searchParams: Promise<{ account?: string; from?: string; to?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const accounts = await orNotFound(listAccounts(s, true));
  const account = accounts.find((a) => a.id === sp.account);
  const gl = account ? await generalLedger(s, { accountId: account.id, from: sp.from || undefined, to: sp.to || undefined }) : null;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("General ledger") }]} />
      <form className="toolbar" action="/accounting/reports/ledger">
        <select name="account" defaultValue={account?.id ?? ""} aria-label={t("Account")}><option value="">{t("Choose an account")}</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select>
        <label>{t("From")} <input type="date" name="from" defaultValue={sp.from ?? ""} /></label>
        <label>{t("To")} <input type="date" name="to" defaultValue={sp.to ?? ""} /></label>
        <button className="btn ghost" type="submit">{t("Show")}</button>
      </form>
      {gl && (
        <div className="scroll">
          <table className="data">
            <thead><tr><th>{t("Date")}</th><th>{t("Entry")}</th><th>{t("Customer / supplier")}</th><th>{t("Note")}</th><th style={{ textAlign: "right" }}>{t("Debit")}</th><th style={{ textAlign: "right" }}>{t("Credit")}</th><th style={{ textAlign: "right" }}>{t("Balance")}</th></tr></thead>
            <tbody>
              {sp.from && <tr><td colSpan={6} className="muted">{t("Opening balance")}</td><td className="num" style={{ textAlign: "right" }}>{gl.opening}</td></tr>}
              {gl.rows.map((r, i) => (
                <tr key={i}><td>{r.move_date}</td><td><Link href={`/accounting/entries/${r.move_id}`}>{r.number}</Link></td><td>{r.party_name}</td><td>{r.description ?? r.ref}</td><td className="num" style={{ textAlign: "right" }}>{Number(r.debit) ? r.debit : ""}</td><td className="num" style={{ textAlign: "right" }}>{Number(r.credit) ? r.credit : ""}</td><td className="num" style={{ textAlign: "right" }}>{r.balance}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}

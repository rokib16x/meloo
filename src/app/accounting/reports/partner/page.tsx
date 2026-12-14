import { listParties } from "@modules/contacts/service";
import { partnerLedger } from "@modules/accounting/extras";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function PartnerLedgerPage({ searchParams }: { searchParams: Promise<{ party?: string; from?: string; to?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const { rows: parties } = await orNotFound(listParties(s, { pageSize: 500, includeInactive: true }));
  const party = parties.find((p) => p.id === sp.party);
  const l = party ? await orNotFound(partnerLedger(s, { partyId: party.id, from: sp.from || undefined, to: sp.to || undefined })) : null;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Partner ledger") }]} />
      <p className="lead">{t("Everything owed to or by one customer or supplier: invoices, payments and credit notes, with a running balance. Positive means they owe you.")}</p>
      <form className="toolbar" action="/accounting/reports/partner">
        <select name="party" defaultValue={party?.id ?? ""} aria-label={t("Customer or supplier")}><option value="">{t("Choose…")}</option>{parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <label>{t("From")} <input type="date" name="from" defaultValue={sp.from ?? ""} /></label>
        <label>{t("To")} <input type="date" name="to" defaultValue={sp.to ?? ""} /></label>
        <button className="btn ghost" type="submit">{t("Show")}</button>
      </form>
      {l && (
        <div className="scroll"><table className="data">
          <thead><tr><th>{t("Date")}</th><th>{t("Entry")}</th><th>{t("Description")}</th><th style={right}>{t("Debit")}</th><th style={right}>{t("Credit")}</th><th style={right}>{t("Balance")}</th></tr></thead>
          <tbody>
            {sp.from && <tr><td colSpan={5}><em>{t("Balance before {date}", { date: sp.from })}</em></td><td className="num" style={right}>{l.opening}</td></tr>}
            {l.rows.map((r, i) => <tr key={i}><td>{r.move_date}</td><td className="mono">{r.number}</td><td>{r.description ?? r.ref}</td><td className="num" style={right}>{Number(r.debit) ? r.debit : ""}</td><td className="num" style={right}>{Number(r.credit) ? r.credit : ""}</td><td className="num" style={right}>{r.balance}</td></tr>)}
            {l.rows.length === 0 && <tr><td colSpan={6} className="muted">{t("Nothing booked.")}</td></tr>}
            <tr><td colSpan={5}><strong>{t("Balance")}</strong></td><td className="num" style={right}><strong>{l.closing}</strong></td></tr>
          </tbody>
        </table></div>
      )}
    </main>
  );
}

import Link from "next/link";
import { listTaxReturns, taxAmendmentPreview, taxReturnPreview, type TaxAmendment, type TaxReturnPreview } from "@modules/accounting/tax_return";
import { requireSession } from "@/platform/auth/next";
import { ForbiddenError } from "@/platform/security/authorize";
import { getT } from "@/i18n/server";
import { ControlPanel } from "@/app/ui/kit/control-panel";
import { Form } from "../../ui/form";
import { groupDigits as g } from "../../ui/format";
import { orNotFound } from "../../ui/can";
import { amendTaxReturnAction, fileTaxReturnAction } from "../actions";

export const dynamic = "force-dynamic";

const dayAfter = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** VAT returns: the ones filed, and the next one worked out from the ledger, ready to file. */
export default async function TaxReturnsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const returns = await orNotFound(listTaxReturns(s));
  // The next period: the day after the last return, or last month; up to the end of last month.
  const now = new Date();
  const lastMonthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0)).toISOString().slice(0, 10);
  const lastMonthStart = `${lastMonthEnd.slice(0, 8)}01`;
  const from = sp.from || (returns[0] ? dayAfter(returns[0].period_to) : lastMonthStart);
  const to = sp.to || (from > lastMonthEnd ? new Date().toISOString().slice(0, 10) : lastMonthEnd);
  let pv: TaxReturnPreview | null = null;
  let previewError: string | null = null;
  // A return that ended today leaves nothing to file until tomorrow.
  const nothingYet = from > to;
  try {
    if (!nothingYet) pv = await taxReturnPreview(s, { from, to });
  } catch (e) {
    if (!(e instanceof ForbiddenError)) previewError = e instanceof Error ? e.message : String(e);
  }
  // The latest return can be amended when something was booked in its period after it was filed.
  const latest = returns.find((r) => !r.amends_id);
  const amend: TaxAmendment | null = latest ? await taxAmendmentPreview(s, latest.id).catch(() => null) : null;
  const amendable = amend && amend.latest && !(amend.lockDate && amend.to <= amend.lockDate) && (Number(amend.output) !== 0 || Number(amend.input) !== 0);
  const SOURCE: Record<string, string> = {
    invoice: t("Invoices and bills"), pos_order: t("Point of sale"), pos_session: t("Point of sale"), expense: t("Expenses"),
    entry: t("Journal entries"), recurring: t("Recurring entries"), tax_return: t("Earlier returns"),
  };
  const right = { textAlign: "right" } as const;
  const Side = ({ title, side }: { title: string; side: TaxReturnPreview["output"] }) => (
    <>
      <tr><th colSpan={2}>{title}</th></tr>
      {Number(side.earlier) !== 0 && <tr><td>{t("Left from earlier periods")}</td><td className="num" style={right}>{g(side.earlier)}</td></tr>}
      {side.sources.map((x) => <tr key={x.source}><td>{SOURCE[x.source] ?? t("Other entries")}</td><td className="num" style={right}>{g(x.amount)}</td></tr>)}
      <tr><td><strong>{t("Total")}</strong></td><td className="num" style={right}><strong>{g(side.total)}</strong></td></tr>
    </>
  );
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("VAT returns") }]} />
      {pv && (
        <section className="card" style={{ marginBottom: 16 }}>
          <h3>{t("Next return")}</h3>
          <form className="toolbar" action="/accounting/tax-returns">
            <label>{t("From")} <input type="date" name="from" defaultValue={from} /></label>
            <label>{t("To")} <input type="date" name="to" defaultValue={to} /></label>
            <button className="btn ghost" type="submit">{t("Show")}</button>
          </form>
          <p className="muted">{t("Read from the VAT accounts in the ledger, so VAT booked by the point of sale or by hand counts too. Invoice-by-rate detail is in the VAT report.")} <Link href={`/billing/reports/vat?from=${from}&to=${to}`}>{t("VAT report")}</Link></p>
          <div className="scroll"><table className="data" style={{ maxWidth: 560 }}>
            <tbody>
              <Side title={t("VAT charged")} side={pv.output} />
              <Side title={t("VAT paid")} side={pv.input} />
              <tr><th>{Number(pv.net) < 0 ? t("To reclaim from the tax office") : t("To pay to the tax office")}</th><th className="num" style={right}>{g(pv.net.replace(/^-/, ""))}</th></tr>
            </tbody>
          </table></div>
          {pv.lastTo && from <= pv.lastTo ? (
            <p className="muted">{t("A return already covers up to {date}.", { date: pv.lastTo })}</p>
          ) : pv.lockDate && to <= pv.lockDate ? (
            <p className="muted">{t("The books are closed up to {date}, so this period can't be filed.", { date: pv.lockDate })}</p>
          ) : (
            <Form action={fileTaxReturnAction} submit={t("File return")} confirm={t("File the VAT return for {from} to {to}? The closing entry can't be changed afterwards.", { from, to })}>
              <input type="hidden" name="from" value={from} />
              <input type="hidden" name="to" value={to} />
              <label className="checks"><span><input type="checkbox" name="lock" defaultChecked /> {t("Also close the books up to {date}", { date: to })}</span></label>
            </Form>
          )}
        </section>
      )}
      {amendable && (
        <section className="card" style={{ marginBottom: 16 }}>
          <h3>{t("Changes after filing")}</h3>
          <p className="muted">{t("VAT was booked in {from} to {to} after its return was filed. File an amendment to move it into the settlement account.", { from: amend.from, to: amend.to })}</p>
          <div className="scroll"><table className="data" style={{ maxWidth: 560 }}><tbody>
            <tr><td>{t("VAT charged")}</td><td className="num" style={right}>{g(amend.output)}</td></tr>
            <tr><td>{t("VAT paid")}</td><td className="num" style={right}>{g(amend.input)}</td></tr>
            <tr><th>{Number(amend.net) < 0 ? t("To reclaim from the tax office") : t("To pay to the tax office")}</th><th className="num" style={right}>{g(amend.net.replace(/^-/, ""))}</th></tr>
          </tbody></table></div>
          <Form action={amendTaxReturnAction} submit={t("File amendment")} confirm={t("File an amended return for {from} to {to}? It can't be changed afterwards.", { from: amend.from, to: amend.to })}>
            <input type="hidden" name="id" value={amend.returnId} />
          </Form>
        </section>
      )}
      {previewError && <p className="badge bad">{previewError}</p>}
      {nothingYet && <p className="muted">{t("The next return can start on {date}.", { date: from })}</p>}

      <h2>{t("Filed returns")}</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Period")}</th><th style={right}>{t("VAT charged")}</th><th style={right}>{t("VAT paid")}</th><th style={right}>{t("To pay")}</th><th>{t("Entry")}</th><th>{t("Filed by")}</th><th>{t("Filed on")}</th></tr></thead>
        <tbody>
          {returns.map((r) => (
            <tr key={r.id}>
              <td>{r.period_from} – {r.period_to} {r.amends_id && <span className="badge">{t("Amendment")}</span>}</td>
              <td className="num" style={right}>{g(r.output_vat)}</td>
              <td className="num" style={right}>{g(r.input_vat)}</td>
              <td className="num" style={right}>{g(r.net)}</td>
              <td><Link href={`/accounting/entries/${r.move_id}`}>{r.move_number}</Link></td>
              <td>{r.created_by ?? ""}</td>
              <td>{r.created_at.slice(0, 10)}</td>
            </tr>
          ))}
          {returns.length === 0 && <tr><td colSpan={7} className="muted">{t("No return filed yet. Filing one moves the period's VAT into the settlement account, which then shows what to pay.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}

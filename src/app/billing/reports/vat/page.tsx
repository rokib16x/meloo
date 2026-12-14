import { vatReport } from "@modules/billing/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function VatPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const now = new Date();
  const from = sp.from || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
  const to = sp.to || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  const r = await orNotFound(vatReport(s, { from, to }));
  const Table = ({ title, rows }: { title: string; rows: { rate: string; base: string; vat: string }[] }) => (
    <>
      <h2>{title}</h2>
      <div className="scroll"><table className="data"><thead><tr><th>{t("VAT rate")}</th><th style={{ textAlign: "right" }}>{t("Taxable amount")}</th><th style={{ textAlign: "right" }}>{t("VAT")}</th></tr></thead>
        <tbody>{rows.map((x) => <tr key={x.rate}><td>{Number(x.rate)}%</td><td className="num" style={{ textAlign: "right" }}>{x.base}</td><td className="num" style={{ textAlign: "right" }}>{x.vat}</td></tr>)}{rows.length === 0 && <tr><td colSpan={3} className="muted">{t("None")}</td></tr>}</tbody></table></div>
    </>
  );
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("VAT") }]} />
      <form className="toolbar" action="/billing/reports/vat">
        <label>{t("From")} <input type="date" name="from" defaultValue={from} /></label>
        <label>{t("To")} <input type="date" name="to" defaultValue={to} /></label>
        <button className="btn ghost" type="submit">{t("Show")}</button>
      </form>
      <Table title={t("Sales (VAT charged)")} rows={r.sales} />
      <Table title={t("Purchases (VAT paid)")} rows={r.purchases} />
      <p><strong>{t("VAT charged {out} − VAT paid {in} = {net} to pay", { out: r.output_vat, in: r.input_vat, net: r.net_payable })}</strong></p>
      <p className="muted">{t("Credit notes reduce the amounts. Cancelled documents are left out.")}</p>
    </main>
  );
}

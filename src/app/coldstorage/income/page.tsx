import { storageIncome } from "@modules/coldstorage/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function IncomePage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const t = await getT();
  const s = await requireSession();
  const year = new Date().getFullYear();
  const from = sp.from || `${year}-01-01`;
  const to = sp.to || `${year}-12-31`;
  const rows = await orNotFound(storageIncome(s, { from, to }));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Cold storage income per client") }]} />
      <form className="toolbar" action="/coldstorage/income">
        <label>{t("From")} <input type="date" name="from" defaultValue={from} /></label>
        <label>{t("To")} <input type="date" name="to" defaultValue={to} /></label>
        <button className="btn ghost" type="submit">{t("Show")}</button>
      </form>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Month")}</th><th>{t("Client")}</th><th style={{ textAlign: "right" }}>{t("Rent")}</th><th style={{ textAlign: "right" }}>{t("By weight")}</th><th style={{ textAlign: "right" }}>{t("Extras")}</th><th style={{ textAlign: "right" }}>{t("Total (before VAT)")}</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.month + r.client_id}><td>{r.month}</td><td>{r.client_name}</td><td className="num" style={{ textAlign: "right" }}>{r.rent}</td><td className="num" style={{ textAlign: "right" }}>{r.weight}</td><td className="num" style={{ textAlign: "right" }}>{r.extras}</td><td className="num" style={{ textAlign: "right" }}>{r.total}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">{t("Nothing billed in this period.")}</td></tr>}</tbody>
      </table></div>
    </main>
  );
}

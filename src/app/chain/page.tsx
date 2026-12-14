import Link from "next/link";
import { franchiseReport, listGroups } from "@modules/chain/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { orNotFound } from "../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function FranchiseReport({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; group?: string; ownership?: string }> }) {
  const sp = await searchParams;
  const t = await getT();
  const s = await requireSession();
  const today = new Date().toISOString().slice(0, 10);
  const from = sp.from || today.slice(0, 8) + "01";
  const to = sp.to || today;
  const ownership = sp.ownership === "company" || sp.ownership === "franchise" ? sp.ownership : undefined;
  const r = await orNotFound(franchiseReport(s, { from, to, groupId: sp.group || undefined, ownership }));
  const groups = await listGroups(s).catch(() => []);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Franchise report") }]} />
      <form className="toolbar" action="/chain">
        <label>{t("From")} <input type="date" name="from" defaultValue={from} /></label>
        <label>{t("To")} <input type="date" name="to" defaultValue={to} /></label>
        {groups.length > 0 && <label>{t("Group")} <select name="group" defaultValue={sp.group ?? ""}><option value="">{t("All outlets")}</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}
        <label>{t("Run by")} <select name="ownership" defaultValue={ownership ?? ""}><option value="">{t("Anyone")}</option><option value="franchise">{t("Franchisees")}</option><option value="company">{t("Company")}</option></select></label>
        <button className="btn ghost" type="submit">{t("Show")}</button>
      </form>
      <div className="grid">
        <section className="card"><h3>{t("Net sales")}</h3><p className="num big-number">{r.totals.net_sales}</p><p className="muted">{t("{n} sales, refunds taken off, before tax", { n: r.totals.orders })}</p></section>
        <section className="card"><h3>{t("Royalty")}</h3><p className="num big-number">{r.totals.royalty}</p></section>
        <section className="card"><h3>{t("Marketing fee")}</h3><p className="num big-number">{r.totals.marketing}</p></section>
      </div>
      <h2>{t("By outlet")}</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Outlet")}</th><th>{t("Run by")}</th><th style={right}>{t("Sales")}</th><th style={right}>{t("Net sales")}</th><th style={right}>{t("Average")}</th><th style={right}>{t("Royalty")}</th><th style={right}>{t("Marketing")}</th><th style={right}>{t("Fees due")}</th></tr></thead>
        <tbody>
          {r.rows.map((x) => (
            <tr key={x.outlet_id}>
              <td>{x.outlet_name} {x.parent_name && <span className="muted">{x.parent_name}</span>}</td>
              <td>{x.ownership === "franchise" ? x.franchisee_name : <span className="badge">{t("Company")}</span>}</td>
              <td className="num" style={right}>{x.orders}</td><td className="num" style={right}><strong>{x.net_sales}</strong></td><td className="num" style={right}>{x.avg_ticket}</td>
              <td className="num" style={right}>{x.royalty}{Number(x.royalty_pct) > 0 && <span className="muted"> {Number(x.royalty_pct)}%</span>}</td>
              <td className="num" style={right}>{x.marketing}{Number(x.marketing_pct) > 0 && <span className="muted"> {Number(x.marketing_pct)}%</span>}</td>
              <td className="num" style={right}><strong>{x.fees}</strong></td>
            </tr>
          ))}
          {r.rows.length === 0 && <tr><td colSpan={8} className="muted">{t("No outlets to show.")}</td></tr>}
        </tbody>
      </table></div>
      {r.by_franchisee.length > 0 && (
        <>
          <h2>{t("By franchisee")}</h2>
          <div className="scroll"><table className="data">
            <thead><tr><th>{t("Franchisee")}</th><th style={right}>{t("Outlets")}</th><th style={right}>{t("Net sales")}</th><th style={right}>{t("Fees due")}</th></tr></thead>
            <tbody>{r.by_franchisee.map((f) => <tr key={f.franchisee_id}><td>{f.franchisee_name}</td><td className="num" style={right}>{f.outlets}</td><td className="num" style={right}>{f.net_sales}</td><td className="num" style={right}><strong>{f.fees}</strong></td></tr>)}</tbody>
          </table></div>
          <p className="muted">{t("To draft an invoice for a period, go to")} <Link href="/chain/royalty">{t("Royalty invoices")}</Link>.</p>
        </>
      )}
    </main>
  );
}

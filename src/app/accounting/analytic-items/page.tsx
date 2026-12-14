import Link from "next/link";
import { analyticItems } from "@modules/accounting/setup";
import { listDimensions } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { groupDigits as g } from "../../ui/format";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const PAGE = 80;

/** Analytic items: every tagged ledger line, one row per tag with its share, income positive and costs negative. */
export default async function AnalyticItemsPage({ searchParams }: { searchParams: Promise<{ dim?: string; tag?: string; from?: string; to?: string; page?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const dims = await orNotFound(listDimensions(s));
  const page = Math.max(Number(sp.page) || 1, 1);
  const r = await orNotFound(analyticItems(s, { dimensionId: sp.dim || undefined, valueId: sp.tag || undefined, from: sp.from, to: sp.to, page, pageSize: PAGE }));
  const pages = Math.max(Math.ceil(r.total / PAGE), 1);
  const keep = Object.fromEntries(Object.entries({ dim: sp.dim, tag: sp.tag, from: sp.from, to: sp.to }).filter(([, v]) => v)) as Record<string, string>;
  const link = (p: number) => `/accounting/analytic-items?${new URLSearchParams({ ...keep, page: String(p) })}`;
  const right = { textAlign: "right" } as const;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Accounting"), href: "/accounting" }, { label: t("Analytic items") }]}>
        <form className="toolbar" action="/accounting/analytic-items">
          <label>{t("Category")} <select name="dim" defaultValue={sp.dim ?? ""}><option value="">{t("All")}</option>{dims.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
          <label>{t("Tag")} <select name="tag" defaultValue={sp.tag ?? ""}><option value="">{t("All")}</option>{dims.flatMap((d) => d.values.map((v) => <option key={v.id} value={v.id}>{d.name}: {v.name}</option>))}</select></label>
          <label>{t("From")} <input type="date" name="from" defaultValue={sp.from ?? ""} /></label>
          <label>{t("To")} <input type="date" name="to" defaultValue={sp.to ?? ""} /></label>
          <button className="btn ghost" type="submit">{t("Show")}</button>
        </form>
      </ControlPanel>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Date")}</th><th>{t("Entry")}</th><th>{t("Tag")}</th><th>{t("Account")}</th><th>{t("Partner")}</th><th>{t("Description")}</th><th style={right}>{t("Share")}</th><th style={right}>{t("Amount")}</th></tr></thead>
        <tbody>
          {r.rows.map((x) => (
            <tr key={`${x.line_id}-${x.dimension}-${x.tag}`}>
              <td>{x.move_date}</td><td className="mono"><Link href={`/accounting/entries/${x.move_id}`}>{x.number}</Link></td>
              <td><span className="chip">{x.dimension}: {x.tag}</span></td><td>{x.account}</td><td>{x.party ?? ""}</td><td>{x.description ?? ""}</td>
              <td className="num" style={right}>{Number(x.share)}%</td><td className="num" style={right}>{g(x.amount)}</td>
            </tr>
          ))}
          {r.rows.length === 0 && <tr><td colSpan={8} className="muted">{t("No tagged lines match.")}</td></tr>}
        </tbody>
        <tfoot><tr><td colSpan={7}><b>{t("Total of all {n} items", { n: r.total })}</b></td><td className="num" style={right}><b>{g(r.amount)}</b></td></tr></tfoot>
      </table></div>
      <p className="muted">{t("page {page} of {pages}", { page, pages })} {page > 1 && <Link href={link(page - 1)}>← {t("Previous")}</Link>} {page < pages && <Link href={link(page + 1)}>{t("Next")} →</Link>}</p>
    </main>
  );
}

import Link from "next/link";
import { journalItems } from "@modules/accounting/review";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";

export const dynamic = "force-dynamic";
const PAGE = 50;

export default async function JournalItemsPage({ searchParams }: { searchParams: Promise<{ q?: string; from?: string; to?: string; page?: string; review?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const page = Math.max(Number(sp.page) || 1, 1);
  const r = await orNotFound(journalItems(s, { q: sp.q, from: sp.from || undefined, to: sp.to || undefined, page, pageSize: PAGE, toReview: sp.review === "1" }));
  const pages = Math.max(Math.ceil(r.total / PAGE), 1);
  const link = (p: number) => `/accounting/items?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.from ? { from: sp.from } : {}), ...(sp.to ? { to: sp.to } : {}), ...(sp.review ? { review: sp.review } : {}), page: String(p) })}`;
  const right = { textAlign: "right" } as const;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Accounting"), href: "/accounting" }, { label: t("Journal items") }]}>
        <form className="toolbar" action="/accounting/items">
          <input name="q" defaultValue={sp.q ?? ""} placeholder={t("Search entry, account, partner or description")} aria-label={t("Search")} style={{ minWidth: 280 }} />
          <label>{t("From")} <input type="date" name="from" defaultValue={sp.from ?? ""} /></label>
          <label>{t("To")} <input type="date" name="to" defaultValue={sp.to ?? ""} /></label>
          <label className="checks"><span><input type="checkbox" name="review" value="1" defaultChecked={sp.review === "1"} /> {t("To review")}</span></label>
          <button className="btn ghost" type="submit">{t("Show")}</button>
        </form>
      </ControlPanel>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Date")}</th><th>{t("Entry")}</th><th>{t("Account")}</th><th>{t("Partner")}</th><th>{t("Description")}</th><th style={right}>{t("Debit")}</th><th style={right}>{t("Credit")}</th></tr></thead>
        <tbody>
          {r.rows.map((x) => (
            <tr key={x.line_id}><td>{x.move_date}</td><td className="mono"><Link href={`/accounting/entries/${x.move_id}`}>{x.number}</Link></td><td><span className="mono">{x.account_code}</span> {x.account_name}</td><td>{x.party_name}</td><td>{x.description ?? x.ref}</td><td className="num" style={right}>{Number(x.debit) ? x.debit : ""}</td><td className="num" style={right}>{Number(x.credit) ? x.credit : ""}</td></tr>
          ))}
          {r.rows.length === 0 && <tr><td colSpan={7} className="muted">{t("Nothing matches.")}</td></tr>}
        </tbody>
        <tfoot><tr><td colSpan={5}><b>{t("Total of all {n} items", { n: r.total })}</b></td><td className="num" style={right}><b>{r.debit}</b></td><td className="num" style={right}><b>{r.credit}</b></td></tr></tfoot>
      </table></div>
      <p className="muted">{t("page {page} of {pages}", { page, pages })} {page > 1 && <Link href={link(page - 1)}>← {t("Previous")}</Link>} {page < pages && <Link href={link(page + 1)}>{t("Next")} →</Link>}</p>
    </main>
  );
}

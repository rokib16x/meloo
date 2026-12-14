import Link from "next/link";
import { listMoves } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function EntriesPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string; journal?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const status = sp.status === "draft" || sp.status === "posted" ? sp.status : undefined;
  const page = Math.max(Number(sp.page) || 1, 1);
  const journalId = /^[0-9a-f-]{36}$/i.test(sp.journal ?? "") ? sp.journal : undefined;
  const { rows, total } = await orNotFound(listMoves(s, { q: sp.q, status, page, journalId }));
  const canAdd = await userCan(s, "accounting.move", "create");
  const pages = Math.max(Math.ceil(total / 25), 1);
  const link = (p: number) => `/accounting/entries?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(status ? { status } : {}), ...(journalId ? { journal: journalId } : {}), page: String(p) })}`;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Journal entries") }]} />
      <form className="toolbar" action="/accounting/entries">
        <input name="q" defaultValue={sp.q ?? ""} placeholder={t("Search number, reference or note")} aria-label={t("Search")} style={{ minWidth: 260 }} />
        <select name="status" defaultValue={status ?? ""} aria-label={t("Status")}>
          <option value="">{t("All")}</option><option value="draft">{t("Drafts")}</option><option value="posted">{t("Posted")}</option>
        </select>
        <button className="btn ghost" type="submit">{t("Search")}</button>
        {canAdd && <Link className="btn" href="/accounting/entries/new">{t("New entry")}</Link>}
      </form>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{t("Number")}</th><th>{t("Date")}</th><th>{t("Journal")}</th><th>{t("Reference")}</th><th>{t("Status")}</th><th style={{ textAlign: "right" }}>{t("Amount")}</th></tr></thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id}>
                <td><Link href={`/accounting/entries/${m.id}`}>{m.number ?? t("Draft")}</Link></td>
                <td>{m.move_date}</td><td>{m.journal_code}</td><td>{m.ref}</td>
                <td><span className={`badge ${m.status === "posted" ? "ok" : "info"}`}>{t(m.status === "posted" ? "Posted" : "Draft")}</span></td>
                <td className="num" style={{ textAlign: "right" }}>{m.total}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={6} className="muted">{t("No entries match.")}</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="muted">{t("{total} entries · page {page} of {pages}", { total, page, pages })} {page > 1 && <Link href={link(page - 1)}>← {t("Previous")}</Link>} {page < pages && <Link href={link(page + 1)}>{t("Next")} →</Link>}</p>
    </main>
  );
}

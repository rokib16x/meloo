import Link from "next/link";
import { listMoves } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { orNotFound, userCan } from "../../ui/can";

export const dynamic = "force-dynamic";

export default async function EntriesPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const status = sp.status === "draft" || sp.status === "posted" ? sp.status : undefined;
  const page = Math.max(Number(sp.page) || 1, 1);
  const { rows, total } = await orNotFound(listMoves(s, { q: sp.q, status, page }));
  const canAdd = await userCan(s, "accounting.move", "create");
  const pages = Math.max(Math.ceil(total / 25), 1);
  const link = (p: number) => `/accounting/entries?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(status ? { status } : {}), page: String(p) })}`;
  return (
    <main>
      <h1>Journal entries</h1>
      <form className="toolbar" action="/accounting/entries">
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Search number, reference or note" aria-label="Search" style={{ minWidth: 260 }} />
        <select name="status" defaultValue={status ?? ""} aria-label="Status">
          <option value="">All</option><option value="draft">Drafts</option><option value="posted">Posted</option>
        </select>
        <button className="btn ghost" type="submit">Search</button>
        {canAdd && <Link className="btn" href="/accounting/entries/new">New entry</Link>}
      </form>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>Number</th><th>Date</th><th>Journal</th><th>Reference</th><th>Status</th><th style={{ textAlign: "right" }}>Amount</th></tr></thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id}>
                <td><Link href={`/accounting/entries/${m.id}`}>{m.number ?? "Draft"}</Link></td>
                <td>{m.move_date}</td><td>{m.journal_code}</td><td>{m.ref}</td>
                <td><span className={`badge ${m.status === "posted" ? "ok" : "info"}`}>{m.status}</span></td>
                <td className="num" style={{ textAlign: "right" }}>{m.total}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={6} className="muted">No entries match.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="muted">{total} entries · page {page} of {pages} {page > 1 && <Link href={link(page - 1)}>← Previous</Link>} {page < pages && <Link href={link(page + 1)}>Next →</Link>}</p>
    </main>
  );
}

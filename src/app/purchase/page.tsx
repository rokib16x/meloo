import Link from "next/link";
import { listPurchaseOrders, type PurchaseStatus } from "@modules/purchase/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";

export const dynamic = "force-dynamic";

const STATUSES: PurchaseStatus[] = ["draft", "confirmed", "received", "done", "cancelled"];
const TONE: Record<PurchaseStatus, string> = { draft: "info", confirmed: "warn", received: "ok", done: "ok", cancelled: "bad" };

export default async function PurchasePage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const LABEL: Record<PurchaseStatus, string> = { draft: t("Draft"), confirmed: t("Confirmed"), received: t("Received"), done: t("Done"), cancelled: t("Cancelled") };
  const status = STATUSES.find((x) => x === sp.status);
  const page = Math.max(Number(sp.page) || 1, 1);
  const { rows, total } = await orNotFound(listPurchaseOrders(s, { q: sp.q, status, page }));
  const canAdd = await userCan(s, "purchase.order", "create");
  const pages = Math.max(Math.ceil(total / 25), 1);
  const link = (p: number) => `/purchase?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(status ? { status } : {}), page: String(p) })}`;
  return (
    <main>
      <h1>{t("Purchase orders")}</h1>
      <form className="toolbar" action="/purchase">
        <input name="q" defaultValue={sp.q ?? ""} placeholder={t("Search number or supplier")} aria-label={t("Search")} style={{ minWidth: 240 }} />
        <select name="status" defaultValue={status ?? ""} aria-label={t("Status")}>
          <option value="">{t("All statuses")}</option>
          {STATUSES.map((x) => (
            <option key={x} value={x}>{LABEL[x]}</option>
          ))}
        </select>
        <button className="btn ghost" type="submit">{t("Search")}</button>
        {canAdd && <Link className="btn" href="/purchase/new">{t("New order")}</Link>}
      </form>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{t("Number")}</th><th>{t("Supplier")}</th><th>{t("Date")}</th><th>{t("Status")}</th><th style={{ textAlign: "right" }}>{t("Total")}</th></tr></thead>
          <tbody>
            {rows.map((o) => (
              <tr key={o.id}>
                <td><Link href={`/purchase/${o.id}`}>{o.number}</Link></td>
                <td>{o.supplier_name}</td>
                <td>{o.order_date}</td>
                <td><span className={`badge ${TONE[o.status]}`}>{LABEL[o.status]}</span></td>
                <td className="num" style={{ textAlign: "right" }}>{o.total}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={5} className="muted">{t("No orders match.")}</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="muted">
        {total === 1 ? t("1 order") : t("{n} orders", { n: total })} · {t("page {page} of {pages}", { page, pages })} {page > 1 && <Link href={link(page - 1)}>← {t("Previous")}</Link>} {page < pages && <Link href={link(page + 1)}>{t("Next")} →</Link>}
      </p>
    </main>
  );
}

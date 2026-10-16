import Link from "next/link";
import { listAllReceipts } from "@modules/purchase_stock/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";

export const dynamic = "force-dynamic";
const STATUSES = ["draft", "done", "cancelled"] as const;

export default async function ReceiptsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const { q, status } = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const st = STATUSES.find((x) => x === status);
  const rows = await orNotFound(listAllReceipts(s, { q, status: st }));
  const label = { draft: t("To receive"), done: t("Done"), cancelled: t("Cancelled") };
  const tone = { draft: "warn", done: "ok", cancelled: "bad" };
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Inventory"), href: "/inventory" }, { label: t("Receipts") }]}>
        <form className="toolbar" action="/inventory/receipts">
          <input name="q" defaultValue={q ?? ""} placeholder={t("Search receipt, order or supplier")} aria-label={t("Search")} style={{ minWidth: 260 }} />
          {st && <input type="hidden" name="status" value={st} />}
          <button className="btn ghost" type="submit">{t("Search")}</button>
        </form>
      </ControlPanel>
      <p className="toolbar">
        <Link href="/inventory/receipts" className={`chip${st ? "" : " on"}`}>{t("All")}</Link>
        {STATUSES.map((x) => <Link key={x} href={`/inventory/receipts?status=${x}`} className={`chip${st === x ? " on" : ""}`}>{label[x]}</Link>)}
      </p>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{t("Reference")}</th><th>{t("Supplier")}</th><th>{t("Source document")}</th><th>{t("Into")}</th><th>{t("Lines")}</th><th>{t("Created")}</th><th>{t("Status")}</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="mono"><Link href={`/purchase/${r.order_id}`}>{r.number}</Link></td>
                <td>{r.supplier_name}</td>
                <td className="mono">{r.order_number}</td>
                <td>{r.location_name}</td>
                <td className="num">{r.line_count}</td>
                <td>{r.created_at.slice(0, 10)}</td>
                <td><span className={`badge ${tone[r.status]}`}>{label[r.status]}</span>{r.late && <span className="badge bad" style={{ marginLeft: 6 }}>{t("Late")}</span>}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={7} className="muted">{t("No receipts yet. Receive goods from a confirmed purchase order.")}</td></tr>}
          </tbody>
        </table>
      </div>
    </main>
  );
}

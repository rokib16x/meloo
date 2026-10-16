import Link from "next/link";
import { listPurchaseOrders, type PurchaseStatus } from "@modules/purchase/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { ControlPanel } from "../ui/kit/control-panel";
import { filterValues, parseSearch, type SearchSpec } from "../ui/kit/search";

export const dynamic = "force-dynamic";

const STATUSES: PurchaseStatus[] = ["draft", "confirmed", "received", "done", "cancelled"];
const TONE: Record<PurchaseStatus, string> = { draft: "info", confirmed: "warn", received: "ok", done: "ok", cancelled: "bad" };
const PAGE = 25;

export default async function PurchasePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const s = await requireSession();
  const t = await getT();
  const LABEL: Record<PurchaseStatus, string> = { draft: t("Request for quotation"), confirmed: t("Purchase order"), received: t("Received"), done: t("Done"), cancelled: t("Cancelled") };
  const spec: SearchSpec = { filters: STATUSES.map((x) => ({ key: `status:${x}`, label: LABEL[x], group: "status" })), groupBy: [], views: ["list"] };
  const state = parseSearch(spec, await searchParams);
  const statuses = filterValues(state, "status").filter((x): x is PurchaseStatus => (STATUSES as string[]).includes(x));
  const { rows, total } = await orNotFound(listPurchaseOrders(s, { q: state.q, statuses, page: state.page, pageSize: PAGE }));
  const canAdd = await userCan(s, "purchase.order", "create");
  const base = "/purchase";
  return (
    <main>
      <ControlPanel
        crumbs={[{ label: t("Purchase orders") }]}
        actions={canAdd && <Link className="btn" href="/purchase/new">{t("New order")}</Link>}
        search={{ base, spec, state, placeholder: t("Search number or supplier") }}
        pager={{ base, state, total, pageSize: PAGE }}
      />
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
    </main>
  );
}

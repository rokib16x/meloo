import Link from "next/link";
import { listOrders } from "@modules/manufacturing/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { ControlPanel } from "../ui/kit/control-panel";
import { ListBanner } from "../ui/kit/dashboard";
import { parseSearch, type SearchSpec } from "../ui/kit/search";

export const dynamic = "force-dynamic";
const PAGE = 25;

export default async function ManufacturingHome({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const spec: SearchSpec = {
    filters: [
      { key: "late", label: t("Late"), group: "when" },
      ...(["draft", "confirmed", "done", "cancelled"] as const).map((k) => ({ key: `state:${k}`, label: { draft: t("Draft"), confirmed: t("Confirmed"), done: t("Done"), cancelled: t("Cancelled") }[k], group: "state" })),
    ],
    groupBy: [],
    views: ["list"],
  };
  const state = parseSearch(spec, raw);
  const states = (["draft", "confirmed", "done", "cancelled"] as const).filter((k) => state.filters.includes(`state:${k}`));
  const [list, draft, confirmed, late, canAdd] = await Promise.all([
    orNotFound(listOrders(s, { q: state.q, states: states.length ? [...states] : undefined, late: state.filters.includes("late"), page: state.page, pageSize: PAGE })),
    listOrders(s, { states: ["draft"], pageSize: 1 }).catch(() => ({ total: 0 })),
    listOrders(s, { states: ["confirmed"], pageSize: 1 }).catch(() => ({ total: 0 })),
    listOrders(s, { late: true, pageSize: 1 }).catch(() => ({ total: 0 })),
    userCan(s, "manufacturing.order", "create"),
  ]);
  const base = "/manufacturing";
  const name = { draft: t("Draft"), confirmed: t("Confirmed"), done: t("Done"), cancelled: t("Cancelled") } as const;
  const tone = { draft: "info", confirmed: "warn", done: "ok", cancelled: "bad" } as const;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Manufacturing orders") }]} actions={canAdd && <Link className="btn" href="/manufacturing/orders/new">{t("New order")}</Link>}
        search={{ base, spec, state, placeholder: t("Search orders or products") }} pager={{ base, state, total: list.total, pageSize: PAGE }} />
      <ListBanner tiles={[
        { label: t("To confirm"), count: draft.total, href: "/manufacturing?f=state%3Adraft", tone: "info" },
        { label: t("To make"), count: confirmed.total, href: "/manufacturing?f=state%3Aconfirmed", tone: "warn" },
        { label: t("Late"), count: late.total, href: "/manufacturing?f=late", tone: "warn" },
      ]} />
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Order")}</th><th>{t("Product")}</th><th style={{ textAlign: "right" }}>{t("Quantity")}</th><th>{t("Where")}</th><th>{t("Planned")}</th><th>{t("Deadline")}</th><th>{t("Status")}</th></tr></thead>
        <tbody>
          {list.rows.map((o) => <tr key={o.id}><td><Link href={`/manufacturing/orders/${o.id}`}>{o.number}</Link></td><td>{o.product_name} <span className="muted">{o.sku}</span></td><td className="num" style={{ textAlign: "right" }}>{Number(o.qty)}</td><td>{o.location_name}</td><td>{o.scheduled_date ?? ""}</td><td>{o.deadline ?? ""}</td><td><span className={`badge ${tone[o.state]}`}>{name[o.state]}</span></td></tr>)}
          {list.rows.length === 0 && <tr><td colSpan={7} className="muted">{t("No orders yet.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}

import Link from "next/link";
import { listSubscriptions, subscriptionStats } from "@modules/subscriptions/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { ControlPanel } from "../ui/kit/control-panel";
import { KpiStrip } from "../ui/kit/dashboard";
import { parseSearch, type SearchSpec } from "../ui/kit/search";

export const dynamic = "force-dynamic";
const PAGE = 25;

export default async function SubscriptionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const spec: SearchSpec = {
    filters: [
      { key: "active", label: t("Active"), group: "state" }, { key: "paused", label: t("Paused"), group: "state" }, { key: "draft", label: t("Draft"), group: "state" }, { key: "closed", label: t("Closed"), group: "state" },
      { key: "due", label: t("Due to bill"), group: "bill" }, { key: "failing", label: t("Failed to bill"), group: "bill" },
    ],
    groupBy: [],
    views: ["list"],
  };
  const state = parseSearch(spec, raw);
  const states = (["active", "paused", "draft", "closed"] as const).filter((k) => state.filters.includes(k));
  const [stats, list, canAdd] = await orNotFound(Promise.all([
    subscriptionStats(s),
    listSubscriptions(s, { q: state.q, states: states.length ? [...states] : ["active", "paused", "draft"], due: state.filters.includes("due"), failing: state.filters.includes("failing"), page: state.page, pageSize: PAGE }),
    userCan(s, "subscriptions.subscription", "create"),
  ]));
  const base = "/subscriptions";
  const every = (n: number, u: string) => (n === 1 ? t(u === "week" ? "every week" : u === "month" ? "every month" : "every year") : t(u === "week" ? "every {n} weeks" : u === "month" ? "every {n} months" : "every {n} years", { n }));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Subscriptions") }]} actions={canAdd && <Link className="btn" href="/subscriptions/new">{t("New subscription")}</Link>}
        search={{ base, spec, state, placeholder: t("Search subscriptions, customers") }} pager={{ base, state, total: list.total, pageSize: PAGE }} />
      <KpiStrip items={[
        { label: t("Active"), value: String(stats.active), href: "/subscriptions?f=active" },
        { label: t("Monthly recurring revenue"), value: stats.mrr },
        { label: t("New this month"), value: String(stats.newThisMonth) },
        { label: t("Closed this month"), value: String(stats.closedThisMonth), tone: stats.closedThisMonth ? "warn" : undefined },
        { label: t("Due to bill"), value: String(stats.due), href: "/subscriptions?f=due", tone: stats.due ? "warn" : undefined },
        { label: t("Failed to bill"), value: String(stats.failing), href: "/subscriptions?f=failing", tone: stats.failing ? "bad" : undefined },
      ]} />
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Subscription")}</th><th>{t("Customer")}</th><th>{t("Plan")}</th><th>{t("Status")}</th><th>{t("Next invoice")}</th><th className="num">{t("Each period")}</th><th className="num">{t("Per month")}</th></tr></thead>
        <tbody>
          {list.rows.map((r) => (
            <tr key={r.id}>
              <td><Link href={`/subscriptions/${r.id}`}>{r.number}</Link></td><td>{r.customer_name}</td><td>{r.plan_name} <span className="muted">{every(r.interval_count, r.interval_unit)}</span></td>
              <td><span className={`badge ${r.state === "active" ? "ok" : r.state === "paused" ? "warn" : ""}`}>{t(r.state === "active" ? "Active" : r.state === "paused" ? "Paused" : r.state === "draft" ? "Draft" : "Closed")}</span>{r.last_error && <span className="badge bad" title={r.last_error}>{t("Failed to bill")}</span>}</td>
              <td>{r.state === "active" || r.state === "paused" ? r.next_invoice_date : ""}</td><td className="num">{r.amount}</td><td className="num">{r.state === "active" ? r.mrr : ""}</td>
            </tr>
          ))}
          {list.rows.length === 0 && <tr><td colSpan={7} className="muted">{t("No subscriptions match.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}

import Link from "next/link";
import { alertCounts, listAlerts, type AlertStage } from "@modules/quality/alerts";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { KpiStrip } from "../../ui/kit/dashboard";

export const dynamic = "force-dynamic";
const STAGES: AlertStage[] = ["new", "in_progress", "solved"];

export default async function AlertsPage({ searchParams }: { searchParams: Promise<{ stage?: string; mine?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const stage = STAGES.find((x) => x === sp.stage);
  const mine = sp.mine === "1";
  const [counts, list, canAdd] = await orNotFound(Promise.all([alertCounts(s), listAlerts(s, { stages: stage ? [stage] : ["new", "in_progress"], mine, pageSize: 100 }), userCan(s, "quality.alert", "create")]));
  const label = { new: t("New"), in_progress: t("In progress"), solved: t("Solved") };
  const tone = { new: "bad", in_progress: "warn", solved: "ok" } as const;
  const prio = [t("Low"), t("Normal"), t("High"), t("Urgent")];
  const q = (extra: Record<string, string>) => `/quality/alerts?${new URLSearchParams({ ...(mine ? { mine: "1" } : {}), ...extra })}`;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Quality"), href: "/quality" }, { label: t("Alerts") }]} actions={canAdd && <Link className="btn" href="/quality/alerts/new">{t("New alert")}</Link>} />
      <KpiStrip items={[
        { label: t("New"), value: String(counts.new), href: q({ stage: "new" }), tone: counts.new ? "bad" : undefined },
        { label: t("In progress"), value: String(counts.in_progress), href: q({ stage: "in_progress" }), tone: counts.in_progress ? "warn" : undefined },
        { label: t("Solved (30 days)"), value: String(counts.solved30), href: q({ stage: "solved" }) },
      ]} />
      <p className="toolbar">
        <Link href={q({})} className={`chip${stage ? "" : " on"}`}>{t("Open")}</Link>
        {STAGES.map((x) => <Link key={x} href={q({ stage: x })} className={`chip${stage === x ? " on" : ""}`}>{label[x]}</Link>)}
        <Link href={mine ? `/quality/alerts${stage ? `?stage=${stage}` : ""}` : q({ ...(stage ? { stage } : {}), mine: "1" })} className={`chip${mine ? " on" : ""}`}>{t("Assigned to me")}</Link>
      </p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Alert")}</th><th>{t("Product")}</th><th>{t("Priority")}</th><th>{t("Assigned to")}</th><th>{t("Stage")}</th></tr></thead>
        <tbody>
          {list.rows.map((a) => (
            <tr key={a.id}><td><Link href={`/quality/alerts/${a.id}`}>{a.title}</Link> <span className="muted">{a.number}</span></td><td>{a.product_name ?? ""}{a.lot_code ? ` · ${a.lot_code}` : ""}</td><td>{prio[a.priority]}</td><td>{a.assignee_name ?? <span className="muted">{t("Unassigned")}</span>}</td><td><span className={`badge ${tone[a.stage]}`}>{label[a.stage]}</span></td></tr>
          ))}
          {list.rows.length === 0 && <tr><td colSpan={5} className="muted">{t("No alerts here.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}

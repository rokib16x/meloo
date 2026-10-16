import Link from "next/link";
import { listApplicants, listOpenings, listStages, recruitmentStats, type ApplicantRow } from "@modules/recruitment/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { ControlPanel } from "../ui/kit/control-panel";
import { KpiStrip } from "../ui/kit/dashboard";
import { parseSearch, type SearchSpec } from "../ui/kit/search";
import { KanbanDnd } from "../ui/kit/kanban-dnd";
import { dragApplicantAction, moveApplicantAction } from "./actions";

export const dynamic = "force-dynamic";
const PAGE = 25;
const stars = (n: number) => "★".repeat(n) + "☆".repeat(3 - n);

export default async function RecruitmentPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const spec: SearchSpec = {
    filters: [{ key: "active", label: t("In the running"), group: "state" }, { key: "hired", label: t("Hired"), group: "state" }, { key: "refused", label: t("Refused"), group: "state" }],
    groupBy: [],
    views: ["kanban", "list"],
  };
  const state = parseSearch(spec, raw);
  const openingId = typeof raw.opening === "string" ? raw.opening : undefined;
  const states = (["active", "hired", "refused"] as const).filter((k) => state.filters.includes(k));
  const [stats, stages, openings, canAdd, canWork] = await orNotFound(Promise.all([recruitmentStats(s), listStages(s), listOpenings(s), userCan(s, "recruitment.applicant", "create"), userCan(s, "recruitment.applicant", "write")]));
  const list = await orNotFound(listApplicants(s, { q: state.q, openingId, states: states.length ? [...states] : ["active"], page: state.view === "list" ? state.page : 1, pageSize: state.view === "list" ? PAGE : 500 }));
  const base = "/recruitment";
  const opening = openings.find((o) => o.id === openingId);
  const card = (r: ApplicantRow) => <Link href={`/recruitment/${r.id}`}><b>{r.name}</b></Link>;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Recruitment"), href: base }, ...(opening ? [{ label: opening.name }] : [])]} actions={canAdd && <Link className="btn" href="/recruitment/new">{t("New applicant")}</Link>}
        search={{ base, spec, state, placeholder: t("Search applicants, positions") }} pager={state.view === "list" ? { base, state, total: list.total, pageSize: PAGE } : undefined} views={{ base, spec, state }} />
      <KpiStrip items={[
        { label: t("Open positions to fill"), value: String(stats.unfilled), href: "/recruitment/openings" },
        { label: t("In the running"), value: String(stats.active), href: "/recruitment?f=active" },
        { label: t("Hired (30 days)"), value: String(stats.hiredLast30), href: "/recruitment?f=hired" },
        { label: t("Average days to hire"), value: stats.avgDaysToHire ?? "—" },
      ]} />
      {state.view === "list" ? (
        <div className="scroll"><table className="data">
          <thead><tr><th>{t("Applicant")}</th><th>{t("Position")}</th><th>{t("Stage")}</th><th>{t("Priority")}</th><th>{t("Applied")}</th><th>{t("Status")}</th></tr></thead>
          <tbody>
            {list.rows.map((r) => <tr key={r.id}><td>{card(r)} <span className="muted">{r.number}</span></td><td>{r.opening_name}</td><td>{r.stage_name}</td><td>{stars(r.priority)}</td><td>{r.applied_on}</td><td><span className={`badge ${r.state === "hired" ? "ok" : r.state === "refused" ? "bad" : ""}`}>{r.state === "hired" ? t("Hired") : r.state === "refused" ? t("Refused") : t("In the running")}</span></td></tr>)}
            {list.rows.length === 0 && <tr><td colSpan={6} className="muted">{t("No applicants match.")}</td></tr>}
          </tbody>
        </table></div>
      ) : (
        <KanbanDnd move={dragApplicantAction}>
          {stages.map((st, i) => {
            const items = list.rows.filter((r) => r.stage_id === st.id);
            return (
              <section className="kcol" key={st.id} aria-label={st.name} data-col={st.id}>
                <header><b>{st.name}</b><span>{items.length}</span></header>
                {items.map((r) => (
                  <article className="kcard lead" key={r.id} data-card={canWork && r.state === "active" ? r.id : undefined} draggable={canWork && r.state === "active"}>
                    {card(r)}
                    <span className="muted">{r.opening_name} · {r.number}</span>
                    <span className="muted">{stars(r.priority)}{r.expected_salary ? ` · ${r.expected_salary}` : ""}</span>
                    {canWork && r.state === "active" && (
                      <span className="kmove">
                        {i > 0 && !stages[i - 1]!.is_hired && <form action={moveApplicantAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="stageId" value={stages[i - 1]!.id} /><button aria-label={t("Move to the previous stage")} title={stages[i - 1]!.name}>‹</button></form>}
                        {i < stages.length - 1 && !stages[i + 1]!.is_hired && <form action={moveApplicantAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="stageId" value={stages[i + 1]!.id} /><button aria-label={t("Move to the next stage")} title={stages[i + 1]!.name}>›</button></form>}
                      </span>
                    )}
                  </article>
                ))}
              </section>
            );
          })}
        </KanbanDnd>
      )}
    </main>
  );
}

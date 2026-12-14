import Link from "next/link";
import { listApplicants, listOpenings, listRefuseReasons, listStages, type ApplicantRow, type KanbanState } from "@modules/recruitment/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { AllCheck, RowCheck, Selectable } from "../../ui/kit/list-selection";
import { filterValues, parseSearch, termValues, type SearchSpec } from "../../ui/kit/search";
import { KanbanDnd } from "../../ui/kit/kanban-dnd";
import { dragApplicantAction, moveApplicantAction, refuseApplicantBulk, setKanbanStateAction } from "../actions";

export const dynamic = "force-dynamic";
const PAGE = 40;
const stars = (n: number) => "★".repeat(n) + "☆".repeat(3 - n);
const KSTATES: KanbanState[] = ["normal", "done", "waiting", "blocked"];

/** Applications: a board by stage (drag a card to move it) or a list with grouping; smart search as in the reference. */
export default async function Applications({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const openingId = typeof raw.opening === "string" ? raw.opening : undefined;
  const [stages, openings, reasons, canAdd, canWork] = await orNotFound(Promise.all([
    listStages(s), listOpenings(s), listRefuseReasons(s), userCan(s, "recruitment.applicant", "create"), userCan(s, "recruitment.applicant", "write"),
  ]));
  const KLABEL: Record<KanbanState, string> = { normal: t("In progress"), done: t("Ready for next stage"), waiting: t("Waiting"), blocked: t("Blocked") };
  const spec: SearchSpec = {
    filters: [
      { key: "mine", label: t("My applications"), group: "who" }, { key: "unassigned", label: t("Unassigned"), group: "who" },
      { key: "active", label: t("In progress"), group: "state" }, { key: "hired", label: t("Hired"), group: "state" }, { key: "refused", label: t("Refused"), group: "state" },
      ...KSTATES.filter((k) => k !== "normal").map((k) => ({ key: `k:${k}`, label: KLABEL[k], group: "kanban" })),
      { key: "available", label: t("Directly available"), group: "avail" },
      ...reasons.map((r) => ({ key: `reason:${r.id}`, label: r.name, group: "reason" })),
    ],
    fields: [
      { key: "name", label: t("Applicant") }, { key: "email", label: t("Email") }, { key: "job", label: t("Job position") }, { key: "department", label: t("Department") },
      { key: "recruiter", label: t("Recruiter") }, { key: "stage", label: t("Stage") }, { key: "tag", label: t("Tag") },
    ],
    groupBy: [{ key: "job", label: t("Job position") }, { key: "stage", label: t("Stage") }, { key: "recruiter", label: t("Recruiter") }, { key: "reason", label: t("Refuse reason") }, { key: "month", label: t("Applied in") }],
    views: ["kanban", "list"],
    defaults: ["active"],
  };
  const state = parseSearch(spec, raw);
  const has = (k: string) => state.filters.includes(k);
  const states = (["active", "hired", "refused"] as const).filter((k) => has(k));
  const firstStage = stages.find((x) => !x.is_hired)?.id;
  const board = state.view !== "list";
  const grouped = !board && !!state.groupBy;
  const list = await orNotFound(listApplicants(s, {
    q: state.q, openingId, states: states.length ? [...states] : undefined, stageId: raw.new === "1" ? firstStage : undefined,
    mine: has("mine"), unassigned: has("unassigned"), kanbanStates: filterValues(state, "k") as KanbanState[], available: has("available"), refuseReasonIds: filterValues(state, "reason"),
    names: termValues(state, "name"), emails: termValues(state, "email"), jobs: termValues(state, "job"), departments: termValues(state, "department"),
    recruiters: termValues(state, "recruiter"), stages: termValues(state, "stage"), tags: termValues(state, "tag"),
    page: board || grouped ? 1 : state.page, pageSize: board || grouped ? 500 : PAGE,
  }));
  // The position stays in the address when the search changes.
  const base = openingId ? `/recruitment/applications?opening=${openingId}` : "/recruitment/applications";
  const opening = openings.find((o) => o.id === openingId);
  const status = (r: ApplicantRow) => (r.state === "hired" ? <span className="badge ok">{t("Hired")}</span> : r.state === "refused" ? <span className="badge bad" title={r.refuse_reason ?? undefined}>{t("Refused")}</span> : null);
  const dot = (r: ApplicantRow) => (
    canWork && r.state === "active" ? (
      <details className="kdot-pick">
        <summary className={`kdot ${r.kanban_state}`} aria-label={KLABEL[r.kanban_state]} title={KLABEL[r.kanban_state]} />
        <div className="kdot-menu">{KSTATES.map((k) => (
          <form key={k} action={setKanbanStateAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="state" value={k} /><button type="submit"><i className={`kdot ${k}`} />{KLABEL[k]}</button></form>
        ))}</div>
      </details>
    ) : <i className={`kdot ${r.kanban_state}`} title={KLABEL[r.kanban_state]} />
  );
  const groupOf = (r: ApplicantRow) => ({ job: r.opening_name, stage: r.stage_name, recruiter: r.recruiter_name ?? t("Unassigned"), reason: r.refuse_reason_name ?? "—", month: r.applied_on.slice(0, 7) } as Record<string, string>)[state.groupBy ?? ""] ?? "";
  const groups = grouped ? [...new Set(list.rows.map(groupOf))].sort().map((g) => ({ name: g, rows: list.rows.filter((r) => groupOf(r) === g) })) : [{ name: "", rows: list.rows }];
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Job positions"), href: "/recruitment" }, { label: opening ? opening.name : t("Applications") }]}
        actions={canAdd && <Link className="btn" href={`/recruitment/new${openingId ? `?opening=${openingId}` : ""}`}>{t("New")}</Link>}
        search={{ base, spec, state, placeholder: t("Search applicants") }} pager={!board && !grouped ? { base, state, total: list.total, pageSize: PAGE } : undefined} views={{ base, spec, state }} />
      {list.rows.length === 0 && !board ? (
        <div className="empty-teach">
          <h3>{t("No applications match this search.")}</h3>
          <p className="muted">{t("Add applicants to a job position, then move them through the stages. Ready, waiting and blocked show on each card.")}</p>
        </div>
      ) : board ? (
        <KanbanDnd move={dragApplicantAction}>
          {stages.map((st, i) => {
            const items = list.rows.filter((r) => r.stage_id === st.id);
            return (
              <section className="kcol" key={st.id} aria-label={st.name} data-col={st.id} data-color={st.color ?? undefined}>
                <header><b>{st.name}</b><span>{items.length}</span></header>
                {items.map((r) => (
                  <article className="kcard lead" key={r.id} data-card={canWork && r.state === "active" ? r.id : undefined} draggable={canWork && r.state === "active"}>
                    <Link href={`/recruitment/${r.id}`}><b>{r.name}</b></Link>
                    <span className="muted">{r.opening_name}</span>
                    {r.tags.length > 0 && <span className="job-tags">{r.tags.map((g) => <span key={g} className="badge info">{g}</span>)}</span>}
                    <span className="kfoot">
                      <span className="stars" aria-label={t("Evaluation")}>{stars(r.priority)}</span>
                      {status(r)}
                      {r.state === "active" && r.days_in_stage > 0 && <span className="muted small" title={t("Days in this stage")}>{t("{n}d", { n: r.days_in_stage })}</span>}
                      <span className="kfoot-end">{r.recruiter_name && <span className="avatar-xs" title={r.recruiter_name}>{r.recruiter_name.slice(0, 1)}</span>}{dot(r)}</span>
                    </span>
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
      ) : (
        <Selectable ids={list.rows.map((r) => r.id)} actions={canWork ? reasons.map((r) => ({ label: t("Refuse: {reason}", { reason: r.name }), run: refuseApplicantBulk.bind(null, r.id), menu: true })) : []}>
          <div className="scroll"><table className="data">
            <thead><tr><AllCheck /><th>{t("Applicant")}</th><th>{t("Applied on")}</th><th>{t("Email")}</th><th>{t("Job position")}</th><th>{t("Stage")}</th><th>{t("State")}</th><th>{t("Evaluation")}</th><th>{t("Tags")}</th><th>{t("Recruiter")}</th></tr></thead>
            <tbody>
              {groups.flatMap((g) => [
                ...(grouped ? [<tr className="ghead" key={`g-${g.name}`}><td colSpan={10}>{g.name} ({g.rows.length})</td></tr>] : []),
                ...g.rows.map((r) => (
                  <tr key={r.id} data-id={r.id}>
                    <RowCheck id={r.id} />
                    <td><Link href={`/recruitment/${r.id}`}>{r.name}</Link> {status(r)}</td>
                    <td>{r.applied_on}</td><td>{r.email ?? ""}</td><td>{r.opening_name}</td><td>{r.stage_name}</td>
                    <td><span className="app-row">{dot(r)}{r.state === "active" ? KLABEL[r.kanban_state] : ""}</span></td>
                    <td className="stars">{stars(r.priority)}</td>
                    <td>{r.tags.join(", ")}</td><td>{r.recruiter_name ?? ""}</td>
                  </tr>
                )),
              ])}
            </tbody>
          </table></div>
        </Selectable>
      )}
      {grouped && list.total > list.rows.length && <p className="muted">{t("Showing the first {n} of {total}. Narrow the search to see the rest.", { n: list.rows.length, total: list.total })}</p>}
    </main>
  );
}

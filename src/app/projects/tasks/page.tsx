import Link from "next/link";
import { listProjects, listStages, listTasks, taskBoard, type TaskFilter, type TaskRow } from "@modules/projects/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { parseSearch, type SearchSpec } from "../../ui/kit/search";
import { KanbanDnd } from "../../ui/kit/kanban-dnd";
import { dragTaskAction } from "../actions";
import { userCan } from "../../ui/can";

export const dynamic = "force-dynamic";
const PAGE = 25;
const stars = (n: number) => "★".repeat(n) + "☆".repeat(3 - n);

export default async function TasksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const canMove = await userCan(s, "projects.task", "write");
  const spec: SearchSpec = {
    filters: [
      { key: "mine", label: t("My tasks"), group: "who" }, { key: "unassigned", label: t("Unassigned"), group: "who" },
      { key: "overdue", label: t("Overdue"), group: "when" }, { key: "high", label: t("High priority"), group: "when" },
      { key: "state:open", label: t("Open"), group: "state" }, { key: "state:done", label: t("Done"), group: "state" }, { key: "state:cancelled", label: t("Cancelled"), group: "state" },
    ],
    groupBy: [],
    views: ["list", "kanban"],
  };
  const state = parseSearch(spec, raw);
  const has = (k: string) => state.filters.includes(k);
  const states = (["open", "done", "cancelled"] as const).filter((k) => has(`state:${k}`));
  const projectId = typeof raw.project === "string" ? raw.project : undefined;
  const filter: TaskFilter = { q: state.q, projectId, mine: has("mine"), unassigned: has("unassigned"), overdue: has("overdue"), priority: has("high") ? 2 : undefined, states: states.length ? [...states] : ["open"], sort: "priority" };
  const base = "/projects/tasks";
  const [projects] = await Promise.all([orNotFound(listProjects(s, { pageSize: 200 }))]);
  const project = projectId ? projects.rows.find((p) => p.id === projectId) : undefined;
  let list: { rows: TaskRow[]; total: number } = { rows: [], total: 0 };
  let board: Awaited<ReturnType<typeof taskBoard>> = [];
  let stages: Awaited<ReturnType<typeof listStages>> = [];
  if (state.view === "list") list = await orNotFound(listTasks(s, { ...filter, page: state.page, pageSize: PAGE }));
  else { board = await orNotFound(taskBoard(s, filter)); stages = board.map((c) => c.stage); }
  void stages;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Projects"), href: "/projects" }, { label: project ? project.name : t("Tasks") }]}
        search={{ base, spec, state, placeholder: t("Search tasks") }} pager={state.view === "list" ? { base, state, total: list.total, pageSize: PAGE } : undefined} views={{ base, spec, state }} />
      {state.view === "list" ? (
        <div className="scroll"><table className="data">
          <thead><tr><th>{t("Task")}</th><th>{t("Project")}</th><th>{t("Stage")}</th><th>{t("Assigned to")}</th><th>{t("Deadline")}</th><th>{t("Priority")}</th><th style={{ textAlign: "right" }}>{t("Hours")}</th></tr></thead>
          <tbody>
            {list.rows.map((x) => <tr key={x.id}><td><Link href={`/projects/tasks/${x.id}`}>{x.title}</Link> <span className="muted">{x.number}</span> {x.state !== "open" && <span className="badge">{x.state === "done" ? t("Done") : t("Cancelled")}</span>}</td><td>{x.project_name}</td><td>{x.stage_name}</td><td>{x.assignee_name ?? ""}</td><td>{x.deadline ? (x.overdue ? <span className="badge bad">{x.deadline}</span> : x.deadline) : ""}</td><td>{stars(x.priority)}</td><td className="num" style={{ textAlign: "right" }}>{x.hours_logged}{x.planned_hours ? ` / ${x.planned_hours}` : ""}</td></tr>)}
            {list.rows.length === 0 && <tr><td colSpan={7} className="muted">{t("No tasks match.")}</td></tr>}
          </tbody>
        </table></div>
      ) : (
        <KanbanDnd move={dragTaskAction}>
          {board.map((c) => (
            <section className="kcol" key={c.stage.id} aria-label={c.stage.name} data-col={c.stage.id} data-color={c.stage.color ?? undefined}>
              <header><b>{c.stage.name}</b><span>{c.tasks.length}</span></header>
              {c.tasks.map((x) => <article className="kcard lead" key={x.id} data-card={canMove && x.state === "open" ? x.id : undefined} draggable={canMove && x.state === "open"}><Link href={`/projects/tasks/${x.id}`}><b>{x.title}</b></Link><span className="muted">{x.project_name}</span><span className="muted">{x.assignee_name ?? t("Unassigned")}{x.deadline ? ` · ${x.deadline}` : ""}</span></article>)}
              {c.tasks.length === 0 && <p className="muted">{t("Nothing here.")}</p>}
            </section>
          ))}
        </KanbanDnd>
      )}
    </main>
  );
}

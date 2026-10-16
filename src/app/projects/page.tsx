import Link from "next/link";
import { listProjects } from "@modules/projects/service";
import { listTasks } from "@modules/projects/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { ControlPanel } from "../ui/kit/control-panel";
import { ListBanner } from "../ui/kit/dashboard";
import { parseSearch, searchHref, type SearchSpec } from "../ui/kit/search";

export const dynamic = "force-dynamic";
const PAGE = 24;

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const s = await requireSession();
  const t = await getT();
  const spec: SearchSpec = {
    filters: [
      { key: "mine", label: t("My projects"), group: "who" },
      { key: "state:active", label: t("Open"), group: "state" }, { key: "state:closed", label: t("Closed"), group: "state" },
    ],
    groupBy: [],
    views: ["kanban", "list"],
  };
  const state = parseSearch(spec, await searchParams);
  const has = (k: string) => state.filters.includes(k);
  const wantState = has("state:closed") && !has("state:active") ? "closed" : has("state:active") && !has("state:closed") ? "active" : has("state:closed") ? undefined : "active";
  const [{ rows, total }, mine, late, canAdd] = await Promise.all([
    orNotFound(listProjects(s, { q: state.q, state: wantState, mine: has("mine"), page: state.page, pageSize: PAGE })),
    listTasks(s, { mine: true, states: ["open"], pageSize: 1 }).catch(() => ({ total: 0 })),
    listTasks(s, { overdue: true, states: ["open"], pageSize: 1 }).catch(() => ({ total: 0 })),
    userCan(s, "projects.project", "create"),
  ]);
  const base = "/projects";
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Projects") }]} actions={canAdd && <Link className="btn" href="/projects/new">{t("New project")}</Link>}
        search={{ base, spec, state, placeholder: t("Search projects or customers") }} pager={{ base, state, total, pageSize: PAGE }} views={{ base, spec, state }} />
      <ListBanner tiles={[
        { label: t("My open tasks"), count: mine.total, href: "/projects/tasks?f=mine%2Cstate%3Aopen", tone: "info" },
        { label: t("Overdue tasks"), count: late.total, href: "/projects/tasks?f=overdue", tone: "warn" },
      ]} />
      {state.view === "kanban" ? (
        <div className="dgrid">
          {rows.map((p) => (
            <Link key={p.id} href={`/projects/${p.id}`} className="dcard" style={{ color: "inherit" }}>
              <h3>{p.name}</h3>
              <p className="muted">{p.number}{p.customer_name ? ` · ${p.customer_name}` : ""}{p.state === "closed" ? ` · ${t("Closed")}` : ""}</p>
              <div className="figs">
                <div className="fig"><span>{t("Open tasks")}</span><b>{p.open_tasks}</b></div>
                <div className="fig"><span>{t("Hours logged")}</span><b>{p.hours_logged}</b></div>
                {p.billable && Number(p.unbilled_amount) > 0 && <div className="fig"><span>{t("Not invoiced yet")}</span><b>{p.unbilled_amount}</b></div>}
              </div>
            </Link>
          ))}
          {rows.length === 0 && <p className="muted">{t("No projects yet.")}</p>}
        </div>
      ) : (
        <div className="scroll"><table className="data">
          <thead><tr><th>{t("Project")}</th><th>{t("Customer")}</th><th>{t("Manager")}</th><th style={{ textAlign: "right" }}>{t("Open tasks")}</th><th style={{ textAlign: "right" }}>{t("Hours logged")}</th><th style={{ textAlign: "right" }}>{t("Not invoiced yet")}</th></tr></thead>
          <tbody>
            {rows.map((p) => <tr key={p.id}><td><Link href={`/projects/${p.id}`}>{p.name}</Link> <span className="muted">{p.number}</span> {p.state === "closed" && <span className="badge">{t("Closed")}</span>}</td><td>{p.customer_name ?? ""}</td><td>{p.manager_name ?? ""}</td><td className="num" style={{ textAlign: "right" }}>{p.open_tasks}</td><td className="num" style={{ textAlign: "right" }}>{p.hours_logged}</td><td className="num" style={{ textAlign: "right" }}>{p.billable ? p.unbilled_amount : ""}</td></tr>)}
            {rows.length === 0 && <tr><td colSpan={6} className="muted">{t("No projects yet.")}</td></tr>}
          </tbody>
        </table></div>
      )}
      <p className="muted">{void searchHref}</p>
    </main>
  );
}

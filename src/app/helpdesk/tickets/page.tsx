import Link from "next/link";
import { listStages, listTeams, listTickets, type TicketFilter, type TicketRow } from "@modules/helpdesk/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { parseSearch, type SearchSpec } from "../../ui/kit/search";
import { KanbanDnd } from "../../ui/kit/kanban-dnd";
import { dragTicketAction, moveTicketAction } from "../actions";

export const dynamic = "force-dynamic";
const PAGE = 25;
const stars = (n: number) => "★".repeat(n) + "☆".repeat(3 - n);

export default async function TicketsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const spec: SearchSpec = {
    filters: [
      { key: "mine", label: t("My tickets"), group: "who" }, { key: "unassigned", label: t("Unassigned"), group: "who" },
      { key: "urgent", label: t("Urgent"), group: "level" }, { key: "sla", label: t("Failing their promise"), group: "level" },
      { key: "open", label: t("Open"), group: "state" }, { key: "closed", label: t("Closed"), group: "state" },
    ],
    groupBy: [],
    views: ["list", "kanban"],
  };
  const state = parseSearch(spec, raw);
  const has = (k: string) => state.filters.includes(k);
  const teamId = typeof raw.team === "string" ? raw.team : undefined;
  const filter: TicketFilter = { q: state.q, teamId, mine: has("mine"), unassigned: has("unassigned"), priority: has("urgent") ? 3 : undefined, slaFailing: has("sla"), open: has("open") || (!has("closed") && !has("sla")), closed: has("closed"), sort: "due" };
  const [stages, teams, canAdd, canWork] = await orNotFound(Promise.all([listStages(s), listTeams(s), userCan(s, "helpdesk.ticket", "create"), userCan(s, "helpdesk.ticket", "write")]));
  const list = await orNotFound(listTickets(s, { ...filter, page: state.view === "list" ? state.page : 1, pageSize: state.view === "list" ? PAGE : 500 }));
  const base = "/helpdesk/tickets";
  const team = teams.find((x) => x.id === teamId);
  const badge = (x: TicketRow["response_status"], label: string) => (x === "none" || x === "ok" ? null : <span className={`badge ${x === "met" ? "ok" : x === "at_risk" ? "warn" : "bad"}`}>{label}</span>);
  const sla = (r: TicketRow) => <>{badge(r.response_status, r.response_status === "met" ? t("Answered in time") : r.response_status === "at_risk" ? t("Answer due soon") : r.response_status === "missed" ? t("Answered late") : t("Answer overdue"))} {badge(r.resolution_status, r.resolution_status === "met" ? t("Solved in time") : r.resolution_status === "at_risk" ? t("Solution due soon") : r.resolution_status === "missed" ? t("Solved late") : t("Solution overdue"))}</>;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Helpdesk"), href: "/helpdesk" }, { label: team ? team.name : t("Tickets") }]} actions={canAdd && <Link className="btn" href="/helpdesk/tickets/new">{t("New ticket")}</Link>}
        search={{ base, spec, state, placeholder: t("Search tickets, customers") }} pager={state.view === "list" ? { base, state, total: list.total, pageSize: PAGE } : undefined} views={{ base, spec, state }} />
      {state.view === "list" ? (
        <div className="scroll"><table className="data">
          <thead><tr><th>{t("Ticket")}</th><th>{t("Customer")}</th><th>{t("Team")}</th><th>{t("Stage")}</th><th>{t("Assigned to")}</th><th>{t("Priority")}</th><th>{t("Promise")}</th></tr></thead>
          <tbody>
            {list.rows.map((r) => <tr key={r.id}><td><Link href={`/helpdesk/tickets/${r.id}`}>{r.subject}</Link> <span className="muted">{r.number}</span></td><td>{r.customer_name ?? ""}</td><td>{r.team_name}</td><td>{r.stage_name}</td><td>{r.assignee_name ?? <span className="muted">{t("Unassigned")}</span>}</td><td>{stars(r.priority)}</td><td>{sla(r)}</td></tr>)}
            {list.rows.length === 0 && <tr><td colSpan={7} className="muted">{t("No tickets match.")}</td></tr>}
          </tbody>
        </table></div>
      ) : (
        <KanbanDnd move={dragTicketAction}>
          {stages.map((st, i) => (
            <section className="kcol" key={st.id} aria-label={st.name} data-col={st.id} data-color={st.color ?? undefined}>
              <header><b>{st.name}</b><span>{list.rows.filter((r) => r.stage_id === st.id).length}</span></header>
              {list.rows.filter((r) => r.stage_id === st.id).map((r) => (
                <article className="kcard lead" key={r.id} data-card={canWork ? r.id : undefined} draggable={canWork}>
                  <Link href={`/helpdesk/tickets/${r.id}`}><b>{r.subject}</b></Link>
                  <span className="muted">{r.number}{r.customer_name ? ` · ${r.customer_name}` : ""}</span>
                  <span className="muted">{stars(r.priority)} · {r.assignee_name ?? t("Unassigned")}</span>
                  <span>{sla(r)}</span>
                  {canWork && (
                    <span className="kmove">
                      {i > 0 && <form action={moveTicketAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="stageId" value={stages[i - 1]!.id} /><button aria-label={t("Move to the previous stage")} title={stages[i - 1]!.name}>‹</button></form>}
                      {i < stages.length - 1 && <form action={moveTicketAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="stageId" value={stages[i + 1]!.id} /><button aria-label={t("Move to the next stage")} title={stages[i + 1]!.name}>›</button></form>}
                    </span>
                  )}
                </article>
              ))}
            </section>
          ))}
        </KanbanDnd>
      )}
    </main>
  );
}

import Link from "next/link";
import { crmStats, leadSummary, listLeads, listStages, pipelineBoard, type LeadFilter, type LeadGroup, type LeadRow } from "@modules/crm/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { ControlPanel } from "../ui/kit/control-panel";
import { ListBanner } from "../ui/kit/dashboard";
import { parseSearch, searchHref, type SearchSpec } from "../ui/kit/search";
import { KanbanDnd } from "../ui/kit/kanban-dnd";
import { QuickAdd, StarPick } from "../ui/kit/quick-add";
import { dragStageAction, moveStageAction, quickDealAction, setPriorityAction } from "./actions";
import { groupDigits } from "../ui/format";

export const dynamic = "force-dynamic";
const PAGE = 25;

/** How the open deals in a column stand against their expected close date: late, due within a week, later, or no date. */
function dueMix(leads: LeadRow[]) {
  const today = new Date().toISOString().slice(0, 10);
  const week = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const n = { bad: 0, warn: 0, ok: 0, none: 0 };
  for (const l of leads) n[!l.expected_close ? "none" : l.expected_close < today ? "bad" : l.expected_close <= week ? "warn" : "ok"]++;
  return n;
}

export default async function CrmPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const s = await requireSession();
  const t = await getT();
  const spec: SearchSpec = {
    filters: [
      { key: "mine", label: t("My deals"), group: "who" }, { key: "unassigned", label: t("Unassigned"), group: "who" }, { key: "high", label: t("High priority"), group: "who" },
      { key: "kind:lead", label: t("Leads"), group: "kind" }, { key: "kind:opportunity", label: t("Opportunities"), group: "kind" },
      { key: "state:open", label: t("Open"), group: "state" }, { key: "state:won", label: t("Won"), group: "state" }, { key: "state:lost", label: t("Lost"), group: "state" },
    ],
    groupBy: [{ key: "stage", label: t("Stage") }, { key: "owner", label: t("Salesperson") }, { key: "team", label: t("Team") }, { key: "month", label: t("Expected close") }, { key: "source", label: t("Source") }, { key: "state", label: t("Result") }],
    views: ["kanban", "list", "graph"],
  };
  const state = parseSearch(spec, await searchParams);
  const has = (k: string) => state.filters.includes(k);
  const kinds = ["lead", "opportunity"].filter((k) => has(`kind:${k}`));
  const states = (["open", "won", "lost"] as const).filter((k) => has(`state:${k}`));
  const filter: LeadFilter = { q: state.q, mine: has("mine"), unassigned: has("unassigned"), priority: has("high") ? 2 : undefined, kind: kinds.length === 1 ? (kinds[0] as "lead" | "opportunity") : undefined, states: states.length ? [...states] : state.view === "kanban" ? undefined : ["open"] };
  const [canAdd, stats, stages] = await Promise.all([userCan(s, "crm.lead", "create"), orNotFound(crmStats(s)), orNotFound(listStages(s))]);
  const base = "/crm";
  const LABEL = (g: string, key: string) => (g === "state" ? ({ open: t("Open"), won: t("Won"), lost: t("Lost") } as Record<string, string>)[key] ?? key : key);

  let board: Awaited<ReturnType<typeof pipelineBoard>> = [];
  let list: { rows: LeadRow[]; total: number } = { rows: [], total: 0 };
  let summary: Awaited<ReturnType<typeof leadSummary>> = [];
  if (state.view === "kanban") board = await orNotFound(pipelineBoard(s, filter));
  else if (state.view === "list") list = await orNotFound(listLeads(s, { ...filter, page: state.page, pageSize: PAGE }));
  else summary = await orNotFound(leadSummary(s, (state.groupBy || "stage") as LeadGroup, filter));
  const groupBy = state.groupBy || "stage";

  const card = (l: LeadRow, idx: number, col: typeof board) => {
    const here = stages.findIndex((x) => x.id === l.stage_id);
    return (
      <article className="kcard lead" key={l.id} data-card={canAdd ? l.id : undefined} draggable={canAdd}>
        <Link href={`/crm/leads/${l.id}`}><b>{l.name}</b></Link>
        {l.contact_display && <span>{l.contact_display}</span>}
        <span className="amt">{groupDigits(l.expected_revenue)}</span>
        <span className="muted">{l.probability}% · <StarPick id={l.id} value={l.priority} action={setPriorityAction} disabled={!canAdd} /></span>
        {l.tags.length > 0 && <span className="tags">{l.tags.map((x) => <i className="chip" key={x}>{x}</i>)}</span>}
        <span className="muted">{l.owner_name ?? t("Unassigned")}{l.expected_close ? ` · ${l.expected_close}` : ""}</span>
        {canAdd && (
          <span className="kmove">
            {here > 0 && <form action={moveStageAction}><input type="hidden" name="id" value={l.id} /><input type="hidden" name="stageId" value={stages[here - 1]!.id} /><button aria-label={t("Move to the previous stage")} title={stages[here - 1]!.name}>‹</button></form>}
            {here >= 0 && here < stages.length - 1 && <form action={moveStageAction}><input type="hidden" name="id" value={l.id} /><input type="hidden" name="stageId" value={stages[here + 1]!.id} /><button aria-label={t("Move to the next stage")} title={stages[here + 1]!.name}>›</button></form>}
          </span>
        )}
        {void idx}{void col}
      </article>
    );
  };

  return (
    <main>
      <ControlPanel
        crumbs={[{ label: t("Pipeline") }]}
        actions={canAdd && <Link className="btn" href="/crm/new">{t("New")}</Link>}
        search={{ base, spec, state, placeholder: t("Search deals, contacts, companies") }}
        pager={state.view === "list" ? { base, state, total: list.total, pageSize: PAGE } : undefined}
        views={{ base, spec, state }}
      />
      <ListBanner
        tiles={[
          { label: t("Open deals"), count: stats.openDeals, href: searchHref(base, state, { filters: ["kind:opportunity", "state:open"], view: "kanban" }), tone: "info" },
          { label: t("New leads"), count: stats.newLeads, href: searchHref(base, state, { filters: ["kind:lead", "state:open"], view: "list" }), tone: "warn" },
          { label: t("My open deals"), count: stats.mineOpen, href: searchHref(base, state, { filters: ["mine", "state:open"], view: "kanban" }), tone: "ok" },
        ]}
        kpis={[
          { label: t("Expected revenue"), value: stats.openRevenue },
          { label: t("Forecast (weighted)"), value: stats.forecast },
          { label: t("Won this month"), value: stats.wonRevenueThisMonth },
          ...(stats.winRate !== null ? [{ label: t("Win rate"), value: `${stats.winRate}%` }] : []),
        ]}
      />

      {state.view === "kanban" && (
        <KanbanDnd move={dragStageAction}>
          {board.filter((c) => !state.filters.some((f) => f.startsWith("state:")) || true).map((c) => (
            <section className="kcol" key={c.stage.id} aria-label={c.stage.name} data-col={c.stage.id} data-color={c.stage.color ?? undefined}>
              <header><b>{c.stage.name} <span className="muted">({c.count})</span></b><span className="num">{groupDigits(c.revenue)}</span>{canAdd && <QuickAdd action={quickDealAction} fields={{ stageId: c.stage.id }} placeholder={t("Deal name")} extra={<input name="contactName" placeholder={t("Contact")} aria-label={t("Contact")} />} />}</header>
              {c.count > 0 && (() => { const m = dueMix(c.leads); return <div className="kprog" title={t("{late} late, {soon} due this week", { late: m.bad, soon: m.warn })}>{(["ok", "warn", "bad"] as const).map((k) => m[k] > 0 && <i key={k} className={k} style={{ width: `${(m[k] / c.leads.length) * 100}%` }} />)}</div>; })()}
              {c.leads.map((l, i) => card(l, i, board))}
              {c.count === 0 && <p className="muted">{t("Nothing here.")}</p>}
              {c.count > 0 && <span className="muted">{t("Forecast")}: {groupDigits(c.weighted)}</span>}
            </section>
          ))}
        </KanbanDnd>
      )}

      {state.view === "list" && (
        <div className="scroll">
          <table className="data">
            <thead><tr><th>{t("Deal")}</th><th>{t("Contact")}</th><th>{t("Stage")}</th><th>{t("Salesperson")}</th><th>{t("Expected close")}</th><th style={{ textAlign: "right" }}>{t("Expected revenue")}</th><th style={{ textAlign: "right" }}>%</th><th style={{ textAlign: "right" }}>{t("Score")}</th></tr></thead>
            <tbody>
              {list.rows.map((l) => (
                <tr key={l.id}>
                  <td><Link href={`/crm/leads/${l.id}`}>{l.name}</Link> <span className="muted">{l.number}</span> {l.state !== "open" && <span className={`badge ${l.state === "won" ? "ok" : "bad"}`}>{l.state === "won" ? t("Won") : t("Lost")}</span>}</td>
                  <td>{l.contact_display ?? ""}</td>
                  <td>{l.kind === "lead" ? <span className="badge info">{t("Lead")}</span> : l.stage_name}</td>
                  <td>{l.owner_name ?? ""}</td>
                  <td>{l.expected_close ?? ""}</td>
                  <td className="num" style={{ textAlign: "right" }}>{groupDigits(l.expected_revenue)}</td>
                  <td className="num" style={{ textAlign: "right" }}>{Number(l.probability)}</td>
                  <td className="num" style={{ textAlign: "right" }}>{l.score || ""}</td>
                </tr>
              ))}
              {list.rows.length === 0 && <tr><td colSpan={8} className="muted">{t("Nothing matches.")}</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {state.view === "graph" && (
        <div className="card">
          <h3>{t("Expected revenue by {group}", { group: spec.groupBy.find((g) => g.key === groupBy)?.label.toLowerCase() ?? "" })}</h3>
          <div className="bars">
            {summary.map((x) => {
              const max = Math.max(...summary.map((y) => Number(y.revenue)), 1);
              return (
                <div className="brow" key={x.key}>
                  <span>{LABEL(groupBy, x.key)}</span>
                  <span className="bar" style={{ width: `${(Number(x.revenue) / max) * 100}%` }} />
                  <span className="num" style={{ textAlign: "right" }}>{x.revenue} · {x.count}</span>
                </div>
              );
            })}
            {summary.length === 0 && <p className="muted">{t("Nothing matches.")}</p>}
          </div>
        </div>
      )}
    </main>
  );
}

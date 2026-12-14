import Link from "next/link";
import { listProjects, listTasks, listTime, weekGrid } from "@modules/projects/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { currentTimer } from "@modules/projects/timer";
import { Elapsed } from "../../ui/kit/elapsed";
import { logTimeAction, deleteTimeAction, discardTimerAction, startTimerAction, stopTimerAction } from "../actions";
import { DeleteForm, RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

const mondayOf = (d: Date) => { const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x; };
const iso = (d: Date) => d.toISOString().slice(0, 10);

export default async function TimePage({ searchParams }: { searchParams: Promise<{ week?: string; project?: string; task?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const start = /^\d{4}-\d{2}-\d{2}$/.test(sp.week ?? "") ? iso(mondayOf(new Date(sp.week + "T00:00:00Z"))) : iso(mondayOf(new Date()));
  const shift = (n: number) => { const d = new Date(start + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
  const [grid, projects, canLog] = await orNotFound(Promise.all([weekGrid(s, start), listProjects(s, { state: "active", pageSize: 200 }), userCan(s, "projects.timesheet", "create")]));
  const timer = canLog ? await currentTimer(s) : null;
  const mine = await listTime(s, { mine: true, from: start, to: shift(6), pageSize: 100 });
  const tasks = sp.project ? (await listTasks(s, { projectId: sp.project, states: ["open", "done"], pageSize: 200 })).rows : [];
  const today = iso(new Date());
  const right = { textAlign: "right" } as const;
  const dayName = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", timeZone: "UTC" });
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Projects"), href: "/projects" }, { label: t("My timesheet") }]}>
        <div className="toolbar"><Link className="btn ghost" href={`/projects/time?week=${shift(-7)}`}>← {t("Previous week")}</Link><strong>{start} → {shift(6)}</strong><Link className="btn ghost" href={`/projects/time?week=${shift(7)}`}>{t("Next week")} →</Link><Link href="/projects/time">{t("This week")}</Link></div>
      </ControlPanel>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Project")}</th><th>{t("Task")}</th>{grid.days.map((d) => <th key={d} style={right}>{dayName(d)}</th>)}<th style={right}>{t("Total")}</th></tr></thead>
        <tbody>
          {grid.rows.map((r) => <tr key={`${r.project_id}${r.task_id ?? ""}`}><td>{r.project_name}</td><td>{r.task_title ?? <span className="muted">{t("General work")}</span>}</td>{r.days.map((h, i) => <td key={i} className="num" style={right}>{Number(h) ? h : ""}</td>)}<td className="num" style={right}>{r.total}</td></tr>)}
          {grid.rows.length === 0 && <tr><td colSpan={10} className="muted">{t("No hours logged this week.")}</td></tr>}
          <tr className="ghead"><td colSpan={2}>{t("Total")}</td>{grid.dayTotals.map((h, i) => <td key={i} className="num" style={right}>{Number(h) ? h : ""}</td>)}<td className="num" style={right}>{grid.total}</td></tr>
        </tbody>
      </table></div>
      {canLog && (
        <div className={`card timer${timer ? " live" : ""}`} style={{ maxWidth: 620, marginTop: 12 }}>
          <h3>{t("Timer")}</h3>
          {timer ? (
            <div className="timer-row">
              <span className="shop-clock"><Elapsed since={timer.started_at} /></span>
              <span>{timer.project_name}{timer.task_title ? ` · ${timer.task_title}` : ""}{timer.description ? ` · ${timer.description}` : ""}</span>
              <form action={stopTimerAction}><button className="btn" type="submit">{t("Stop and log")}</button></form>
              <form action={discardTimerAction}><button className="btn ghost" type="submit">{t("Discard")}</button></form>
            </div>
          ) : sp.project ? (
            <Form action={startTimerAction} submit={t("Start timer")}>
              <input type="hidden" name="projectId" value={sp.project} />
              <label>{t("Task (optional)")}<select name="taskId" defaultValue={sp.task ?? ""}><option value="">{t("General work")}</option>{tasks.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</select></label>
              <label>{t("What did you do?")}<input name="description" /></label>
            </Form>
          ) : <p className="muted">{t("Choose a project below, then start the timer.")}</p>}
        </div>
      )}
      {canLog && (
        <div className="card" style={{ maxWidth: 620, marginTop: 12 }}>
          <h3>{t("Log hours")}</h3>
          <form action="/projects/time" className="inline-row" style={{ marginBottom: 8 }}>
            <input type="hidden" name="week" value={start} />
            <select name="project" defaultValue={sp.project ?? ""} aria-label={t("Project")}><option value="">{t("Choose a project…")}</option>{projects.rows.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <button className="btn ghost" type="submit">{t("Choose")}</button>
          </form>
          {sp.project && (
            <Form action={logTimeAction} submit={t("Log hours")}>
              <input type="hidden" name="projectId" value={sp.project} />
              <label>{t("Task (optional)")}<select name="taskId"><option value="">{t("General work")}</option>{tasks.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</select></label>
              <label>{t("Date")}<input name="workDate" type="date" defaultValue={today} required /></label>
              <label>{t("Hours")}<input name="hours" inputMode="decimal" required placeholder="1.5" /></label>
              <label>{t("What did you do?")}<input name="description" /></label>
            </Form>
          )}
        </div>
      )}
      {mine.rows.length > 0 && (
        <>
          <h2>{t("This week's entries")}</h2>
          <div className="scroll"><table className="data"><tbody>{mine.rows.map((h) => <tr key={h.id}><td>{h.work_date}</td><td>{h.project_name}</td><td>{h.task_title ?? ""}</td><td>{h.description ?? ""}</td><td className="num" style={right}>{h.hours}</td><td>{h.invoice_id ? <span className="badge ok">{t("Invoiced")}</span> : <RowMenu><DeleteForm action={deleteTimeAction} label={t("Remove")} confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={h.id} /></DeleteForm></RowMenu>}</td></tr>)}</tbody></table></div>
        </>
      )}
    </main>
  );
}

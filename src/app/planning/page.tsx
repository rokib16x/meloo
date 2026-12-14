import { CardPlacer } from "./card-placer";
import Link from "next/link";
import { listRoles, listSlots, listTemplates, scheduleLoad, type LoadRow, type SlotRow } from "@modules/planning/service";
import { listEmployees } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { Form } from "../ui/form";
import { ControlPanel } from "../ui/kit/control-panel";
import { parseSearch, termValues, type SearchSpec } from "../ui/kit/search";
import { AddDialog, EditDialog, RowMenu } from "@/app/ui/kit/dialogs";
import { leaveColor } from "../hr/leave/colors";
import { applyTemplateAction, claimSlotAction, copyWeekAction, deleteSlotAction, publishWeekAction, releaseShiftAction } from "./actions";
import { ShiftForm } from "./shift-form";

export const dynamic = "force-dynamic";

type Scale = "day" | "week" | "month";
const DAY = 86400_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const mondayOf = (d: string) => addDays(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));
const hm = (iso: string) => new Date(iso).toISOString().slice(11, 16);
const dayOf = (iso: string) => new Date(iso).toISOString().slice(0, 10);

/** The period a scale shows around a day: that day, its week (Monday first) or its month. */
function period(scale: Scale, day: string): { from: string; to: string; prev: string; next: string } {
  if (scale === "day") return { from: day, to: day, prev: addDays(day, -1), next: addDays(day, 1) };
  if (scale === "week") { const m = mondayOf(day); return { from: m, to: addDays(m, 6), prev: addDays(m, -7), next: addDays(m, 7) }; }
  const first = `${day.slice(0, 7)}-01`;
  const next = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 1)).toISOString().slice(0, 10);
  const prev = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 2, 1)).toISOString().slice(0, 10);
  return { from: first, to: addDays(next, -1), prev, next };
}

/**
 * The schedule: one row per person (or role) across a day, week or month, open shifts on top, each person's planned hours against what they
 * can work. Shifts are coloured by role; striped ones are drafts staff can't see yet. A shift opens a small card to edit, remove, take or give back.
 */
export default async function PlanningPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const today = new Date().toISOString().slice(0, 10);
  const day = typeof raw.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.day) && !Number.isNaN(Date.parse(raw.day)) ? raw.day : today;
  const scale: Scale = raw.scale === "day" || raw.scale === "month" ? raw.scale : "week";
  const p = period(scale, day);
  const spec: SearchSpec = {
    filters: [
      { key: "open", label: t("Open shifts"), group: "who" }, { key: "mine", label: t("My shifts"), group: "who" },
      { key: "draft", label: t("Draft"), group: "status" }, { key: "published", label: t("Published"), group: "status" },
      { key: "attention", label: t("Needs attention"), group: "attention" },
    ],
    fields: [{ key: "employee", label: t("Employee") }, { key: "role", label: t("Role") }],
    groupBy: [{ key: "employee", label: t("Employee") }, { key: "role", label: t("Role") }],
    views: ["gantt", "list"],
  };
  const state = parseSearch(spec, raw);
  const on = (k: string) => state.filters.includes(k);
  const [canPlan, roles] = await orNotFound(Promise.all([userCan(s, "planning.slot", "create"), listRoles(s, true)]));
  const slots = await orNotFound(listSlots(s, {
    from: p.from, to: p.to, openOnly: on("open") && !on("mine"), mine: on("mine") && !on("open"),
    statuses: (["draft", "published"] as const).filter((k) => on(k)), attention: on("attention"),
    employees: termValues(state, "employee"), roles: termValues(state, "role"), pageSize: 1000,
  }));
  // The service stops at 1000 shifts; say so rather than leave the end of the period looking empty.
  const capped = slots.length >= 1000;
  const [load, employees, templates] = canPlan
    ? await Promise.all([scheduleLoad(s, p.from, p.to), listEmployees(s, { state: "active", pageSize: 500 }).then((r) => r.rows), listTemplates(s)])
    : [[] as LoadRow[], [], []];
  const base = `/planning?day=${p.from}&scale=${scale}`;
  const nav = (d: string, sc: Scale = scale) => {
    const q = new URLSearchParams(Object.entries(raw).flatMap(([k, v]) => (k === "day" || k === "scale" || v === undefined ? [] : (Array.isArray(v) ? v : [v]).map((x) => [k, x]))));
    q.set("day", d); q.set("scale", sc);
    return `/planning?${q}`;
  };
  const days = Array.from({ length: Math.round((Date.parse(p.to) - Date.parse(p.from)) / DAY) + 1 }, (_, i) => addDays(p.from, i));
  const roleColor = (x: SlotRow) => (x.role_color == null ? "var(--n-400)" : leaveColor(x.role_color));

  // Rows: open shifts first, then people (planners see everyone active, so empty rows show who is free) or roles.
  const byRole = state.groupBy === "role";
  type Row = { key: string; label: string; slots: SlotRow[]; load?: LoadRow };
  const rows: Row[] = [];
  if (byRole) {
    for (const r of roles) { const list = slots.filter((x) => x.role_id === r.id); if (list.length || r.is_active) rows.push({ key: r.id, label: r.name, slots: list }); }
    const none = slots.filter((x) => !x.role_id);
    if (none.length) rows.push({ key: "none", label: t("No role"), slots: none });
  } else {
    rows.push({ key: "open", label: t("Open shifts"), slots: slots.filter((x) => !x.employee_id) });
    const narrowed = on("open") || on("mine") || on("attention") || termValues(state, "employee").length > 0 || termValues(state, "role").length > 0;
    const people = new Map<string, Row>();
    if (!narrowed) for (const l of load) people.set(l.employee_id, { key: l.employee_id, label: l.employee_name, slots: [], load: l });
    for (const x of slots.filter((y) => y.employee_id)) {
      const r = people.get(x.employee_id!) ?? { key: x.employee_id!, label: x.employee_name ?? "", slots: [], load: load.find((l) => l.employee_id === x.employee_id) };
      r.slots.push(x); people.set(x.employee_id!, r);
    }
    rows.push(...[...people.values()].sort((a, b) => a.label.localeCompare(b.label)));
  }

  const shiftCard = async (x: SlotRow) => (
    <details className={`gpill${x.status === "draft" ? " draft" : ""}`} key={x.id} style={{ ["--pill" as string]: roleColor(x) }}>
      <summary title={x.note ?? undefined}>
        <span className="num">{hm(x.starts_at)}–{hm(x.ends_at)}</span>
        {x.role_name && <span>{x.role_name}</span>}
        {byRole && <span>{x.employee_name ?? t("Open")}</span>}
        {x.conflict && <span className="gwarn" title={t(x.conflict)} aria-label={t(x.conflict)}>!</span>}
        {x.series_id && <span aria-label={t("Repeats")} title={t("Repeats")}>↻</span>}
      </summary>
      <div className="gcard">
        <b>{x.employee_name ?? t("Open shift")}</b>
        <span className="muted">{dayOf(x.starts_at)} · {hm(x.starts_at)}–{hm(x.ends_at)} · {t("{n} h", { n: Number(x.hours) })}</span>
        {x.role_name && <span>{x.role_name}</span>}
        {x.note && <span className="muted">{x.note}</span>}
        <span><span className={`badge ${x.status === "published" ? "ok" : ""}`}>{x.status === "published" ? t("Published") : t("Draft")}</span>{x.conflict && <span className="badge warn" style={{ marginLeft: 4 }}>{t(x.conflict)}</span>}</span>
        <div className="toolbar">
          {canPlan && <EditDialog title={t("Shift")} label={t("Edit")}>{await ShiftForm({ slot: x, employees, roles, day })}</EditDialog>}
          {canPlan && <Form action={deleteSlotAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={x.id} /></Form>}
          {canPlan && x.series_id && <Form action={deleteSlotAction} submit={t("Delete this and later repeats")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={x.id} /><input type="hidden" name="following" value="1" /></Form>}
          {!canPlan && !x.employee_id && <Form action={claimSlotAction} submit={t("Take it")} className=""><input type="hidden" name="id" value={x.id} /></Form>}
          {x.user_id === s.userId && x.allow_release && Date.parse(x.starts_at) > Date.now() && <Form action={releaseShiftAction} submit={t("Give it back")} className="" tone="ghost"><input type="hidden" name="id" value={x.id} /></Form>}
        </div>
      </div>
    </details>
  );

  const rowHead = (r: Row) => {
    const planned = r.load ? Number(r.load.hours) : r.slots.reduce((a, x) => a + Number(x.hours), 0);
    const cap = r.load ? Number(r.load.capacity) : 0;
    const pct = cap > 0 ? Math.min(planned / cap, 1.5) : 0;
    return (
      <th scope="row" className="ghead-cell">
        <span className="gname">{r.label}</span>
        {r.key !== "open" && <span className="ghours num" title={cap ? t("{h} of {cap} hours planned", { h: planned, cap }) : undefined}>{t("{n} h", { n: Math.round(planned * 100) / 100 })}</span>}
        {r.load && cap > 0 && <span className={`gload${planned > cap ? " over" : ""}`} aria-hidden="true"><i style={{ width: `${Math.min(pct, 1) * 100}%` }} /></span>}
      </th>
    );
  };

  const label = scale === "day" ? p.from : scale === "week" ? `${p.from} → ${p.to}` : p.from.slice(0, 7);
  const hours = Array.from({ length: 24 }, (_, h) => h);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Schedule") }]} search={{ base, spec, state, placeholder: t("Search shifts") }} views={{ base, spec, state }}
        actions={canPlan ? <>
          <AddDialog title={t("New shift")} trigger={t("New")} where="top">{await ShiftForm({ employees, roles, day: p.from })}</AddDialog>
          <Form action={publishWeekAction} submit={t("Publish")} className=""><input type="hidden" name="from" value={p.from} /><input type="hidden" name="to" value={p.to} /></Form>
          <RowMenu>
            {scale === "week" && <Form action={copyWeekAction} submit={t("Copy previous week")} className="" tone="ghost"><input type="hidden" name="from" value={addDays(p.from, -7)} /><input type="hidden" name="to" value={p.from} /></Form>}
            {templates.length > 0 && <EditDialog title={t("Add shifts from a template")} label={t("Add shifts from a template")}>
              <Form action={applyTemplateAction} submit={t("Add the shifts")}>
                <label>{t("Template")}<select name="templateId" required>{templates.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.start_time}–{x.end_time}{x.role_name ? `, ${x.role_name}` : ""})</option>)}</select></label>
                <label>{t("Who")}<select name="employeeId"><option value="">{t("Nobody (open shift)")}</option>{employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
                <div className="form-2"><label>{t("From")}<input type="date" name="from" required defaultValue={p.from} /></label><label>{t("To")}<input type="date" name="to" required defaultValue={p.to} /></label></div>
                <fieldset><legend>{t("On these days")}</legend>
                  {[[1, t("Mon")], [2, t("Tue")], [3, t("Wed")], [4, t("Thu")], [5, t("Fri")], [6, t("Sat")], [0, t("Sun")]].map(([n, l]) => <label key={n} className="inline"><input type="checkbox" name="weekday" value={n} defaultChecked={n !== 5 && n !== 6} /> {l}</label>)}
                </fieldset>
              </Form>
            </EditDialog>}
            <Link role="menuitem" href="/planning/setup">{t("Roles and templates")}</Link>
          </RowMenu>
        </> : undefined} />
      <div className="gnav">
        <Link className="btn ghost small" href={nav(p.prev)} aria-label={t("Earlier")}>←</Link>
        <Link className="btn ghost small" href={nav(p.next)} aria-label={t("Later")}>→</Link>
        <Link className="btn ghost small" href={nav(today)}>{t("Today")}</Link>
        <span className="seg" role="group" aria-label={t("Scale")}>
          {([["day", t("Day")], ["week", t("Week")], ["month", t("Month")]] as const).map(([k, l]) => <Link key={k} href={nav(p.from, k)} className={scale === k ? "on" : ""} aria-current={scale === k ? "true" : undefined}>{l}</Link>)}
        </span>
        <b className="gperiod">{label}</b>
      </div>
      {state.view === "list" ? (
        slots.length === 0 ? <p className="muted">{t("No shifts in this period.")}</p> : (
          <div className="scroll"><table className="data">
            <thead><tr><th>{t("Who")}</th><th>{t("Role")}</th><th>{t("Day")}</th><th>{t("Time")}</th><th className="num">{t("Hours")}</th><th>{t("Status")}</th><th>{t("Note")}</th></tr></thead>
            <tbody>
              {(state.groupBy ? [...new Set(slots.map((x) => (byRole ? x.role_name ?? t("No role") : x.employee_name ?? t("Open shifts"))))].sort() : [""]).flatMap((g) => {
                const list = state.groupBy ? slots.filter((x) => (byRole ? x.role_name ?? t("No role") : x.employee_name ?? t("Open shifts")) === g) : slots;
                return [
                  ...(state.groupBy ? [<tr className="ghead" key={`g-${g}`}><td colSpan={7}>{g} ({list.length})</td></tr>] : []),
                  ...list.map((x) => (
                    <tr key={x.id}>
                      <td>{x.employee_name ?? <span className="muted">{t("Open shift")}</span>}</td><td>{x.role_name ?? ""}</td><td>{dayOf(x.starts_at)}</td>
                      <td className="num">{hm(x.starts_at)}–{hm(x.ends_at)}</td><td className="num">{Number(x.hours)}</td>
                      <td><span className={`badge ${x.status === "published" ? "ok" : ""}`}>{x.status === "published" ? t("Published") : t("Draft")}</span>{x.conflict && <span className="badge warn" style={{ marginLeft: 4 }}>{t(x.conflict)}</span>}</td>
                      <td className="muted">{x.note ?? ""}</td>
                    </tr>
                  )),
                ];
              })}
            </tbody>
          </table></div>
        )
      ) : (
        <div className="scroll gantt-wrap">
          <table className={`gantt scale-${scale}`}>
            <thead><tr><th className="ghead-cell">{byRole ? t("Role") : t("Schedule")}</th>
              {scale === "day"
                ? hours.map((h) => <th key={h} className="num">{String(h).padStart(2, "0")}</th>)
                : days.map((d) => <th key={d} className={d === today ? "today" : undefined}>{scale === "week" ? <>{t(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(`${d}T00:00:00Z`).getUTCDay()]!)} {d.slice(8)}</> : d.slice(8)}</th>)}
            </tr></thead>
            <tbody>
              {await Promise.all(rows.map(async (r) => (
                <tr key={r.key} className={r.key === "open" ? "gopen" : undefined}>
                  {rowHead(r)}
                  {scale === "day" ? (
                    <td colSpan={24} className="gtrack">
                      {await Promise.all(r.slots.map(async (x) => {
                        const start = Math.max(Date.parse(x.starts_at), Date.parse(`${p.from}T00:00:00Z`));
                        const end = Math.min(Date.parse(x.ends_at), Date.parse(`${p.from}T00:00:00Z`) + DAY);
                        const left = ((start - Date.parse(`${p.from}T00:00:00Z`)) / DAY) * 100;
                        return <div key={x.id} className="gpos" style={{ left: `${left}%`, width: `${Math.max(((end - start) / DAY) * 100, 4)}%` }}>{await shiftCard(x)}</div>;
                      }))}
                    </td>
                  ) : days.map((d) => (
                    <td key={d} className={d === today ? "today" : undefined}>{Promise.all(r.slots.filter((x) => dayOf(x.starts_at) === d).map(shiftCard))}</td>
                  ))}
                </tr>
              )))}
            </tbody>
          </table>
          {rows.length <= 1 && slots.length === 0 && (
            <div className="empty-teach">
              <h3>{t("No shifts in this period")}</h3>
              <p className="muted">{canPlan ? t("Add a shift with New, or copy the previous week. Shifts stay drafts until you publish them.") : t("Your planner hasn't published any shifts for this period yet.")}</p>
            </div>
          )}
        </div>
      )}
      {capped && <p className="error">{t("Only the first 1000 shifts are shown. Narrow the search or use a shorter period.")}</p>}
      <p className="muted small">{t("Times are shown in UTC.")}</p>
      <CardPlacer />
    </main>
  );
}

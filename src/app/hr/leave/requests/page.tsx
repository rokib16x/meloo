import Link from "next/link";
import { listLeave, listLeaveTypes, type LeaveRow } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../../ui/form";
import { orNotFound, userCan } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { AllCheck, RowCheck, Selectable } from "../../../ui/kit/list-selection";
import { filterValues, parseSearch, termValues, type SearchSpec } from "../../../ui/kit/search";
import { approveLeaveBulk, decideLeaveAction } from "../../actions";
import { leaveColor } from "../colors";

export const dynamic = "force-dynamic";
const PAGE = 40;
type State = LeaveRow["state"];

/** Every time off request this person may see, with the reference's filters: waiting for me, my team, missing document, by status. */
export default async function LeaveRequests({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const [types, canDecide, hr] = await orNotFound(Promise.all([listLeaveTypes(s, true), userCan(s, "hr.leave", "approve"), userCan(s, "hr.leave", "validate")]));
  const STATE: Record<State, string> = { requested: t("To approve"), second: t("Second approval"), approved: t("Approved"), refused: t("Refused"), cancelled: t("Cancelled") };
  const TONE: Record<State, string> = { requested: "warn", second: "info", approved: "ok", refused: "bad", cancelled: "" };
  const spec: SearchSpec = {
    filters: [
      ...(canDecide ? [{ key: "decide", label: t("Waiting for me"), group: "who" }] : []),
      { key: "mine", label: t("My time off"), group: "who" }, { key: "team", label: t("My team"), group: "who" }, { key: "dept", label: t("My department"), group: "who" },
      { key: "doc", label: t("Missing document"), group: "doc" },
      ...(Object.keys(STATE) as State[]).map((k) => ({ key: `state:${k}`, label: STATE[k], group: "state" })),
      ...types.map((x) => ({ key: `type:${x.id}`, label: x.name, group: "type" })),
    ],
    fields: [{ key: "employee", label: t("Employee") }, { key: "type", label: t("Kind of leave") }],
    groupBy: [{ key: "employee", label: t("Employee") }, { key: "type", label: t("Kind of leave") }, { key: "state", label: t("Status") }, { key: "month", label: t("Start month") }],
    views: ["list"],
    defaults: canDecide ? ["decide"] : ["mine"],
  };
  const state = parseSearch(spec, raw);
  const has = (k: string) => state.filters.includes(k);
  const grouped = !!state.groupBy;
  const { rows, total } = await orNotFound(listLeave(s, {
    q: state.q, toDecide: has("decide"), mine: has("mine"), team: has("team"), department: has("dept"), missingDocument: has("doc"),
    states: filterValues(state, "state") as State[], typeIds: filterValues(state, "type"), employees: termValues(state, "employee"), types: termValues(state, "type"),
    page: grouped ? 1 : state.page, pageSize: grouped ? 200 : PAGE,
  }));
  const groupOf = (l: LeaveRow) => (state.groupBy === "employee" ? l.employee_name : state.groupBy === "type" ? l.type_name : state.groupBy === "state" ? STATE[l.state] : state.groupBy === "month" ? l.date_from.slice(0, 7) : "");
  const groups = grouped ? [...new Set(rows.map(groupOf))].sort().map((g) => ({ name: g, rows: rows.filter((l) => groupOf(l) === g) })) : [{ name: "", rows }];
  const base = "/hr/leave/requests";
  const decidable = (l: LeaveRow) => canDecide && l.user_id !== s.userId && (l.state === "requested" ? hr || (l.approval !== "hr" && l.approver_id === s.userId) : l.state === "second" && hr);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Time off"), href: "/hr/leave" }, { label: t("Requests") }]} search={{ base, spec, state, placeholder: t("Search by person, kind or number") }} pager={grouped ? undefined : { base, state, total, pageSize: PAGE }} />
      {rows.length === 0 ? (
        <div className="empty-teach">
          <h3>{has("decide") ? t("Nothing is waiting for you.") : t("No requests match this search.")}</h3>
          <p className="muted">{t("People ask for time off from My time off. Requests that need a decision show here for their approver, then for HR when a second approval is needed.")}</p>
        </div>
      ) : (
        <Selectable ids={rows.map((l) => l.id)} actions={canDecide ? [{ label: t("Approve"), run: approveLeaveBulk }] : []}>
          <div className="scroll"><table className="data">
            <thead><tr><AllCheck /><th>{t("Employee")}</th><th>{t("Kind")}</th><th>{t("Start")}</th><th>{t("End")}</th><th className="num">{t("Days")}</th><th>{t("Description")}</th><th>{t("Status")}</th><th /></tr></thead>
            <tbody>
              {groups.flatMap((g) => [
                ...(grouped ? [<tr className="ghead" key={`g-${g.name}`}><td colSpan={9}>{g.name} ({g.rows.length})</td></tr>] : []),
                ...g.rows.map((l) => (
                  <tr key={l.id} data-id={l.id}>
                    <RowCheck id={l.id} />
                    <td><Link href={`/hr/leave/${l.id}`}>{l.employee_name}</Link></td>
                    <td><span className="app-row"><i className="lcdot" style={{ background: leaveColor(l.type_color) }} />{l.type_name}</span></td>
                    <td>{l.date_from}{l.half_day ? ` (${l.half_day_period === "pm" ? t("afternoon") : t("morning")})` : ""}</td>
                    <td>{l.date_to}</td>
                    <td className="num">{l.days}</td>
                    <td>{l.reason ?? ""}{l.needs_document && !l.has_document && <span className="badge warn" style={{ marginLeft: 6 }}>{t("Document missing")}</span>}</td>
                    <td><span className={`badge ${TONE[l.state]}`}>{STATE[l.state]}</span></td>
                    <td>{decidable(l) && <Form action={decideLeaveAction} submit={l.state === "second" ? t("Validate") : t("Approve")} className="inline-row" tone="ghost"><input type="hidden" name="id" value={l.id} /><input type="hidden" name="decision" value="approve" /></Form>}</td>
                  </tr>
                )),
              ])}
            </tbody>
          </table></div>
        </Selectable>
      )}
      {grouped && total > rows.length && <p className="muted">{t("Showing the first {n} of {total}. Narrow the search to see the rest.", { n: rows.length, total })}</p>}
    </main>
  );
}

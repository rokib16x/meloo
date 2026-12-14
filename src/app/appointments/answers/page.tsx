import { listAnswers, type AnswerRow } from "@modules/appointments/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { parseSearch, termValues, type SearchSpec } from "../../ui/kit/search";

export const dynamic = "force-dynamic";

/** Reporting: what visitors answered on the booking form, newest first, by appointment or question. */
export default async function Answers({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const spec: SearchSpec = {
    filters: [],
    fields: [{ key: "type", label: t("Appointment") }, { key: "question", label: t("Question") }],
    groupBy: [{ key: "question", label: t("Question") }, { key: "answer", label: t("Answer") }, { key: "type", label: t("Appointment") }],
    views: ["list"],
    defaults: [],
  };
  const state = parseSearch(spec, raw);
  const rows = await orNotFound(listAnswers(s, { types: termValues(state, "type"), questions: [...termValues(state, "question"), ...(state.q ? [state.q] : [])] }));
  const groupOf = (r: AnswerRow) => ({ question: r.question, answer: r.answer, type: r.type_name } as Record<string, string>)[state.groupBy ?? ""] ?? "";
  const grouped = !!state.groupBy;
  const groups = grouped ? [...new Set(rows.map(groupOf))].sort().map((g) => ({ name: g, rows: rows.filter((r) => groupOf(r) === g) })) : [{ name: "", rows }];
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Appointments"), href: "/appointments" }, { label: t("Answers") }]} search={{ base: "/appointments/answers", spec, state, placeholder: t("Search answers") }} />
      {rows.length === 0 ? (
        <div className="empty-teach">
          <h3>{t("No answers yet")}</h3>
          <p className="muted">{t("Add questions to an appointment and the answers customers give when booking appear here.")}</p>
        </div>
      ) : (
        <div className="scroll"><table className="data">
          <thead><tr><th>{t("When")}</th><th>{t("Customer")}</th><th>{t("Appointment")}</th><th>{t("Question")}</th><th>{t("Answer")}</th></tr></thead>
          <tbody>
            {groups.flatMap((g) => [
              ...(grouped ? [<tr className="ghead" key={`g-${g.name}`}><td colSpan={5}>{g.name} ({g.rows.length})</td></tr>] : []),
              ...g.rows.map((r, i) => (
                <tr key={`${r.booking_id}-${r.question}-${i}`}>
                  <td className="num">{new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: r.timezone }).format(new Date(r.starts_at))}</td><td>{r.name}</td><td>{r.type_name}</td><td>{r.question}</td><td>{r.answer}</td>
                </tr>
              )),
            ])}
          </tbody>
        </table></div>
      )}
    </main>
  );
}

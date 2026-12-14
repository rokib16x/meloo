import Link from "next/link";
import { getType, listResources, listStaffChoices, type Question, type QuestionKind } from "@modules/appointments/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { StatButtons } from "../../ui/kit/stat-buttons";
import { AddDialog, EditDialog, RowMenu } from "@/app/ui/kit/dialogs";
import { createShareLinkAction, deleteQuestionAction, deleteTypeAction, saveQuestionAction, setTypeActiveAction } from "../actions";
import { CopyLink } from "../copy-link";
import { bookingBase } from "../links";
import { TypeForm } from "../type-form";

export const dynamic = "force-dynamic";

/** One kind of appointment: its booking link, counts, the settings form and the questions asked when booking. */
export default async function AppointmentType({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const [k, canEdit, canDelete, base] = await orNotFound(Promise.all([getType(s, id), userCan(s, "appointments.type", "write"), userCan(s, "appointments.type", "delete"), bookingBase(s.tenantId)]));
  const [people, resources, canBook] = await Promise.all([canEdit ? listStaffChoices(s) : k.staff, canEdit ? listResources(s) : [], userCan(s, "appointments.booking", "create")]);
  const onKind = k.staff.some((p) => p.id === s.userId);
  const url = `${base}/${k.slug}`;
  const KIND: Record<QuestionKind, string> = {
    char: t("Single line text"), text: t("Multi-line text"), phone: t("Phone number"), select: t("Dropdown (one answer)"), radio: t("Radio (one answer)"), checkbox: t("Checkboxes (several answers)"),
  };
  const qForm = (q?: Question) => (
    <Form action={saveQuestionAction} submit={q ? t("Save") : t("Add question")}>
      <input type="hidden" name="typeId" value={k.id} />{q && <input type="hidden" name="id" value={q.id} />}
      <label>{t("Question")}<input name="label" required maxLength={200} defaultValue={q?.label ?? ""} /></label>
      <label>{t("Answer type")}<select name="kind" defaultValue={q?.kind ?? "char"}>{(Object.keys(KIND) as QuestionKind[]).map((x) => <option key={x} value={x}>{KIND[x]}</option>)}</select></label>
      <label>{t("Answers to choose from, one per line")}<textarea name="options" rows={3} defaultValue={q?.options.join("\n") ?? ""} /><small className="muted">{t("Only for dropdown, radio and checkbox questions.")}</small></label>
      <label className="inline"><input type="checkbox" name="required" defaultChecked={q?.required ?? false} /> {t("Must be answered")}</label>
    </Form>
  );
  const idField = <input type="hidden" name="id" value={k.id} />;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Appointments"), href: "/appointments" }, { label: k.name }]}>
        <div className="rec-head no-print"><div className="toolbar">
          {k.is_active && (canBook || onKind) && <Link className="btn" href={`/appointments/book?type=${k.id}`}>{t("Book for a customer")}</Link>}
          {k.is_active && <a className="btn ghost" href={url} target="_blank" rel="noreferrer">{t("Preview")}</a>}
          {k.is_active && (canEdit || onKind) && k.book_on === "staff" && (
            <AddDialog title={t("Share a link with one person preselected")} trigger={t("Share")} where="inline">
              <Form action={createShareLinkAction} submit={t("Make the link")}>
                <input type="hidden" name="typeId" value={k.id} />
                <label>{t("With")}<select name="staffId" defaultValue={onKind ? s.userId : ""}>
                  {canEdit && <option value="">{t("Anyone")}</option>}
                  {k.staff.filter((p) => canEdit || p.id === s.userId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select></label>
                <p className="muted small">{t("The link appears under Shared links, with how many bookings came through it.")}</p>
              </Form>
            </AddDialog>
          )}
          {canEdit && <Form action={setTypeActiveAction} submit={k.is_active ? t("Unpublish") : t("Publish")} className="" tone={k.is_active ? "ghost" : "primary"}>{idField}<input type="hidden" name="active" value={k.is_active ? "0" : "1"} /></Form>}
          {canDelete && <RowMenu><Form action={deleteTypeAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}>{idField}</Form></RowMenu>}
        </div></div>
      </ControlPanel>
      <div className="rsheet">
        <StatButtons stats={[
          { label: t("Upcoming bookings"), count: k.upcoming, href: `/appointments/bookings?type=${k.id}&f=upcoming` },
          { label: t("To confirm"), count: k.to_confirm, href: `/appointments/bookings?type=${k.id}&f=pending` },
          { label: t("All bookings"), count: "", href: `/appointments/bookings?type=${k.id}&f=` },
          ...(k.ask_rating || k.ratings ? [{ label: t("Rating"), count: k.avg_rating ? `${k.avg_rating} ★` : "—", href: `/appointments/ratings` }] : []),
        ]} always />
        <h1 className="sheet-title"><small>{k.is_active ? t("Published") : t("Not published")}</small>{k.name}</h1>
        <div className="appt-link"><span className="muted">{t("Booking page")}</span><code>{url}</code>{k.is_active ? <CopyLink url={url} /> : <span className="badge">{t("Publish it to take bookings.")}</span>}</div>
        {canEdit ? <TypeForm k={k} people={people} resources={resources} /> : (
          <dl className="appt-answers">
            <dt>{t("Staff")}</dt><dd>{k.staff.map((p) => p.name).join(", ")}</dd>
            <dt>{t("Length (minutes)")}</dt><dd>{k.duration_minutes}</dd>
            <dt>{t("Where")}</dt><dd>{k.location ?? "—"}</dd>
          </dl>
        )}

        <h2 className="appt-sec" id="questions">{t("Questions")}</h2>
        <p className="muted small">{t("Asked on the booking form. Answers are kept with each booking, even if you change the question later.")}</p>
        {k.questions.length === 0 && <p className="muted">{t("No questions. Visitors give their name, email, phone and a note.")}</p>}
        {k.questions.map((q) => (
          <div key={q.id} className="appt-q">
            <span><b>{q.label}</b>{q.required && <span className="muted"> *</span>}<br /><small className="muted">{KIND[q.kind]}{q.options.length ? `: ${q.options.join(", ")}` : ""}</small></span>
            {canEdit && <EditDialog title={q.label} label={t("Edit")}>{qForm(q)}</EditDialog>}
            {canEdit && <Form action={deleteQuestionAction} submit={t("Delete")} className="" tone="ghost" confirm={t("Delete this question? Answers already given are kept.")}><input type="hidden" name="id" value={q.id} /></Form>}
          </div>
        ))}
        {canEdit && <div style={{ marginTop: 12 }}><AddDialog title={t("Add a question")} trigger={t("Add a question")} where="inline">{qForm()}</AddDialog></div>}
      </div>
    </main>
  );
}

import Link from "next/link";
import { listStaffChoices, listTypes } from "@modules/appointments/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { Form } from "../ui/form";
import { ControlPanel } from "../ui/kit/control-panel";
import { parseSearch, termValues, type SearchSpec } from "../ui/kit/search";
import { AddDialog, RowMenu } from "@/app/ui/kit/dialogs";
import { setTypeActiveAction } from "./actions";
import { CopyLink } from "./copy-link";
import { bookingBase } from "./links";
import { NewTypeForm } from "./type-form";

export const dynamic = "force-dynamic";

/** The opening screen: one wide card per kind of appointment, with its staff, length, bookings waiting to be confirmed and upcoming ones. */
export default async function AppointmentTypes({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const spec: SearchSpec = {
    filters: [
      { key: "mine", label: t("My appointments"), group: "who" },
      { key: "published", label: t("Published"), group: "pub" }, { key: "unpublished", label: t("Not published"), group: "pub" },
    ],
    fields: [{ key: "name", label: t("Appointment") }, { key: "staff", label: t("Staff") }],
    groupBy: [],
    views: ["kanban"],
    defaults: [],
  };
  const state = parseSearch(spec, raw);
  const has = (k: string) => state.filters.includes(k);
  const published = has("published") === has("unpublished") ? undefined : has("published");
  const [types, canEdit, base] = await orNotFound(Promise.all([
    listTypes(s, { includeInactive: published !== true, published, mine: has("mine"), names: [...termValues(state, "name"), ...(state.q ? [state.q] : [])], staff: termValues(state, "staff") }),
    userCan(s, "appointments.type", "write"), bookingBase(s.tenantId),
  ]));
  const people = canEdit ? await listStaffChoices(s) : [];
  const count = (n: number, label: string, href: string, accent = false) => (
    <Link className={`job-count${n === 0 ? " zero" : ""}${accent && n > 0 ? " accent" : ""}`} href={href}><strong className="num">{n}</strong><span>{label}</span></Link>
  );
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Appointments") }]} search={{ base: "/appointments", spec, state, placeholder: t("Search appointments") }}
        actions={canEdit ? <AddDialog title={t("New appointment")} trigger={t("New")} where="top"><NewTypeForm people={people} me={s.userId} /></AddDialog> : undefined} />
      {types.length === 0 ? (
        <div className="empty-teach">
          <h3>{t("No appointments match")}</h3>
          <p className="muted">{t("An appointment is a booking page: who takes it, how long it is and the weekly hours. Create one, then share its link with customers.")}</p>
        </div>
      ) : (
        <div className="job-board">
          {types.map((k) => (
            <article key={k.id} className={`job-card appt-card${k.is_active ? "" : " closed"}`}>
              <div className="job-main">
                <Link className="job-name" href={`/appointments/${k.id}`}>{k.name}</Link>
                <span className="muted">{k.staff.map((p) => p.name).join(", ")}</span>
                <span className="job-tags">
                  {k.is_active ? <span className="badge ok">{t("Published")}</span> : <span className="badge">{t("Not published")}</span>}
                  {k.assign === "visitor" && <span className="badge info">{t("Visitor picks the person")}</span>}
                  {!k.auto_confirm && <span className="badge warn">{t("Confirmed by hand")}</span>}
                </span>
              </div>
              <span className="appt-len"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2" /></svg>{t("{n} min", { n: k.duration_minutes })}</span>
              {count(k.to_confirm, t("to confirm"), `/appointments/bookings?type=${k.id}&f=pending`, true)}
              {count(k.upcoming, t("upcoming bookings"), `/appointments/bookings?type=${k.id}&f=upcoming`)}
              <div className="job-acts">
                {k.is_active && <a className="btn ghost small" href={`${base}/${k.slug}`} target="_blank" rel="noreferrer">{t("Preview")}</a>}
                {k.is_active && <CopyLink url={`${base}/${k.slug}`} label={t("Share")} />}
                {canEdit && (
                  <RowMenu>
                    <Link role="menuitem" href={`/appointments/${k.id}`}>{t("Configure")}</Link>
                    <Form action={setTypeActiveAction} submit={k.is_active ? t("Unpublish") : t("Publish")} className="" tone="ghost"><input type="hidden" name="id" value={k.id} /><input type="hidden" name="active" value={k.is_active ? "0" : "1"} /></Form>
                  </RowMenu>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}

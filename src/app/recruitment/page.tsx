import Link from "next/link";
import { listOpenings, listRecruiters, type OpeningRow } from "@modules/recruitment/service";
import { listDepartments, listJobs } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { Form } from "../ui/form";
import { ControlPanel } from "../ui/kit/control-panel";
import { parseSearch, termValues, type SearchSpec } from "../ui/kit/search";
import { AddDialog, EditDialog, RowMenu } from "@/app/ui/kit/dialogs";
import { deleteOpeningAction, setOpeningStateAction, toggleFavoriteAction } from "./actions";
import { OpeningForm } from "./opening-form";

export const dynamic = "force-dynamic";

/**
 * The opening screen: one wide card per job position with its counts (new applications, in progress, still to recruit), the reader's favourites
 * first. A card opens that position's applications.
 */
export default async function JobPositions({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const spec: SearchSpec = {
    filters: [
      { key: "fav", label: t("My favourites"), group: "who" }, { key: "mine", label: t("My job positions"), group: "who" },
      { key: "published", label: t("Advertised"), group: "pub" },
      { key: "open", label: t("Open"), group: "state" }, { key: "closed", label: t("Closed"), group: "state" },
    ],
    fields: [{ key: "name", label: t("Job position") }, { key: "department", label: t("Department") }],
    groupBy: [],
    views: ["kanban"],
    defaults: ["open"],
  };
  const state = parseSearch(spec, raw);
  const has = (k: string) => state.filters.includes(k);
  const onlyState = has("open") !== has("closed") ? (has("open") ? "open" : "closed") : undefined;
  const [openings, canEdit, canAdd] = await orNotFound(Promise.all([
    listOpenings(s, { state: onlyState, favorites: has("fav"), mine: has("mine"), published: has("published") ? true : undefined, names: termValues(state, "name"), departments: termValues(state, "department") }),
    userCan(s, "recruitment.opening", "write"), userCan(s, "recruitment.applicant", "create"),
  ]));
  const [jobs, departments, users] = canEdit ? await Promise.all([listJobs(s).catch(() => []), listDepartments(s).catch(() => []), listRecruiters(s)]) : [[], [], []];
  const form = (o?: OpeningRow) => <OpeningForm opening={o} jobs={jobs} departments={departments} users={users} submit={o ? t("Save") : t("Add position")} />;
  const apps = (o: OpeningRow, extra = "") => `/recruitment/applications?opening=${o.id}${extra}`;
  const count = (n: number, label: string, href: string) => (
    <Link className={`job-count${n === 0 ? " zero" : ""}`} href={href}><strong className="num">{n}</strong><span>{label}</span></Link>
  );
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Job positions") }]} search={{ base: "/recruitment", spec, state, placeholder: t("Search job positions") }}
        actions={canEdit ? <AddDialog title={t("New job position")} trigger={t("New")} where="top">{form()}</AddDialog> : undefined} />
      {openings.length === 0 ? (
        <div className="empty-teach">
          <h3>{t("No job positions match")}</h3>
          <p className="muted">{t("A job position collects the applications for one role. Add one, then add applicants to it or move them through its stages.")}</p>
        </div>
      ) : (
        <div className="job-board">
          {openings.map((o) => (
            <article key={o.id} className={`job-card${o.state === "closed" ? " closed" : ""}`}>
              <form action={toggleFavoriteAction} className="job-star">
                <input type="hidden" name="id" value={o.id} />
                <button type="submit" aria-pressed={o.favorite} aria-label={o.favorite ? t("Remove from favourites") : t("Add to favourites")} title={o.favorite ? t("Remove from favourites") : t("Add to favourites")}>{o.favorite ? "★" : "☆"}</button>
              </form>
              <div className="job-main">
                <Link className="job-name" href={apps(o)}>{o.name}</Link>
                <span className="muted">{[o.department_name, o.recruiter_name].filter(Boolean).join(" · ") || t("No department")}</span>
                <span className="job-tags">
                  {o.is_published && <span className="badge ok">{t("Advertised")}</span>}
                  {o.state === "closed" && <span className="badge">{t("Closed")}</span>}
                  {o.tags.map((g) => <span key={g} className="badge info">{g}</span>)}
                </span>
              </div>
              {count(o.new_count, t("new applications"), apps(o, "&new=1"))}
              {count(o.active, t("in progress"), apps(o))}
              {count(o.to_recruit, t("to recruit"), apps(o))}
              <div className="job-acts">
                {canAdd && o.state === "open" && <Link className="btn ghost small" href={`/recruitment/new?opening=${o.id}`}>{t("Add applicant")}</Link>}
                {canEdit && (
                  <RowMenu>
                    <EditDialog title={o.name} label={t("Edit")}>{form(o)}</EditDialog>
                    <Form action={setOpeningStateAction} submit={o.state === "open" ? t("Close") : t("Reopen")} className="" tone="ghost"><input type="hidden" name="id" value={o.id} /><input type="hidden" name="state" value={o.state === "open" ? "closed" : "open"} /></Form>
                    <Form action={deleteOpeningAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={o.id} /></Form>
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

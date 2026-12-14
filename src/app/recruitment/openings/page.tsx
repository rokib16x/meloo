import Link from "next/link";
import { listOpenings, listRecruiters } from "@modules/recruitment/service";
import { listDepartments, listJobs } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { deleteOpeningAction, saveOpeningAction, setOpeningStateAction } from "../actions";
import { AddDialog, EditDialog, RowMenu } from "@/app/ui/kit/dialogs";
import { OpeningForm } from "../opening-form";

export const dynamic = "force-dynamic";

export default async function OpeningsPage() {
  const s = await requireSession();
  const t = await getT();
  const [openings, canEdit, users, jobs, depts] = await orNotFound(Promise.all([listOpenings(s), userCan(s, "recruitment.opening", "write"), listRecruiters(s), listJobs(s), listDepartments(s)]));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Recruitment"), href: "/recruitment" }, { label: t("Job positions") }]}
        actions={canEdit ? <AddDialog title={t("New job position")} trigger={t("New")} where="top"><OpeningForm jobs={jobs} departments={depts} users={users} submit={t("Add position")} /></AddDialog> : undefined} />
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Position")}</th><th>{t("Department")}</th><th>{t("Recruiter")}</th><th className="num">{t("Positions")}</th><th className="num">{t("In the running")}</th><th className="num">{t("Hired")}</th><th>{t("Status")}</th><th /></tr></thead>
        <tbody>
          {openings.map((o) => (
            <tr key={o.id}>
              <td><Link href={`/recruitment/applications?opening=${o.id}`}>{o.name}</Link>{o.tags.length > 0 && <span className="muted"> · {o.tags.join(", ")}</span>}</td><td>{o.department_name ?? ""}</td><td>{o.recruiter_name ?? ""}</td><td className="num">{o.positions}</td><td className="num">{o.active}</td><td className="num">{o.hired}</td>
              <td><span className={`badge ${o.state === "open" ? "ok" : ""}`}>{o.state === "open" ? t("Open") : t("Closed")}</span>{o.is_published && <span className="badge info" style={{ marginLeft: 4 }}>{t("Advertised")}</span>}</td>
              <td>{canEdit && <><Form action={setOpeningStateAction} submit={o.state === "open" ? t("Close") : t("Reopen")} className="" tone="ghost"><input type="hidden" name="id" value={o.id} /><input type="hidden" name="state" value={o.state === "open" ? "closed" : "open"} /></Form><RowMenu><EditDialog title={o.name} label={t("Edit")}><OpeningForm opening={o} jobs={jobs} departments={depts} users={users} submit={t("Save")} /></EditDialog><Form action={deleteOpeningAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={o.id} /></Form></RowMenu></>}</td>
            </tr>
          ))}
          {openings.length === 0 && <tr><td colSpan={8} className="muted">{t("No positions yet.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}

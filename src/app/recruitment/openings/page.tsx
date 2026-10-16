import Link from "next/link";
import { listOpenings, listRecruiters } from "@modules/recruitment/service";
import { listDepartments, listJobs } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { deleteOpeningAction, saveOpeningAction, setOpeningStateAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function OpeningsPage() {
  const s = await requireSession();
  const t = await getT();
  const [openings, canEdit, users, jobs, depts] = await orNotFound(Promise.all([listOpenings(s), userCan(s, "recruitment.opening", "write"), listRecruiters(s), listJobs(s), listDepartments(s)]));
  return (
    <main style={{ maxWidth: 900 }}>
      <ControlPanel crumbs={[{ label: t("Recruitment"), href: "/recruitment" }, { label: t("Openings") }]} />
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Position")}</th><th>{t("Department")}</th><th>{t("Recruiter")}</th><th className="num">{t("Positions")}</th><th className="num">{t("In the running")}</th><th className="num">{t("Hired")}</th><th>{t("Status")}</th><th /></tr></thead>
        <tbody>
          {openings.map((o) => (
            <tr key={o.id}>
              <td><Link href={`/recruitment?opening=${o.id}`}>{o.name}</Link></td><td>{o.department_name ?? ""}</td><td>{o.recruiter_name ?? ""}</td><td className="num">{o.positions}</td><td className="num">{o.active}</td><td className="num">{o.hired}</td>
              <td><span className={`badge ${o.state === "open" ? "ok" : ""}`}>{o.state === "open" ? t("Open") : t("Closed")}</span></td>
              <td>{canEdit && <><Form action={setOpeningStateAction} submit={o.state === "open" ? t("Close") : t("Reopen")} className=""><input type="hidden" name="id" value={o.id} /><input type="hidden" name="state" value={o.state === "open" ? "closed" : "open"} /></Form><Form action={deleteOpeningAction} submit={t("Delete")} className=""><input type="hidden" name="id" value={o.id} /></Form></>}</td>
            </tr>
          ))}
          {openings.length === 0 && <tr><td colSpan={8} className="muted">{t("No positions yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 560, marginTop: 16 }}><h3>{t("Open a position")}</h3><Form action={saveOpeningAction} submit={t("Add position")}>
          <label>{t("Position")}<input name="name" required maxLength={160} /></label>
          <label>{t("Job")}<select name="jobId"><option value="" />{jobs.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></label>
          <label>{t("Department")}<select name="departmentId"><option value="" />{depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
          <label>{t("Recruiter")}<select name="recruiterId"><option value="" />{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
          <label>{t("Positions")}<input name="positions" type="number" min={1} defaultValue={1} /></label>
          <label>{t("Description")}<textarea name="description" rows={3} /></label>
        </Form></div>
      )}
    </main>
  );
}

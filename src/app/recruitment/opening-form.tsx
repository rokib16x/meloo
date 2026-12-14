import { getT } from "@/i18n/server";
import { Form } from "../ui/form";
import type { OpeningRow } from "@modules/recruitment/service";
import { saveOpeningAction } from "./actions";

type Option = { id: string; name: string };

/** The job position form, used to add one and to edit one from the board or the list. */
export async function OpeningForm({ opening, jobs, departments, users, submit }: { opening?: OpeningRow; jobs: Option[]; departments: Option[]; users: Option[]; submit: string }) {
  const t = await getT();
  const num = (v: string | null | undefined) => (v ? String(Number(v)) : "");
  return (
    <Form action={saveOpeningAction} submit={submit}>
      {opening && <input type="hidden" name="id" value={opening.id} />}
      <label>{t("Job position")}<input name="name" required maxLength={160} defaultValue={opening?.name} placeholder={t("e.g. Line cook")} /></label>
      <div className="form-2">
        <label>{t("Department")}<select name="departmentId" defaultValue={opening?.department_id ?? ""}><option value="" />{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
        <label>{t("Job")}<select name="jobId" defaultValue={opening?.job_id ?? ""}><option value="" />{jobs.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></label>
      </div>
      <div className="form-2">
        <label>{t("Recruiter")}<select name="recruiterId" defaultValue={opening?.recruiter_id ?? ""}><option value="" />{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
        <label>{t("Target")}<input name="positions" type="number" min={1} max={1000} defaultValue={opening?.positions ?? 1} /></label>
      </div>
      <div className="form-2">
        <label>{t("Lowest salary")}<input name="salaryMin" inputMode="decimal" defaultValue={num(opening?.salary_min)} /></label>
        <label>{t("Highest salary")}<input name="salaryMax" inputMode="decimal" defaultValue={num(opening?.salary_max)} /></label>
      </div>
      <label>{t("Tags")}<input name="tags" defaultValue={opening?.tags.join(", ") ?? ""} placeholder={t("e.g. Remote, Urgent")} /></label>
      <label className="inline"><input type="checkbox" name="isPublished" defaultChecked={opening?.is_published} /> {t("Advertised")}</label>
      <label>{t("Job description")}<textarea name="description" rows={4} defaultValue={opening?.description ?? ""} /></label>
    </Form>
  );
}

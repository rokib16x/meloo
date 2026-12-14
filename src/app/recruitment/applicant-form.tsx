import { getT } from "@/i18n/server";
import { Form } from "../ui/form";
import type { ApplicantRow, OpeningRow } from "@modules/recruitment/service";
import type { Result } from "../ui/result";

/** The applicant's details: who they are, the position, evaluation, recruiter and tags, then the details tab (degree, availability, salaries, source). */
export async function ApplicantForm({ action, applicant, openings, users, submit, openingId }: {
  action: (p: Result, f: FormData) => Promise<Result>; applicant?: ApplicantRow; openings: OpeningRow[]; users: { id: string; name: string }[]; submit: string; openingId?: string;
}) {
  const t = await getT();
  const a = applicant;
  const num = (v: string | null | undefined) => (v ? String(Number(v)) : "");
  return (
    <Form key={a?.updated_at} action={action} submit={submit}>
      {a && <input type="hidden" name="id" value={a.id} />}
      <label>{t("Applicant's name")}<input name="name" required maxLength={160} defaultValue={a?.name ?? ""} /></label>
      <div className="form-2">
        <label>{t("Email")}<input name="email" type="email" defaultValue={a?.email ?? ""} /></label>
        <label>{t("Phone")}<input name="phone" defaultValue={a?.phone ?? ""} /></label>
      </div>
      <label>{t("LinkedIn profile")}<input name="linkedin" type="url" maxLength={300} defaultValue={a?.linkedin ?? ""} placeholder="https://" /></label>
      <div className="form-2">
        <label>{t("Job position")}<select name="openingId" defaultValue={a?.opening_id ?? openingId}>{openings.filter((o) => o.state === "open" || o.id === a?.opening_id).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
        <label>{t("Evaluation")}<select name="priority" defaultValue={String(a?.priority ?? 0)}><option value="0">{t("Normal")}</option><option value="1">★ {t("Good")}</option><option value="2">★★ {t("Very good")}</option><option value="3">★★★ {t("Excellent")}</option></select></label>
      </div>
      <div className="form-2">
        <label>{t("Recruiter")}<select name="recruiterId" defaultValue={a?.recruiter_id ?? ""}><option value="">{a ? t("Nobody") : t("The position's recruiter")}</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
        <label>{t("Tags")}<input name="tags" defaultValue={a?.tags.join(", ") ?? ""} placeholder={t("e.g. Referral, Senior")} /></label>
      </div>
      <details className="pf-more" open={!!a}>
        <summary>{t("Details")}</summary>
        <div className="form-2">
          <label>{t("Degree")}<input name="degree" maxLength={80} defaultValue={a?.degree ?? ""} placeholder={t("e.g. Bachelor")} /></label>
          <label>{t("Available from")}<input name="availability" type="date" defaultValue={a?.availability ?? ""} /></label>
        </div>
        <div className="form-2">
          <label>{t("Expected salary")}<input name="expectedSalary" inputMode="decimal" defaultValue={num(a?.expected_salary)} /></label>
          <label>{t("Proposed salary")}<input name="proposedSalary" inputMode="decimal" defaultValue={num(a?.proposed_salary)} /></label>
        </div>
        <label>{t("Where they heard of us")}<input name="source" maxLength={80} defaultValue={a?.source ?? ""} /></label>
      </details>
      <label>{t("Notes")}<textarea name="notes" rows={4} defaultValue={a?.notes ?? ""} /></label>
    </Form>
  );
}

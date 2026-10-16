import { getT } from "@/i18n/server";
import { Form } from "../ui/form";
import type { ApplicantRow, OpeningRow } from "@modules/recruitment/service";
import type { Result } from "../ui/result";

export async function ApplicantForm({ action, applicant, openings, submit, openingId }: { action: (p: Result, f: FormData) => Promise<Result>; applicant?: ApplicantRow; openings: OpeningRow[]; submit: string; openingId?: string }) {
  const t = await getT();
  return (
    <Form action={action} submit={submit}>
      {applicant && <input type="hidden" name="id" value={applicant.id} />}
      <label>{t("Position")}<select name="openingId" defaultValue={applicant?.opening_id ?? openingId}>{openings.filter((o) => o.state === "open" || o.id === applicant?.opening_id).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
      <label>{t("Name")}<input name="name" required maxLength={160} defaultValue={applicant?.name ?? ""} /></label>
      <label>{t("Email")}<input name="email" type="email" defaultValue={applicant?.email ?? ""} /></label>
      <label>{t("Phone")}<input name="phone" defaultValue={applicant?.phone ?? ""} /></label>
      <label>{t("Where they heard of us")}<input name="source" maxLength={80} defaultValue={applicant?.source ?? ""} /></label>
      <label>{t("Expected salary")}<input name="expectedSalary" inputMode="decimal" defaultValue={applicant?.expected_salary ?? ""} /></label>
      <label>{t("Priority")}<select name="priority" defaultValue={String(applicant?.priority ?? 0)}><option value="0">{t("Normal")}</option><option value="1">{t("Medium")}</option><option value="2">{t("High")}</option><option value="3">{t("Excellent")}</option></select></label>
      <label>{t("Notes")}<textarea name="notes" rows={4} defaultValue={applicant?.notes ?? ""} /></label>
    </Form>
  );
}

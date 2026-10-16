import { getT } from "@/i18n/server";
import { Form } from "../ui/form";
import type { ProjectRow } from "@modules/projects/service";
import type { Result } from "../ui/result";

export async function ProjectForm({ action, project, customers, people, submit }: {
  action: (p: Result, f: FormData) => Promise<Result>;
  project?: ProjectRow;
  customers: { id: string; name: string }[];
  people: { id: string; name: string }[];
  submit: string;
}) {
  const t = await getT();
  return (
    <Form action={action} submit={submit}>
      {project && <input type="hidden" name="id" value={project.id} />}
      <label>{t("Project name")}<input name="name" required defaultValue={project?.name ?? ""} maxLength={200} /></label>
      <label>{t("Customer")}<select name="customerId" defaultValue={project?.customer_id ?? ""}><option value="">—</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>{t("Project manager")}<select name="managerId" defaultValue={project?.manager_id ?? ""}><option value="">—</option>{people.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>{t("Start date")}<input name="startDate" type="date" defaultValue={project?.start_date ?? ""} /></label>
      <label>{t("End date")}<input name="endDate" type="date" defaultValue={project?.end_date ?? ""} /></label>
      <label>{t("Hours planned for the whole project")}<input name="allocatedHours" inputMode="decimal" defaultValue={project?.allocated_hours ?? ""} /></label>
      <label className="inline"><input type="checkbox" name="billable" defaultChecked={project?.billable ?? false} /> {t("Hours can be invoiced to the customer")}</label>
      <label>{t("Hourly rate")}<input name="hourlyRate" inputMode="decimal" defaultValue={project?.hourly_rate ?? "0"} /></label>
      <label>{t("Description")}<textarea name="description" rows={3} defaultValue={project?.description ?? ""} /></label>
    </Form>
  );
}

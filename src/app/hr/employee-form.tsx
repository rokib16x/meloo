import { getT } from "@/i18n/server";
import { Form } from "../ui/form";
import type { Department, EmployeeRow, Job } from "@modules/hr/service";
import type { Result } from "../ui/result";

export async function EmployeeForm({ action, employee, departments, jobs, people, accounts, submit }: {
  action: (p: Result, f: FormData) => Promise<Result>;
  employee?: EmployeeRow;
  departments: Department[];
  jobs: Job[];
  people: { id: string; name: string }[];
  accounts: { id: string; name: string }[];
  submit: string;
}) {
  const t = await getT();
  return (
    <Form action={action} submit={submit}>
      {employee && <input type="hidden" name="id" value={employee.id} />}
      <label>{t("Name")}<input name="name" required defaultValue={employee?.name ?? ""} /></label>
      <label>{t("Job")}<select name="jobId" defaultValue={employee?.job_id ?? ""}><option value="">—</option>{jobs.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></label>
      <label>{t("Department")}<select name="departmentId" defaultValue={employee?.department_id ?? ""}><option value="">—</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
      <label>{t("Manager")}<select name="managerId" defaultValue={employee?.manager_id ?? ""}><option value="">—</option>{people.filter((p) => p.id !== employee?.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label>{t("Sign-in account")}<select name="userId" defaultValue={employee?.user_id ?? ""}><option value="">—</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
      <label>{t("Work email")}<input name="workEmail" type="email" defaultValue={employee?.work_email ?? ""} /></label>
      <label>{t("Work phone")}<input name="workPhone" defaultValue={employee?.work_phone ?? ""} /></label>
      <label>{t("Hire date")}<input name="hireDate" type="date" defaultValue={employee?.hire_date ?? ""} /></label>
    </Form>
  );
}

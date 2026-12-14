import Link from "next/link";
import { getT } from "@/i18n/server";
import { WEEK, type Department, type EmployeeRow, type Job, type PrivateInfo } from "@modules/hr/service";
import { Avatar } from "../ui/avatar";

interface Props {
  employee?: EmployeeRow;
  /** For a new employee made from a sign-in account: what is already known. */
  defaults?: { name?: string; email?: string; userId?: string };
  priv?: PrivateInfo | null;
  departments: Department[];
  jobs: Job[];
  locations?: { id: string; name: string }[];
  types?: { id: string; name: string }[];
  people: { id: string; name: string }[];
  accounts: { id: string; name: string }[];
  /** The people above this one, top first. */
  ancestors?: { id: string; name: string; job_title: string | null; job_name: string | null; photo: string | null; reports: number }[];
  reports?: { id: string; name: string; job_title: string | null; job_name: string | null; photo: string | null }[];
}

const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const ICON = {
  mail: "M4 6h16v12H4zM4 7l8 6 8-6",
  phone: "M6 4h3l1.5 4-2 1.5a11 11 0 0 0 5 5L15 12.500l4 1.500v3a2 2 0 0 1-2 2A13 13 0 0 1 4 6a2 2 0 0 1 2-2z",
  mobile: "M8 3h8v18H8zM11 18h2",
  tag: "M3 12V4h8l10 10-8 8zM7.500 8.500h.01",
};

/** Name and work contact, the top of the profile. */
export async function ProfileHeader({ employee, defaults }: Pick<Props, "employee" | "defaults">) {
  const t = await getT();
  const e = employee;
  return (
    <>
      <input className="profile-name" name="name" required defaultValue={e?.name ?? defaults?.name ?? ""} placeholder={t("Employee's name (e.g. Karim Rahman)")} aria-label={t("Name")} />
      <input className="profile-title" name="jobTitle" defaultValue={e?.job_title ?? ""} placeholder={t("Job title (e.g. Sales manager)")} aria-label={t("Job title")} />
      <div className="profile-contacts">
        <label><Icon d={ICON.mail} /><input name="workEmail" type="email" defaultValue={e?.work_email ?? defaults?.email ?? ""} placeholder={t("Work email")} aria-label={t("Work email")} /></label>
        <label><Icon d={ICON.phone} /><input name="workPhone" defaultValue={e?.work_phone ?? ""} placeholder={t("Work phone")} aria-label={t("Work phone")} /></label>
        <label><Icon d={ICON.mobile} /><input name="workMobile" defaultValue={e?.work_mobile ?? ""} placeholder={t("Work mobile")} aria-label={t("Work mobile")} /></label>
        <label><Icon d={ICON.tag} /><input name="tags" defaultValue={(e?.tags ?? []).join(", ")} placeholder={t("Tags, separated by commas (e.g. Remote, Driver)")} aria-label={t("Tags")} /></label>
      </div>
    </>
  );
}

const TIMEZONES = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : ["UTC"];
const Field = ({ label, children }: { label: string; children: React.ReactNode }) => <label className="pf">{label}{children}</label>;

/** The Work, Personal and Settings panels (they sit inside the form); Resume is drawn by the page, outside it. */
export async function ProfilePanels({ employee: e, defaults, priv: p, departments, jobs, people, accounts, reports = [], ancestors = [], locations = [], types = [] }: Props) {
  const t = await getT();
  const DAY_LABEL: Record<(typeof WEEK)[number], string> = { mon: t("Monday"), tue: t("Tuesday"), wed: t("Wednesday"), thu: t("Thursday"), fri: t("Friday"), sat: t("Saturday"), sun: t("Sunday") };
  const opt = (items: { id: string; name: string }[]) => <><option value="">—</option>{items.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</>;
  const manager = e?.manager_id ? people.find((x) => x.id === e.manager_id) : undefined;
  return (
    <>
      <section data-panel="work" className="panel">
        <div className="panel-cols">
          <div>
            <h3 className="panel-h">{t("Work")}</h3>
            <Field label={t("Department")}><select name="departmentId" defaultValue={e?.department_id ?? ""}>{opt(departments.map((d) => ({ id: d.id, name: d.full_name })))}</select></Field>
            <Field label={t("Job position")}><select name="jobId" defaultValue={e?.job_id ?? ""}>{opt(jobs)}</select></Field>
            <Field label={t("Manager")}><select name="managerId" defaultValue={e?.manager_id ?? ""}>{opt(people.filter((x) => x.id !== e?.id))}</select></Field>
            <Field label={t("Employee type")}><select name="typeId" defaultValue={e?.type_id ?? ""}>{opt(types)}</select></Field>
            <Field label={t("Hire date")}><input name="hireDate" type="date" defaultValue={e?.hire_date ?? ""} /></Field>
            <h3 className="panel-h">{t("Location")}</h3>
            <Field label={t("Usual work location")}><select name="workLocationId" defaultValue={e?.work_location_id ?? ""}>{opt(locations)}</select></Field>
            {locations.length > 0 && (
              <details className="pf-more">
                <summary>{t("A different place on some days")}</summary>
                {WEEK.map((d) => (
                  <Field key={d} label={DAY_LABEL[d]}>
                    <select name={`loc_${d}`} defaultValue={(e?.[`loc_${d}` as const] as string | null) ?? ""}>
                      <option value="">{t("Usual place")}</option>
                      {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                    </select>
                  </Field>
                ))}
              </details>
            )}
          </div>
          <div>
            <h3 className="panel-h panel-h-row">{t("Organisation chart")}{e && (ancestors.length > 0 || reports.length > 0) && <Link href={`/hr/org?root=${ancestors[0]?.id ?? e.id}`} className="panel-link">{t("Full chart")}</Link>}</h3>
            {!e || (ancestors.length === 0 && reports.length === 0) ? <p className="muted">{t("Set a manager or reports to show in the organisation chart.")}</p> : (
              <div className="orgmini">
                {ancestors.map((a) => (
                  <Link key={a.id} href={`/hr/employees/${a.id}`} className="orgmini-card up"><Avatar name={a.name} photo={a.photo} size={36} /><span><b>{a.name}</b><small className="muted">{a.job_title ?? a.job_name ?? ""}</small></span><i className="orgmini-n">{a.reports}</i></Link>
                ))}
                <div className="orgmini-card me"><Avatar name={e.name} photo={e.photo} size={36} /><span><b>{e.name}</b><small className="muted">{e.job_title ?? e.job_name ?? ""}</small></span></div>
                {reports.length > 0 && <ul className="orgmini-reports">{reports.map((r) => <li key={r.id}><Link href={`/hr/employees/${r.id}`} className="orgmini-card"><Avatar name={r.name} photo={r.photo} size={30} /><span><b>{r.name}</b><small className="muted">{r.job_title ?? r.job_name ?? ""}</small></span></Link></li>)}</ul>}
              </div>
            )}
          </div>
        </div>
      </section>

      {p && (
        <section data-panel="personal" className="panel">
          <p className="muted">{t("Only this person and HR can see this.")}</p>
          <div className="panel-cols">
            <div>
              <h3 className="panel-h">{t("Private contact")}</h3>
              <Field label={t("Personal email")}><input name="privateEmail" defaultValue={p.private_email ?? ""} /></Field>
              <Field label={t("Personal phone")}><input name="privatePhone" defaultValue={p.private_phone ?? ""} /></Field>
              <Field label={t("Bank account")}><input name="bankAccount" defaultValue={p.bank_account ?? ""} /></Field>
              <h3 className="panel-h">{t("Personal information")}</h3>
              <Field label={t("Legal name")}><input name="legalName" defaultValue={p.legal_name ?? ""} /></Field>
              <Field label={t("Birthday")}><input name="birthday" type="date" defaultValue={p.birthday ?? ""} /></Field>
              <label className="pf pf-check"><input type="checkbox" name="birthdayPublic" defaultChecked={p.birthday_public} />{t("Show the birthday to colleagues")}</label>
              <Field label={t("Place of birth")}><input name="placeOfBirth" defaultValue={p.place_of_birth ?? ""} /></Field>
              <Field label={t("Country of birth")}><input name="countryOfBirth" defaultValue={p.country_of_birth ?? ""} /></Field>
              <Field label={t("Gender")}><select name="gender" defaultValue={p.gender ?? ""}><option value="">—</option><option value="male">{t("Male")}</option><option value="female">{t("Female")}</option><option value="other">{t("Other")}</option></select></Field>
              <label className="pf pf-check"><input type="checkbox" name="disabled" defaultChecked={p.disabled} />{t("Has a disability")}</label>
              <h3 className="panel-h">{t("Emergency contact")}</h3>
              <Field label={t("Contact name")}><input name="emergencyName" defaultValue={p.emergency_name ?? ""} /></Field>
              <Field label={t("Emergency phone")}><input name="emergencyPhone" defaultValue={p.emergency_phone ?? ""} /></Field>
            </div>
            <div>
              <h3 className="panel-h">{t("Citizenship")}</h3>
              <Field label={t("Nationality")}><input name="nationality" defaultValue={p.nationality ?? ""} /></Field>
              <Field label={t("National ID")}><input name="nationalId" defaultValue={p.national_id ?? ""} /></Field>
              <Field label={t("Passport no.")}><input name="passportNo" defaultValue={p.passport_no ?? ""} /></Field>
              <Field label={t("Passport expires")}><input name="passportExpiry" type="date" defaultValue={p.passport_expiry ?? ""} /></Field>
              <h3 className="panel-h">{t("Visa and work permit")}</h3>
              <Field label={t("Visa no.")}><input name="visaNo" defaultValue={p.visa_no ?? ""} /></Field>
              <Field label={t("Visa expires")}><input name="visaExpiry" type="date" defaultValue={p.visa_expiry ?? ""} /></Field>
              <Field label={t("Work permit no.")}><input name="workPermitNo" defaultValue={p.work_permit_no ?? ""} /></Field>
              <Field label={t("Work permit expires")}><input name="workPermitExpiry" type="date" defaultValue={p.work_permit_expiry ?? ""} /></Field>
              <h3 className="panel-h">{t("Home")}</h3>
              <Field label={t("Private address")}><input name="address" defaultValue={p.address ?? ""} /></Field>
              <Field label={t("Home to work distance (km)")}><input name="homeWorkDistance" type="number" min="0" step="0.1" defaultValue={p.home_work_distance ?? ""} /></Field>
              <h3 className="panel-h">{t("Family")}</h3>
              <Field label={t("Marital status")}><select name="maritalStatus" defaultValue={p.marital_status ?? ""}><option value="">—</option><option value="single">{t("Single")}</option><option value="married">{t("Married")}</option><option value="cohabitant">{t("Living together")}</option><option value="widower">{t("Widowed")}</option><option value="divorced">{t("Divorced")}</option></select></Field>
              <Field label={t("Spouse's legal name")}><input name="spouseName" defaultValue={p.spouse_name ?? ""} /></Field>
              <Field label={t("Spouse's birthday")}><input name="spouseBirthday" type="date" defaultValue={p.spouse_birthday ?? ""} /></Field>
              <Field label={t("Dependent children")}><input name="children" type="number" min="0" max="30" defaultValue={p.children ?? ""} /></Field>
              <h3 className="panel-h">{t("Education")}</h3>
              <Field label={t("Certificate level")}><input name="certificateLevel" defaultValue={p.certificate_level ?? ""} placeholder={t("e.g. Bachelor")} /></Field>
              <Field label={t("Field of study")}><input name="fieldOfStudy" defaultValue={p.field_of_study ?? ""} /></Field>
              <Field label={t("Notes")}><textarea name="notes" rows={2} defaultValue={p.notes ?? ""} /></Field>
            </div>
          </div>
        </section>
      )}

      <section data-panel="settings" className="panel">
        <div className="panel-cols">
          <div>
            <h3 className="panel-h">{t("User")}</h3>
            <Field label={t("Sign-in account")}><select name="userId" defaultValue={e?.user_id ?? defaults?.userId ?? ""}>{opt(accounts)}</select></Field>
            <Field label={t("Timezone")}><select name="timezone" defaultValue={e?.timezone ?? ""}><option value="">—</option>{TIMEZONES.map((z) => <option key={z} value={z}>{z}</option>)}</select></Field>
            {e && <p className="muted">{t("Employee number")}: <b>{e.number}</b></p>}
          </div>
          <div>
            <h3 className="panel-h">{t("Approvers")}</h3>
            <Field label={t("HR responsible")}><select name="hrResponsibleId" defaultValue={e?.hr_responsible_id ?? ""}>{opt(people.filter((x) => x.id !== e?.id))}</select></Field>
            <Field label={t("Time off")}><select name="leaveApproverId" defaultValue={e?.leave_approver_id ?? ""}><option value="">{t("Their manager")}</option>{people.filter((x) => x.id !== e?.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
            <Field label={t("Expenses")}><select name="expenseApproverId" defaultValue={e?.expense_approver_id ?? ""}><option value="">{t("Their manager")}</option>{people.filter((x) => x.id !== e?.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
            <h3 className="panel-h">{t("Attendance")}</h3>
            <Field label={t("Badge ID")}><input name="badgeId" defaultValue={e?.badge_id ?? ""} placeholder={t("Number on the badge or card")} /></Field>
          </div>
        </div>
      </section>
    </>
  );
}

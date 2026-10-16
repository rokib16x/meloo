import { getT } from "@/i18n/server";
import { Form } from "../ui/form";
import type { LeadRow } from "@modules/crm/service";
import type { Result } from "../ui/result";

export async function LeadForm({ action, lead, owners, teams, tags, contacts, defaultKind, submit }: {
  action: (p: Result, f: FormData) => Promise<Result>;
  lead?: LeadRow;
  owners: { id: string; name: string }[];
  teams: { id: string; name: string }[];
  tags: { id: string; name: string }[];
  contacts: { id: string; name: string }[];
  defaultKind?: "lead" | "opportunity";
  submit: string;
}) {
  const t = await getT();
  return (
    <Form action={action} submit={submit}>
      {lead && <input type="hidden" name="id" value={lead.id} />}
      <label>{t("Deal or company name")}<input name="name" required defaultValue={lead?.name ?? ""} maxLength={200} /></label>
      {!lead && (
        <label>{t("This is a")}
          <select name="kind" defaultValue={defaultKind ?? "lead"}><option value="lead">{t("Lead (not qualified yet)")}</option><option value="opportunity">{t("Opportunity (in the pipeline)")}</option></select>
        </label>
      )}
      <label>{t("Existing contact")}
        <select name="contactId" defaultValue={lead?.contact_id ?? ""}><option value="">—</option>{contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      </label>
      <label>{t("Contact person")}<input name="contactName" defaultValue={lead?.contact_name ?? ""} /></label>
      <label>{t("Company")}<input name="companyName" defaultValue={lead?.company_name ?? ""} /></label>
      <label>{t("Email")}<input name="email" type="email" defaultValue={lead?.email ?? ""} /></label>
      <label>{t("Phone")}<input name="phone" defaultValue={lead?.phone ?? ""} /></label>
      <label>{t("Expected revenue")}<input name="expectedRevenue" inputMode="decimal" defaultValue={lead?.expected_revenue ?? "0"} /></label>
      {lead && <label>{t("Probability (%)")}<input name="probability" inputMode="decimal" defaultValue={Number(lead.probability)} /></label>}
      <label>{t("Priority")}
        <select name="priority" defaultValue={String(lead?.priority ?? 0)}>
          <option value="0">{t("Normal")}</option><option value="1">{t("Medium")}</option><option value="2">{t("High")}</option><option value="3">{t("Very high")}</option>
        </select>
      </label>
      <label>{t("Salesperson")}
        <select name="ownerId" defaultValue={lead?.owner_id ?? ""}><option value="">—</option>{owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
      </label>
      <label>{t("Sales team")}
        <select name="teamId" defaultValue={lead?.team_id ?? ""}><option value="">—</option>{teams.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
      </label>
      <label>{t("Expected close")}<input name="expectedClose" type="date" defaultValue={lead?.expected_close ?? ""} /></label>
      <label>{t("Source")}<input name="source" defaultValue={lead?.source ?? ""} placeholder={t("website, referral, event…")} /></label>
      <label>{t("Tags")}
        <select name="tagId" multiple defaultValue={lead ? tags.filter((x) => lead.tags.includes(x.name)).map((x) => x.id) : []} size={Math.min(Math.max(tags.length, 2), 5)}>
          {tags.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </label>
      <label>{t("Notes")}<textarea name="notes" rows={3} defaultValue={lead?.notes ?? ""} /></label>
    </Form>
  );
}

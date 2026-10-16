import { getT } from "@/i18n/server";
import { Form } from "../ui/form";
import type { TicketRow, TeamRow } from "@modules/helpdesk/service";
import type { Result } from "../ui/result";

export async function TicketForm({ action, ticket, teams, agents, customers, submit }: {
  action: (p: Result, f: FormData) => Promise<Result>;
  ticket?: TicketRow;
  teams: TeamRow[];
  agents: { id: string; name: string }[];
  customers: { id: string; name: string }[];
  submit: string;
}) {
  const t = await getT();
  return (
    <Form action={action} submit={submit}>
      {ticket && <input type="hidden" name="id" value={ticket.id} />}
      <label>{t("Subject")}<input name="subject" required defaultValue={ticket?.subject ?? ""} maxLength={300} /></label>
      <label>{t("Team")}<select name="teamId" defaultValue={ticket?.team_id ?? teams[0]?.id}>{teams.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      <label>{t("Priority")}<select name="priority" defaultValue={String(ticket?.priority ?? 0)}><option value="0">{t("Normal")}</option><option value="1">{t("Medium")}</option><option value="2">{t("High")}</option><option value="3">{t("Urgent")}</option></select></label>
      <label>{t("Customer")}<select name="customerId" defaultValue={ticket?.customer_id ?? ""}><option value="">—</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>{t("Customer email")}<input name="customerEmail" type="email" defaultValue={ticket?.customer_email ?? ""} /></label>
      <label>{t("Assigned to")}<select name="assigneeId" defaultValue={ticket?.assignee_id ?? ""}><option value="">—</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
      {!ticket && <label>{t("How did it arrive?")}<select name="channel"><option value="manual">{t("Entered here")}</option><option value="phone">{t("Phone")}</option><option value="email">{t("Email")}</option><option value="portal">{t("Portal")}</option></select></label>}
      <label>{t("Description")}<textarea name="description" rows={4} defaultValue={ticket?.description ?? ""} /></label>
    </Form>
  );
}

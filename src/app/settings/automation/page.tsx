import { requireGroup } from "@/platform/auth/next";
import { listRules } from "@/platform/automation/service";
import { listUsers } from "@/platform/identity/admin";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { LINKED_ENTITIES } from "../../ui/record-links";
import { deleteRuleAction, saveRuleAction } from "../actions";
import { AddDialog, RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function AutomationPage() {
  const s = await requireGroup("base.security_admin");
  const t = await getT();
  const [rules, users] = await Promise.all([listRules(s), listUsers(s)]);
  const ops: [string, string][] = [["eq", t("is")], ["ne", t("is not")], ["gt", t("is more than")], ["lt", t("is less than")], ["contains", t("contains")], ["set", t("is filled in")], ["empty", t("is empty")], ["changed", t("was just changed")]];
  const opLabel = Object.fromEntries(ops);
  return (
    <main>
      <h1>{t("Automation rules")}</h1>
      <p className="lead">{t("When a record is created or changed and matches your condition, plan an activity or leave a note on it. Use {field} in the text to insert a value from the record, for example: Call {name}.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Rule")}</th><th>{t("Records")}</th><th>{t("When")}</th><th>{t("Then")}</th><th className="num">{t("Ran")}</th><th /></tr></thead>
        <tbody>
          {rules.map((r) => (
            <tr key={r.id}>
              <td>{r.name} {!r.is_active && <span className="badge">{t("Off")}</span>}</td><td className="mono">{r.entity}</td>
              <td>{r.trigger === "created" ? t("created") : t("changed")}{r.conditions.map((c) => ` · ${c.field} ${opLabel[c.op] ?? c.op} ${c.value ?? ""}`).join("")}</td>
              <td>{{ note: t("Leave a note"), activity: t("Plan an activity"), set_field: t("Set a field"), email: t("Send an email"), webhook: t("Notify a webhook") }[r.action]}: {r.action === "set_field" ? `${r.set_field} = ${r.set_value ?? ""}` : r.action === "email" ? `${r.target} · ${r.summary}` : r.summary}</td><td className="num">{r.run_count}</td>
              <td><RowMenu><Form action={deleteRuleAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={r.id} /></Form></RowMenu></td>
            </tr>
          ))}
          {rules.length === 0 && <tr><td colSpan={6} className="muted">{t("No rules yet.")}</td></tr>}
        </tbody>
      </table></div>
      <h2>{t("Add a rule")}</h2>
      <AddDialog title={t("Add rule")} trigger={t("New")} where="top"><Form action={saveRuleAction} submit={t("Add rule")}>
        <label>{t("Name")}<input name="name" required maxLength={120} /></label>
        <label>{t("Kind of record")}<select name="entity">{LINKED_ENTITIES.map((e) => <option key={e} value={e}>{e}</option>)}</select></label>
        <label>{t("Run when it is")}<select name="trigger"><option value="created">{t("created")}</option><option value="updated">{t("changed")}</option></select></label>
        <fieldset><legend>{t("Only if (optional)")}</legend>
          <input name="condField" placeholder={t("field, e.g. status")} />
          <select name="condOp">{ops.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <input name="condValue" placeholder={t("value")} />
        </fieldset>
        <label>{t("Then")}<select name="action"><option value="activity">{t("Plan an activity")}</option><option value="note">{t("Leave a note")}</option><option value="set_field">{t("Set a field")}</option><option value="email">{t("Send an email")}</option><option value="webhook">{t("Notify a webhook")}</option></select></label>
        <label>{t("Activity type")}<select name="kind"><option value="todo">{t("To-do")}</option><option value="call">{t("Call")}</option><option value="email">{t("Email")}</option><option value="meeting">{t("Meeting")}</option></select></label>
        <label>{t("Text")}<input name="summary" maxLength={300} placeholder={t("Call {name}")} /></label>
        <fieldset><legend>{t("For \"Set a field\"")}</legend>
          <input name="setField" placeholder={t("field, e.g. status")} /><input name="setValue" placeholder={t("new value")} />
        </fieldset>
        <fieldset><legend>{t("For \"Send an email\"")}</legend>
          <input name="target" placeholder={t("address, or {email}")} /><input name="subject" placeholder={t("subject")} />
        </fieldset>
        <p className="muted">{t("To notify a webhook, add one under Settings and choose the event automation.fired. Only the text above is sent, never the record's fields.")}</p>
        <label>{t("Due after (days)")}<input name="dueDays" type="number" min={0} max={365} defaultValue={0} /></label>
        <label>{t("Assign to")}<select name="assigneeMode"><option value="actor">{t("Whoever made the change")}</option><option value="user">{t("A specific person")}</option><option value="field">{t("The person named in a field")}</option></select></label>
        <label>{t("Person")}<select name="assigneeUserId"><option value="" />{users.filter((u) => u.isActive).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
        <label>{t("Field holding the person")}<input name="assigneeField" placeholder="assignee_id" /></label>
      </Form></AddDialog>
    </main>
  );
}

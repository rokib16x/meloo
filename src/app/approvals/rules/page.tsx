import { GUARDED, groupChoices, listRules } from "@modules/approvals/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { ruleAction, ruleToggleAction } from "../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Rules() {
  const s = await requireSession();
  const rules = await orNotFound(listRules(s));
  const canEdit = await userCan(s, "approvals.rule", "create");
  const groups = canEdit ? await groupChoices(s) : [];
  return (
    <main>
      <h1>Approval rules</h1>
      <p className="lead">A rule holds an action until someone else approves it, once the amount reaches a threshold. If several rules fit, the highest threshold decides who approves.</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>Rule</th><th>Guards</th><th style={right}>From amount</th><th>Approved by</th><th /></tr></thead>
        <tbody>
          {rules.map((r) => (
            <tr key={r.id} className={r.is_active ? "" : "voided"}>
              <td>{r.name}{r.allow_self && <span className="badge" style={{ marginLeft: 6 }}>self-approval ok</span>}</td>
              <td>{GUARDED.find((g) => g.entity === r.entity && g.action === r.action)?.label ?? `${r.entity} ${r.action}`}</td>
              <td className="num" style={right}>{Number(r.min_amount).toLocaleString("en")}</td><td>{r.approver_label ?? r.approver_group}</td>
              <td>{canEdit && <Form action={ruleToggleAction} submit={r.is_active ? "Switch off" : "Switch on"} className=""><input type="hidden" name="id" value={r.id} /><input type="hidden" name="active" value={r.is_active ? "no" : "yes"} /></Form>}</td>
            </tr>
          ))}
          {rules.length === 0 && <tr><td colSpan={5} className="muted">No rules yet. Nothing waits for approval.</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 480, marginTop: 16 }}>
          <h3>Add a rule</h3>
          <Form action={ruleAction} submit="Add rule">
            <label>Name<input name="name" required placeholder="Large purchases" /></label>
            <label>What to guard<select name="guard">{GUARDED.map((g) => <option key={`${g.entity}:${g.action}`} value={`${g.entity}:${g.action}`}>{g.label}</option>)}</select></label>
            <label>From this amount<input name="minAmount" inputMode="decimal" defaultValue="0" /></label>
            <label>Who can approve<select name="approverGroup">{groups.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}</select></label>
            <label className="checks"><span><input type="checkbox" name="allowSelf" /> The person who asked may approve it too</span></label>
          </Form>
        </div>
      )}
    </main>
  );
}

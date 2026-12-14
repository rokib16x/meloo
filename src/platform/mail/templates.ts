import type { Tx } from "../db/pool";
import { withTenant } from "../db/tx";
import { assertGroup, type Ctx } from "../security/authorize";
import { UserError } from "../errors";

export interface TemplateDef { label: string; about: string; vars: string[]; subject: string; body: string }

/** The mails Meloo sends on its own. A company can change the wording; {name}-style placeholders are filled in when sent. */
export const MAIL_TEMPLATES: Record<string, TemplateDef> = {
  password_reset: {
    label: "Password reset",
    about: "Sent when someone asks to reset their password.",
    vars: ["name", "link"],
    subject: "Reset your Meloo password",
    body: "Hello {name},\n\nSomeone asked to reset the password for your Meloo account. If it was you, open this link within the hour:\n\n{link}\n\nIf it wasn't you, ignore this message: your password stays as it is.\n",
  },
  invite: {
    label: "Invitation",
    about: "Sent when you invite a new person.",
    vars: ["name", "link"],
    subject: "You have been invited to Meloo",
    body: "Hello {name},\n\nYou have been given an account on Meloo. Open this link within three days to choose your password:\n\n{link}\n",
  },
  portal_invite: {
    label: "Customer portal invitation",
    about: "Sent when you invite a customer to see their invoices online.",
    vars: ["name", "company", "link"],
    subject: "Your invoices from {company}",
    body: "Hello {name},\n\n{company} has given you an online account where you can see your invoices and what is still owed. Open this link within three days to choose your password:\n\n{link}\n",
  },
  statement: {
    label: "Customer statement",
    about: "Sent to a customer with their account for a period: what they owed, what was invoiced and paid, and what they owe now.",
    vars: ["name", "from", "to", "statement", "closing", "overdue"],
    subject: "Your account statement, {from} to {to}",
    body: "Hello {name},\n\nHere is your account with us from {from} to {to}:\n\n{statement}\n\nBalance now: {closing}\nOf which overdue: {overdue}\n\nIf anything looks wrong, reply to this message and we will check it.\n",
  },
  invoice: {
    label: "Invoice",
    about: "Sent with a customer invoice or credit note from its page.",
    vars: ["name", "company", "document", "number", "date", "due", "lines", "total", "owed", "message", "link"],
    subject: "{document} {number} from {company}",
    body: "Hello {name},\n\n{message}{document} {number} is dated {date} and due {due}:\n\n{lines}\n\nTotal: {total}\nStill to pay: {owed}\n\n{link}Thank you for your business.\n",
  },
  followup: {
    label: "Overdue reminder",
    about: "Sent to a customer with overdue invoices.",
    vars: ["name", "reminder", "tone", "invoices", "total"],
    subject: "{reminder} overdue invoices",
    body: "Hello {name},\n\n{tone} the invoices below are past their due date:\n\n{invoices}\n\nTotal overdue: {total}\n\nIf you have already paid, please ignore this message and accept our thanks.\n",
  },
};

const fill = (text: string, vars: Record<string, string>) => text.replace(/\{([a-z_]+)\}/g, (m, k: string) => (k in vars ? vars[k]! : m));

/** The subject and text for a mail, using the company's own wording if it has changed it. */
export async function renderMail(tx: Tx, key: string, vars: Record<string, string>): Promise<{ subject: string; text: string }> {
  const def = MAIL_TEMPLATES[key];
  if (!def) throw new Error(`Unknown mail template ${key}`);
  const custom = (await tx.query("SELECT subject, body FROM mail_template WHERE key = $1", [key])).rows[0];
  return { subject: fill(custom?.subject ?? def.subject, vars).replace(/\s+/g, " ").trim(), text: fill(custom?.body ?? def.body, vars) };
}

export async function listTemplateTexts(actor: Ctx): Promise<{ key: string; def: TemplateDef; subject: string; body: string; custom: boolean }[]> {
  return withTenant(actor.tenantId, async (tx) => {
    await assertGroup(tx, actor.userId, "base.security_admin");
    const rows = new Map((await tx.query("SELECT key, subject, body FROM mail_template")).rows.map((r) => [r.key as string, r]));
    return Object.entries(MAIL_TEMPLATES).map(([key, def]) => ({ key, def, subject: rows.get(key)?.subject ?? def.subject, body: rows.get(key)?.body ?? def.body, custom: rows.has(key) }));
  });
}

export async function saveTemplate(actor: Ctx, key: string, input: { subject: string; body: string }): Promise<void> {
  const def = MAIL_TEMPLATES[key];
  if (!def) throw new UserError("That message doesn't exist.");
  const subject = input.subject.trim();
  const body = input.body.replace(/\r\n/g, "\n").trim() + "\n";
  if (!subject || body.trim() === "") throw new UserError("Both the subject and the message are needed.");
  if (subject.length > 200 || body.length > 5000) throw new UserError("That is too long.");
  const unknown = [...(subject + body).matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]!).filter((v) => !def.vars.includes(v));
  if (unknown.length) throw new UserError(`These placeholders aren't available here: ${[...new Set(unknown)].map((v) => `{${v}}`).join(", ")}. You can use ${def.vars.map((v) => `{${v}}`).join(", ")}.`);
  // The link is the whole point of these two: a message without it would lock people out.
  if (def.vars.includes("link") && !body.includes("{link}")) throw new UserError("The message must contain {link}.");
  await withTenant(actor.tenantId, async (tx) => {
    await assertGroup(tx, actor.userId, "base.security_admin");
    await tx.query("INSERT INTO mail_template (tenant_id, key, subject, body, updated_by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (tenant_id, key) DO UPDATE SET subject = EXCLUDED.subject, body = EXCLUDED.body, updated_by = EXCLUDED.updated_by, updated_at = now()", [actor.tenantId, key, subject, body, actor.userId]);
  });
}

export async function resetTemplate(actor: Ctx, key: string): Promise<void> {
  await withTenant(actor.tenantId, async (tx) => {
    await assertGroup(tx, actor.userId, "base.security_admin");
    await tx.query("DELETE FROM mail_template WHERE key = $1", [key]);
  });
}

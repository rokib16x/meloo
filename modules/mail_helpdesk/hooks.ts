import { onEvent } from "@/platform/events";
import { nextNumber } from "@/platform/data/numbering";
import type { InboundPayload } from "../mail_gateway/service";
import { dueDatesTx, pickAssigneeTx } from "../helpdesk/service";


// A message to a "ticket" address. If the subject carries a ticket number ("Re: [TK-00012] ..."), it is the customer's answer: it becomes a note on that ticket,
// and a closed ticket is reopened. Otherwise it opens a new ticket in the first team, from the customer if the address matches a contact.
onEvent<InboundPayload>("mail.inbound", "mail_helpdesk", async (tx, ctx, p) => {
  if (p.target !== "ticket") return;
  const number = /\bTK-\d{4,}\b/.exec(p.subject)?.[0];
  const existing = number ? (await tx.query("SELECT id, closed_at FROM helpdesk_ticket WHERE number = $1", [number])).rows[0] : undefined;
  if (existing) {
    await tx.query("INSERT INTO record_note (tenant_id, entity, record_id, body, author_id) VALUES ($1,'helpdesk.ticket',$2,$3,$4)", [ctx.tenantId, existing.id, `Email from ${p.fromName} <${p.fromEmail}>:\n\n${p.body || p.subject}`.slice(0, 5000), ctx.userId]);
    if (existing.closed_at) {
      const open = (await tx.query("SELECT id FROM helpdesk_stage WHERE NOT is_closing ORDER BY seq LIMIT 1")).rows[0]?.id as string | undefined;
      if (open) await tx.query("UPDATE helpdesk_ticket SET stage_id = $2, closed_at = NULL, updated_at = now() WHERE id = $1", [existing.id, open]);
    }
    p.result = { handled: true, outcome: "replied", detail: `Added to ${number}.` };
    return;
  }
  const team = (await tx.query("SELECT id FROM helpdesk_team WHERE is_active ORDER BY name LIMIT 1")).rows[0]?.id as string | undefined;
  const stage = (await tx.query("SELECT id FROM helpdesk_stage WHERE NOT is_closing ORDER BY seq, name LIMIT 1")).rows[0]?.id as string | undefined;
  if (!team || !stage) return;
  const customer = (await tx.query("SELECT id FROM party WHERE lower(email) = $1 AND is_active ORDER BY created_at LIMIT 1", [p.fromEmail])).rows[0]?.id as string | undefined;
  const now = (await tx.query("SELECT now()::text AS n")).rows[0].n as string;
  const due = await dueDatesTx(tx, team, 0, now);
  const assignee = await pickAssigneeTx(tx, team);
  const num = await nextNumber(tx, ctx.tenantId, "helpdesk.ticket", "TK");
  await tx.query(
    `INSERT INTO helpdesk_ticket (tenant_id, number, subject, description, team_id, stage_id, priority, customer_id, customer_email, assignee_id, channel, first_response_due, resolution_due, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,0,$7,$8,$9,'email',$10,$11,$12)`,
    [ctx.tenantId, num, p.subject, p.body || null, team, stage, customer ?? null, p.fromEmail, assignee, due.first, due.resolve, ctx.userId],
  );
  p.result = { handled: true, outcome: "created", detail: `Ticket ${num}.` };
});

import { onEvent } from "@/platform/events";
import { nextNumber } from "@/platform/data/numbering";
import { dueDatesTx, pickAssigneeTx } from "../helpdesk/service";

interface WebMessage { messageId: string; name: string; email: string; message: string; destination?: "messages" | "lead" | "ticket" | "both" }

// With the contact setting on "ticket" (or "both"), a visitor's message opens a ticket in the first team, at the first stage, from the customer if their
// email matches a contact. Made by the company's first user, since no one is signed in.
onEvent<WebMessage>("website.message", "website_helpdesk", async (tx, ctx, p) => {
  if (p.destination !== "ticket" && p.destination !== "both") return;
  const team = (await tx.query("SELECT id FROM helpdesk_team WHERE is_active ORDER BY name LIMIT 1")).rows[0]?.id as string | undefined;
  const stage = (await tx.query("SELECT id FROM helpdesk_stage WHERE NOT is_closing ORDER BY seq, name LIMIT 1")).rows[0]?.id as string | undefined;
  if (!team || !stage) return;
  const customer = (await tx.query("SELECT id FROM party WHERE lower(email) = lower($1) AND is_active ORDER BY created_at LIMIT 1", [p.email])).rows[0]?.id as string | undefined;
  const now = (await tx.query("SELECT now()::text AS n")).rows[0].n as string;
  const due = await dueDatesTx(tx, team, 0, now);
  const assignee = await pickAssigneeTx(tx, team);
  await tx.query(
    `INSERT INTO helpdesk_ticket (tenant_id, number, subject, description, team_id, stage_id, priority, customer_id, customer_email, assignee_id, channel, first_response_due, resolution_due, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,0,$7,$8,$9,'portal',$10,$11,$12)`,
    [ctx.tenantId, await nextNumber(tx, ctx.tenantId, "helpdesk.ticket", "TK"), `Website message from ${p.name}`.slice(0, 300), p.message, team, stage, customer ?? null, p.email, assignee, due.first, due.resolve, ctx.userId],
  );
});

import { onEvent } from "@/platform/events";
import { nextNumber } from "@/platform/data/numbering";
import type { InboundPayload } from "../mail_gateway/service";
import { pickTeamOwnerTx, scoreLeadTx } from "../crm/depth";

// A message to a "lead" address becomes a lead with source "email", assigned by the first team that hands leads out evenly, and scored.
onEvent<InboundPayload>("mail.inbound", "mail_crm", async (tx, ctx, p) => {
  if (p.target !== "lead") return;
  const team = (await tx.query("SELECT id FROM crm_team WHERE is_active AND assignment = 'balanced' ORDER BY name LIMIT 1")).rows[0]?.id as string | undefined;
  const owner = team ? await pickTeamOwnerTx(tx, team) : null;
  const number = await nextNumber(tx, ctx.tenantId, "crm.lead", "L");
  const lead = await tx.query(
    `INSERT INTO crm_lead (tenant_id, number, name, kind, contact_name, email, source, notes, owner_id, team_id, created_by) VALUES ($1,$2,$3,'lead',$4,$5,'email',$6,$7,$8,$9) RETURNING id`,
    [ctx.tenantId, number, p.subject.slice(0, 200), p.fromName, p.fromEmail, p.body || null, owner, owner ? team : null, ctx.userId],
  );
  await scoreLeadTx(tx, lead.rows[0].id as string);
  p.result = { handled: true, outcome: "created", detail: `Lead ${number}.` };
});

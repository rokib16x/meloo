import { onEvent } from "@/platform/events";
import { nextNumber } from "@/platform/data/numbering";
import { pickTeamOwnerTx, scoreLeadTx } from "../crm/depth";

interface WebMessage { messageId: string; name: string; email: string; message: string; destination?: "messages" | "lead" | "ticket" | "both" }

// A visitor's contact message becomes a lead with source "website". A team that hands leads out gets it assigned;
// otherwise it waits unassigned for someone to pick it up. The record is made by the company's first user, since no one is signed in.
onEvent<WebMessage>("website.message", "website_crm", async (tx, ctx, p) => {
  if (p.destination !== undefined && p.destination !== "lead" && p.destination !== "both") return;
  const team = (await tx.query("SELECT id FROM crm_team WHERE is_active AND assignment = 'balanced' ORDER BY name LIMIT 1")).rows[0]?.id as string | undefined;
  const owner = team ? await pickTeamOwnerTx(tx, team) : null;
  const lead = await tx.query(
    `INSERT INTO crm_lead (tenant_id, number, name, kind, contact_name, email, source, notes, owner_id, team_id, created_by)
     VALUES ($1,$2,$3,'lead',$4,$5,'website',$6,$7,$8,$9) RETURNING id`,
    [ctx.tenantId, await nextNumber(tx, ctx.tenantId, "crm.lead", "L"), `Website enquiry from ${p.name}`.slice(0, 200), p.name, p.email, p.message, owner, owner ? team : null, ctx.userId],
  );
  await scoreLeadTx(tx, lead.rows[0].id as string);
});

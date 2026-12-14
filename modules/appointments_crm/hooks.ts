import { onEvent } from "@/platform/events";
import { nextNumber } from "@/platform/data/numbering";
import { pickTeamOwnerTx, scoreLeadTx } from "../crm/depth";

interface Booked {
  bookingId: string; typeName: string; name: string; email: string; phone: string | null; note: string | null;
  answers: { question: string; answer: string }[]; local: string; timezone: string; staffId: string; createLead: boolean;
}

// A booking of a kind that creates leads becomes a lead with source "appointment", owned by the person the booking is with
// (or handed out by a team that balances leads, for resource bookings whose contact may not sell). It runs inside the booking.
onEvent<Booked>("appointments.booked", "appointments_crm", async (tx, ctx, p) => {
  if (!p.createLead) return;
  const notes = [`${p.typeName} on ${p.local} (${p.timezone})`, p.note, ...p.answers.map((a) => `${a.question}: ${a.answer}`)].filter(Boolean).join("\n");
  let owner: string | null = p.staffId;
  let team: string | null = null;
  if (!owner) {
    team = (await tx.query("SELECT id FROM crm_team WHERE is_active AND assignment = 'balanced' ORDER BY name LIMIT 1")).rows[0]?.id ?? null;
    owner = team ? await pickTeamOwnerTx(tx, team) : null;
  }
  const lead = await tx.query(
    `INSERT INTO crm_lead (tenant_id, number, name, kind, contact_name, email, phone, source, notes, owner_id, team_id, created_by)
     VALUES ($1,$2,$3,'lead',$4,$5,$6,'appointment',$7,$8,$9,$10) RETURNING id`,
    [ctx.tenantId, await nextNumber(tx, ctx.tenantId, "crm.lead", "L"), `${p.typeName}: ${p.name}`.slice(0, 200), p.name, p.email, p.phone, notes.slice(0, 5000), owner, owner ? team : null, ctx.userId],
  );
  await scoreLeadTx(tx, lead.rows[0].id as string);
});

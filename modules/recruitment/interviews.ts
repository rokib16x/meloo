import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { getRow } from "@/platform/data/crud";
import { check, isoDate } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { assertCan, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const APPLICANT = "recruitment.applicant";
export interface Interview { id: string; interviewer_id: string; interviewer_name: string; held_on: string; rating: number; recommendation: "hire" | "maybe" | "no"; strengths: string | null; concerns: string | null }
export interface InterviewSummary { interviews: number; average: string | null; hire: number; maybe: number; no: number }

const input = z.object({
  rating: z.coerce.number().int().min(1, "Give a rating from 1 to 5.").max(5, "Give a rating from 1 to 5."),
  recommendation: z.enum(["hire", "maybe", "no"], { message: "Choose hire, maybe or no." }),
  heldOn: z.union([isoDate, z.literal(""), z.null()]).transform((v) => v || null).optional(),
  strengths: z.string().trim().max(1000).optional().transform((v) => v || null),
  concerns: z.string().trim().max(1000).optional().transform((v) => v || null),
});

/** A recruiter writes their scorecard for an interview they took part in. It is theirs: they can add more (another round), not write for someone else. */
export async function addInterview(ctx: Ctx, applicantId: string, raw: z.input<typeof input>): Promise<void> {
  const d = check(input, raw, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, APPLICANT, "write");
    const a = await getRow<{ state: string }>(tx, ctx, catalogue, APPLICANT, applicantId);
    if (a.state === "refused") throw new UserError("This applicant was refused. Bring them back to add interviews.");
    await tx.query("INSERT INTO rec_interview (tenant_id, applicant_id, interviewer_id, held_on, rating, recommendation, strengths, concerns) VALUES ($1,$2,$3,COALESCE($4::date, current_date),$5,$6,$7,$8)", [ctx.tenantId, applicantId, ctx.userId, d.heldOn ?? null, d.rating, d.recommendation, d.strengths, d.concerns]);
  });
}

export async function listInterviews(ctx: Ctx, applicantId: string): Promise<{ rows: Interview[]; summary: InterviewSummary }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, APPLICANT, "read");
    await getRow(tx, ctx, catalogue, APPLICANT, applicantId);
    const rows = (await tx.query("SELECT i.id, i.interviewer_id, u.name AS interviewer_name, i.held_on::text, i.rating, i.recommendation, i.strengths, i.concerns FROM rec_interview i JOIN app_user u ON u.id = i.interviewer_id WHERE i.applicant_id = $1 ORDER BY i.held_on DESC, i.created_at DESC", [applicantId])).rows as Interview[];
    const s = (await tx.query("SELECT count(*)::int AS n, round(avg(rating)::numeric, 1)::text AS avg, count(*) FILTER (WHERE recommendation = 'hire')::int AS h, count(*) FILTER (WHERE recommendation = 'maybe')::int AS m, count(*) FILTER (WHERE recommendation = 'no')::int AS no FROM rec_interview WHERE applicant_id = $1", [applicantId])).rows[0];
    return { rows, summary: { interviews: s.n, average: s.avg, hire: s.h, maybe: s.m, no: s.no } };
  });
}

/** Take back a scorecard: its author or a recruitment manager. */
export async function removeInterview(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, APPLICANT, "write");
    const i = (await tx.query("SELECT interviewer_id FROM rec_interview WHERE id = $1", [id])).rows[0];
    if (!i) throw new UserError("That scorecard isn't available.");
    if (i.interviewer_id !== ctx.userId) await assertCan(tx, ctx, catalogue, APPLICANT, "delete");
    await tx.query("DELETE FROM rec_interview WHERE id = $1", [id]);
  });
}

// ---------------------------------------------------------------- offer

export type OfferState = "draft" | "sent" | "accepted" | "declined";

/** Write the offer: the salary offered, as a draft. Changing it sends it back to draft. Hired or refused applicants have no offer to make. */
export async function makeOffer(ctx: Ctx, applicantId: string, salary: string): Promise<void> {
  const s = check(z.string().trim().regex(/^\d{1,12}(\.\d{1,2})?$/, "Enter the monthly salary offered, like 45000.").refine((v) => Number(v) > 0, "The offer must be more than zero."), salary, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, APPLICANT, "write");
    const a = await getRow<{ state: string }>(tx, ctx, catalogue, APPLICANT, applicantId);
    if (a.state !== "active") throw new UserError("Only an applicant still in the running can be made an offer.");
    await tx.query("UPDATE rec_applicant SET offered_salary = $2, offer_state = 'draft', offer_on = NULL, updated_at = now() WHERE id = $1", [applicantId, s]);
  });
}

/** Move the offer along: sent to the candidate, then accepted or declined. A declined offer can be redrafted. */
export async function setOfferState(ctx: Ctx, applicantId: string, state: OfferState): Promise<void> {
  if (!["draft", "sent", "accepted", "declined"].includes(state)) throw new UserError("Choose an offer status.");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, APPLICANT, "write");
    const a = (await tx.query("SELECT state, offer_state FROM rec_applicant WHERE id = $1", [applicantId])).rows[0];
    if (!a) throw new UserError("That applicant isn't available.");
    if (!a.offer_state) throw new UserError("Make an offer first.");
    if (a.state !== "active") throw new UserError("Only an applicant still in the running has an open offer.");
    const ok: Record<string, string[]> = { draft: ["sent"], sent: ["accepted", "declined", "draft"], accepted: [], declined: ["draft"] };
    if (!ok[a.offer_state as string]!.includes(state)) throw new UserError(`An offer that is ${a.offer_state} can't become ${state}.`);
    await tx.query("UPDATE rec_applicant SET offer_state = $2, offer_on = CASE WHEN $2 = 'sent' THEN current_date ELSE offer_on END, updated_at = now() WHERE id = $1", [applicantId, state]);
  });
}

export async function withdrawOffer(ctx: Ctx, applicantId: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, APPLICANT, "write");
    const a = (await tx.query("SELECT offer_state FROM rec_applicant WHERE id = $1", [applicantId])).rows[0];
    if (!a?.offer_state) throw new UserError("There is no offer to withdraw.");
    if (a.offer_state === "accepted") throw new UserError("An accepted offer can't be withdrawn here. Refuse the applicant instead.");
    await tx.query("UPDATE rec_applicant SET offered_salary = NULL, offer_state = NULL, offer_on = NULL, updated_at = now() WHERE id = $1", [applicantId]);
  });
}

export async function getOffer(ctx: Ctx, applicantId: string): Promise<{ salary: string; state: OfferState; on: string | null } | null> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, APPLICANT, "read");
    await getRow(tx, ctx, catalogue, APPLICANT, applicantId);
    const r = (await tx.query("SELECT offered_salary::text AS salary, offer_state AS state, offer_on::text AS on FROM rec_applicant WHERE id = $1", [applicantId])).rows[0];
    return r?.state ? (r as { salary: string; state: OfferState; on: string | null }) : null;
  });
}

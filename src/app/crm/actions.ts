"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  convertLead, createLead, createTag, deleteLead, deleteLostReason, deleteStage, deleteTag, loseLead, moveStage, restoreLead, saveLostReason, saveStage, saveTeam, deleteTeam, updateLead, winLead,
  type LeadInput,
} from "@modules/crm/service";
import { deleteScoreRule, mergeLeads, saveScoreRule, setTeamMembers } from "@modules/crm/depth";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");

function leadFields(f: FormData): LeadInput {
  const num = (k: string) => (str(f, k) === "" ? undefined : Number(str(f, k)));
  return {
    name: str(f, "name"), contactId: str(f, "contactId"), contactName: str(f, "contactName"), companyName: str(f, "companyName"), email: str(f, "email"), phone: str(f, "phone"),
    expectedRevenue: str(f, "expectedRevenue") || "0", probability: str(f, "probability") || undefined, priority: num("priority"), ownerId: str(f, "ownerId"), teamId: str(f, "teamId"),
    expectedClose: str(f, "expectedClose"), source: str(f, "source"), notes: str(f, "notes"), tagIds: f.getAll("tagId").map(String).filter(Boolean),
  };
}

export async function createLeadAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  try {
    const l = await createLead(s, { ...leadFields(f), kind: str(f, "kind") === "opportunity" ? "opportunity" : "lead" });
    revalidatePath("/crm", "layout");
    redirect(`/crm/leads/${l.id}`);
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
}

export async function saveLeadAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await updateLead(s, str(f, "id"), leadFields(f));
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/crm", "layout");
  return { ok: true, message: t("Saved.") };
}

async function run(work: () => Promise<unknown>, ok: string, to?: string): Promise<Result> {
  try {
    await work();
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/crm", "layout");
  if (to) redirect(to);
  return { ok: true, message: ok };
}

export async function convertLeadAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => convertLead(s, str(f, "id"), { createContact: f.get("createContact") === "on" }), t("Converted to an opportunity."));
}
export async function winLeadAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => winLead(s, str(f, "id")), t("Marked as won."));
}
export async function loseLeadAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => loseLead(s, str(f, "id"), str(f, "reasonId") || undefined), t("Marked as lost."));
}
export async function restoreLeadAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => restoreLead(s, str(f, "id")), t("Reopened."));
}
export async function deleteLeadAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteLead(s, str(f, "id")), t("Deleted."), "/crm");
}

/** The small arrows on a board card. */
export async function moveStageAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await moveStage(s, str(f, "id"), str(f, "stageId")).catch(() => undefined);
  revalidatePath("/crm", "layout");
}

/** Dropping a card on another column of the board. */
export async function dragStageAction(id: string, stageId: string): Promise<{ ok: boolean }> {
  const s = await requireSession();
  try {
    await moveStage(s, id, stageId);
  } catch {
    return { ok: false };
  }
  revalidatePath("/crm", "layout");
  return { ok: true };
}

/** The one-line form under a column's "+". */
export async function quickDealAction(f: FormData): Promise<{ ok: boolean; message?: string }> {
  const s = await requireSession();
  try {
    await createLead(s, { name: str(f, "name"), kind: "opportunity", stageId: str(f, "stageId"), expectedRevenue: str(f, "expectedRevenue") || "0", contactName: str(f, "contactName") });
  } catch (e) {
    const r = failure(e);
    return { ok: false, message: r && !r.ok ? r.message : "" };
  }
  revalidatePath("/crm", "layout");
  return { ok: true };
}

/** The stars on a board card. */
export async function setPriorityAction(id: string, priority: number): Promise<{ ok: boolean }> {
  const s = await requireSession();
  try {
    await updateLead(s, id, { priority });
  } catch {
    return { ok: false };
  }
  revalidatePath("/crm", "layout");
  return { ok: true };
}

export async function saveStageAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveStage(s, { id: str(f, "id") || undefined, name: str(f, "name"), seq: str(f, "seq") ? Number(str(f, "seq")) : undefined, probability: str(f, "probability") || undefined, color: str(f, "color") }), t("Saved."));
}
export async function deleteStageAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteStage(s, str(f, "id")), t("Deleted."));
}
export async function saveReasonAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveLostReason(s, { id: str(f, "id") || undefined, name: str(f, "name") }), t("Saved."));
}
export async function deleteReasonAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteLostReason(s, str(f, "id")), t("Deleted."));
}
export async function createTagAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => createTag(s, str(f, "name")), t("Saved."));
}
export async function deleteTagAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteTag(s, str(f, "id")), t("Deleted."));
}
export async function saveTeamAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveTeam(s, { id: str(f, "id") || undefined, name: str(f, "name"), leaderId: str(f, "leaderId") || null }), t("Saved."));
}
export async function deleteTeamAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteTeam(s, str(f, "id")), t("Deleted."));
}

export async function setTeamMembersAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => setTeamMembers(s, str(f, "id"), { memberIds: f.getAll("memberId").map(String), assignment: str(f, "assignment") === "balanced" ? "balanced" : "manual" }), t("Saved."));
}
export async function saveScoreRuleAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveScoreRule(s, { id: str(f, "id") || undefined, name: str(f, "name"), field: str(f, "field") as never, value: str(f, "value"), points: str(f, "points") as never }), t("Saved."));
}
export async function deleteScoreRuleAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteScoreRule(s, str(f, "id")), t("Deleted."));
}
export async function mergeLeadsAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const keep = str(f, "keepId");
  return run(() => mergeLeads(s, keep, f.getAll("mergeId").map(String)), t("Merged."), str(f, "back") === "lead" ? `/crm/leads/${keep}` : "/crm/duplicates");
}

"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createApplicant, createOpening, deleteApplicant, deleteOpening, deleteRefuseReason, deleteStage, hireApplicant, moveApplicant, refuseApplicant, reopenApplicant, saveRefuseReason, saveStage, setKanbanState, setOpeningState, toggleFavorite, updateApplicant, updateOpening, type KanbanState } from "@modules/recruitment/service";
import { runBulk } from "../ui/bulk";
import { addInterview, makeOffer, removeInterview, setOfferState, withdrawOffer } from "@modules/recruitment/interviews";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");

async function run(work: () => Promise<unknown>, ok: string): Promise<Result> {
  try {
    await work();
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
  revalidatePath("/recruitment", "layout");
  return { ok: true, message: ok };
}

const applicantFields = (f: FormData) => ({
  openingId: str(f, "openingId"), name: str(f, "name"), email: str(f, "email"), phone: str(f, "phone"), source: str(f, "source"), notes: str(f, "notes"), priority: Number(str(f, "priority") || 0), expectedSalary: str(f, "expectedSalary"),
  ...(f.has("recruiterId") ? { recruiterId: str(f, "recruiterId"), tags: str(f, "tags"), linkedin: str(f, "linkedin"), degree: str(f, "degree"), availability: str(f, "availability"), proposedSalary: str(f, "proposedSalary") } : {}),
});

export async function createApplicantAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  let id = "";
  try {
    id = (await createApplicant(s, applicantFields(f))).id;
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/recruitment", "layout");
  redirect(`/recruitment/${id}`);
}
export async function saveApplicantAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => updateApplicant(s, str(f, "id"), applicantFields(f)), t("Saved."));
}
export async function moveApplicantAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await moveApplicant(s, str(f, "id"), str(f, "stageId")).catch(() => undefined);
  revalidatePath("/recruitment", "layout");
}
export async function refuseApplicantAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => refuseApplicant(s, str(f, "id"), str(f, "reason"), { reasonId: str(f, "reasonId") || undefined }), t("Refused."));
}
export async function reopenApplicantAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => reopenApplicant(s, str(f, "id")), t("Back in the running."));
}
export async function hireApplicantAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => hireApplicant(s, str(f, "id"), { hireDate: str(f, "hireDate") || undefined }), t("Hired. The employee record is created."));
}
export async function deleteApplicantAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const r = await run(() => deleteApplicant(s, str(f, "id")), "");
  if (r && !r.ok) return r;
  redirect("/recruitment");
}
export async function saveOpeningAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const body = {
    name: str(f, "name"), jobId: str(f, "jobId"), departmentId: str(f, "departmentId"), recruiterId: str(f, "recruiterId"), positions: Number(str(f, "positions") || 1), description: str(f, "description"),
    ...(f.has("tags") ? { tags: str(f, "tags"), salaryMin: str(f, "salaryMin"), salaryMax: str(f, "salaryMax"), isPublished: f.get("isPublished") === "on" } : {}),
  };
  return run(() => (str(f, "id") ? updateOpening(s, str(f, "id"), body) : createOpening(s, body)), t("Saved."));
}
export async function setOpeningStateAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => setOpeningState(s, str(f, "id"), str(f, "state") === "closed" ? "closed" : "open"), t("Saved."));
}
export async function deleteOpeningAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteOpening(s, str(f, "id")), t("Deleted."));
}
export async function saveStageAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveStage(s, { id: str(f, "id") || undefined, name: str(f, "name"), seq: str(f, "seq") ? Number(str(f, "seq")) : undefined, isHired: f.get("isHired") === "on", color: str(f, "color") }), t("Saved."));
}
export async function deleteStageAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteStage(s, str(f, "id")), t("Deleted."));
}

/** Dropping a card on another column of the board. */
export async function dragApplicantAction(id: string, stageId: string): Promise<{ ok: boolean }> {
  const s = await requireSession();
  try {
    await moveApplicant(s, id, stageId);
  } catch {
    return { ok: false };
  }
  revalidatePath("/recruitment", "layout");
  return { ok: true };
}

export async function addInterviewAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => addInterview(s, str(f, "id"), { rating: Number(str(f, "rating")), recommendation: str(f, "recommendation") as "hire", heldOn: str(f, "heldOn"), strengths: str(f, "strengths"), concerns: str(f, "concerns") }), t("Saved."));
}
export async function removeInterviewAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await removeInterview(s, str(f, "interviewId")).catch(() => undefined);
  revalidatePath("/recruitment", "layout");
}
export async function makeOfferAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => makeOffer(s, str(f, "id"), str(f, "salary")), t("Saved."));
}
export async function offerStateAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => setOfferState(s, str(f, "id"), str(f, "state") as "sent"), t("Saved."));
}
export async function withdrawOfferAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => withdrawOffer(s, str(f, "id")), t("Offer withdrawn."));
}

/** The star on a job position card. */
export async function toggleFavoriteAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await toggleFavorite(s, str(f, "id")).catch(() => undefined);
  revalidatePath("/recruitment", "layout");
}
/** The dot on an applicant card: in progress, ready, waiting, blocked. */
export async function setKanbanStateAction(f: FormData): Promise<void> {
  const s = await requireSession();
  const k = str(f, "state");
  if (["normal", "done", "waiting", "blocked"].includes(k)) await setKanbanState(s, str(f, "id"), k as KanbanState).catch(() => undefined);
  revalidatePath("/recruitment", "layout");
}
export async function refuseApplicantBulk(reasonId: string, ids: string[]): Promise<Result> {
  const s = await requireSession();
  const r = await runBulk(ids, (id) => refuseApplicant(s, id, "", { reasonId }));
  revalidatePath("/recruitment", "layout");
  return r;
}
export async function saveRefuseReasonAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveRefuseReason(s, { id: str(f, "id") || undefined, name: str(f, "name"), seq: str(f, "seq") ? Number(str(f, "seq")) : undefined, isActive: str(f, "id") ? f.get("isActive") === "on" : undefined }), t("Saved."));
}
export async function deleteRefuseReasonAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteRefuseReason(s, str(f, "id")), t("Deleted."));
}

"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { assignTicket, closeTicket, createTicket, deleteSla, deleteStage, deleteTeam, deleteTicket, moveTicket, reopenTicket, respondToTicket, saveSla, saveStage, saveTeam, updateTicket } from "@modules/helpdesk/service";
import { deleteCanned, mergeTickets, saveCanned } from "@modules/helpdesk/replies";
import { saveWorkingHours } from "@modules/helpdesk/hours";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");

async function run(work: () => Promise<unknown>, ok: string, to?: string): Promise<Result> {
  try {
    await work();
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
  revalidatePath("/helpdesk", "layout");
  if (to) redirect(to);
  return { ok: true, message: ok };
}

export async function createTicketAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  let id = "";
  const r = await run(async () => { id = (await createTicket(s, { subject: str(f, "subject"), description: str(f, "description"), teamId: str(f, "teamId"), priority: Number(str(f, "priority") || 0), customerId: str(f, "customerId"), customerEmail: str(f, "customerEmail"), assigneeId: str(f, "assigneeId"), channel: (["email", "portal", "phone"].includes(str(f, "channel")) ? str(f, "channel") : "manual") as "manual" }) ).id; }, "");
  if (r && !r.ok) return r;
  redirect(`/helpdesk/tickets/${id}`);
}
export async function saveTicketAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => updateTicket(s, str(f, "id"), { subject: str(f, "subject"), description: str(f, "description"), teamId: str(f, "teamId"), priority: Number(str(f, "priority") || 0), customerId: str(f, "customerId"), customerEmail: str(f, "customerEmail"), assigneeId: str(f, "assigneeId") }), t("Saved."));
}
export async function respondAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => respondToTicket(s, str(f, "id"), str(f, "body")), t("Reply saved."));
}
export async function moveTicketAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await moveTicket(s, str(f, "id"), str(f, "stageId")).catch(() => undefined);
  revalidatePath("/helpdesk", "layout");
}
export async function closeTicketAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => closeTicket(s, str(f, "id")), t("Ticket closed."));
}
export async function reopenTicketAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => reopenTicket(s, str(f, "id")), t("Ticket reopened."));
}
export async function takeTicketAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => assignTicket(s, str(f, "id"), s.userId), t("It's yours now."));
}
export async function deleteTicketAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteTicket(s, str(f, "id")), t("Deleted."), "/helpdesk/tickets");
}
export async function saveTeamAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveTeam(s, { id: str(f, "id") || undefined, name: str(f, "name"), assignment: str(f, "assignment") === "balanced" ? "balanced" : "manual", memberIds: str(f, "id") ? f.getAll("memberId").map(String) : undefined }), t("Saved."));
}
export async function deleteTeamAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteTeam(s, str(f, "id")), t("Deleted."));
}
export async function saveStageAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveStage(s, { id: str(f, "id") || undefined, name: str(f, "name"), seq: str(f, "seq") ? Number(str(f, "seq")) : undefined, isClosing: f.get("isClosing") === "on", color: str(f, "color") }), t("Saved."));
}
export async function deleteStageAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteStage(s, str(f, "id")), t("Deleted."));
}
export async function saveSlaAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveSla(s, { name: str(f, "name"), teamId: str(f, "teamId") || null, minPriority: Number(str(f, "minPriority") || 0), kind: str(f, "kind") === "resolution" ? "resolution" : "first_response", targetHours: str(f, "targetHours") }), t("Saved."));
}
export async function deleteSlaAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteSla(s, str(f, "id")), t("Deleted."));
}

export async function saveCannedAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveCanned(s, { id: str(f, "id") || undefined, name: str(f, "name"), body: str(f, "body"), isActive: f.has("id") ? f.get("isActive") === "on" : undefined }), t("Saved."));
}
export async function deleteCannedAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteCanned(s, str(f, "id")), t("Deleted."));
}
export async function mergeTicketsAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => mergeTickets(s, str(f, "keepId"), f.getAll("mergeId").map(String)), t("Merged."));
}

/** Dropping a card on another column of the board. */
export async function dragTicketAction(id: string, stageId: string): Promise<{ ok: boolean }> {
  const s = await requireSession();
  try {
    await moveTicket(s, id, stageId);
  } catch {
    return { ok: false };
  }
  revalidatePath("/helpdesk", "layout");
  return { ok: true };
}

/** Hours arrive as fields h-<weekday>-<n>-start and -end (two windows a day); empty pairs are skipped. */
export async function saveHoursAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const windows: { weekday: number; start: string; end: string }[] = [];
  for (let d = 0; d < 7; d++) for (let n = 0; n < 2; n++) {
    const start = str(f, `h-${d}-${n}-start`);
    const end = str(f, `h-${d}-${n}-end`);
    if (start || end) windows.push({ weekday: d, start, end });
  }
  try {
    await saveWorkingHours(s, { timezone: str(f, "timezone") || undefined, windows });
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/helpdesk", "layout");
  return { ok: true, message: t("Saved.") };
}

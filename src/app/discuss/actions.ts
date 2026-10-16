"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { addToChannel, createChannel, joinChannel, leaveChannel, openDirect, postMessage, removeMessage } from "@modules/discuss/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");

/** Used by the message box: no page reload, so what is being typed elsewhere is not lost. */
export async function sendAction(channelId: string, body: string): Promise<{ ok: boolean; message?: string }> {
  const s = await requireSession();
  try {
    await postMessage(s, channelId, body);
  } catch (e) {
    const r = failure(e);
    return { ok: false, message: r && !r.ok ? r.message : "" };
  }
  revalidatePath("/discuss", "layout");
  return { ok: true };
}

export async function createChannelAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  let id = "";
  try {
    id = await createChannel(s, { name: str(f, "name"), isPrivate: f.get("isPrivate") === "on", memberIds: f.getAll("memberId").map(String).filter(Boolean) });
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
  revalidatePath("/discuss", "layout");
  redirect(`/discuss?c=${id}`);
}

export async function directAction(f: FormData): Promise<void> {
  const s = await requireSession();
  const id = await openDirect(s, str(f, "userId")).catch(() => null);
  revalidatePath("/discuss", "layout");
  redirect(id ? `/discuss?c=${id}` : "/discuss");
}

export async function joinAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await joinChannel(s, str(f, "id")).catch(() => undefined);
  revalidatePath("/discuss", "layout");
  redirect(`/discuss?c=${str(f, "id")}`);
}

export async function leaveAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await leaveChannel(s, str(f, "id")).catch(() => undefined);
  revalidatePath("/discuss", "layout");
  redirect("/discuss");
}

export async function addPersonAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await addToChannel(s, str(f, "id"), str(f, "userId"));
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/discuss", "layout");
  return { ok: true, message: t("Added.") };
}

export async function removeMessageAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await removeMessage(s, str(f, "id")).catch(() => undefined);
  revalidatePath("/discuss", "layout");
}

"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cancelSignRequest, createSignRequest } from "@modules/sign/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");

export async function createSignRequestAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const names = f.getAll("signerName").map(String);
  const emails = f.getAll("signerEmail").map(String);
  const signers = names.map((name, i) => ({ name: name.trim(), email: (emails[i] ?? "").trim() })).filter((x) => x.name || x.email);
  let id = "";
  try {
    id = (await createSignRequest(s, { documentId: str(f, "documentId"), title: str(f, "title"), message: str(f, "message"), signers }, process.env.MELOO_BASE_URL ?? "http://localhost:3001")).id;
    revalidatePath("/sign", "layout");
    redirect(`/sign/${id}`);
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
}

export async function cancelSignRequestAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await cancelSignRequest(s, str(f, "id"));
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/sign", "layout");
  return { ok: true, message: t("Request cancelled.") };
}

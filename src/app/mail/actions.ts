"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { createAlias, deleteAlias, renewAlias, setAliasActive, type Target } from "@modules/mail_gateway/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

async function baseUrl(): Promise<string> {
  const h = await headers();
  return process.env.MELOO_BASE_URL ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost:3001"}`;
}

/** The private web address is shown once, in the message that comes back. */
export async function createAliasAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const { token } = await createAlias(s, { name: str(f, "name"), target: str(f, "target") as Target });
    revalidatePath("/mail", "layout");
    return { ok: true, message: t("Created. Give your mail service this address (it is shown only now): {url}", { url: `${await baseUrl()}/api/mail/inbound/${token}` }) };
  } catch (e) {
    return failure(e);
  }
}
export async function renewAliasAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const { token } = await renewAlias(s, str(f, "id"));
    revalidatePath("/mail", "layout");
    return { ok: true, message: t("New address (the old one stopped working): {url}", { url: `${await baseUrl()}/api/mail/inbound/${token}` }) };
  } catch (e) {
    return failure(e);
  }
}
export async function toggleAliasAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await setAliasActive(s, str(f, "id"), str(f, "active") === "1");
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/mail", "layout");
  return { ok: true, message: t("Saved.") };
}
export async function deleteAliasAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await deleteAlias(s, str(f, "id"));
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/mail", "layout");
  return { ok: true, message: t("Deleted.") };
}

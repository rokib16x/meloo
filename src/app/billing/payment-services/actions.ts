"use server";

import { revalidatePath } from "next/cache";
import { bookPaidTransaction, createPayLink, saveProvider } from "@modules/payments_online/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { failure, type Result } from "../../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

export async function saveProviderAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const config: Record<string, string> = {};
  for (const [k, v] of f.entries()) if (k.startsWith("cfg:")) config[k.slice(4)] = String(v);
  try {
    await saveProvider(s, { code: str(f, "code"), enabled: f.get("enabled") === "on", mode: str(f, "mode") === "live" ? "live" : "test", journalId: str(f, "journalId"), outletId: str(f, "outletId"), config });
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/billing", "layout");
  return { ok: true, message: t("Saved.") };
}

/** Make a payment link for an invoice and show it once. */
export async function payLinkAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const { token } = await createPayLink(s, str(f, "invoiceId"));
    const base = process.env.MELOO_BASE_URL ?? "http://localhost:3001";
    return { ok: true, message: t("Payment link: {url}", { url: `${base}/pay/${token}` }) };
  } catch (e) {
    return failure(e);
  }
}

export async function bookPaidAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await bookPaidTransaction(s, str(f, "id"));
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/billing", "layout");
  return { ok: true, message: t("Booked.") };
}

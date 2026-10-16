"use server";

import { headers } from "next/headers";
import { declineAsSigner, signAsSigner } from "@modules/sign/service";
import { getT } from "@/i18n/server";
import { addressFrom } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import { failure, type Result } from "../../ui/result";

export async function signAction(_p: Result, f: FormData): Promise<Result> {
  const t = await getT();
  const from = addressFrom(await headers());
  const v = await rateLimit(rateKey("sign-submit", from), { limit: 20, windowSec: 10 * 60 });
  if (!v.ok) return { ok: false, message: t("Too many attempts from here. Try again later.") };
  try {
    await signAsSigner(String(f.get("token") ?? ""), { typedName: String(f.get("typedName") ?? ""), agree: f.get("agree") === "on" ? true : (false as unknown as true), signaturePng: String(f.get("signature") ?? "") || undefined, from });
  } catch (e) {
    return failure(e);
  }
  return { ok: true, message: t("Thank you. Your signature was recorded.") };
}

export async function declineAction(_p: Result, f: FormData): Promise<Result> {
  const t = await getT();
  try {
    await declineAsSigner(String(f.get("token") ?? ""), String(f.get("reason") ?? ""));
  } catch (e) {
    return failure(e);
  }
  return { ok: true, message: t("You declined to sign. The sender was told.") };
}

"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { bookSlot, publicType } from "@modules/appointments/service";
import { getT } from "@/i18n/server";
import { findTenantId } from "@/platform/tenants";
import { addressFrom } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import { failure, type Result } from "../../../../ui/result";

export async function bookAction(_p: Result, f: FormData): Promise<Result> {
  const t = await getT();
  const h = await headers();
  const v = await rateLimit(rateKey("book-submit", addressFrom(h)), { limit: 6, windowSec: 10 * 60 });
  if (!v.ok) return { ok: false, message: t("Too many attempts from here. Try again later.") };
  // A hidden field real visitors leave empty: a robot that fills in everything is quietly thanked and ignored.
  if (String(f.get("website") ?? "") !== "") return { ok: true, message: t("Thank you. You are booked.") };
  const company = String(f.get("company") ?? "");
  const tenantId = await findTenantId(company);
  const type = await publicType(tenantId, String(f.get("slug") ?? ""));
  if (!tenantId || !type) return { ok: false, message: t("This page isn't available.") };
  const base = process.env.MELOO_BASE_URL ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost:3001"}`;
  let token: string;
  try {
    // Answers arrive as q-<question id>; checkbox questions send one field per ticked answer. Only this kind's questions are read.
    const answers: Record<string, string[]> = {};
    for (const q of type.questions) answers[q.id] = f.getAll(`q-${q.id}`).map(String).slice(0, 30);
    token = (await bookSlot(tenantId, type.id, {
      startsAt: String(f.get("startsAt") ?? ""), name: String(f.get("name") ?? ""), email: String(f.get("email") ?? ""), phone: String(f.get("phone") ?? ""), note: String(f.get("note") ?? ""),
      staffId: String(f.get("staffId") ?? ""), answers,
      guests: String(f.get("guests") ?? ""), seats: (Number(f.get("seats")) || undefined) as number | undefined, link: String(f.get("link") ?? "") || undefined,
    }, base)).token;
  } catch (e) {
    return failure(e);
  }
  redirect(`/book/cancel/${token}?booked=1`);
}

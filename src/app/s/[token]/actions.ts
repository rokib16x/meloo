"use server";

import { headers } from "next/headers";
import { submitResponse } from "@modules/surveys/service";
import { getT } from "@/i18n/server";
import { addressFrom } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import { failure, type Result } from "../../ui/result";

export async function answerSurveyAction(_p: Result, f: FormData): Promise<Result> {
  const t = await getT();
  const v = await rateLimit(rateKey("survey-answer", addressFrom(await headers())), { limit: 20, windowSec: 10 * 60 });
  if (!v.ok) return { ok: false, message: t("Too many answers from here. Try again later.") };
  const answers: Record<string, string | string[]> = {};
  for (const key of new Set([...f.keys()])) {
    if (!key.startsWith("q:")) continue;
    const all = f.getAll(key).map(String);
    answers[key.slice(2)] = all.length > 1 ? all : all[0] ?? "";
  }
  try {
    await submitResponse(String(f.get("token") ?? ""), answers, String(f.get("respondent") ?? ""));
  } catch (e) {
    return failure(e);
  }
  return { ok: true, message: t("Thank you. Your answers were recorded.") };
}

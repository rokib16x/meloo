import { getT } from "@/i18n/server";
import { failure, type Result } from "./result";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Run one action over the rows a person ticked. Each row goes through the same service call (and so the same permission
 * checks) as the single-record button, one by one; a row that fails does not stop the others. Server code only.
 */
export async function runBulk(ids: unknown, work: (id: string) => Promise<unknown>): Promise<Result> {
  const t = await getT();
  const { done, failed, firstError } = await applyToEach(ids, work);
  if (done + failed === 0) return { ok: false, message: t("Nothing was selected.") };
  if (failed === 0) return { ok: true, message: t("{n} done.", { n: done }) };
  return { ok: done > 0, message: t("{n} done, {m} not: {reason}", { n: done, m: failed, reason: t(firstError) }) };
}

/** Runs `work` once per valid, distinct id (at most 200), carrying on past failures. */
export async function applyToEach(ids: unknown, work: (id: string) => Promise<unknown>): Promise<{ done: number; failed: number; firstError: string }> {
  const list = Array.isArray(ids) ? [...new Set(ids.filter((x): x is string => typeof x === "string" && UUID.test(x)))].slice(0, 200) : [];
  let done = 0;
  let firstError = "";
  for (const id of list) {
    try {
      await work(id);
      done++;
    } catch (e) {
      firstError ||= failure(e)?.message ?? "";
    }
  }
  return { done, failed: list.length - done, firstError };
}

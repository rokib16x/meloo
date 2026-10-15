"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { applyBundle } from "@/bundles/apply";
import { requireSession } from "@/platform/auth/next";
import { failure, type Result } from "../../ui/result";

const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");

export async function applyBundleAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const id = String(f.get("bundle") ?? "");
  try {
    await applyBundle(s.tenantId, id, { actorId: s.userId, withDemo: f.get("demo") === "on" });
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
  revalidatePath("/", "layout");
  redirect(`/apps/bundles?done=${encodeURIComponent(id)}`);
}

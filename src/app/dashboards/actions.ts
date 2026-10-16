"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { addTile, createBoard, deleteBoard, moveTile, removeTile, updateBoard } from "@modules/dashboards/service";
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
  revalidatePath("/dashboards", "layout");
  if (to) redirect(to);
  return { ok: true, message: ok };
}

export async function createBoardAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  let id = "";
  const r = await run(async () => { id = (await createBoard(s, { name: str(f, "name"), shared: f.get("shared") === "on" })).id; }, t("Saved."));
  if (r && !r.ok) return r;
  redirect(`/dashboards/${id}`);
}
export async function updateBoardAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => updateBoard(s, str(f, "id"), { name: str(f, "name"), shared: f.get("shared") === "on" }), t("Saved."));
}
export async function deleteBoardAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteBoard(s, str(f, "id")), t("Deleted."), "/dashboards");
}
export async function addTileAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => addTile(s, str(f, "boardId"), { metric: str(f, "metric"), view: str(f, "view") === "table" ? "table" : "bars", title: str(f, "title"), days: str(f, "days") }), t("Tile added."));
}
export async function removeTileAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await removeTile(s, str(f, "id")).catch(() => undefined);
  revalidatePath("/dashboards", "layout");
}
export async function moveTileAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await moveTile(s, str(f, "id"), str(f, "dir") === "up" ? "up" : "down").catch(() => undefined);
  revalidatePath("/dashboards", "layout");
}

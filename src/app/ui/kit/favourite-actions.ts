"use server";

import { requireSession } from "@/platform/auth/next";
import { deleteFavourite, listFavourites, saveFavourite, type Favourite } from "@/platform/records/favourites";
import { failure } from "../result";

export async function listFavouritesAction(base: string): Promise<Favourite[]> {
  return listFavourites(await requireSession(), base);
}
export async function saveFavouriteAction(base: string, name: string, query: string, shared: boolean): Promise<{ ok: boolean; message?: string }> {
  const s = await requireSession();
  try {
    await saveFavourite(s, { base, name, query, shared });
  } catch (e) {
    return { ok: false, message: failure(e)?.message };
  }
  return { ok: true };
}
export async function deleteFavouriteAction(id: string): Promise<{ ok: boolean; message?: string }> {
  const s = await requireSession();
  try {
    await deleteFavourite(s, id);
  } catch (e) {
    return { ok: false, message: failure(e)?.message };
  }
  return { ok: true };
}

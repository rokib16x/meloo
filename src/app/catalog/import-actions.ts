"use server";

import { revalidatePath } from "next/cache";
import { importProducts } from "@modules/catalog/service";
import { requireSession } from "@/platform/auth/next";
import { importOutcome } from "../ui/import-outcome";

export async function importProductsAction(_p: unknown, form: FormData) {
  const s = await requireSession();
  const r = await importOutcome(form, (text) => importProducts(s, text));
  revalidatePath("/catalog/products");
  return r;
}

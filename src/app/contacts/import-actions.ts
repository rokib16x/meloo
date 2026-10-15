"use server";

import { revalidatePath } from "next/cache";
import { importParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { importOutcome } from "../ui/import-outcome";

export async function importContactsAction(_p: unknown, form: FormData) {
  const s = await requireSession();
  const r = await importOutcome(form, (text) => importParties(s, text));
  revalidatePath("/contacts");
  return r;
}

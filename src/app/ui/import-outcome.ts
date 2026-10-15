import { IMPORT_MAX_BYTES, type ImportResult } from "@/platform/csv";
import { UserError } from "@/platform/errors";
import { ForbiddenError } from "@/platform/security/authorize";

/** Read the uploaded file with size checks and turn any person-facing failure into a message. */
export async function importOutcome(form: FormData, run: (text: string) => Promise<ImportResult>): Promise<ImportResult | { fatal: string }> {
  const f = form.get("file");
  if (!(f instanceof File) || f.size === 0) return { fatal: "Choose a CSV file." };
  if (f.size > IMPORT_MAX_BYTES) return { fatal: "That file is too large (1 MB at most)." };
  try {
    return await run(await f.text());
  } catch (e) {
    if (e instanceof UserError) return { fatal: e.message };
    if (e instanceof ForbiddenError) return { fatal: "You are not allowed to import here." };
    throw e;
  }
}

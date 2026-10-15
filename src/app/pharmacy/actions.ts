"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createPrescription, setSchedule, voidPrescription } from "@modules/pharmacy/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");

async function run(work: () => Promise<unknown>, ok: string, to?: () => string): Promise<Result> {
  try {
    await work();
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
  revalidatePath("/pharmacy", "layout");
  if (to) redirect(to());
  return { ok: true, message: ok };
}

export async function scheduleAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => setSchedule(s, { productId: str(f, "productId"), schedule: str(f, "schedule") as "rx", genericName: str(f, "genericName"), strength: str(f, "strength"), form: str(f, "form") }), t("Saved."));
}

export async function prescriptionAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  let id = "";
  const lines = [0, 1, 2, 3].map((i) => ({ productId: str(f, `med${i}`), qty: str(f, `qty${i}`), directions: str(f, `dir${i}`) })).filter((l) => l.productId && l.qty);
  return run(
    async () => { id = (await createPrescription(s, { outletId: str(f, "outletId"), patientId: str(f, "patientId"), prescriberName: str(f, "prescriberName"), prescriberReg: str(f, "prescriberReg"), issuedOn: str(f, "issuedOn"), validDays: str(f, "validDays") || "30", lines })).id; },
    t("Prescription entered."),
    () => `/pharmacy/prescriptions/${id}`,
  );
}

export async function voidAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  const id = str(f, "id");
  return run(() => voidPrescription(s, id, str(f, "reason")), t("Cancelled."), () => `/pharmacy/prescriptions/${id}`);
}

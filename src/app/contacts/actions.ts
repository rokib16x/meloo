"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createParty, deleteParty, saveAddress, setAddressActive, updateParty, type PartyInput } from "@modules/contacts/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { UserError } from "@/platform/errors";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

function input(f: FormData): PartyInput {
  return {
    kind: str(f, "kind") === "person" ? "person" : "company",
    name: str(f, "name"),
    legalName: str(f, "legalName"),
    email: str(f, "email"),
    phone: str(f, "phone"),
    taxId: str(f, "taxId"),
    addressLine: str(f, "addressLine"),
    city: str(f, "city"),
    country: str(f, "country") || "BD",
    isCustomer: f.get("isCustomer") === "yes",
    isSupplier: f.get("isSupplier") === "yes",
    isActive: f.get("isActive") === "yes",
    notes: str(f, "notes"),
  };
}

export async function saveContactAction(_p: Result, form: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const id = str(form, "id");
  try {
    if (id) await updateParty(s, id, input(form));
    else {
      const created = await createParty(s, input(form));
      revalidatePath("/contacts");
      redirect(`/contacts/${created.id}`);
    }
  } catch (err) {
    if ((err as { digest?: string }).digest?.startsWith("NEXT_REDIRECT")) throw err;
    return failure(err);
  }
  revalidatePath("/contacts");
  return { ok: true, message: t("Saved.") };
}

export async function deleteContactAction(_p: Result, form: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  if (form.get("confirm") !== "yes") return { ok: false, message: t("Tick the box to confirm.") };
  try {
    await deleteParty(s, str(form, "id"));
  } catch (err) {
    return failure(err);
  }
  revalidatePath("/contacts");
  redirect("/contacts");
}

export async function invitePortalAction(f: FormData): Promise<void> {
  const s = await requireSession();
  const id = String(f.get("id") ?? "");
  try {
    const { inviteToPortal } = await import("@modules/billing/portal");
    await inviteToPortal(s, { partyId: id });
  } catch (e) {
    if (e instanceof UserError) redirect(`/contacts/${id}?portalError=${encodeURIComponent(e.message)}`);
    throw e;
  }
  redirect(`/contacts/${id}?portal=1`);
}

export async function saveAddressAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await saveAddress(s, { id: str(f, "id") || undefined, partyId: str(f, "partyId"), kind: (str(f, "kind") || "delivery") as "delivery", label: str(f, "label"), addressLine: str(f, "addressLine"), city: str(f, "city"), country: str(f, "country") || "BD", phone: str(f, "phone") });
  } catch (e) {
    return failure(e);
  }
  revalidatePath(`/contacts/${str(f, "partyId")}`);
  return { ok: true, message: t("Address saved.") };
}
export async function setAddressActiveAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await setAddressActive(s, str(f, "id"), str(f, "active") === "1");
  } catch (e) {
    return failure(e);
  }
  revalidatePath(`/contacts/${str(f, "partyId")}`);
  return { ok: true, message: str(f, "active") === "1" ? t("Address restored.") : t("Address archived.") };
}

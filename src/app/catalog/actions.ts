"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { addTemplateValues, createTemplate, createCategory, createProduct, createUnit, deleteCategory, deleteProduct, updateProduct, type ProductInput } from "@modules/catalog/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

function input(f: FormData): ProductInput {
  return {
    sku: str(f, "sku"),
    barcode: str(f, "barcode"),
    name: str(f, "name"),
    description: str(f, "description"),
    kind: str(f, "kind") === "service" ? "service" : "goods",
    categoryId: str(f, "categoryId"),
    uomId: str(f, "uomId"),
    salePrice: str(f, "salePrice") || "0",
    cost: str(f, "cost") || "0",
    tracking: (["lot", "lot_expiry", "serial"].includes(str(f, "tracking")) ? str(f, "tracking") : "none") as "none" | "lot" | "lot_expiry" | "serial",
    isActive: f.get("isActive") === "yes",
  };
}

const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");

export async function saveProductAction(_p: Result, form: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const id = str(form, "id");
  try {
    if (id) await updateProduct(s, id, input(form));
    else {
      const p = await createProduct(s, input(form));
      revalidatePath("/catalog/products");
      redirect(`/catalog/products/${p.id}`);
    }
  } catch (err) {
    if (isRedirect(err)) throw err;
    return failure(err);
  }
  revalidatePath("/catalog/products");
  return { ok: true, message: t("Saved.") };
}

export async function deleteProductAction(_p: Result, form: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  if (form.get("confirm") !== "yes") return { ok: false, message: t("Tick the box to confirm.") };
  try {
    await deleteProduct(s, str(form, "id"));
  } catch (err) {
    return failure(err);
  }
  revalidatePath("/catalog/products");
  redirect("/catalog/products");
}

export async function addCategoryAction(_p: Result, form: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await createCategory(s, str(form, "name"));
  } catch (err) {
    return failure(err);
  }
  revalidatePath("/catalog/units");
  return { ok: true, message: t("Category added.") };
}

export async function deleteCategoryAction(_p: Result, form: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await deleteCategory(s, str(form, "id"));
  } catch (err) {
    return failure(err);
  }
  revalidatePath("/catalog/units");
  return { ok: true, message: t("Category deleted.") };
}

export async function addUnitAction(_p: Result, form: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await createUnit(s, { categoryId: str(form, "categoryId"), name: str(form, "name"), ratio: str(form, "ratio") });
  } catch (err) {
    return failure(err);
  }
  revalidatePath("/catalog/units");
  return { ok: true, message: t("Unit added.") };
}

/** "Size: S, M, L" per line into { Size: ["S","M","L"] }. */
function parseAttributes(text: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const line of text.split(/\r?\n/)) {
    const [name, ...rest] = line.split(":");
    const values = rest.join(":").split(",").map((v) => v.trim()).filter(Boolean);
    if (name?.trim() && values.length) out[name.trim()] = [...new Set([...(out[name.trim()] ?? []), ...values])];
  }
  return out;
}

export async function createTemplateAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  let id: string;
  try {
    id = (await createTemplate(s, { name: str(f, "name"), baseSku: str(f, "baseSku"), categoryId: str(f, "categoryId"), uomId: str(f, "uomId"), kind: str(f, "kind") === "service" ? "service" : "goods", salePrice: str(f, "salePrice") || "0", cost: str(f, "cost") || "0", tracking: (["lot", "lot_expiry", "serial"].includes(str(f, "tracking")) ? str(f, "tracking") : "none") as "none", attributes: parseAttributes(str(f, "attributes")) })).id;
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/catalog", "layout");
  redirect(`/catalog/templates/${id}`);
}

export async function addValuesAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const n = await addTemplateValues(s, str(f, "id"), parseAttributes(str(f, "attributes")));
    revalidatePath("/catalog", "layout");
    return { ok: true, message: n ? (n === 1 ? t("1 new product created.") : t("{n} new products created.", { n })) : t("Nothing new to create.") };
  } catch (e) {
    return failure(e);
  }
}

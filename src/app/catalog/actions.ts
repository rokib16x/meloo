"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createCategory, createProduct, createUnit, deleteCategory, deleteProduct, updateProduct, type ProductInput } from "@modules/catalog/service";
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
    tracking: (["lot", "lot_expiry"].includes(str(f, "tracking")) ? str(f, "tracking") : "none") as "none" | "lot" | "lot_expiry",
    isActive: f.get("isActive") === "yes",
  };
}

const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");

export async function saveProductAction(_p: Result, form: FormData): Promise<Result> {
  const s = await requireSession();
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
  return { ok: true, message: "Saved." };
}

export async function deleteProductAction(_p: Result, form: FormData): Promise<Result> {
  const s = await requireSession();
  if (form.get("confirm") !== "yes") return { ok: false, message: "Tick the box to confirm." };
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
  try {
    await createCategory(s, str(form, "name"));
  } catch (err) {
    return failure(err);
  }
  revalidatePath("/catalog/units");
  return { ok: true, message: "Category added." };
}

export async function deleteCategoryAction(_p: Result, form: FormData): Promise<Result> {
  const s = await requireSession();
  try {
    await deleteCategory(s, str(form, "id"));
  } catch (err) {
    return failure(err);
  }
  revalidatePath("/catalog/units");
  return { ok: true, message: "Category deleted." };
}

export async function addUnitAction(_p: Result, form: FormData): Promise<Result> {
  const s = await requireSession();
  try {
    await createUnit(s, { categoryId: str(form, "categoryId"), name: str(form, "name"), ratio: str(form, "ratio") });
  } catch (err) {
    return failure(err);
  }
  revalidatePath("/catalog/units");
  return { ok: true, message: "Unit added." };
}

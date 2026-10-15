import Link from "next/link";
import { notFound } from "next/navigation";
import { requireGroup } from "@/platform/auth/next";
import { listOutlets } from "@/platform/org/outlets";
import { Form } from "../../../ui/form";
import { saveOutletAction } from "../../actions";
import { getT } from "@/i18n/server";

export const dynamic = "force-dynamic";

export default async function OutletPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = await getT();
  const s = await requireGroup("base.org_admin");
  const outlet = (await listOutlets({ tenantId: s.tenantId, userId: s.userId })).find((o) => o.id === id);
  if (!outlet) notFound();
  return (
    <main style={{ maxWidth: 520 }}>
      <p>
        <Link href="/settings/outlets">← {t("Outlets and regions")}</Link>
      </p>
      <h1>{outlet.name}</h1>
      <div className="card">
        <Form action={saveOutletAction} submit={t("Save")}>
          <input type="hidden" name="id" value={outlet.id} />
          <label>
            {t("Name")}
            <input name="name" defaultValue={outlet.name} required />
          </label>
          <label>
            {t("Code")}
            <input name="code" defaultValue={outlet.code ?? ""} maxLength={12} />
          </label>
          {outlet.kind !== "company" && (
            <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
              <input type="checkbox" name="active" value="yes" defaultChecked={outlet.isActive} /> {t("Active")}
            </label>
          )}
          {outlet.kind === "company" && <input type="hidden" name="active" value="yes" />}
        </Form>
      </div>
    </main>
  );
}

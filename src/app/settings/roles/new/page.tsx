import Link from "next/link";
import { requireGroup } from "@/platform/auth/next";
import { listGroups } from "@/platform/identity/admin";
import { RoleEditor } from "../role-editor";
import { getT } from "@/i18n/server";

export const dynamic = "force-dynamic";

export default async function NewRole() {
  const t = await getT();
  const s = await requireGroup("base.security_admin");
  const groups = await listGroups({ tenantId: s.tenantId, userId: s.userId });
  return (
    <main style={{ maxWidth: 560 }}>
      <p>
        <Link href="/settings/roles">← {t("Roles")}</Link>
      </p>
      <h1>{t("New role")}</h1>
      <div className="card">
        <RoleEditor name="" selected={new Set()} groups={groups} />
      </div>
    </main>
  );
}

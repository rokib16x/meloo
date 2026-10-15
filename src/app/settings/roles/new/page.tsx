import Link from "next/link";
import { requireGroup } from "@/platform/auth/next";
import { listGroups } from "@/platform/identity/admin";
import { RoleEditor } from "../role-editor";

export const dynamic = "force-dynamic";

export default async function NewRole() {
  const s = await requireGroup("base.security_admin");
  const groups = await listGroups({ tenantId: s.tenantId, userId: s.userId });
  return (
    <main style={{ maxWidth: 560 }}>
      <p>
        <Link href="/settings/roles">← Roles</Link>
      </p>
      <h1>New role</h1>
      <div className="card">
        <RoleEditor name="" selected={new Set()} groups={groups} />
      </div>
    </main>
  );
}

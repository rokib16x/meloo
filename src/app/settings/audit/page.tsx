import Link from "next/link";
import { requireGroup } from "@/platform/auth/next";
import { listAudit } from "@/platform/identity/admin";

export const dynamic = "force-dynamic";

export default async function AuditPage() {
  const s = await requireGroup("base.security_admin");
  const rows = await listAudit({ tenantId: s.tenantId, userId: s.userId }, 200);
  const fmt = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "medium", timeZone: "UTC" });
  return (
    <main>
      <p>
        <Link href="/settings">← Settings</Link>
      </p>
      <h1>Activity log</h1>
      <p className="lead">The latest 200 changes. Times are UTC. Entries can&apos;t be edited or deleted.</p>
      <div className="scroll">
        <table className="data">
          <thead>
            <tr>
              <th>When</th>
              <th>Who</th>
              <th>What</th>
              <th>Detail</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{fmt.format(r.at)}</td>
                <td>{r.actor ?? <span className="muted">system</span>}</td>
                <td className="mono">{r.action}</td>
                <td className="mono">{[r.entity, r.entityId].filter(Boolean).join(" ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}

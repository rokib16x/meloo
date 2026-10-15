import Link from "next/link";
import { requireAnyGroup, userHasGroup } from "@/platform/auth/next";
import { listOutlets } from "@/platform/org/outlets";
import { Form } from "../../ui/form";
import { createOutletAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function OutletsPage() {
  const s = await requireAnyGroup(["base.org_admin", "base.security_admin"]);
  const outlets = await listOutlets({ tenantId: s.tenantId, userId: s.userId });
  const canEdit = await userHasGroup(s, "base.org_admin");
  const parents = outlets.filter((o) => o.kind !== "outlet" && o.isActive);

  return (
    <main>
      <p>
        <Link href="/settings">← Settings</Link>
      </p>
      <h1>Outlets and regions</h1>
      <p className="lead">Your company is the top of the tree. Group outlets into regions, and give people roles for a whole region or a single outlet.</p>
      <div className="scroll">
        <table className="data">
          <thead>
            <tr>
              <th>Name</th>
              <th>Type</th>
              <th>Code</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {outlets.map((o) => (
              <tr key={o.id}>
                <td style={{ paddingLeft: 14 + o.depth * 24 }}>{canEdit ? <Link href={`/settings/outlets/${o.id}`}>{o.name}</Link> : o.name}</td>
                <td>{o.kind === "company" ? "Company" : o.kind === "region" ? "Region" : "Outlet"}</td>
                <td className="mono">{o.code ?? ""}</td>
                <td>{o.isActive ? <span className="badge ok">Active</span> : <span className="badge bad">Off</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {canEdit && (
        <>
          <h2>Add a place</h2>
          <div className="card" style={{ maxWidth: 520 }}>
            <Form action={createOutletAction} submit="Add">
              <label>
                Name
                <input name="name" required />
              </label>
              <label>
                Type
                <select name="kind" defaultValue="outlet">
                  <option value="outlet">Outlet (a shop, branch or warehouse)</option>
                  <option value="region">Region (a group of outlets)</option>
                </select>
              </label>
              <label>
                Inside
                <select name="parentId" defaultValue={parents[0]?.id}>
                  {parents.map((p) => (
                    <option key={p.id} value={p.id}>
                      {"— ".repeat(p.depth)}
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Code (optional, must be unique)
                <input name="code" maxLength={12} />
              </label>
            </Form>
          </div>
        </>
      )}
    </main>
  );
}

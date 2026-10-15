import Link from "next/link";
import { listTemplates } from "@modules/catalog/service";
import { requireSession } from "@/platform/auth/next";
import { orNotFound, userCan } from "../../ui/can";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Templates() {
  const s = await requireSession();
  const rows = await orNotFound(listTemplates(s));
  const canAdd = await userCan(s, "catalog.template", "create");
  return (
    <main>
      <h1>Product templates</h1>
      <p className="lead">A template is one item that comes in sizes, colours or other choices. Meloo makes a real product, with its own code, barcode, stock and price, for every combination.</p>
      {canAdd && <p><Link className="btn" href="/catalog/templates/new">New template</Link></p>}
      <div className="scroll"><table className="data">
        <thead><tr><th>Template</th><th>Code</th><th>Choices</th><th style={right}>Products</th></tr></thead>
        <tbody>
          {rows.map((t) => <tr key={t.id}><td><Link href={`/catalog/templates/${t.id}`}>{t.name}</Link></td><td className="mono">{t.base_sku}</td><td>{Object.entries(t.attributes).map(([k, v]) => `${k}: ${v.join(", ")}`).join(" · ")}</td><td className="num" style={right}>{t.variants}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={4} className="muted">No templates yet.</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}

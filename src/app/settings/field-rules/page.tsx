import Link from "next/link";
import { catalogue } from "@modules/index";
import { requireGroup } from "@/platform/auth/next";
import { listGroups } from "@/platform/identity/admin";
import { listFieldRules, ruleableFields } from "@/platform/security/fields";
import { Form } from "../../ui/form";
import { fieldRuleAction } from "../actions";

export const dynamic = "force-dynamic";

const KINDS: [string, string][] = [
  ["catalog.product", "Products"], ["contacts.party", "Contacts"], ["sales.order", "Sales orders"], ["purchase.order", "Purchase orders"],
  ["billing.invoice", "Invoices and bills"], ["interior.project", "Interior projects"], ["pharmacy.prescription", "Prescriptions"],
];

export default async function FieldRules({ searchParams }: { searchParams: Promise<{ entity?: string }> }) {
  const sp = await searchParams;
  const s = await requireGroup("base.security_admin");
  const kinds = KINDS.filter(([e]) => catalogue.entityTable(e));
  const entity = kinds.find(([e]) => e === sp.entity)?.[0] ?? kinds[0]?.[0] ?? "catalog.product";
  const [fields, rules, groups] = await Promise.all([ruleableFields(s, catalogue, entity), listFieldRules(s), listGroups(s)]);
  const mine = new Map(rules.filter((r) => r.entity === entity).map((r) => [r.field, r]));
  return (
    <main>
      <h1>Who sees which fields</h1>
      <p className="lead">Hide a field from most people, or let everyone see it but only some change it. A product&apos;s cost is the usual example. Rules only narrow what a role already allows; leave both lists empty for no extra limit.</p>
      <nav className="toolbar" aria-label="Kind of record">{kinds.map(([e, l]) => <Link key={e} className={`btn ${e === entity ? "" : "ghost"}`} href={`/settings/field-rules?entity=${e}`}>{l}</Link>)}</nav>
      <div className="scroll"><table className="data">
        <thead><tr><th>Field</th><th>Who can see it</th><th>Who can change it</th><th /></tr></thead>
        <tbody>
          {fields.map((f) => {
            const r = mine.get(f);
            const label = (keys: string[]) => keys.length ? keys.map((k) => groups.find((g) => g.key === k)?.label ?? k).join(", ") : <span className="muted">anyone the record allows</span>;
            return (
              <tr key={f}>
                <td className="mono">{f}</td><td>{label(r?.read_groups ?? [])}</td><td>{label(r?.write_groups ?? [])}</td>
                <td>
                  <details>
                    <summary>Change</summary>
                    <Form action={fieldRuleAction} submit="Save rule">
                      <input type="hidden" name="entity" value={entity} /><input type="hidden" name="field" value={f} />
                      <fieldset><legend>Can see (leave empty for no limit)</legend><div className="checks">{groups.map((g) => <label key={g.key}><span><input type="checkbox" name="read" value={g.key} defaultChecked={r?.read_groups.includes(g.key)} /> {g.label}</span></label>)}</div></fieldset>
                      <fieldset><legend>Can change (leave empty for no limit)</legend><div className="checks">{groups.map((g) => <label key={g.key}><span><input type="checkbox" name="write" value={g.key} defaultChecked={r?.write_groups.includes(g.key)} /> {g.label}</span></label>)}</div></fieldset>
                    </Form>
                  </details>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table></div>
    </main>
  );
}

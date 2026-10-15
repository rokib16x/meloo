import type { GroupRow } from "@/platform/identity/admin";
import { Form } from "../../ui/form";
import { saveRoleAction } from "../actions";

/** Name plus permission checkboxes grouped by the app they belong to. */
export function RoleEditor({
  id,
  name,
  selected,
  groups,
  readOnly,
}: {
  id?: string;
  name: string;
  selected: Set<string>;
  groups: GroupRow[];
  readOnly?: boolean;
}) {
  const byModule = new Map<string, GroupRow[]>();
  for (const g of groups) byModule.set(g.module, [...(byModule.get(g.module) ?? []), g]);

  return (
    <Form action={saveRoleAction} submit={id ? "Save role" : "Create role"}>
      <input type="hidden" name="id" value={id ?? ""} />
      <fieldset disabled={readOnly} style={{ display: "grid", gap: 16, border: 0, padding: 0 }}>
        <label>
          Role name
          <input name="name" defaultValue={name} required />
        </label>
        {[...byModule].map(([module, list]) => (
          <fieldset key={module}>
            <legend>{module}</legend>
            <div className="checks">
              {list.map((g) => (
                <label key={g.id}>
                  <input type="checkbox" name="groupIds" value={g.id} defaultChecked={selected.has(g.id)} /> {g.label}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </fieldset>
    </Form>
  );
}

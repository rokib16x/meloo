import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { AddDialog, EditDialog, RowMenu } from "@/app/ui/kit/dialogs";
import type { Result } from "../../ui/result";
export interface ConfigRow { id: string; cells: React.ReactNode[]; editFields: React.ReactNode; people: number }

/** One Configuration list: a table of what exists with how many people use each, an Edit pop-up per row, a Delete, and an Add form. */
export async function ConfigList({ title, columns, rows, canEdit, saveAction, deleteAction, addFields, addLabel, hint }: {
  title: string; columns: string[]; rows: ConfigRow[]; canEdit: boolean;
  saveAction: (p: Result, f: FormData) => Promise<Result>; deleteAction: (p: Result, f: FormData) => Promise<Result>;
  addFields: React.ReactNode; addLabel: string; hint?: string;
}) {
  const t = await getT();
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Configuration") }, { label: title }]} />
      {hint && <p className="lead">{hint}</p>}
      <div className="scroll">
        <table className="data">
          <thead><tr>{columns.map((c) => <th key={c}>{c}</th>)}<th className="num">{t("People")}</th>{canEdit && <th />}</tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={columns.length + 2} className="muted">{t("Nothing here yet.")}</td></tr>}
            {rows.map((r) => (
              <tr key={r.id}>
                {r.cells.map((c, i) => <td key={i}>{c}</td>)}
                <td className="num">{r.people}</td>
                {canEdit && (
                  <td className="cfg-actions">
                    <RowMenu>
                      <EditDialog title={t("Edit")} label={t("Edit")}><Form action={saveAction} submit={t("Save")}><input type="hidden" name="id" value={r.id} />{r.editFields}</Form></EditDialog>
                      <Form action={deleteAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={r.id} /></Form>
                    </RowMenu>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canEdit && <AddDialog title={addLabel} trigger={t("New")}><Form action={saveAction} submit={addLabel}>{addFields}</Form></AddDialog>}
    </main>
  );
}

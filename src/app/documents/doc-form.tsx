import { getT } from "@/i18n/server";
import { Form } from "../ui/form";
import type { DocRow, FolderRow } from "@modules/documents/service";
import type { Result } from "../ui/result";

export async function DocForm({ action, doc, folders, submit, folderId }: { action: (p: Result, f: FormData) => Promise<Result>; doc?: DocRow; folders: FolderRow[]; submit: string; folderId?: string }) {
  const t = await getT();
  return (
    <Form action={action} submit={submit}>
      {doc && <input type="hidden" name="id" value={doc.id} />}
      <label>{t("Name")}<input name="name" required maxLength={200} defaultValue={doc?.name ?? ""} /></label>
      <label>{t("Folder")}<select name="folderId" defaultValue={doc?.folder_id ?? folderId ?? ""}><option value="">{t("No folder")}</option>{folders.map((f) => <option key={f.id} value={f.id}>{f.path}</option>)}</select></label>
      <label>{t("Tags (comma separated)")}<input name="tags" defaultValue={doc?.tags.join(", ") ?? ""} /></label>
      <label>{t("Description")}<textarea name="description" rows={3} defaultValue={doc?.description ?? ""} /></label>
    </Form>
  );
}

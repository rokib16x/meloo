import { notFound } from "next/navigation";
import { listPages } from "@modules/website/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { deletePageAction, savePageAction } from "../../actions";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function PageEditor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const p = (await listPages(s)).find((x) => x.id === id);
  if (!p) notFound();
  const [canWrite, canDelete] = await Promise.all([userCan(s, "website.page", "write"), userCan(s, "website.page", "delete")]);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Website"), href: "/website" }, { label: p.title }]}>
        <div className="rec-head no-print"><div className="toolbar">{canDelete && <RowMenu><Form action={deletePageAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={p.id} /></Form></RowMenu>}</div></div>
      </ControlPanel>
      {canWrite && <div className="card"><Form action={savePageAction} submit={t("Save")}>
        <input type="hidden" name="id" value={p.id} />
        <label>{t("Title")}<input name="title" required maxLength={160} defaultValue={p.title} /></label>
        <label>{t("Web address")}<input name="slug" maxLength={60} defaultValue={p.slug} /></label>
        <label>{t("Order in the menu")}<input name="seq" type="number" min={0} defaultValue={p.seq} /></label>
        <label>{t("Text")}<textarea name="body" rows={14} maxLength={100000} defaultValue={p.body} /></label>
        <label className="inline"><input type="checkbox" name="isPublished" defaultChecked={p.is_published} /> {t("Published")}</label>
        <label className="inline"><input type="checkbox" name="inMenu" defaultChecked={p.in_menu} /> {t("Show in the menu")}</label>
      </Form></div>}
    </main>
  );
}

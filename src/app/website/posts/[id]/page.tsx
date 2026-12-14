import { notFound } from "next/navigation";
import { listPosts } from "@modules/website/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { deletePostAction, savePostAction } from "../../actions";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function PostEditor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const p = (await listPosts(s)).find((x) => x.id === id);
  if (!p) notFound();
  const [canWrite, canDelete] = await Promise.all([userCan(s, "website.post", "write"), userCan(s, "website.post", "delete")]);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Website"), href: "/website" }, { label: t("Blog posts"), href: "/website/posts" }, { label: p.title }]}>
        <div className="rec-head no-print"><div className="toolbar">{canDelete && <RowMenu><Form action={deletePostAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={p.id} /></Form></RowMenu>}</div></div>
      </ControlPanel>
      {canWrite && <div className="card"><Form action={savePostAction} submit={t("Save")}>
        <input type="hidden" name="id" value={p.id} />
        <label>{t("Title")}<input name="title" required maxLength={160} defaultValue={p.title} /></label>
        <label>{t("Web address")}<input name="slug" maxLength={80} defaultValue={p.slug} /></label>
        <label>{t("Short summary")}<input name="summary" maxLength={400} defaultValue={p.summary ?? ""} /></label>
        <label>{t("Text")}<textarea name="body" rows={14} maxLength={100000} defaultValue={p.body} /></label>
        <label className="inline"><input type="checkbox" name="publish" defaultChecked={!!p.published_at} /> {t("Published")}{p.published_at ? ` (${p.published_at.slice(0, 10)})` : ""}</label>
      </Form></div>}
    </main>
  );
}

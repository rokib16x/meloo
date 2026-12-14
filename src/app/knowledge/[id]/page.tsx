import Link from "next/link";
import { notFound } from "next/navigation";
import { articleTree, getArticle } from "@modules/knowledge/service";
import { listRevisions } from "@modules/knowledge/revisions";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { Chatter } from "../../ui/kit/chatter";
import { Attachments } from "../../ui/attachments";
import { ArticleForm } from "../article-form";
import { ArticleView } from "../article-view";
import { deleteArticleAction, favouriteAction, publishAction, restoreRevisionAction, saveArticleAction } from "../actions";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function ArticlePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const a = await getArticle(s, id).catch(() => notFound());
  const [tree, canWrite, canDelete] = await Promise.all([articleTree(s), userCan(s, "knowledge.article", "write"), userCan(s, "knowledge.article", "delete")]);
  const history = await listRevisions(s, id);
  const idField = <input type="hidden" name="id" value={a.id} />;
  const children = tree.filter((n) => n.parent_id === a.id);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Knowledge"), href: "/knowledge" }, { label: a.title }]}>
        <div className="rec-head no-print"><div className="toolbar">
          <form action={favouriteAction}>{idField}<button className="btn ghost" type="submit">{a.favourite ? t("★ Remove from favourites") : t("☆ Add to favourites")}</button></form>
          {canWrite && <Form action={publishAction} submit={a.is_published ? t("Make a draft") : t("Publish")} className="">{idField}<input type="hidden" name="publish" value={a.is_published ? "0" : "1"} /></Form>}
          {canWrite && <Link className="btn ghost" href={`/knowledge/new?parent=${a.id}`}>{t("Add a sub-article")}</Link>}
          {canDelete && <RowMenu><Form action={deleteArticleAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}>{idField}</Form></RowMenu>}
        </div></div>
      </ControlPanel>
      <p className="muted">{a.is_published ? t("Published") : t("Draft")} · {a.author_name ?? ""} · {a.updated_at.slice(0, 10)}</p>
      <div className="rec">
        <div>
          <h1>{a.title}</h1>
          <ArticleView body={a.body} />
          {children.length > 0 && <><h3>{t("In this article")}</h3><ul className="plain">{children.map((c) => <li key={c.id}><Link href={`/knowledge/${c.id}`}>{c.title}</Link></li>)}</ul></>}
          {canWrite && <><h2>{t("Edit")}</h2><div className="card"><ArticleForm action={saveArticleAction} article={a} tree={tree} submit={t("Save")} /></div></>}
          {history.length > 0 && (
            <>
              <h2>{t("Earlier versions")}</h2>
              <div className="scroll"><table className="data">
                <thead><tr><th>{t("Replaced")}</th><th>{t("By")}</th><th>{t("Title")}</th><th>{t("Text")}</th><th /></tr></thead>
                <tbody>{history.map((r) => (
                  <tr key={r.id}>
                    <td>{r.replaced_at.slice(0, 16)}</td><td>{r.replaced_by_name}</td><td>{r.title}</td>
                    <td><details><summary>{r.body.slice(0, 60) || "—"}</summary><pre style={{ whiteSpace: "pre-wrap" }}>{r.body}</pre></details></td>
                    <td>{canWrite && <Form action={restoreRevisionAction} submit={t("Restore")} className="" tone="ghost">{idField}<input type="hidden" name="revisionId" value={r.id} /></Form>}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            </>
          )}
          <Attachments session={s} entity="knowledge.article" recordId={id} />
        </div>
        <Chatter session={s} entity="knowledge.article" recordId={id} />
      </div>
    </main>
  );
}

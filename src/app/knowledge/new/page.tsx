import { articleTree } from "@modules/knowledge/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { ArticleForm } from "../article-form";
import { createArticleAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewArticle({ searchParams }: { searchParams: Promise<{ parent?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const tree = await orNotFound(articleTree(s));
  return (
    <main style={{ maxWidth: 820 }}>
      <ControlPanel crumbs={[{ label: t("Knowledge"), href: "/knowledge" }, { label: t("New article") }]} />
      <div className="card"><ArticleForm action={createArticleAction} tree={tree} parentId={sp.parent} submit={t("Create article")} /></div>
    </main>
  );
}

import { getT } from "@/i18n/server";
import { Form } from "../ui/form";
import type { ArticleRow, TreeNode } from "@modules/knowledge/service";
import type { Result } from "../ui/result";

export async function ArticleForm({ action, article, tree, submit, parentId }: { action: (p: Result, f: FormData) => Promise<Result>; article?: ArticleRow; tree: TreeNode[]; submit: string; parentId?: string }) {
  const t = await getT();
  return (
    <Form action={action} submit={submit}>
      {article && <input type="hidden" name="id" value={article.id} />}
      <label>{t("Title")}<input name="title" required maxLength={200} defaultValue={article?.title ?? ""} /></label>
      <label>{t("Inside")}<select name="parentId" defaultValue={article?.parent_id ?? parentId ?? ""}><option value="">{t("Top level")}</option>{tree.filter((n) => n.id !== article?.id).map((n) => <option key={n.id} value={n.id}>{"— ".repeat(n.depth)}{n.title}</option>)}</select></label>
      <label>{t("Text")}<textarea name="body" rows={16} defaultValue={article?.body ?? ""} /></label>
      <p className="muted">{t("Use # for a heading, - for a bullet, 1. for a numbered list. Leave a blank line between paragraphs.")}</p>
    </Form>
  );
}

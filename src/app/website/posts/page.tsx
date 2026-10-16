import Link from "next/link";
import { listPosts } from "@modules/website/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { savePostAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function PostsPage() {
  const s = await requireSession();
  const t = await getT();
  const [posts, canAdd] = await orNotFound(Promise.all([listPosts(s), userCan(s, "website.post", "create")]));
  return (
    <main style={{ maxWidth: 860 }}>
      <ControlPanel crumbs={[{ label: t("Website"), href: "/website" }, { label: t("Blog posts") }]} />
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Post")}</th><th>{t("Author")}</th><th>{t("Published")}</th></tr></thead>
        <tbody>
          {posts.map((p) => <tr key={p.id}><td><Link href={`/website/posts/${p.id}`}>{p.title}</Link></td><td>{p.author_name}</td><td>{p.published_at ? p.published_at.slice(0, 10) : <span className="badge">{t("Draft")}</span>}</td></tr>)}
          {posts.length === 0 && <tr><td colSpan={3} className="muted">{t("No posts yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canAdd && <div className="card"><h3>{t("New post")}</h3><Form action={savePostAction} submit={t("Create post")}>
        <label>{t("Title")}<input name="title" required maxLength={160} /></label>
        <label>{t("Short summary")}<input name="summary" maxLength={400} /></label>
        <label>{t("Text")}<textarea name="body" rows={8} maxLength={100000} /></label>
        <label className="inline"><input type="checkbox" name="publish" /> {t("Publish now")}</label>
      </Form></div>}
    </main>
  );
}

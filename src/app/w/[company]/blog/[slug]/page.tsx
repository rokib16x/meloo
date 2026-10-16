import { notFound } from "next/navigation";
import { publicPost } from "@modules/website/service";
import { getT } from "@/i18n/server";
import { ArticleView } from "../../../../knowledge/article-view";
import { loadSite } from "../../site";

export const dynamic = "force-dynamic";

export default async function PostPage({ params }: { params: Promise<{ company: string; slug: string }> }) {
  const { company, slug } = await params;
  const site = await loadSite(company);
  const t = await getT();
  const p = await publicPost(site.tenantId, slug);
  if (!p) notFound();
  return <main style={{ maxWidth: 760 }}><h1>{p.title}</h1><p className="muted">{p.published_at.slice(0, 10)} · {t("by {name}", { name: p.author })}</p><ArticleView body={p.body} /></main>;
}

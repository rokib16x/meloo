import { notFound } from "next/navigation";
import { publicPage } from "@modules/website/service";
import { ArticleView } from "../../../knowledge/article-view";
import { loadSite } from "../site";

export const dynamic = "force-dynamic";

export default async function SitePage({ params }: { params: Promise<{ company: string; slug: string }> }) {
  const { company, slug } = await params;
  const site = await loadSite(company);
  const p = await publicPage(site.tenantId, slug);
  if (!p) notFound();
  return <main style={{ maxWidth: 760 }}><h1>{p.title}</h1><ArticleView body={p.body} /></main>;
}

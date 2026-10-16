import { notFound } from "next/navigation";
import { publicHome } from "@modules/website/service";
import { ArticleView } from "../../knowledge/article-view";
import { loadSite } from "./site";

export const dynamic = "force-dynamic";

export default async function SiteHome({ params }: { params: Promise<{ company: string }> }) {
  const { company } = await params;
  const site = await loadSite(company);
  const home = await publicHome(site.tenantId);
  if (!home) return <main><h1>{site.title}</h1></main>;
  return <main style={{ maxWidth: 760 }}><h1>{home.title}</h1><ArticleView body={home.body} /></main>;
}

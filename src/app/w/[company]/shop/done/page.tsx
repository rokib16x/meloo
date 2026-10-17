import Link from "next/link";
import { getT } from "@/i18n/server";

export const dynamic = "force-dynamic";

export default async function DonePage({ params, searchParams }: { params: Promise<{ company: string }>; searchParams: Promise<{ o?: string; m?: string }> }) {
  const { company } = await params;
  const sp = await searchParams;
  const t = await getT();
  return (
    <main style={{ maxWidth: 520 }}>
      <h1>{t("Thank you for your order")}</h1>
      <p className="lead">{t("Your order number is {number}. If you chose cash on delivery, you pay when it arrives.", { number: (sp.o ?? "").slice(0, 30) })}</p>
      {sp.m && <p className="badge info msg" role="status">{sp.m.slice(0, 300)}</p>}
      <p><Link href={`/w/${company}/shop`}>{t("Back to the shop")}</Link></p>
    </main>
  );
}

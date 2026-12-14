import Link from "next/link";
import { notFound } from "next/navigation";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { userCan } from "../../ui/can";
import { ContactForm } from "../contact-form";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function NewContact() {
  const s = await requireSession();
  const t = await getT();
  if (!(await userCan(s, "contacts.party", "create"))) notFound();
  return (
    <main style={{ maxWidth: 560 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/contacts">{t("← Contacts")}</Link></nav>
      <ControlPanel crumbs={[{ label: t("New contact") }]} />
      <div className="card"><ContactForm /></div>
    </main>
  );
}

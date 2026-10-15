import Link from "next/link";
import { notFound } from "next/navigation";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { userCan } from "../../ui/can";
import { ContactForm } from "../contact-form";

export const dynamic = "force-dynamic";

export default async function NewContact() {
  const s = await requireSession();
  const t = await getT();
  if (!(await userCan(s, "contacts.party", "create"))) notFound();
  return (
    <main style={{ maxWidth: 560 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/contacts">{t("← Contacts")}</Link></nav>
      <h1>{t("New contact")}</h1>
      <div className="card"><ContactForm /></div>
    </main>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { userCan } from "../../ui/can";
import { ImportForm } from "../../ui/import-form";
import { importContactsAction } from "../import-actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function ImportContacts() {
  const s = await requireSession();
  const t = await getT();
  if (!(await userCan(s, "contacts.party", "create"))) notFound();
  return (
    <main style={{ maxWidth: 640 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/contacts">{t("← Contacts")}</Link></nav>
      <ControlPanel crumbs={[{ label: t("Import contacts") }]} />
      <div className="card">
        <ImportForm action={importContactsAction} columns={t("name (required); kind, legal_name, email, phone, tax_id, address, city, country, customer, supplier, active")} />
      </div>
      <p className="muted">{t("Each row is checked like the contact form. Rows that fail are skipped and listed; the rest are created.")}</p>
    </main>
  );
}

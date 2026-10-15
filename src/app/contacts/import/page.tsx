import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSession } from "@/platform/auth/next";
import { userCan } from "../../ui/can";
import { ImportForm } from "../../ui/import-form";
import { importContactsAction } from "../import-actions";

export const dynamic = "force-dynamic";

export default async function ImportContacts() {
  const s = await requireSession();
  if (!(await userCan(s, "contacts.party", "create"))) notFound();
  return (
    <main style={{ maxWidth: 640 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/contacts">← Contacts</Link></nav>
      <h1>Import contacts</h1>
      <div className="card">
        <ImportForm action={importContactsAction} columns="name (required); kind, legal_name, email, phone, tax_id, address, city, country, customer, supplier, active" />
      </div>
      <p className="muted">Each row is checked like the contact form. Rows that fail are skipped and listed; the rest are created.</p>
    </main>
  );
}

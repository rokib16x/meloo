import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSession } from "@/platform/auth/next";
import { userCan } from "../../ui/can";
import { ContactForm } from "../contact-form";

export const dynamic = "force-dynamic";

export default async function NewContact() {
  const s = await requireSession();
  if (!(await userCan(s, "contacts.party", "create"))) notFound();
  return (
    <main style={{ maxWidth: 560 }}>
      <p><Link href="/contacts">← Contacts</Link></p>
      <h1>New contact</h1>
      <div className="card"><ContactForm /></div>
    </main>
  );
}

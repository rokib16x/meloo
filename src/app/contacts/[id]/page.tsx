import Link from "next/link";
import { RecordExtras } from "../../ui/record-extras";
import { notFound } from "next/navigation";
import { getParty, partyAccess } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { NotFoundError } from "@/platform/data/crud";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { deleteContactAction } from "../actions";
import { ContactForm } from "../contact-form";

export const dynamic = "force-dynamic";

export default async function ContactPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const party = await getParty(s, id).catch((e) => {
    if (e instanceof NotFoundError || e?.name === "ForbiddenError" || /invalid input syntax/.test(String(e?.message))) notFound();
    throw e;
  });
  const [canEdit, canDelete] = await Promise.all([userCan(s, "contacts.party", "write"), userCan(s, "contacts.party", "delete")]);
  return (
    <main style={{ maxWidth: 560 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/contacts">← Contacts</Link></nav>
      <h1>{party.name}</h1>
      <div className="card"><ContactForm party={party} readOnly={!canEdit} access={await partyAccess(s)} /></div>
      {canDelete && (
        <>
          <h2>Delete contact</h2>
          <div className="card">
            <p className="muted">Contacts used in orders or invoices can&apos;t be deleted; mark them inactive instead.</p>
            <Form action={deleteContactAction} submit="Delete contact">
              <input type="hidden" name="id" value={party.id} />
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
                <input type="checkbox" name="confirm" value="yes" /> I want to delete this contact.
              </label>
            </Form>
          </div>
        </>
      )}
          <RecordExtras session={s} entity="contacts.party" recordId={id} />
    </main>
  );
}

import Link from "next/link";
import { RecordExtras } from "../../ui/record-extras";
import { notFound } from "next/navigation";
import { getParty, partyAccess } from "@modules/contacts/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { NotFoundError } from "@/platform/data/crud";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { withTenant } from "@/platform/db/tx";
import { deleteContactAction, invitePortalAction } from "../actions";
import { ContactForm } from "../contact-form";

export const dynamic = "force-dynamic";

export default async function ContactPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ portal?: string; portalError?: string }> }) {
  const sp = await searchParams;
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const party = await getParty(s, id).catch((e) => {
    if (e instanceof NotFoundError || e?.name === "ForbiddenError" || /invalid input syntax/.test(String(e?.message))) notFound();
    throw e;
  });
  const portalOn = party.is_customer && (await userCan(s, "billing.invoice", "write")) && !!(await withTenant(s.tenantId, (tx) => tx.query("SELECT 1 FROM module_state WHERE module = 'billing' AND state = 'installed'"))).rowCount;
  const [canEdit, canDelete] = await Promise.all([userCan(s, "contacts.party", "write"), userCan(s, "contacts.party", "delete")]);
  return (
    <main style={{ maxWidth: 560 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/contacts">{t("← Contacts")}</Link></nav>
      <h1>{party.name}</h1>
      <div className="card"><ContactForm party={party} readOnly={!canEdit} access={await partyAccess(s)} /></div>
      {portalOn && (
        <>
          <h2>{t("Customer portal")}</h2>
          <div className="card">
            <p className="muted">{t("Let this customer sign in to see their own invoices and what they owe. They get an email with a link to choose a password.")}</p>
            {sp.portal && <p role="status" className="badge ok msg">{t("Invitation queued.")}</p>}
            {sp.portalError && <p role="alert" className="badge bad msg">{sp.portalError}</p>}
            <form action={invitePortalAction}><input type="hidden" name="id" value={party.id} /><button className="btn" type="submit">{t("Invite to the portal")}</button></form>
          </div>
        </>
      )}
      {canDelete && (
        <>
          <h2>{t("Delete contact")}</h2>
          <div className="card">
            <p className="muted">{t("Contacts used in orders or invoices can't be deleted; mark them inactive instead.")}</p>
            <Form action={deleteContactAction} submit={t("Delete contact")}>
              <input type="hidden" name="id" value={party.id} />
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
                <input type="checkbox" name="confirm" value="yes" /> {t("I want to delete this contact.")}
              </label>
            </Form>
          </div>
        </>
      )}
          <RecordExtras session={s} entity="contacts.party" recordId={id} />
    </main>
  );
}

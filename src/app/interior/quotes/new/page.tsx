import { notFound, redirect } from "next/navigation";
import { getProject } from "@modules/interior/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../../ui/form";
import { PageHeader } from "../../../ui/page-header";
import { orNotFound } from "../../../ui/can";
import { quoteSaveAction } from "../../actions";
import { QuoteEditor } from "../quote-editor";

export const dynamic = "force-dynamic";

export default async function NewQuote({ searchParams }: { searchParams: Promise<{ project?: string; kind?: string }> }) {
  const sp = await searchParams;
  const t = await getT();
  const s = await requireSession();
  if (!sp.project) redirect("/interior");
  const p = await orNotFound(getProject(s, sp.project).catch((e) => { if (/invalid input syntax/.test(String(e?.message))) notFound(); throw e; }));
  const kind = sp.kind === "variation" ? "variation" : "original";
  return (
    <main style={{ maxWidth: 980 }}>
      <PageHeader back={{ href: `/interior/projects/${p.id}`, label: p.name }} title={kind === "variation" ? t("New variation") : t("New quotation")} sub={`${p.number} · ${p.client_name}`} />
      <Form action={quoteSaveAction} submit={t("Save draft")}>
        <input type="hidden" name="projectId" value={p.id} /><input type="hidden" name="kind" value={kind} />
        <div className="grid">
          <label>{t("Valid until")}<input type="date" name="validUntil" /></label>
          <label>{t("Discount %")}<input name="discountPct" inputMode="decimal" defaultValue="0" /></label>
          <label>{t("VAT %")}<input name="taxRate" inputMode="decimal" defaultValue="15" /></label>
        </div>
        <QuoteEditor initial={[]} discountPct="0" />
        <label>{t("Note to the client")}<textarea name="note" rows={2} /></label>
      </Form>
    </main>
  );
}

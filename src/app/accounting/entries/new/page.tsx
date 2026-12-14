import Link from "next/link";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { listAccounts, listDimensions, listJournals } from "@modules/accounting/service";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { outletChoices } from "@/platform/org/outlets";
import { userCan } from "../../../ui/can";
import { EntryForm } from "../../entry-form";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function NewEntry() {
  const s = await requireSession();
  const t = await getT();
  if (!(await userCan(s, "accounting.move", "create"))) notFound();
  const [accounts, journals, dims, parties, outlets] = await Promise.all([listAccounts(s), listJournals(s), listDimensions(s), listParties(s, { pageSize: 500 }), outletChoices(s, catalogue, "accounting.move", "create")]);
  return (
    <main>
      <nav className="crumbs" aria-label={t("Breadcrumb")}><Link href="/accounting/entries">← {t("Journal entries")}</Link></nav>
      <ControlPanel crumbs={[{ label: t("New journal entry") }]} />
      <div className="card">
        <EntryForm
          journals={journals.filter((j) => j.is_active).map((j) => ({ id: j.id, label: `${j.code} · ${j.name}` }))}
          outlets={outlets.map((o) => ({ id: o.id, label: o.name }))}
          accounts={accounts.map((a) => ({ id: a.id, label: `${a.code} ${a.name}` }))}
          parties={parties.rows.map((p) => ({ id: p.id, label: p.name }))}
          dimensions={dims.map((d) => ({ id: d.id, name: d.name, values: d.values.filter((v) => v.is_active).map((v) => ({ id: v.id, label: v.name })) }))}
        />
      </div>
    </main>
  );
}

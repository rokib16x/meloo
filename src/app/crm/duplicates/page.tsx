import Link from "next/link";
import { duplicateGroups } from "@modules/crm/depth";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { mergeLeadsAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function DuplicatesPage() {
  const s = await requireSession();
  const t = await getT();
  const [groups, canMerge] = await orNotFound(Promise.all([duplicateGroups(s), userCan(s, "crm.lead", "merge")]));
  return (
    <main style={{ maxWidth: 820 }}>
      <ControlPanel crumbs={[{ label: t("Pipeline"), href: "/crm" }, { label: t("Duplicate leads") }]} />
      <p className="lead">{t("Open leads that share an email address or a phone number. Choose the one to keep; the others are merged into it.")}</p>
      {groups.length === 0 && <p className="muted">{t("No duplicates found.")}</p>}
      {groups.map((g) => (
        <div className="card" key={`${g.reason}:${g.key}`}>
          <h3>{g.reason === "email" ? t("Same email: {v}", { v: g.key }) : t("Same phone number: {v}", { v: g.key })}</h3>
          {canMerge ? (
            <Form action={mergeLeadsAction} submit={t("Merge the others into the chosen one")}>
              {g.leads.map((l, i) => (
                <div key={l.id}>
                  <label className="inline"><input type="radio" name="keepId" value={l.id} defaultChecked={i === 0} /> {t("Keep")}</label>{" "}
                  <Link href={`/crm/leads/${l.id}`}>{l.number}</Link> {l.name} · {l.expected_revenue}{l.owner_name ? ` · ${l.owner_name}` : ""}
                  <input type="hidden" name="mergeId" value={l.id} />
                </div>
              ))}
            </Form>
          ) : <ul className="plain">{g.leads.map((l) => <li key={l.id}><Link href={`/crm/leads/${l.id}`}>{l.number}</Link> {l.name}</li>)}</ul>}
        </div>
      ))}
    </main>
  );
}

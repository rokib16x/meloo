import { notFound } from "next/navigation";
import Link from "next/link";
import { getLead, listLostReasons, listOwners, listStages, listTags, listTeams } from "@modules/crm/service";
import { duplicateGroups } from "@modules/crm/depth";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { StatusBar } from "../../../ui/page-header";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { Chatter } from "../../../ui/kit/chatter";
import { StatButtons } from "../../../ui/kit/stat-buttons";
import { CustomFieldsCard } from "../../../ui/custom-fields";
import { Attachments } from "../../../ui/attachments";
import { LeadForm } from "../../lead-form";
import { convertLeadAction, deleteLeadAction, loseLeadAction, mergeLeadsAction, restoreLeadAction, saveLeadAction, winLeadAction } from "../../actions";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const lead = await getLead(s, id).catch(() => notFound());
  const [stages, reasons, owners, teams, tags, { rows: contacts }, canWrite, canDelete] = await Promise.all([
    listStages(s), listLostReasons(s), listOwners(s), listTeams(s), listTags(s), listParties(s, { pageSize: 200 }), userCan(s, "crm.lead", "write"), userCan(s, "crm.lead", "delete"),
  ]);
  const open = lead.state === "open";
  const dups = open ? (await duplicateGroups(s, id).catch(() => [])).flatMap((g) => g.leads).filter((l) => l.id !== id) : [];
  const dupList = [...new Map(dups.map((l) => [l.id, l])).values()];
  const idField = <input type="hidden" name="id" value={lead.id} />;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Pipeline"), href: "/crm" }, { label: lead.name }]}>
        <div className="rec-head no-print">
          <div className="toolbar">
            {canWrite && open && lead.kind === "lead" && (
              <Form action={convertLeadAction} submit={t("Convert to opportunity")} className="">{idField}<label className="inline"><input type="checkbox" name="createContact" /> {t("Also create a contact")}</label></Form>
            )}
            {canWrite && open && lead.kind === "opportunity" && <Form action={winLeadAction} submit={t("Won")} className="">{idField}</Form>}
            {canWrite && open && (
              <Form action={loseLeadAction} submit={t("Lost")} className="">
                {idField}
                <select name="reasonId" aria-label={t("Why was it lost?")}><option value="">{t("Reason…")}</option>{reasons.filter((r) => r.is_active).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
              </Form>
            )}
            {canWrite && !open && <Form action={restoreLeadAction} submit={t("Reopen")} className="" tone="ghost">{idField}</Form>}
            {canDelete && <RowMenu><Form action={deleteLeadAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}>{idField}</Form></RowMenu>}
          </div>
          {lead.kind === "opportunity"
            ? <StatusBar steps={stages.map((x) => ({ key: x.id, label: x.name }))} current={lead.stage_id ?? ""} cancelled={lead.state === "lost"} />
            : <span className="badge info">{t("Lead")}</span>}
        </div>
      </ControlPanel>
      {lead.state !== "open" && <p role="status" className={`badge ${lead.state === "won" ? "ok" : "bad"} msg`}>{lead.state === "won" ? t("Won on {date}.", { date: (lead.closed_at ?? "").slice(0, 10) }) : t("Lost on {date}: {reason}", { date: (lead.closed_at ?? "").slice(0, 10), reason: lead.lost_reason ?? t("no reason given") })}</p>}
      <StatButtons stats={[
        ...(lead.contact_id ? [{ label: t("Contact"), count: 1, href: `/contacts/${lead.contact_id}` }] : []),
        { label: t("Forecast"), count: lead.weighted, href: "#" },
        ...(lead.score ? [{ label: t("Score"), count: lead.score, href: "#" }] : []),
      ]} always />
      <p className="lead">{lead.number} · {lead.contact_display ?? t("No contact yet")} · {t("expected {amount}", { amount: lead.expected_revenue })}</p>
      <div className="rec">
        <div>
          {canWrite && open ? (
            <div className="card"><LeadForm action={saveLeadAction} lead={lead} owners={owners} teams={teams} tags={tags} contacts={contacts.map((c) => ({ id: c.id, name: c.name }))} submit={t("Save")} /></div>
          ) : (
            <div className="card"><dl className="facts">
              <div><dt>{t("Expected revenue")}</dt><dd>{lead.expected_revenue}</dd></div><div><dt>{t("Probability (%)")}</dt><dd>{Number(lead.probability)}</dd></div>
              <div><dt>{t("Salesperson")}</dt><dd>{lead.owner_name ?? "—"}</dd></div><div><dt>{t("Email")}</dt><dd>{lead.email ?? "—"}</dd></div>
              <div><dt>{t("Phone")}</dt><dd>{lead.phone ?? "—"}</dd></div><div><dt>{t("Notes")}</dt><dd>{lead.notes ?? "—"}</dd></div>
            </dl></div>
          )}
          {canWrite && open && dupList.length > 0 && (
            <div className="card"><h3>{t("Possible duplicates")}</h3>
              <p className="muted">{t("These open leads share this lead's email or phone number. Merge the ones that are the same person into this lead.")}</p>
              <Form action={mergeLeadsAction} submit={t("Merge into this lead")}>
                <input type="hidden" name="keepId" value={lead.id} /><input type="hidden" name="back" value="lead" />
                {dupList.map((d) => <label key={d.id} className="inline"><input type="checkbox" name="mergeId" value={d.id} /> <Link href={`/crm/leads/${d.id}`}>{d.number}</Link> {d.name}{d.owner_name ? ` · ${d.owner_name}` : ""}</label>)}
              </Form>
            </div>
          )}
          <CustomFieldsCard session={s} entity="crm.lead" recordId={id} />
          <Attachments session={s} entity="crm.lead" recordId={id} />
          <p className="muted"><Link href="/crm">← {t("Back to the pipeline")}</Link></p>
        </div>
        <Chatter session={s} entity="crm.lead" recordId={id} />
      </div>
    </main>
  );
}

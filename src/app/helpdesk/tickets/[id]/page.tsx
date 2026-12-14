import { notFound } from "next/navigation";
import { getTicket, listAgents, listStages, listTeams, listTickets } from "@modules/helpdesk/service";
import { cannedFor } from "@modules/helpdesk/replies";
import { ticketRating } from "@modules/helpdesk/ratings";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { StatusBar } from "../../../ui/page-header";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { Chatter } from "../../../ui/kit/chatter";
import { Attachments } from "../../../ui/attachments";
import { TicketForm } from "../../ticket-form";
import { ReplyPicker } from "../../reply-picker";
import { closeTicketAction, deleteTicketAction, mergeTicketsAction, reopenTicketAction, respondAction, saveTicketAction, takeTicketAction } from "../../actions";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";
const when = (v: string | null) => (v ? new Date(v).toISOString().slice(0, 16).replace("T", " ") : "—");

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const tk = await getTicket(s, id).catch(() => notFound());
  const [stages, teams, agents, { rows: customers }, canWork, canDelete] = await Promise.all([listStages(s), listTeams(s), listAgents(s), listParties(s, { pageSize: 300 }), userCan(s, "helpdesk.ticket", "write"), userCan(s, "helpdesk.ticket", "delete")]);
  const canMerge = canWork && !tk.is_closed && (await userCan(s, "helpdesk.ticket", "merge"));
  const [replies, others] = await Promise.all([canWork && !tk.is_closed ? cannedFor(s, id).catch(() => []) : [], canMerge ? listTickets(s, { open: true, pageSize: 50, customerId: tk.customer_id ?? undefined }).then((r) => r.rows.filter((x) => x.id !== id)).catch(() => []) : []]);
  const rating = tk.is_closed ? await ticketRating(s, id).catch(() => null) : null;
  const idField = <input type="hidden" name="id" value={tk.id} />;
  const label = { none: "", ok: t("On track"), at_risk: t("Due soon"), failed: t("Overdue"), met: t("Kept"), missed: t("Missed") } as const;
  const tone = (x: string) => (x === "met" || x === "ok" ? "ok" : x === "at_risk" ? "warn" : "bad");
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Helpdesk"), href: "/helpdesk" }, { label: tk.number }]}>
        <div className="rec-head no-print"><div className="toolbar">
          {canWork && !tk.assignee_id && <Form action={takeTicketAction} submit={t("Take it")} className="">{idField}</Form>}
          {canWork && !tk.is_closed && <Form action={closeTicketAction} submit={t("Close ticket")} className="" tone="ghost">{idField}</Form>}
          {canWork && tk.is_closed && <Form action={reopenTicketAction} submit={t("Reopen")} className="" tone="ghost">{idField}</Form>}
          {canDelete && <RowMenu><Form action={deleteTicketAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}>{idField}</Form></RowMenu>}
        </div><StatusBar steps={stages.filter((x) => !x.is_closing).map((x) => ({ key: x.id, label: x.name })).concat(stages.filter((x) => x.is_closing).slice(0, 1).map((x) => ({ key: x.id, label: x.name })))} current={tk.stage_id} /></div>
      </ControlPanel>
      <p className="lead">
        <strong>{tk.subject}</strong> · {tk.team_name}{tk.customer_name ? ` · ${tk.customer_name}` : ""}{tk.assignee_name ? ` · ${tk.assignee_name}` : ` · ${t("Unassigned")}`}
      </p>
      <p>
        {tk.first_response_due && <span className={`badge ${tone(tk.response_status)}`}>{t("First answer")}: {label[tk.response_status]} ({t("by {time}", { time: when(tk.first_response_due) })})</span>} {tk.resolution_due && <span className={`badge ${tone(tk.resolution_status)}`}>{t("Solution")}: {label[tk.resolution_status]} ({t("by {time}", { time: when(tk.resolution_due) })})</span>}
      </p>
      {rating && <p>{rating.stars ? <span className={`badge ${rating.stars >= 4 ? "ok" : rating.stars <= 2 ? "bad" : "warn"}`}>{t("Customer rating")}: {"★".repeat(rating.stars)}{"☆".repeat(5 - rating.stars)}</span> : <span className="badge">{t("Rating asked, no answer yet")}</span>} {rating.comment && <span className="muted">“{rating.comment}”</span>}</p>}
      <div className="rec">
        <div>
          {canWork && !tk.is_closed && (
            <div className="card"><h3>{t("Reply to the customer")}</h3><Form action={respondAction} submit={t("Send reply")}>{idField}<ReplyPicker replies={replies} target="reply-body" /><textarea id="reply-body" name="body" rows={4} required placeholder={t("Write your answer…")} /></Form></div>
          )}
          {canMerge && others.length > 0 && (
            <div className="card"><h3>{t("Merge duplicates")}</h3>
              <p className="muted">{t("Other open tickets from the same customer. The ones you tick are closed and their conversation is copied here.")}</p>
              <Form action={mergeTicketsAction} submit={t("Merge into this ticket")}>
                <input type="hidden" name="keepId" value={tk.id} />
                {others.map((o) => <label key={o.id} className="inline"><input type="checkbox" name="mergeId" value={o.id} /> {o.number} {o.subject}</label>)}
              </Form>
            </div>
          )}
          {canWork ? <><h2>{t("Details")}</h2><div className="card"><TicketForm action={saveTicketAction} ticket={tk} teams={teams} agents={agents} customers={customers.map((c) => ({ id: c.id, name: c.name }))} submit={t("Save")} /></div></> : <p className="muted">{tk.description}</p>}
          <Attachments session={s} entity="helpdesk.ticket" recordId={id} />
        </div>
        <Chatter session={s} entity="helpdesk.ticket" recordId={id} />
      </div>
    </main>
  );
}

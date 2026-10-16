import { catalogue } from "@modules/index";
import type { SessionUser } from "@/platform/auth/session";
import { openActivities, timeline } from "@/platform/records/chatter";
import { getT } from "@/i18n/server";
import { when } from "../time";
import { ChatterComposer } from "./chatter-forms";
import { completeActivityAction } from "./chatter-actions";

/**
 * The conversation panel of a record: write a note, plan an activity, and read what happened in order. Notes and planned activities are shared
 * by every record type; the "changes" come from the audit trail. Shows nothing to someone who may not read the record.
 */
export async function Chatter({ session, entity, recordId }: { session: SessionUser; entity: string; recordId: string }) {
  const t = await getT();
  const [items, todo] = await Promise.all([
    timeline(session, catalogue, entity, recordId).catch(() => null),
    openActivities(session, catalogue, entity, recordId).catch(() => []),
  ]);
  if (items === null) return null;
  const verb = (action: string): string => {
    const last = action.split(".").pop() ?? action;
    const known: Record<string, string> = {
      create: t("Created"), update: t("Updated"), delete: t("Deleted"), post: t("Posted"), cancel: t("Cancelled"), confirm: t("Confirmed"),
      share: t("Shared with the customer"), accepted: t("Accepted online by the customer"), invite: t("Invited"), unapply: t("Payment un-applied"),
      reverse: t("Reversed"), apply: t("Applied"), count_applied: t("Count applied"), revoke: t("Revoked"), attached: t("File attached"),
    };
    return known[last] ?? last.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  };
  const kindName: Record<string, string> = { todo: t("To-do"), call: t("Call"), email: t("Email"), meeting: t("Meeting"), upload: t("Upload a document") };
  return (
    <aside className="chatter" aria-label={t("Conversation")}>
      <ChatterComposer entity={entity} recordId={recordId} />
      {todo.length > 0 && (
        <ul className="todo" aria-label={t("Planned activities")}>
          {todo.map((a) => (
            <li key={a.id} className={a.late ? "late" : ""}>
              <div><strong>{kindName[a.kind]}</strong> {a.summary}<br /><span className="muted">{a.assignee ?? ""} · {a.due_on}{a.late ? ` · ${t("Late")}` : ""}</span></div>
              {(a.mine) && <form action={completeActivityAction}><input type="hidden" name="id" value={a.id} /><button className="btn ghost small" type="submit">{t("Done")}</button></form>}
            </li>
          ))}
        </ul>
      )}
      <ol className="timeline">
        {items.length === 0 && <li className="muted">{t("Nothing has happened yet.")}</li>}
        {items.map((x, i) => (
          <li key={i} className={x.kind}>
            <span className="dot" aria-hidden="true">{(x.who ?? "•").slice(0, 1).toUpperCase()}</span>
            <div>
              <div className="who"><strong>{x.who ?? t("The system")}</strong> <span className="muted">{when(x.at)}</span></div>
              {x.kind === "note" ? <p>{x.text}</p> : <p className="muted">{verb(x.text)}</p>}
            </div>
          </li>
        ))}
      </ol>
    </aside>
  );
}

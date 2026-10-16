import { listMessages } from "@modules/website/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { handleMessageAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function MessagesPage() {
  const s = await requireSession();
  const t = await getT();
  const [rows, canWrite] = await orNotFound(Promise.all([listMessages(s), userCan(s, "website.message", "write")]));
  return (
    <main style={{ maxWidth: 860 }}>
      <ControlPanel crumbs={[{ label: t("Website"), href: "/website" }, { label: t("Messages from visitors") }]} />
      {rows.map((m) => (
        <div className="card" key={m.id}>
          <p><b>{m.name}</b> · <a href={`mailto:${m.email}`}>{m.email}</a> · <span className="muted">{m.created_at.slice(0, 16)}</span> {m.handled_at && <span className="badge ok">{t("Handled")}</span>}</p>
          <p style={{ whiteSpace: "pre-wrap" }}>{m.message}</p>
          {canWrite && <Form action={handleMessageAction} submit={m.handled_at ? t("Mark as not handled") : t("Mark as handled")} className=""><input type="hidden" name="id" value={m.id} /><input type="hidden" name="handled" value={m.handled_at ? "no" : "yes"} /></Form>}
        </div>
      ))}
      {rows.length === 0 && <p className="muted">{t("No messages yet.")}</p>}
    </main>
  );
}

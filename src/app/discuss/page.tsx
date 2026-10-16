import { listChannels, listPeople, readChannel } from "@modules/discuss/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { Form } from "../ui/form";
import { ControlPanel } from "../ui/kit/control-panel";
import { Composer } from "./composer";
import { addPersonAction, createChannelAction, directAction, joinAction, leaveAction, removeMessageAction } from "./actions";

export const dynamic = "force-dynamic";

const clock = (iso: string) => new Date(iso).toISOString().slice(0, 16).replace("T", " ");

export default async function DiscussPage({ searchParams }: { searchParams: Promise<{ c?: string; new?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const [channels, people, canModerate] = await orNotFound(Promise.all([listChannels(s), listPeople(s), userCan(s, "discuss.channel", "moderate")]));
  const current = channels.find((c) => c.id === sp.c) ?? channels.find((c) => c.member) ?? channels[0];
  const open = current ? await readChannel(s, current.id).catch(() => null) : null;
  const rooms = channels.filter((c) => c.kind === "channel");
  const directs = channels.filter((c) => c.kind === "direct");
  const others = people.filter((p) => p.id !== s.userId);
  const link = (c: (typeof channels)[number]) => (
    <li key={c.id}><a href={`/discuss?c=${c.id}`} className={`chat-room${c.id === current?.id ? " on" : ""}${c.unread ? " unread" : ""}`}>
      <span>{c.kind === "direct" ? "👤" : c.is_private ? "🔒" : "#"} {c.name}</span>{c.unread > 0 && <span className="badge info">{c.unread}</span>}
    </a></li>
  );
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Discuss") }]} />
      <div className="chat">
        <aside className="chat-side">
          <h3>{t("Channels")}</h3>
          <ul>{rooms.map(link)}</ul>
          <h3>{t("Direct messages")}</h3>
          <ul>{directs.map(link)}</ul>
          <form action={directAction} className="inline-row">
            <select name="userId" aria-label={t("Message someone")} required><option value="">{t("Someone…")}</option>{others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <button className="btn ghost small">{t("Message")}</button>
          </form>
          <details><summary>{t("New channel")}</summary>
            <Form action={createChannelAction} submit={t("Create")}>
              <label>{t("Name")}<input name="name" required maxLength={60} /></label>
              <label className="inline"><input type="checkbox" name="isPrivate" /> {t("Private: only the people you add")}</label>
              <fieldset><legend>{t("Add people (private channels)")}</legend>{others.map((p) => <label key={p.id} className="inline"><input type="checkbox" name="memberId" value={p.id} /> {p.name}</label>)}</fieldset>
            </Form>
          </details>
        </aside>
        <section className="chat-main">
          {!current || !open ? <p className="muted">{t("Pick a channel or start a conversation.")}</p> : (
            <>
              <header className="chat-head">
                <b>{open.channel.kind === "direct" ? "" : open.channel.is_private ? "🔒 " : "# "}{open.channel.name}</b>
                <span className="muted">{t("Members: {n}", { n: open.channel.members })}</span>
                {open.channel.kind === "channel" && (open.channel.member
                  ? <form action={leaveAction}><input type="hidden" name="id" value={open.channel.id} /><button className="btn ghost small">{t("Leave")}</button></form>
                  : <form action={joinAction}><input type="hidden" name="id" value={open.channel.id} /><button className="btn small">{t("Join")}</button></form>)}
              </header>
              <div className="chat-log" role="log" aria-live="polite">
                {open.messages.length === 0 && <p className="muted">{t("No messages yet. Say hello.")}</p>}
                {open.messages.map((m) => (
                  <div key={m.id} className={`chat-msg${m.mine ? " mine" : ""}`}>
                    <div className="chat-meta"><b>{m.author_name}</b> <span className="muted">{clock(m.created_at)}</span>
                      {canModerate && <form action={removeMessageAction} style={{ display: "inline" }}><input type="hidden" name="id" value={m.id} /><button className="btn ghost small" aria-label={t("Remove")} title={t("Remove")}>×</button></form>}
                    </div>
                    <div className="chat-body">{m.body}</div>
                  </div>
                ))}
              </div>
              <Composer channelId={open.channel.id} canWrite={open.channel.member} />
              {open.channel.kind === "channel" && open.channel.member && (
                <details style={{ marginTop: 8 }}><summary>{t("Add someone to this channel")}</summary>
                  <Form action={addPersonAction} submit={t("Add")} className="inline-row"><input type="hidden" name="id" value={open.channel.id} />
                    <select name="userId" required><option value="">{t("Someone…")}</option>{others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                  </Form>
                </details>
              )}
            </>
          )}
        </section>
      </div>
    </main>
  );
}

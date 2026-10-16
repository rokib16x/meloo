import { myList, type Item } from "@modules/todo/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../ui/can";
import { Form } from "../ui/form";
import { ControlPanel } from "../ui/kit/control-panel";
import { addItemAction, deleteItemAction, editItemAction, toggleAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function TodoPage() {
  const s = await requireSession();
  const t = await getT();
  const g = await orNotFound(myList(s));
  const section = (key: keyof typeof g, title: string, tone = "") => g[key].length > 0 && (
    <section key={key} style={{ marginBottom: 16 }}>
      <h2 className={tone}>{title} <span className="muted">{g[key].length}</span></h2>
      <ul className="todo-list">{g[key].map((i) => row(i))}</ul>
    </section>
  );
  const row = (i: Item) => (
    <li key={i.id} className={i.done_at ? "done" : ""}>
      <form action={toggleAction}><input type="hidden" name="id" value={i.id} /><input type="hidden" name="done" value={i.done_at ? "0" : "1"} /><button className="todo-check" aria-label={i.done_at ? t("Put back on the list") : t("Done")} title={i.done_at ? t("Put back on the list") : t("Done")}>{i.done_at ? "✓" : ""}</button></form>
      <details>
        <summary><span className="todo-title">{i.priority === 2 ? "❗ " : i.priority === 1 ? "• " : ""}{i.title}</span>{i.due_date && <span className="muted"> · {i.due_date}</span>}{i.note && <span className="muted"> · ✎</span>}</summary>
        <Form action={editItemAction} submit={t("Save")}>
          <input type="hidden" name="id" value={i.id} />
          <label>{t("What")}<input name="title" defaultValue={i.title} required maxLength={200} /></label>
          <label>{t("Due")}<input type="date" name="dueDate" defaultValue={i.due_date ?? ""} /></label>
          <label>{t("Importance")}<select name="priority" defaultValue={String(i.priority)}><option value="0">{t("Normal")}</option><option value="1">{t("Important")}</option><option value="2">{t("Urgent")}</option></select></label>
          <label>{t("Note")}<textarea name="note" rows={2} defaultValue={i.note ?? ""} maxLength={2000} /></label>
        </Form>
      </details>
      <form action={deleteItemAction}><input type="hidden" name="id" value={i.id} /><button className="btn ghost small" aria-label={t("Delete")} title={t("Delete")}>×</button></form>
    </li>
  );
  const empty = Object.values(g).every((x) => x.length === 0);
  return (
    <main style={{ maxWidth: 720 }}>
      <ControlPanel crumbs={[{ label: t("To-do") }]} />
      <div className="card" style={{ marginBottom: 16 }}>
        <Form action={addItemAction} submit={t("Add")} className="inline-row">
          <input name="title" required maxLength={200} placeholder={t("What needs doing?")} aria-label={t("What needs doing?")} style={{ flex: 1, minWidth: 200 }} />
          <input type="date" name="dueDate" aria-label={t("Due")} />
          <select name="priority" aria-label={t("Importance")}><option value="0">{t("Normal")}</option><option value="1">{t("Important")}</option><option value="2">{t("Urgent")}</option></select>
        </Form>
      </div>
      {empty && <p className="muted">{t("Nothing on your list. Add something above.")}</p>}
      {section("overdue", t("Late"), "bad")}
      {section("today", t("Today"))}
      {section("upcoming", t("Next 7 days"))}
      {section("later", t("Later"))}
      {section("done", t("Done recently"))}
    </main>
  );
}

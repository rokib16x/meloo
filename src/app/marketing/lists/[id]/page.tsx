import { notFound } from "next/navigation";
import { listLists, listSubscribers } from "@modules/marketing/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { addContactsAction, addSubscribersAction, deleteListAction, removeSubscriberAction } from "../../actions";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function ListPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const list = (await listLists(s)).find((l) => l.id === id);
  if (!list) notFound();
  const [subs, canWrite, canDelete] = await Promise.all([listSubscribers(s, id), userCan(s, "marketing.list", "write"), userCan(s, "marketing.list", "delete")]);
  const idField = <input type="hidden" name="id" value={id} />;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Campaigns"), href: "/marketing" }, { label: t("Mailing lists"), href: "/marketing/lists" }, { label: list.name }]}>
        <div className="rec-head no-print"><div className="toolbar">{canDelete && <RowMenu><Form action={deleteListAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}>{idField}</Form></RowMenu>}</div></div>
      </ControlPanel>
      <p className="lead">{t("{a} subscribed, {b} unsubscribed", { a: list.subscribers, b: list.unsubscribed })}</p>
      {canWrite && (
        <div className="card">
          <Form action={addSubscribersAction} submit={t("Add")}>{idField}<label>{t("Email addresses, one per line (an optional name after a comma)")}<textarea name="emails" rows={4} /></label></Form>
          <Form action={addContactsAction} submit={t("Add from contacts")}>{idField}<label>{t("Contacts to add")}<select name="role"><option value="all">{t("Everyone with an email")}</option><option value="customer">{t("Customers")}</option><option value="supplier">{t("Suppliers")}</option></select></label></Form>
        </div>
      )}
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Email")}</th><th>{t("Name")}</th><th>{t("Status")}</th><th /></tr></thead>
        <tbody>
          {subs.map((x) => <tr key={x.id}><td>{x.email}</td><td>{x.name}</td><td>{x.unsubscribed_at ? <span className="badge bad">{t("Unsubscribed")}</span> : <span className="badge ok">{t("Subscribed")}</span>}</td><td>{canWrite && <RowMenu><Form action={removeSubscriberAction} submit={t("Remove")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="subscriberId" value={x.id} /></Form></RowMenu>}</td></tr>)}
          {subs.length === 0 && <tr><td colSpan={4} className="muted">{t("Nobody on this list yet.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}

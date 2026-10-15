import { getPricePush } from "@modules/chain/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../../ui/form";
import { PageHeader, StatusBar } from "../../../ui/page-header";
import { orNotFound, userCan } from "../../../ui/can";
import { applyPushAction, cancelPushAction } from "../../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function PushPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const p = await orNotFound(getPricePush(s, id));
  const canPush = await userCan(s, "chain.push", "push");
  const canCancel = await userCan(s, "chain.push", "write");
  return (
    <main style={{ maxWidth: 820 }}>
      <PageHeader back={{ href: "/chain/prices", label: t("Price pushes") }} title={`${p.number} ${p.name}`} sub={t("Starts {date} · {n} outlets", { date: p.effective_from, n: p.outlets.length })}
        status={<StatusBar steps={[{ key: "draft", label: t("Draft") }, { key: "pushed", label: t("Pushed") }]} current={p.status} cancelled={p.status === "cancelled"} />}>
        {p.status === "draft" && canPush && <Form action={applyPushAction} submit={t("Push to outlets")} className=""><input type="hidden" name="id" value={id} /></Form>}
        {p.status !== "cancelled" && canCancel && <Form action={cancelPushAction} submit={t("Cancel this change")} className=""><input type="hidden" name="id" value={id} /></Form>}
      </PageHeader>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Product")}</th><th style={right}>{t("Normal price")}</th><th style={right}>{t("New price")}</th></tr></thead>
        <tbody>{p.lines.map((l) => <tr key={l.product_id}><td>{l.product_name}</td><td className="num" style={right}>{Number(l.base_price)}</td><td className="num" style={right}><strong>{Number(l.price)}</strong></td></tr>)}</tbody>
      </table></div>
      <h2>{t("Outlets")}</h2>
      <div className="chips">{p.outlets.map((o) => <span className="chip" key={o.id}>{o.name}</span>)}</div>
    </main>
  );
}

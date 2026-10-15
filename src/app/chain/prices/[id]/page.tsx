import { getPricePush } from "@modules/chain/service";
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
  const p = await orNotFound(getPricePush(s, id));
  const canPush = await userCan(s, "chain.push", "push");
  const canCancel = await userCan(s, "chain.push", "write");
  return (
    <main style={{ maxWidth: 820 }}>
      <PageHeader back={{ href: "/chain/prices", label: "Price pushes" }} title={`${p.number} ${p.name}`} sub={<>Starts {p.effective_from} · {p.outlets.length} outlet{p.outlets.length === 1 ? "" : "s"}</>}
        status={<StatusBar steps={[{ key: "draft", label: "Draft" }, { key: "pushed", label: "Pushed" }]} current={p.status} cancelled={p.status === "cancelled"} />}>
        {p.status === "draft" && canPush && <Form action={applyPushAction} submit="Push to outlets" className=""><input type="hidden" name="id" value={id} /></Form>}
        {p.status !== "cancelled" && canCancel && <Form action={cancelPushAction} submit="Cancel this change" className=""><input type="hidden" name="id" value={id} /></Form>}
      </PageHeader>
      <div className="scroll"><table className="data">
        <thead><tr><th>Product</th><th style={right}>Normal price</th><th style={right}>New price</th></tr></thead>
        <tbody>{p.lines.map((l) => <tr key={l.product_id}><td>{l.product_name}</td><td className="num" style={right}>{Number(l.base_price)}</td><td className="num" style={right}><strong>{Number(l.price)}</strong></td></tr>)}</tbody>
      </table></div>
      <h2>Outlets</h2>
      <div className="chips">{p.outlets.map((o) => <span className="chip" key={o.id}>{o.name}</span>)}</div>
    </main>
  );
}

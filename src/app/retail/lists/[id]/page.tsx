import { listProducts } from "@modules/catalog/service";
import { listParties } from "@modules/contacts/service";
import { listPriceLists, listPrices } from "@modules/retail/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../../ui/form";
import { PageHeader } from "../../../ui/page-header";
import { orNotFound, userCan } from "../../../ui/can";
import { assignListAction, removePriceAction, setPriceAction, toggleListAction } from "../../actions";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function ListPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const list = (await orNotFound(listPriceLists(s))).find((l) => l.id === id);
  if (!list) return <main><p className="note">{t("That price list doesn't exist.")}</p></main>;
  const prices = await orNotFound(listPrices(s, id));
  const canEdit = await userCan(s, "retail.pricelist", "write");
  const products = canEdit ? (await listProducts(s, { pageSize: 500 })).rows : [];
  const customers = canEdit ? (await listParties(s, { pageSize: 200 })).rows.filter((c) => c.is_customer) : [];
  return (
    <main>
      <PageHeader back={{ href: "/retail", label: t("Price lists") }} title={list.name} sub={<>{list.is_default ? t("Default list") + " · " : ""}{list.starts_on || list.ends_on ? t("{from} to {to}", { from: list.starts_on ?? "…", to: list.ends_on ?? "…" }) : t("Always on")}</>}>
        {canEdit && <Form action={toggleListAction} submit={list.is_active ? t("Switch off") : t("Switch on")} className=""><input type="hidden" name="id" value={id} /><input type="hidden" name="active" value={list.is_active ? "no" : "yes"} /></Form>}
      </PageHeader>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Product")}</th><th style={right}>{t("From quantity")}</th><th style={right}>{t("Price")}</th><th style={right}>{t("Normal price")}</th><th /></tr></thead>
        <tbody>
          {prices.map((p) => (
            <tr key={p.id}>
              <td>{p.product_name} <span className="muted">{p.sku}</span></td>
              <td className="num" style={right}>{Number(p.min_qty)}</td><td className="num" style={right}><strong>{Number(p.price)}</strong></td><td className="num" style={right}>{Number(p.base_price)}</td>
              <td>{canEdit && <RowMenu><Form action={removePriceAction} submit={t("Remove")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={p.id} /></Form></RowMenu>}</td>
            </tr>
          ))}
          {prices.length === 0 && <tr><td colSpan={5} className="muted">{t("No prices yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="grid" style={{ marginTop: 16 }}>
          <div className="card">
            <h3>{t("Set a price")}</h3>
            <Form action={setPriceAction} submit={t("Save price")}>
              <input type="hidden" name="listId" value={id} />
              <label>{t("Product")}<select name="productId">{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
              <label>{t("From quantity")}<input name="minQty" inputMode="decimal" defaultValue="1" /></label>
              <label>{t("Price")}<input name="price" inputMode="decimal" required /></label>
            </Form>
          </div>
          <div className="card">
            <h3>{t("Put a customer on this list")}</h3>
            <Form action={assignListAction} submit={t("Assign")}>
              <input type="hidden" name="listId" value={id} />
              <label>{t("Customer")}<select name="partyId">{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            </Form>
          </div>
        </div>
      )}
    </main>
  );
}

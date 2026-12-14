import { listProducts } from "@modules/catalog/service";
import { listChainOutlets, listMenus } from "@modules/chain/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { menuAction, menuItemsAction } from "../actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function Menus() {
  const s = await requireSession();
  const t = await getT();
  const menus = await orNotFound(listMenus(s));
  const canEdit = await userCan(s, "chain.menu", "create");
  const [products, outlets] = canEdit ? await Promise.all([listProducts(s, { pageSize: 500 }), listChainOutlets(s)]) : [{ rows: [] }, []];
  const picker = (selProducts: Set<string>, selOutlets: Set<string>) => (
    <>
      <fieldset><legend>{t("Sold here")}</legend><div className="checks">{products.rows.map((p) => <label key={p.id}><span><input type="checkbox" name="productIds" value={p.id} defaultChecked={selProducts.has(p.id)} /> {p.name}</span></label>)}</div></fieldset>
      <fieldset><legend>{t("Outlets on this menu")}</legend><div className="checks">{outlets.map((o) => <label key={o.outlet_id}><span><input type="checkbox" name="outletIds" value={o.outlet_id} defaultChecked={selOutlets.has(o.outlet_id)} /> {o.name}</span></label>)}</div></fieldset>
    </>
  );
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Menus") }]} />
      <p className="lead">{t("An outlet on a menu can sell only what is on it, and its till shows only those items. Outlets with no menu sell everything.")}</p>
      <div className="grid">
        {menus.map((m) => (
          <section className="card" key={m.id}>
            <h3>{m.name}</h3>
            <p className="muted">{t("{n} items · {outlets}", { n: m.items.length, outlets: m.outlets.map((o) => o.name).join(", ") || t("no outlets yet") })}</p>
            {canEdit && (
              <Form action={menuItemsAction} submit={t("Update menu")}>
                <input type="hidden" name="id" value={m.id} />
                {picker(new Set(m.items.map((i) => i.id)), new Set(m.outlets.map((o) => o.id)))}
              </Form>
            )}
          </section>
        ))}
        {menus.length === 0 && <p className="muted">{t("No menus yet.")}</p>}
      </div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 520, marginTop: 16 }}>
          <h3>{t("New menu")}</h3>
          <Form action={menuAction} submit={t("Add menu")}><label>{t("Name")}<input name="name" required placeholder={t("Airport menu")} /></label>{picker(new Set(), new Set())}</Form>
        </div>
      )}
    </main>
  );
}

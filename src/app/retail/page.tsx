import Link from "next/link";
import { listPriceLists } from "@modules/retail/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../ui/form";
import { orNotFound, userCan } from "../ui/can";
import { createListAction } from "./actions";
import { AddDialog } from "@/app/ui/kit/dialogs";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function PriceLists() {
  const s = await requireSession();
  const t = await getT();
  const lists = await orNotFound(listPriceLists(s));
  const canEdit = await userCan(s, "retail.pricelist", "create");
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Price lists") }]} />
      <p className="lead">{t("The default list applies to everyone. A customer on their own list gets that list's prices first. Inside a list, the biggest quantity break reached wins.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("List")}</th><th>{t("When")}</th><th style={right}>{t("Prices")}</th><th style={right}>{t("Customers")}</th><th>{t("Status")}</th></tr></thead>
        <tbody>
          {lists.map((l) => (
            <tr key={l.id}>
              <td><Link href={`/retail/lists/${l.id}`}>{l.name}</Link> {l.is_default && <span className="badge info">{t("default")}</span>}</td>
              <td>{l.starts_on || l.ends_on ? t("{from} to {to}", { from: l.starts_on ?? "…", to: l.ends_on ?? "…" }) : t("always")}</td>
              <td className="num" style={right}>{l.prices}</td><td className="num" style={right}>{l.customers}</td>
              <td><span className={`badge ${l.is_active ? "ok" : ""}`}>{l.is_active ? t("on") : t("off")}</span></td>
            </tr>
          ))}
          {lists.length === 0 && <tr><td colSpan={5} className="muted">{t("No price lists yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <>
          <h2>{t("New price list")}</h2>
          <AddDialog title={t("Add list")} trigger={t("New")} where="top">
            <Form action={createListAction} submit={t("Add list")}>
              <label>{t("Name")}<input name="name" required placeholder={t("Wholesale")} /></label>
              <label className="checks"><span><input type="checkbox" name="isDefault" /> {t("Default list (everyone)")}</span></label>
              <label>{t("Starts on")}<input type="date" name="startsOn" /></label>
              <label>{t("Ends on")}<input type="date" name="endsOn" /></label>
            </Form>
          </AddDialog>
        </>
      )}
    </main>
  );
}

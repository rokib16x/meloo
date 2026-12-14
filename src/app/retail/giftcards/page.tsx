import { catalogue } from "@modules/index";
import { listGiftCards } from "@modules/retail/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { issueGiftCardAction, toggleGiftCardAction } from "../actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function GiftCards() {
  const s = await requireSession();
  const t = await getT();
  const cards = await orNotFound(listGiftCards(s));
  const canIssue = await userCan(s, "retail.giftcard", "create");
  const outlets = canIssue ? await outletChoices(s, catalogue, "retail.giftcard", "create").catch(() => []) : [];
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Gift cards") }]} />
      <p className="lead">{t("A card is sold for cash, card or mobile money, and spent at the till by typing its code. The money is held as what you owe until the card is spent. If you take cash for a card, put it in the safe, not in a till drawer.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Code")}</th><th>{t("For")}</th><th style={right}>{t("Left")}</th><th>{t("Sold")}</th><th /></tr></thead>
        <tbody>
          {cards.map((c) => (
            <tr key={c.id}>
              <td className="mono">{c.code} {!c.is_active && <span className="badge bad">{t("off")}</span>}</td><td>{c.party_name}</td><td className="num" style={right}>{c.balance}</td><td>{c.created_at.slice(0, 10)}</td>
              <td>{canIssue && <form action={toggleGiftCardAction}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="active" value={c.is_active ? "no" : "yes"} /><button className="btn ghost" type="submit">{c.is_active ? t("Switch off") : t("Switch on")}</button></form>}</td>
            </tr>
          ))}
          {cards.length === 0 && <tr><td colSpan={5} className="muted">{t("No gift cards yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canIssue && (
        <div className="card" style={{ maxWidth: 420, marginTop: 16 }}>
          <h3>{t("Sell a gift card")}</h3>
          <Form action={issueGiftCardAction} submit={t("Issue the card")}>
            <label>{t("Amount")}<input name="amount" inputMode="decimal" required /></label>
            <label>{t("Paid by")}<select name="method"><option value="cash">{t("Cash")}</option><option value="card">{t("Card")}</option><option value="mobile">{t("Mobile")}</option></select></label>
            <label>{t("Outlet")}<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
          </Form>
        </div>
      )}
    </main>
  );
}

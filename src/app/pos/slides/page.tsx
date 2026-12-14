import { listSlides } from "@modules/pos/display";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { AddDialog } from "@/app/ui/kit/dialogs";
import { ControlPanel } from "@/app/ui/kit/control-panel";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { addSlideAction, removeSlideAction } from "../actions";

export const dynamic = "force-dynamic";

/** What the customer screen shows between sales: an offer, opening hours, a thank-you. */
export default async function SlidesPage() {
  const s = await requireSession();
  const t = await getT();
  const slides = await orNotFound(listSlides(s));
  const canEdit = await userCan(s, "pos.slide", "write");
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Point of sale"), href: "/pos" }, { label: t("Customer screen slides") }]} />
      <p className="muted">{t("These show on the customer screen, one after the other, while no sale is being rung up.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Title")}</th><th>{t("Message")}</th><th>{t("Picture")}</th>{canEdit && <th />}</tr></thead>
        <tbody>
          {slides.map((x) => (
            <tr key={x.id}>
              <td>{x.title}</td><td>{x.body}</td>
              <td>{x.image_url ? <a href={x.image_url} target="_blank" rel="noopener noreferrer">{t("Open")}</a> : ""}</td>
              {canEdit && <td><Form action={removeSlideAction} submit={t("Remove")} className="danger" tone="ghost" confirm={t("Remove this slide?")}><input type="hidden" name="id" value={x.id} /></Form></td>}
            </tr>
          ))}
          {slides.length === 0 && <tr><td colSpan={4} className="muted">{t("No slides yet. The screen shows just a welcome.")}</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <AddDialog title={t("Add slide")} trigger={t("New")} where="top">
          <Form action={addSlideAction} submit={t("Add slide")}>
            <label>{t("Title")}<input name="title" required maxLength={80} placeholder={t("Free delivery over 1000")} /></label>
            <label>{t("Message")}<input name="body" maxLength={300} /></label>
            <label>{t("Picture address (https)")}<input name="imageUrl" type="url" placeholder="https://" /></label>
          </Form>
        </AddDialog>
      )}
    </main>
  );
}

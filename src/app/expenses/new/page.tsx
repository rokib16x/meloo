import { listCategories } from "@modules/expenses/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { createExpenseAction } from "../actions";
import { ClaimFields } from "../claim-fields";

export const dynamic = "force-dynamic";

export default async function NewClaim() {
  const s = await requireSession();
  const t = await getT();
  const cats = await orNotFound(listCategories(s));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Expenses"), href: "/expenses" }, { label: t("New claim") }]} />
      <div className="rsheet" style={{ maxWidth: 640 }}>
        <Form action={createExpenseAction} submit={t("Create claim")}>
          <ClaimFields cats={cats} />
          <p className="muted">{t("Attach the receipt on the next screen, then send the claim.")}</p>
        </Form>
      </div>
    </main>
  );
}

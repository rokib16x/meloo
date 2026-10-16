import { requireGroup } from "@/platform/auth/next";
import { getPolicy } from "@/platform/auth/policy";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { savePolicyAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function PolicyPage() {
  const s = await requireGroup("base.security_admin");
  const t = await getT();
  const p = await getPolicy(s);
  return (
    <main style={{ maxWidth: 620 }}>
      <h1>{t("Sign-in policy")}</h1>
      <p className="lead">{t("These rules apply to passwords set from now on, and to how long a session may sit unused. They can make things stricter than the built-in minimum of 10 characters, never weaker.")}</p>
      <div className="card"><Form action={savePolicyAction} submit={t("Save")}>
        <label>{t("Shortest password (characters)")}<input name="minLength" type="number" min={10} max={64} defaultValue={p.minLength} required /></label>
        <label className="inline"><input type="checkbox" name="requireMixedCase" defaultChecked={p.requireMixedCase} /> {t("Needs capital and small letters")}</label>
        <label className="inline"><input type="checkbox" name="requireDigit" defaultChecked={p.requireDigit} /> {t("Needs a digit")}</label>
        <label className="inline"><input type="checkbox" name="requireSymbol" defaultChecked={p.requireSymbol} /> {t("Needs a symbol such as ! or #")}</label>
        <label>{t("Sign people out after (minutes unused, empty for never)")}<input name="idleMinutes" type="number" min={5} max={1440} defaultValue={p.idleMinutes ?? ""} /></label>
      </Form></div>
    </main>
  );
}

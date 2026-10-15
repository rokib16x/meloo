import { redirect } from "next/navigation";
import { currentSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { changePasswordAction } from "./actions";
import { getT } from "@/i18n/server";

export const dynamic = "force-dynamic";

export default async function PasswordPage() {
  const t = await getT();
  const s = await currentSession();
  if (!s) redirect("/login");
  return (
    <main style={{ maxWidth: 420 }}>
      <h1>{s.mustChangePassword ? t("Choose your password") : t("Change password")}</h1>
      {s.mustChangePassword && <p className="note">{t("An administrator set a temporary password for you. Choose your own to continue.")}</p>}
      <div className="card" style={{ marginTop: 16 }}>
        <Form action={changePasswordAction} submit={t("Change password")}>
          <label>
            {s.mustChangePassword ? t("Temporary password") : t("Current password")}
            <input name="current" type="password" required autoComplete="current-password" />
          </label>
          <label>
            {t("New password")}
            <input name="next" type="password" minLength={10} required autoComplete="new-password" />
          </label>
          <label>
            {t("New password again")}
            <input name="confirm" type="password" minLength={10} required autoComplete="new-password" />
          </label>
        </Form>
      </div>
    </main>
  );
}

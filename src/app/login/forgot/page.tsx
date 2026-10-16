import Link from "next/link";
import { getT } from "@/i18n/server";
import { AuthShell } from "../auth-shell";
import { ForgotForm } from "./forgot-form";

export const dynamic = "force-dynamic";

export default async function Forgot() {
  const t = await getT();
  return (
    <AuthShell title={t("Reset your password")} lead={t("Enter your company name and work email. If we find the account, we send a link that works for one hour.")}>
      <ForgotForm devHint={process.env.NODE_ENV !== "production" && !process.env.MELOO_SMTP_URL} />
      <p className="muted"><Link href="/login">{t("Back to sign in")}</Link></p>
    </AuthShell>
  );
}

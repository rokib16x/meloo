import Link from "next/link";
import { getT } from "@/i18n/server";
import { HeroSceneLazy } from "../../ui/hero-scene-lazy";
import { ForgotForm } from "./forgot-form";

export const dynamic = "force-dynamic";

export default async function Forgot() {
  const t = await getT();
  return (
    <>
      <HeroSceneLazy />
      <main className="login">
        <h1>{t("Reset your password")}</h1>
        <p className="lead">{t("Enter your company name and work email. If we find the account, we send a link that works for one hour.")}</p>
        <ForgotForm devHint={process.env.NODE_ENV !== "production" && !process.env.MELOO_SMTP_URL} />
        <p className="muted"><Link href="/login">{t("Back to sign in")}</Link></p>
      </main>
    </>
  );
}

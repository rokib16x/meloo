import Link from "next/link";
import { getT } from "@/i18n/server";
import { redirect } from "next/navigation";
import { currentSession } from "@/platform/auth/next";
import { DEMO_ACCOUNTS, DEMO_COMPANY, DEV_PASSWORD } from "@/platform/dev-demo";
import { HeroSceneLazy } from "../ui/hero-scene-lazy";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ reset?: string }> }) {
  const sp = await searchParams;
  const t = await getT();
  if (await currentSession()) redirect("/");
  return (
    <>
    <HeroSceneLazy />
    <main className="login">
      <h1>{t("Sign in")}</h1>
      <p className="lead">{t("Use your company name, work email and password.")}</p>
      {sp.reset && <p className="badge ok msg" role="status">{t("Your password was changed. Sign in with the new one.")}</p>}
      <LoginForm demo={process.env.NODE_ENV === "production" ? undefined : { company: DEMO_COMPANY, password: DEV_PASSWORD, accounts: DEMO_ACCOUNTS }} />
      <p className="muted"><Link href="/login/forgot">{t("Forgot your password?")}</Link></p>
    </main>
    </>
  );
}

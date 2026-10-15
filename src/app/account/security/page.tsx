import { redirect } from "next/navigation";
import { getT } from "@/i18n/server";
import Link from "next/link";
import { currentSession } from "@/platform/auth/next";
import { twoFactorStatus } from "@/platform/auth/twofactor";
import { SecurityManager } from "./manager";

export const dynamic = "force-dynamic";

export default async function SecurityPage() {
  const s = await currentSession();
  if (!s) redirect("/login");
  const st = await twoFactorStatus(s);
  const t = await getT();
  return (
    <main style={{ maxWidth: 640 }}>
      <h1>{t("Sign-in security")}</h1>
      <p className="lead">{s.email} · <Link href="/account/password">{t("Change password")}</Link></p>
      <SecurityManager enabled={st.enabled} recoveryLeft={st.recoveryLeft} />
    </main>
  );
}

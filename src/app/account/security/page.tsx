import { redirect } from "next/navigation";
import Link from "next/link";
import { currentSession } from "@/platform/auth/next";
import { twoFactorStatus } from "@/platform/auth/twofactor";
import { SecurityManager } from "./manager";

export const dynamic = "force-dynamic";

export default async function SecurityPage() {
  const s = await currentSession();
  if (!s) redirect("/login");
  const st = await twoFactorStatus(s);
  return (
    <main style={{ maxWidth: 640 }}>
      <h1>Sign-in security</h1>
      <p className="lead">{s.email} · <Link href="/account/password">Change password</Link></p>
      <SecurityManager enabled={st.enabled} recoveryLeft={st.recoveryLeft} />
    </main>
  );
}

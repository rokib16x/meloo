import { redirect } from "next/navigation";
import { currentSession } from "@/platform/auth/next";
import { DEMO_ACCOUNTS, DEMO_COMPANY, DEV_PASSWORD } from "@/platform/dev-demo";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await currentSession()) redirect("/");
  return (
    <main style={{ maxWidth: 440 }}>
      <h1>Sign in</h1>
      <p className="lead">Use your company name, work email and password.</p>
      <LoginForm demo={process.env.NODE_ENV === "production" ? undefined : { company: DEMO_COMPANY, password: DEV_PASSWORD, accounts: DEMO_ACCOUNTS }} />
    </main>
  );
}

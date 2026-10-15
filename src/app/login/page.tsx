import { redirect } from "next/navigation";
import { currentSession } from "@/platform/auth/next";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await currentSession()) redirect("/");
  return (
    <main style={{ maxWidth: 420 }}>
      <h1>Sign in</h1>
      <p className="lead">Use your company name, work email and password.</p>
      <LoginForm />
    </main>
  );
}

import { redirect } from "next/navigation";
import { catalogue } from "../../../modules";
import { BUNDLES } from "@/bundles";
import { getT } from "@/i18n/server";
import { currentSession } from "@/platform/auth/next";
import { resolveInstall } from "@/platform/modules/resolver";
import { AuthShellFrame } from "../login/auth-shell";
import { COUNTRIES, iconFor, SIGNUP_GROUPS } from "./apps";
import { SignupFlow, type PickerApp } from "./signup-flow";

export const dynamic = "force-dynamic";

export default async function SignupPage() {
  if (await currentSession()) redirect("/");
  const t = await getT();
  const label = (n: string) => catalogue.get(n)?.label ?? n;
  const app = (name: string): PickerApp => ({
    name,
    label: label(name),
    icon: iconFor(name),
    // What else comes along (its own dependencies), so choosing Sales says it also brings Contacts and Products.
    needs: resolveInstall(catalogue, new Set(["base"]), new Set(), [name]).steps.filter((s) => s.name !== name && catalogue.get(s.name)?.application).map((s) => s.name),
  });
  const groups = SIGNUP_GROUPS.map((g) => ({ title: g.title, apps: g.apps.filter((n) => catalogue.get(n)?.application).map(app) }));
  const bundles = BUNDLES.map((b) => ({ id: b.id, label: b.label, tagline: b.tagline, icon: b.icon, modules: b.modules, hasDemo: !!b.demo }));
  const labels = Object.fromEntries([...catalogue.modules.keys()].map((n) => [n, label(n)]));
  return (
    <AuthShellFrame>
      <SignupFlow groups={groups} bundles={bundles} labels={labels} countries={COUNTRIES} dev={process.env.NODE_ENV !== "production"} lead={t("Free to start. No credit card.")} />
    </AuthShellFrame>
  );
}

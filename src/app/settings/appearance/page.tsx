import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { ControlPanel } from "@/app/ui/kit/control-panel";
import { ThemeSwitch } from "../../ui/theme-switch";
import { LanguageSwitch } from "../../ui/language-switch";
import { AppearanceSettings } from "./appearance-settings";

export const dynamic = "force-dynamic";

/** How Meloo looks on this device: theme, language, font and text size. Open to everyone who is signed in. */
export default async function AppearancePage() {
  await requireSession();
  const t = await getT();
  return (
    <main style={{ maxWidth: 860 }}>
      <ControlPanel crumbs={[{ label: t("Settings"), href: "/settings" }, { label: t("Appearance") }]} />
      <h2>{t("Theme")}</h2>
      <ThemeSwitch />
      <h2>{t("Language")}</h2>
      <LanguageSwitch />
      <AppearanceSettings />
    </main>
  );
}

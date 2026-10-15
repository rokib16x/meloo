import Link from "next/link";
import { getT } from "@/i18n/server";
import { resetLinkValid } from "@/platform/auth/reset";
import { HeroSceneLazy } from "../../ui/hero-scene-lazy";
import { ResetForm } from "./reset-form";

export const dynamic = "force-dynamic";

export default async function Reset({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  const t = await getT();
  const ok = token ? await resetLinkValid(token) : false;
  return (
    <>
      <HeroSceneLazy />
      <main className="login">
        <h1>{t("Choose a new password")}</h1>
        {ok && token ? <ResetForm token={token} /> : (
          <div className="card">
            <p className="badge bad msg">{t("This link has expired or was already used.")}</p>
            <p><Link className="btn" href="/login/forgot">{t("Get a new link")}</Link></p>
          </div>
        )}
      </main>
    </>
  );
}

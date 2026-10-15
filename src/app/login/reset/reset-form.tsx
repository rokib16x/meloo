"use client";

import { useActionState } from "react";
import { useT } from "@/i18n/client";
import { resetAction, type ResetState } from "./actions";

export function ResetForm({ token }: { token: string }) {
  const t = useT();
  const [state, action, pending] = useActionState<ResetState, FormData>(resetAction, undefined);
  return (
    <form action={action} className="card form" noValidate>
      <input type="hidden" name="token" value={token} />
      <label>{t("New password")}<input name="password" type="password" autoComplete="new-password" required minLength={10} /></label>
      <label>{t("Type it again")}<input name="again" type="password" autoComplete="new-password" required /></label>
      <p className="muted">{t("At least 10 characters. You will be signed out everywhere and sign in with the new password.")}</p>
      {state?.error && <p role="alert" className="badge bad msg">{state.error}</p>}
      <button className="btn" type="submit" disabled={pending}>{pending ? t("Saving…") : t("Save password")}</button>
    </form>
  );
}

"use client";

import { useActionState } from "react";
import { useT } from "@/i18n/client";
import type { Result } from "./actions";

/** One button that runs a server action and shows its outcome next to it. */
export function ActionForm({
  action,
  module,
  label,
  tone = "primary",
  children,
}: {
  action: (prev: Result, form: FormData) => Promise<Result>;
  module: string;
  label: string;
  tone?: "primary" | "ghost";
  children?: React.ReactNode;
}) {
  const t = useT();
  const [state, run, pending] = useActionState<Result, FormData>(action, undefined);
  return (
    <form action={run} style={{ display: "inline-block", marginRight: 8 }}>
      <input type="hidden" name="module" value={module} />
      {children}
      <button className={tone === "ghost" ? "btn ghost" : "btn"} type="submit" disabled={pending}>
        {pending ? t("Working…") : label}
      </button>
      {state && (
        <p role="status" className={`badge ${state.ok ? "ok" : "bad"}`} style={{ display: "block", marginTop: 8, borderRadius: 8, padding: "6px 10px" }}>
          {t(state.message)}
        </p>
      )}
    </form>
  );
}

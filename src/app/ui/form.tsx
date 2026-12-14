"use client";

import { startTransition, useActionState, useEffect, useRef } from "react";
import { useT } from "@/i18n/client";
import type { Result } from "./result";
import { useCloseDialog } from "./kit/dialogs";

/** A form that runs a server action and shows its outcome under the button. */
export function Form({
  action,
  submit,
  children,
  className = "form",
  tone = "primary",
  confirm,
}: {
  action: (prev: Result, form: FormData) => Promise<Result>;
  submit: string;
  children: React.ReactNode;
  className?: string;
  tone?: "primary" | "ghost";
  /** Ask first ("Delete this?") before the form is sent. */
  confirm?: string;
}) {
  const t = useT();
  const [state, run, pending] = useActionState<Result, FormData>(action, undefined);
  const close = useCloseDialog();
  const ref = useRef<HTMLFormElement>(null);
  // Cleared after a success (ready for the next entry); kept as typed when the server refuses, so nothing has to be typed again.
  useEffect(() => { if (state?.ok) { ref.current?.reset(); close?.(); } }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  // Sent through a transition rather than the form's action attribute, which would empty the form even when the server says no.
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (confirm && !window.confirm(confirm)) return;
    const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    startTransition(() => run(data));
  };
  return (
    <form ref={ref} className={className} onSubmit={onSubmit}>
      {children}
      <div>
        <button className={tone === "ghost" ? "btn ghost" : "btn"} type="submit" disabled={pending}>
          {pending ? t("Saving…") : submit}
        </button>
      </div>
      {state && (
        <p role="status" className={`badge ${state.ok ? "ok" : "bad"} msg`}>
          {t(state.message)}
        </p>
      )}
    </form>
  );
}

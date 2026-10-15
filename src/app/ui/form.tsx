"use client";

import { useActionState } from "react";
import type { Result } from "./result";

/** A form that runs a server action and shows its outcome under the button. */
export function Form({
  action,
  submit,
  children,
  className = "form",
}: {
  action: (prev: Result, form: FormData) => Promise<Result>;
  submit: string;
  children: React.ReactNode;
  className?: string;
}) {
  const [state, run, pending] = useActionState<Result, FormData>(action, undefined);
  return (
    <form action={run} className={className}>
      {children}
      <div>
        <button className="btn" type="submit" disabled={pending}>
          {pending ? "Saving…" : submit}
        </button>
      </div>
      {state && (
        <p role="status" className={`badge ${state.ok ? "ok" : "bad"} msg`}>
          {state.message}
        </p>
      )}
    </form>
  );
}

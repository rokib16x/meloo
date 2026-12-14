"use client";

import { useActionState, useState } from "react";
import { useT } from "@/i18n/client";
import type { Result } from "../../ui/result";

/** A person's page: the header (picture, name, sign-in), tabs, and one Save for what is in the form; the Security tab keeps its own forms outside it. */
export function UserShell({ action, header, tabs, children, after, canSave, submit }: {
  action: (p: Result, f: FormData) => Promise<Result>;
  header: React.ReactNode;
  tabs: { key: string; label: string }[];
  children: React.ReactNode;
  after: React.ReactNode;
  canSave: boolean;
  submit: string;
}) {
  const t = useT();
  const [tab, setTab] = useState(tabs[0]!.key);
  const [state, run, pending] = useActionState<Result, FormData>(action, undefined);
  return (
    <div className="profile" data-tab={tab}>
      <form action={run}>
        <fieldset disabled={!canSave} className="profile-fields">
          <div className="profile-head user-head">{header}</div>
          <div className="tabs" role="tablist">
            {tabs.map((x) => <button key={x.key} type="button" role="tab" aria-selected={tab === x.key} className={tab === x.key ? "on" : ""} onClick={() => setTab(x.key)}>{x.label}</button>)}
          </div>
          {children}
        </fieldset>
        {canSave && (
          <div className="profile-save">
            <button className="btn" type="submit" disabled={pending}>{pending ? t("Saving…") : submit}</button>
            {state && <span role="status" className={`badge ${state.ok ? "ok" : "bad"}`}>{t(state.message)}</span>}
          </div>
        )}
      </form>
      {after}
    </div>
  );
}

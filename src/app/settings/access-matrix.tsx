"use client";

import { useMemo, useState } from "react";
import { useT } from "@/i18n/client";

export interface MatrixRole { id: string; name: string; scopable: boolean }
export interface MatrixApp { key: string; label: string; roles: MatrixRole[] }
export interface MatrixSection { title: string; apps: MatrixApp[] }
export interface MatrixPlace { id: string; name: string; depth: number }

/**
 * A person's access, the way an administrator thinks about it: one choice per app (No access, Reader, Manager...), in groups.
 * Under the hood it still sends role ids and where each applies. A person who holds several roles of one app keeps all of them until
 * that app's choice is changed, so opening and saving a person never takes anything away by accident.
 */
export function AccessMatrix({ sections, held, extras, places }: { sections: MatrixSection[]; held: Record<string, string | null>; extras: { roleId: string; scopeId: string | null }[]; places: MatrixPlace[] }) {
  const t = useT();
  const [q, setQ] = useState("");
  // Per app: the role id chosen (or "" for none), and whether it was changed from what the person holds.
  const initial = useMemo(() => {
    const m: Record<string, { pick: string; touched: boolean }> = {};
    for (const s of sections) for (const a of s.apps) {
      const holding = a.roles.filter((r) => r.id in held);
      m[a.key] = { pick: holding.length ? holding[holding.length - 1]!.id : "", touched: false };
    }
    return m;
  }, [sections, held]);
  const [state, setState] = useState(initial);
  const needle = q.trim().toLowerCase();
  const total = Object.values(state).filter((x) => x.pick).length;

  return (
    <div className="matrix">
      <div className="matrix-top">
        <input type="search" className="rolepicker-filter" placeholder={t("Filter apps")} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("Filter apps")} />
        <span className="muted">{total === 1 ? t("Access to 1 app") : t("Access to {n} apps", { n: total })}</span>
      </div>
      {sections.map((s) => {
        const apps = s.apps.filter((a) => !needle || `${a.label} ${s.title} ${a.roles.map((r) => t(r.name)).join(" ")}`.toLowerCase().includes(needle));
        if (!apps.length) return null;
        return (
          <section key={s.title} className="matrix-section">
            <h3 className="panel-h">{s.title}</h3>
            <div className="matrix-grid">
              {apps.map((a) => {
                const cur = state[a.key]!;
                const role = a.roles.find((r) => r.id === cur.pick);
                return (
                  <div key={a.key} className="matrix-row">
                    <span className="matrix-label">{a.label}</span>
                    <span className="matrix-pick">
                      <select value={cur.pick} aria-label={a.label} className={cur.pick ? "" : "none"} onChange={(e) => setState((st) => ({ ...st, [a.key]: { pick: e.target.value, touched: true } }))}>
                        <option value="">{t("No access")}</option>
                        {a.roles.map((r) => <option key={r.id} value={r.id}>{t(r.name)}</option>)}
                      </select>
                      {role?.scopable && (
                        <select name={`scope:${role.id}`} defaultValue={held[role.id] ?? ""} aria-label={t("Where {role} applies", { role: t(role.name) })} className="matrix-scope">
                          <option value="">{t("Whole company")}</option>
                          {places.map((o) => <option key={o.id} value={o.id}>{"— ".repeat(Math.max(0, o.depth - 1))}{o.name}</option>)}
                        </select>
                      )}
                    </span>
                    {/* What is sent: the chosen role, or, until it is changed, every role of this app the person already holds. */}
                    {(cur.touched ? (cur.pick ? [cur.pick] : []) : a.roles.filter((r) => r.id in held).map((r) => r.id)).map((id) => <input key={id} type="hidden" name="roleIds" value={id} />)}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
      {extras.map((x) => <input key={x.roleId + (x.scopeId ?? "")} type="hidden" name="extra" value={`${x.roleId}|${x.scopeId ?? ""}`} />)}
    </div>
  );
}

import { catalogue } from "@modules/index";
import { getT } from "@/i18n/server";
import type { SessionUser } from "@/platform/auth/session";
import { getValues } from "@/platform/customfields/service";
import { Form } from "./form";
import { userCan } from "./can";
import { saveCustomFieldsAction } from "./custom-fields-actions";

/** The extra details a company has added to this kind of record. Hidden entirely when there are none. */
export async function CustomFieldsCard({ session, entity, recordId }: { session: SessionUser; entity: string; recordId: string }) {
  const t = await getT();
  const fields = await getValues(session, catalogue, entity, recordId).catch(() => []);
  if (fields.length === 0) return null;
  const canWrite = await userCan(session, entity, "write");
  return (
    <section aria-label={t("Extra details")}>
      <h2>{t("Extra details")}</h2>
      <div className="card" style={{ maxWidth: 560 }}>
        {canWrite ? (
          <Form action={saveCustomFieldsAction} submit={t("Save details")}>
            <input type="hidden" name="entity" value={entity} /><input type="hidden" name="recordId" value={recordId} />
            {fields.map((f) => {
              const name = `cf_${f.key}`;
              const v = f.value;
              return (
                <label key={f.id} className={f.type === "boolean" ? "checks" : undefined}>
                  {f.type === "boolean" ? <span><input type="checkbox" name={name} defaultChecked={v === true} /> {f.label}</span> : <>{f.label}{f.required ? " *" : ""}</>}
                  {f.type === "text" && <input name={name} defaultValue={v === null ? "" : String(v)} />}
                  {f.type === "multiline" && <textarea name={name} rows={3} defaultValue={v === null ? "" : String(v)} />}
                  {f.type === "number" && <input name={name} inputMode="decimal" defaultValue={v === null ? "" : String(v)} />}
                  {f.type === "date" && <input type="date" name={name} defaultValue={v === null ? "" : String(v)} />}
                  {f.type === "select" && <select name={name} defaultValue={v === null ? "" : String(v)}><option value="">—</option>{f.options.map((o) => <option key={o} value={o}>{o}</option>)}</select>}
                  {f.help && <span className="muted" style={{ fontWeight: 400 }}>{f.help}</span>}
                </label>
              );
            })}
          </Form>
        ) : (
          <dl className="kv">{fields.map((f) => <div key={f.id}><dt>{f.label}</dt><dd>{f.value === null ? "—" : f.type === "boolean" ? (f.value ? t("Yes") : t("No")) : String(f.value)}</dd></div>)}</dl>
        )}
      </div>
    </section>
  );
}

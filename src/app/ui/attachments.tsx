import { catalogue } from "@modules/index";
import { getT } from "@/i18n/server";
import type { SessionUser } from "@/platform/auth/session";
import { listFiles } from "@/platform/files/service";
import { userCan } from "./can";
import { Uploader } from "./uploader";
import { when } from "./time";

const size = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Files attached to a record. Shows only what the person may see; the upload and remove controls only where they may change the record. */
export async function Attachments({ session, entity, recordId, title = "Files" }: { session: SessionUser; entity: string; recordId: string; title?: string }) {
  const t = await getT();
  const files = await listFiles(session, catalogue, entity, recordId).catch(() => null);
  if (files === null) return null;
  const canWrite = await userCan(session, entity, "write");
  return (
    <section aria-label={t(title)}>
      <h2>{t(title)}</h2>
      <div className="card">
        {files.length === 0 ? <p className="muted">{t("Nothing attached.")}</p> : (
          <ul className="files">
            {files.map((f) => (
              <li key={f.id}>
                <a href={`/api/files/${f.id}`} {...(/^(image|application\/pdf)/.test(f.mime) ? { target: "_blank", rel: "noreferrer" } : { download: f.name })}>{f.name}</a>
                <span className="muted">{size(f.size_bytes)} · {f.uploader ?? t("someone")} · {when(f.created_at)}</span>
                {canWrite && <Uploader mode="remove" fileId={f.id} />}
              </li>
            ))}
          </ul>
        )}
        {canWrite && <Uploader mode="add" entity={entity} recordId={recordId} />}
      </div>
    </section>
  );
}

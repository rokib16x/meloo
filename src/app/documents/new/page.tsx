import { listFolders } from "@modules/documents/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { DocForm } from "../doc-form";
import { createDocumentAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewDocument({ searchParams }: { searchParams: Promise<{ folder?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const folders = await orNotFound(listFolders(s));
  return (
    <main style={{ maxWidth: 640 }}>
      <ControlPanel crumbs={[{ label: t("Documents"), href: "/documents" }, { label: t("New document") }]} />
      <p className="muted">{t("Name it first; you attach the file on the next screen.")}</p>
      <div className="card"><DocForm action={createDocumentAction} folders={folders} folderId={sp.folder} submit={t("Create document")} /></div>
    </main>
  );
}

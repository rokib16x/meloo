import { notFound } from "next/navigation";
import { availableProviders } from "@modules/payments_online/providers";
import { finishTestPayment } from "@modules/payments_online/service";
import { getT } from "@/i18n/server";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

/** The pretend payment service: the page a customer lands on after choosing "Test payments". Only exists where the test service is allowed. */
export default async function TestPayPage({ params }: { params: Promise<{ reference: string }> }) {
  const { reference } = await params;
  const t = await getT();
  if (!availableProviders().some((p) => p.code === "test")) notFound();
  async function finish(f: FormData) {
    "use server";
    const result = String(f.get("result"));
    if (result === "done" || result === "failed" || result === "cancelled") await finishTestPayment(reference, result);
  }
  return (
    <main style={{ maxWidth: 480 }}>
      <ControlPanel crumbs={[{ label: t("Test payment") }]} />
      <p className="lead">{t("No real money moves here. Choose what happens.")}</p>
      <form action={finish} className="card" style={{ display: "grid", gap: 8 }}>
        <button className="btn" name="result" value="done">{t("Pay")}</button>
        <button className="btn ghost" name="result" value="failed">{t("Make it fail")}</button>
        <button className="btn ghost" name="result" value="cancelled">{t("Cancel")}</button>
      </form>
      <p className="muted">{t("Afterwards, go back to the invoice page you came from.")}</p>
    </main>
  );
}

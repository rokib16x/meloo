import { requireGroup } from "@/platform/auth/next";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  await requireGroup("billing.portal");
  return <div>{children}</div>;
}

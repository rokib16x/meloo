import { requireSession } from "@/platform/auth/next";

export default async function ApprovalsLayout({ children }: { children: React.ReactNode }) {
  await requireSession();
  return <div>{children}</div>;
}

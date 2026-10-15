import { requireSession } from "@/platform/auth/next";

export default async function AccountingLayout({ children }: { children: React.ReactNode }) {
  await requireSession();
  return (
    <div>
      {children}
    </div>
  );
}

import { requireSession } from "@/platform/auth/next";

export default async function InventoryLayout({ children }: { children: React.ReactNode }) {
  await requireSession();
  return (
    <div>
      {children}
    </div>
  );
}

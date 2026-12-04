import { redirect } from "next/navigation";
import { PosShell } from "@/components/pos-shell";
import { getCurrentUser } from "@/lib/auth";

export default async function PosLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return <PosShell user={user}>{children}</PosShell>;
}

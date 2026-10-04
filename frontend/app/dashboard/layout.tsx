import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen flex flex-col">
      <nav className="flex items-center justify-between px-6 py-4 border-b">
        <span className="text-xl font-semibold">FamilyVault</span>
        <div className="hidden sm:flex gap-6 text-sm text-muted-foreground">
          <a href="/dashboard">Home</a>
          <a href="/dashboard/nuclear-family">Nuclear Family</a>
          <a href="/dashboard/family">Family Tree</a>
          <a href="/dashboard/inbox">Inbox</a>
          <a href="/dashboard/vault">Vault</a>
        </div>
        <Link href="/sign-in">
          <Button variant="outline" size="sm">
            Sign In
          </Button>
        </Link>
      </nav>
      <main className="flex-1 p-6">{children}</main>
    </div>
  );
}
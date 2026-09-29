export const dynamic = 'force-dynamic';

import Link from "next/link";
import { getFamilyMembers, getPets } from "@/lib/nuclear-family";

export default async function DashboardHome() {
  const [members, pets] = await Promise.all([getFamilyMembers(), getPets()]);

  const quickLinks = [
    { href: "/dashboard/nuclear-family", label: "Nuclear Family", description: "Personal records, health, pets" },
    { href: "/dashboard/family", label: "Family Tree", description: "Full generational tree view" },
  ];

  return (
    <div>
      <h1 className="text-2xl font-semibold mb-2">Welcome back</h1>
      <p className="text-muted-foreground mb-8">
        Your family dashboard will appear here.
      </p>

      <section className="mb-8">
        <h2 className="text-lg font-medium mb-3">Quick Links</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {quickLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="block rounded-lg border p-4 hover:bg-muted transition-colors"
            >
              <div className="font-medium">{link.label}</div>
              <div className="text-sm text-muted-foreground">{link.description}</div>
            </Link>
          ))}
        </div>
      </section>

      <section>
        <h2 className="text-lg font-medium mb-3">Clan Trust Summary</h2>
        <div className="rounded-lg border p-4 grid gap-4 sm:grid-cols-3">
          <div>
            <div className="text-2xl font-semibold">{members.length}</div>
            <div className="text-sm text-muted-foreground">Household members</div>
          </div>
          <div>
            <div className="text-2xl font-semibold">{pets.length}</div>
            <div className="text-sm text-muted-foreground">Pets</div>
          </div>
          <div>
            <div className="text-2xl font-semibold">Vance Ancestral Clan</div>
            <div className="text-sm text-muted-foreground">Joint family</div>
          </div>
        </div>
      </section>
    </div>
  );
}

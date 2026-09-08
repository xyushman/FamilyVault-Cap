import { Button } from "@/components/ui/button";
import Link from "next/link";

export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <div className="max-w-2xl space-y-6">
        <h1 className="text-4xl font-bold tracking-tight sm:text-6xl">
          Your Family&apos;s Story, All in One Place
        </h1>
        <p className="text-lg text-muted-foreground">
          FamilyVault keeps your family tree, memories, documents, and
          health records safe, organized, and easy to share across
          generations.
        </p>
        <div className="flex justify-center gap-4 pt-4">
          <Link href="/dashboard">
            <Button size="lg">Get Started</Button>
          </Link>
          <Button size="lg" variant="outline">
            Learn More
          </Button>
        </div>
      </div>
    </main>
  );
}
import { Button } from "@/components/ui/button";

export default function SignUp() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-6">
      <div className="w-full max-w-sm space-y-4">
        <h1 className="text-2xl font-semibold text-center">Sign Up</h1>
        <input
          type="text"
          placeholder="Full Name"
          className="w-full rounded-md border px-3 py-2 text-sm"
        />
        <input
          type="email"
          placeholder="Email"
          className="w-full rounded-md border px-3 py-2 text-sm"
        />
        <input
          type="password"
          placeholder="Password"
          className="w-full rounded-md border px-3 py-2 text-sm"
        />
        <Button className="w-full">Create Account</Button>
      </div>
    </main>
  );
}
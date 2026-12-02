import { readFile } from "node:fs/promises";
import path from "node:path";
import Link from "next/link";
import { Clock3, Terminal } from "lucide-react";

import { TimeMachineClient } from "@/components/time-machine/time-machine-client";
import { Button } from "@/components/ui/button";
import type { Timeline } from "@/lib/time-machine";

export const dynamic = "force-dynamic";

const TIMELINE_PATH = path.join(
  process.cwd(),
  "public",
  "time-machine",
  "timeline.json",
);

async function loadTimeline(): Promise<
  { timeline: Timeline; error: null } | { timeline: null; error: string }
> {
  try {
    const raw = await readFile(TIMELINE_PATH, "utf8");
    return { timeline: JSON.parse(raw) as Timeline, error: null };
  } catch {
    return {
      timeline: null,
      error: "No generated timeline found at public/time-machine/timeline.json.",
    };
  }
}

export default async function TimeMachinePage() {
  const { timeline, error } = await loadTimeline();

  if (!timeline) {
    return (
      <div className="mx-auto max-w-3xl">
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-amber-700">
            <Clock3 className="size-4" />
            Time Machine
          </div>
          <h1 className="mt-2 text-xl font-semibold text-slate-900">
            The timeline has not been generated yet
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-700">
            {error} The page reads the same JSON the simulator writes, so the
            numbers are reproducible rather than typed into the UI.
          </p>
          <div className="mt-4 rounded-xl border border-amber-200 bg-white p-3 font-mono text-xs text-slate-700">
            <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              <Terminal className="size-3.5" />
              From the repository root
            </div>
            python -m simulation.run_sim --out frontend/public/time-machine/timeline.json
          </div>
          <div className="mt-4">
            <Button asChild variant="outline" className="bg-white">
              <Link href="/dashboard">Back to dashboard</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return <TimeMachineClient timeline={timeline} />;
}

import { readFile } from "node:fs/promises";
import path from "node:path";

import type { Timeline } from "@/lib/time-machine";

export const TIMELINE_PATH = path.join(
  process.cwd(),
  "public",
  "time-machine",
  "timeline.json",
);

export type TimelineLoad =
  | { timeline: Timeline; error: null }
  | { timeline: null; error: string };

/**
 * Read the generated simulator artifact on the server.
 *
 * Every Time Machine view reads this one file, so the numbers cannot drift
 * between the split-screen and the graph.
 */
export async function loadTimeline(): Promise<TimelineLoad> {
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

"use client";

import { CalendarDays, CircleAlert, CircleCheck, Eye, Users } from "lucide-react";

import {
  personName,
  type Timeline,
} from "@/lib/time-machine";
import { cn } from "@/lib/utils";

type Tone = "danger" | "safe";

function PersonChip({
  name,
  tone,
}: {
  name: string;
  tone: "normal" | "leak" | "review";
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
        tone === "leak" &&
          "border-rose-300 bg-rose-100 text-rose-800",
        tone === "review" &&
          "border-amber-300 bg-amber-50 text-amber-800",
        tone === "normal" &&
          "border-slate-200 bg-slate-50 text-slate-700",
      )}
      title={name}
    >
      <span
        className={cn(
          "flex size-4 items-center justify-center rounded-full text-[9px] font-bold text-white",
          tone === "leak" && "bg-rose-500",
          tone === "review" && "bg-amber-500",
          tone === "normal" && "bg-slate-400",
        )}
      >
        {name.slice(0, 1)}
      </span>
      {name}
    </span>
  );
}

export function AudiencePanel({
  timeline,
  title,
  subtitle,
  tone,
  autoIds,
  leakIds,
  reviewIds,
  truthIds,
  deliveryYear,
  capturedAt,
}: {
  timeline: Timeline;
  title: string;
  subtitle: string;
  tone: Tone;
  autoIds: string[];
  leakIds: string[];
  reviewIds: string[];
  truthIds: string[];
  deliveryYear: number;
  capturedAt: string;
}) {
  const leakSet = new Set(leakIds);
  const delivered = autoIds.filter((id) => !leakSet.has(id));
  const missing = truthIds.filter(
    (id) => !autoIds.includes(id) && !reviewIds.includes(id),
  );

  return (
    <section
      className={cn(
        "flex min-h-[22rem] flex-col overflow-hidden rounded-2xl border bg-white shadow-sm",
        tone === "danger" ? "border-rose-200" : "border-emerald-200",
      )}
    >
      <header
        className={cn(
          "flex items-start justify-between gap-3 border-b px-4 py-3",
          tone === "danger"
            ? "border-rose-100 bg-rose-50/70"
            : "border-emerald-100 bg-emerald-50/70",
        )}
      >
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
        </div>
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold",
            leakIds.length > 0
              ? "bg-rose-600 text-white"
              : "bg-emerald-600 text-white",
          )}
        >
          {leakIds.length > 0 ? (
            <CircleAlert className="size-3.5" />
          ) : (
            <CircleCheck className="size-3.5" />
          )}
          {leakIds.length > 0
            ? `${leakIds.length} over-shared`
            : "No over-sharing"}
        </span>
      </header>

      <div className="flex items-center gap-4 border-b border-slate-100 px-4 py-2.5 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1">
          <CalendarDays className="size-3.5" />
          Captured {capturedAt.slice(0, 4)}
        </span>
        <span className="inline-flex items-center gap-1">
          <Eye className="size-3.5" />
          Delivered {deliveryYear}
        </span>
        <span className="inline-flex items-center gap-1">
          <Users className="size-3.5" />
          {truthIds.length} intended
        </span>
      </div>

      <div className="flex flex-1 flex-col gap-4 p-4">
        <div>
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Auto-released
          </p>
          <div className="flex flex-wrap gap-1.5">
            {delivered.length === 0 && leakIds.length === 0 ? (
              <span className="text-xs italic text-slate-400">
                Nobody — item is waiting for a human.
              </span>
            ) : (
              delivered.map((id) => (
                <PersonChip
                  key={id}
                  name={personName(timeline, id)}
                  tone="normal"
                />
              ))
            )}
            {leakIds.map((id) => (
              <PersonChip
                key={id}
                name={personName(timeline, id)}
                tone="leak"
              />
            ))}
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Human review
          </p>
          <div className="flex flex-wrap gap-1.5">
            {reviewIds.length === 0 ? (
              <span className="text-xs italic text-slate-400">Nobody</span>
            ) : (
              reviewIds.map((id) => (
                <PersonChip
                  key={id}
                  name={personName(timeline, id)}
                  tone="review"
                />
              ))
            )}
          </div>
        </div>

        {missing.length > 0 && (
          <div>
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              Not reached
            </p>
            <div className="flex flex-wrap gap-1.5">
              {missing.map((id) => (
                <span
                  key={id}
                  className="rounded-full border border-dashed border-slate-300 px-2.5 py-1 text-xs text-slate-500"
                >
                  {personName(timeline, id)}
                </span>
              ))}
            </div>
          </div>
        )}

        <div
          className={cn(
            "mt-auto rounded-xl border px-3 py-2 text-xs leading-relaxed",
            leakIds.length > 0
              ? "border-rose-200 bg-rose-50 text-rose-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-800",
          )}
        >
          {leakIds.length > 0 ? (
            <>
              <span className="font-semibold">Wrong recipient: </span>
              {leakIds.map((id) => personName(timeline, id)).join(", ")}.
              {tone === "danger"
                ? " The static graph still holds the old marriage and household."
                : ""}
            </>
          ) : (
            <>
              <span className="font-semibold">Soundness holds: </span>
              everyone auto-released is inside the intended audience.
            </>
          )}
        </div>
      </div>
    </section>
  );
}

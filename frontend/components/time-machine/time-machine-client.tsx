"use client";

import { useMemo, useState, useEffect, useRef, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BadgeCheck,
  CalendarDays,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Clock3,
  GitBranch,
  Lock,
  Pause,
  Play,
  RotateCcw,
  ScanFace,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
} from "lucide-react";

import { AudiencePanel } from "@/components/time-machine/audience-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  captureYear,
  decisionAtCapture,
  eventYears,
  formatPercent,
  itemLabel,
  personName,
  personNames,
  POLICY_LABELS,
  POLICY_NOTES,
  snapshotAt,
  staleLeaksAtCapture,
  tierLabel,
  type Decision,
  type PolicyId,
  type Timeline,
  type TimelineItem,
} from "@/lib/time-machine";

type Scenario = {
  key: string;
  short: string;
  title: string;
  blurb: string;
  itemId: string;
  year: number;
  tone: "rose" | "amber" | "slate";
};

const SCENARIO_TONE: Record<Scenario["tone"], string> = {
  rose: "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100",
  amber: "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100",
  slate: "border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100",
};

function staleLeaksIn(item: TimelineItem, year: number): string[] {
  return (
    item.audience_timeline.find((snapshot) => snapshot.year === year)
      ?.kinship_bounded_stale_leaks ?? []
  );
}

// Scenarios are discovered from the generated timeline, not hand-picked, so a
// button can never point at a year where the two policies actually agree.
function computeScenarios(timeline: Timeline): Scenario[] {
  const scenarios: Scenario[] = [];
  const seenItems = new Set<string>();

  const worstAtCapture = [...timeline.items]
    .map((item) => ({
      item,
      leaks: staleLeaksIn(item, captureYear(item)),
    }))
    .sort((a, b) => b.leaks.length - a.leaks.length)[0];

  if (worstAtCapture && worstAtCapture.leaks.length > 0) {
    seenItems.add(worstAtCapture.item.id);
    scenarios.push({
      key: "capture",
      short: "Worst leak",
      title: "The ex-spouse who was never removed",
      blurb: `${itemLabel(worstAtCapture.item.id)} reaches ${personNames(
        timeline,
        worstAtCapture.leaks,
      ).join(", ")} in ${captureYear(worstAtCapture.item)}.`,
      itemId: worstAtCapture.item.id,
      year: captureYear(worstAtCapture.item),
      tone: "rose",
    });
  }

  // Captured while the family was intact, delivered after it changed shape.
  const lateLeak = timeline.items
    .filter((item) => !seenItems.has(item.id))
    .map((item) => {
      const captured = captureYear(item);
      const later = item.audience_timeline
        .filter((snapshot) => snapshot.year > captured)
        .map((snapshot) => ({
          year: snapshot.year,
          leaks: snapshot.kinship_bounded_stale_leaks,
        }))
        .sort((a, b) => b.leaks.length - a.leaks.length || a.year - b.year)[0];
      return { item, captured, later };
    })
    .filter(
      (entry) =>
        entry.later !== undefined &&
        entry.later.leaks.length > staleLeaksIn(entry.item, entry.captured).length,
    )
    .sort((a, b) => b.later!.leaks.length - a.later!.leaks.length)[0];

  if (lateLeak?.later) {
    seenItems.add(lateLeak.item.id);
    scenarios.push({
      key: "late",
      short: "Leaks years later",
      title: "Safe on the day, wrong in a later year",
      blurb: `Captured in ${lateLeak.captured}, but the static graph delivers it to ${personNames(
        timeline,
        lateLeak.later.leaks,
      ).join(", ")} by ${lateLeak.later.year}.`,
      itemId: lateLeak.item.id,
      year: lateLeak.later.year,
      tone: "rose",
    });
  }

  // A low-confidence face must add review work, never audience.
  const reviewItem = timeline.items.find(
    (item) =>
      !seenItems.has(item.id) && item.candidate_subjects.length > 0,
  );
  if (reviewItem) {
    const captured = captureYear(reviewItem);
    const snapshot = snapshotAt(reviewItem, captured);
    const decision = decisionAtCapture(
      timeline,
      reviewItem.id,
      "kinship_bounded",
    );
    scenarios.push({
      key: "review",
      short: "Unconfirmed face",
      title: "A guess can only add review work",
      blurb: `${itemLabel(reviewItem.id)}: ${personNames(
        timeline,
        snapshot.kinship_bounded_review,
      ).join(", ")} wait for a human${
        decision?.notes.length ? ` (${decision.notes.join("; ")})` : ""
      }.`,
      itemId: reviewItem.id,
      year: captured,
      tone: "amber",
    });
  }

  return scenarios;
}

function pickDefaultItem(timeline: Timeline): TimelineItem {
  const scored = timeline.items.map((item) => ({
    item,
    leaks: staleLeaksAtCapture(timeline, item.id).length,
  }));
  scored.sort((a, b) => b.leaks - a.leaks);
  return scored[0]?.item ?? timeline.items[0];
}

function formatDate(value: string): string {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  const months = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];
  return `${day} ${months[(month ?? 1) - 1]} ${year}`;
}

function worldState(timeline: Timeline, year: number) {
  const asOf = `${year}-01-01`;
  const persons = timeline.family_data.persons;
  const alive = persons.filter(
    (person) =>
      (!person.birth_date || person.birth_date <= asOf) &&
      (!person.death_date || person.death_date > asOf),
  );
  const marriages = timeline.family_data.relationships.filter(
    (relationship) =>
      relationship.type === "MARRIED_TO" &&
      (!relationship.valid_from || relationship.valid_from <= asOf) &&
      (!relationship.valid_to || asOf < relationship.valid_to),
  );
  const endedMarriages = timeline.family_data.relationships.filter(
    (relationship) =>
      relationship.type === "MARRIED_TO" &&
      Boolean(relationship.valid_to) &&
      asOf >= (relationship.valid_to ?? ""),
  );

  const consent: Record<string, boolean> = Object.fromEntries(
    persons.map((person) => [person.id, person.consent]),
  );
  const events = [...timeline.family_data.events]
    .filter((event) => event.date <= asOf)
    .sort((a, b) => (a.date === b.date ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date)));
  for (const event of events) {
    if (event.type === "OPT_OUT") consent[event.subject] = false;
    if (event.type === "CONSENT_GRANT") consent[event.subject] = true;
  }

  return {
    alive: alive.length,
    activeMarriages: marriages.length,
    endedMarriages: endedMarriages.length,
    optedOut: Object.values(consent).filter((value) => !value).length,
  };
}

export function TimeMachineClient({ timeline }: { timeline: Timeline }) {
  const [selectedId, setSelectedId] = useState(
    () => pickDefaultItem(timeline).id,
  );
  const [year, setYear] = useState(() =>
    captureYear(pickDefaultItem(timeline)),
  );
  const [playing, setPlaying] = useState(false);
  const yearRef = useRef(year);

  function setDeliveryYear(next: number) {
    yearRef.current = next;
    setYear(next);
  }

  const itemById = useMemo(
    () => new Map(timeline.items.map((item) => [item.id, item])),
    [timeline.items],
  );
  const selectedItem = itemById.get(selectedId) ?? timeline.items[0];
  const minYear = captureYear(selectedItem);
  const maxYear = timeline.span.end_year;

  const snapshot = useMemo(
    () => snapshotAt(selectedItem, year),
    [selectedItem, year],
  );
  const captureRows = useMemo(
    () =>
      timeline.evaluation_rows
        .filter(
          (row) =>
            row.item_id === selectedItem.id &&
            row.as_of === selectedItem.captured_at,
        )
        .sort(
          (a, b) =>
            timeline.policies.indexOf(a.decision.policy) -
            timeline.policies.indexOf(b.decision.policy),
        ),
    [timeline.evaluation_rows, timeline.policies, selectedItem],
  );

  const staleLeaks = snapshot.kinship_bounded_stale_leaks;
  const oursLeaks = snapshot.kinship_bounded_leaks;
  const prevented = staleLeaks.filter((id) => !oursLeaks.includes(id));
  const oursReview = snapshot.kinship_bounded_review;
  const truth = snapshot.truth;
  const covered = truth.filter(
    (id) =>
      snapshot.kinship_bounded.includes(id) || oursReview.includes(id),
  ).length;
  const coverage = truth.length === 0 ? 1 : covered / truth.length;

  const markers = useMemo(
    () => eventYears(timeline, minYear, maxYear),
    [timeline, minYear, maxYear],
  );
  const scenarios = useMemo(() => computeScenarios(timeline), [timeline]);

  const world = useMemo(() => worldState(timeline, year), [timeline, year]);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      const next = Math.min(yearRef.current + 1, maxYear);
      setDeliveryYear(next);
      if (next >= maxYear) setPlaying(false);
    }, 850);
    return () => window.clearInterval(timer);
  }, [playing, maxYear]);

  function selectItem(itemId: string) {
    const item = itemById.get(itemId);
    if (!item) return;
    setSelectedId(itemId);
    setDeliveryYear(captureYear(item));
    setPlaying(false);
  }

  function jumpToScenario(scenario: Scenario) {
    setSelectedId(scenario.itemId);
    setDeliveryYear(scenario.year);
    setPlaying(false);
  }

  function togglePlay() {
    if (!playing && year >= maxYear) setDeliveryYear(minYear);
    setPlaying((current) => !current);
  }

  const sortedItems = useMemo(
    () =>
      [...timeline.items].sort((a, b) =>
        b.captured_at.localeCompare(a.captured_at),
      ),
    [timeline.items],
  );

  const captureStale = decisionAtCapture(
    timeline,
    selectedItem.id,
    "kinship_bounded_stale",
  );

  return (
    <div className="mx-auto max-w-[1600px] space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
            <Clock3 className="size-4" />
            Time Machine
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Who was allowed to see this memory, on that day?
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">
            One generated timeline, two release policies. The static graph
            never forgets a marriage; the kinship-bounded controller evaluates
            the family as it existed at delivery time.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Badge status="joint_clan" className="gap-1 px-2.5 py-1">
            <GitBranch className="size-3.5" />
            {timeline.family_data.persons.length} people
          </Badge>
          <Badge status="nuclear_household" className="gap-1 px-2.5 py-1">
            <ScanFace className="size-3.5" />
            {timeline.items.length} items
          </Badge>
          <span className="hidden text-[11px] text-slate-400 sm:inline">
            {timeline.span.start_year}–{timeline.span.end_year} · generated from{" "}
            <code>{timeline.generated_by}</code>
          </span>
          <Button asChild size="sm" variant="outline" className="bg-white">
            <Link href="/dashboard/time-machine/graph">
              <GitBranch className="size-3.5" />
              Family graph
            </Link>
          </Button>
        </div>
      </header>

      <div className="grid gap-5 xl:grid-cols-[290px_minmax(0,1fr)_320px]">
        {/* ---------------------------------------------------------------- */}
        {/* Item list                                                        */}
        {/* ---------------------------------------------------------------- */}
        <aside className="space-y-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
            <div className="mb-2 flex items-center justify-between px-1">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Media & records
              </h2>
              <span className="text-[11px] text-slate-400">
                {timeline.items.length} items
              </span>
            </div>
            <div className="max-h-[34rem] space-y-1 overflow-y-auto pr-1">
              {sortedItems.map((item) => {
                const leaks = staleLeaksAtCapture(timeline, item.id).length;
                const active = item.id === selectedItem.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectItem(item.id)}
                    className={cn(
                      "w-full rounded-xl border px-3 py-2.5 text-left transition",
                      active
                        ? "border-slate-900 bg-slate-900 text-white shadow-sm"
                        : "border-transparent hover:border-slate-200 hover:bg-slate-50",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={cn(
                          "text-sm font-medium",
                          active ? "text-white" : "text-slate-800",
                        )}
                      >
                        {itemLabel(item.id)}
                      </span>
                      <span
                        className={cn(
                          "mt-0.5 shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                          leaks > 0
                            ? "bg-rose-500 text-white"
                            : active
                              ? "bg-white/15 text-white"
                              : "bg-emerald-100 text-emerald-700",
                        )}
                      >
                        {leaks > 0 ? `${leaks} leak${leaks === 1 ? "" : "s"}` : "clean"}
                      </span>
                    </div>
                    <div
                      className={cn(
                        "mt-1 flex items-center gap-1.5 text-[11px]",
                        active ? "text-slate-300" : "text-slate-500",
                      )}
                    >
                      <CalendarDays className="size-3" />
                      {item.captured_at.slice(0, 4)}
                      <span className="opacity-50">·</span>
                      {tierLabel(item.tier)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              World at {year}
            </h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">People alive</dt>
                <dd className="font-semibold text-slate-900">{world.alive}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">Active marriages</dt>
                <dd className="font-semibold text-slate-900">
                  {world.activeMarriages}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">Closed marriages</dt>
                <dd className="font-semibold text-slate-900">
                  {world.endedMarriages}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">Consent opt-outs</dt>
                <dd className="font-semibold text-slate-900">
                  {world.optedOut}
                </dd>
              </div>
            </dl>
            <p className="mt-3 border-t border-slate-100 pt-2 text-[11px] leading-relaxed text-slate-400">
              Computed from the same event stream the policies replay. Delivery
              is evaluated at this date, not when the photo was taken.
            </p>
          </div>
        </aside>

        {/* ---------------------------------------------------------------- */}
        {/* Comparison                                                       */}
        {/* ---------------------------------------------------------------- */}
        <div className="space-y-4">
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold text-slate-900">
                    {itemLabel(selectedItem.id)}
                  </h2>
                  <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                    {tierLabel(selectedItem.tier)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Captured {formatDate(selectedItem.captured_at)} by{" "}
                  {personName(timeline, selectedItem.uploader)} · intended for{" "}
                  {truth.length} {truth.length === 1 ? "person" : "people"} at
                  delivery
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {selectedItem.subjects.map((id) => (
                  <span
                    key={id}
                    className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-1 text-[11px] font-medium text-sky-800"
                  >
                    <UserCheck className="size-3" />
                    {personName(timeline, id)}
                  </span>
                ))}
                {selectedItem.candidate_subjects.map((id) => (
                  <span
                    key={id}
                    className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800"
                    title="Unconfirmed face match — can add review work, never widen the audience"
                  >
                    <CircleAlert className="size-3" />
                    {personName(timeline, id)} (unconfirmed)
                  </span>
                ))}
                {selectedItem.trustees.map((id) => (
                  <span
                    key={id}
                    className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2 py-1 text-[11px] font-medium text-violet-800"
                  >
                    <Lock className="size-3" />
                    {personName(timeline, id)}
                  </span>
                ))}
              </div>
            </div>

            {/* Time slider */}
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="outline"
                    onClick={togglePlay}
                    aria-label={playing ? "Pause time" : "Play time"}
                    className="bg-white"
                  >
                    {playing ? (
                      <Pause className="size-3.5" />
                    ) : (
                      <Play className="size-3.5" />
                    )}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setDeliveryYear(minYear);
                      setPlaying(false);
                    }}
                    className="text-slate-500"
                  >
                    <RotateCcw className="size-3.5" />
                    Capture year
                  </Button>
                  <span className="text-xs text-slate-500">
                    Delivering in{" "}
                    <span className="text-base font-semibold text-slate-900">
                      {year}
                    </span>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {scenarios.map((scenario) => (
                    <button
                      key={scenario.key}
                      type="button"
                      onClick={() => jumpToScenario(scenario)}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-medium transition",
                        SCENARIO_TONE[scenario.tone],
                      )}
                    >
                      <Sparkles className="size-3" />
                      {scenario.short} {scenario.year}
                      <ChevronRight className="size-3" />
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative mt-4">
                <input
                  type="range"
                  min={minYear}
                  max={maxYear}
                  step={1}
                  value={year}
                  onChange={(event) => {
                    setDeliveryYear(Number(event.target.value));
                    setPlaying(false);
                  }}
                  aria-label="Delivery year"
                  className="h-2 w-full cursor-pointer appearance-none rounded-full bg-slate-200 accent-slate-900"
                />
                <div className="pointer-events-none absolute inset-x-0 top-4 h-4">
                  {markers.map((marker) => {
                    const left =
                      ((marker.year - minYear) / Math.max(1, maxYear - minYear)) *
                      100;
                    return (
                      <span
                        key={`${marker.type}-${marker.year}`}
                        title={`${marker.label} ${marker.year}`}
                        style={{ left: `${left}%` }}
                        className="absolute size-1.5 -translate-x-1/2 rounded-full bg-rose-500"
                      />
                    );
                  })}
                </div>
              </div>
              <div className="mt-3 flex justify-between text-[10px] font-medium text-slate-400">
                <span>{minYear}</span>
                <span>{maxYear}</span>
              </div>
            </div>
          </section>

          {/* KPI strip */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi
              label={`Static ReBAC leaks in ${year}`}
              value={String(staleLeaks.length)}
              detail={
                staleLeaks.length > 0
                  ? personNames(timeline, staleLeaks).join(", ")
                  : "no divergence yet"
              }
              tone={staleLeaks.length > 0 ? "danger" : "neutral"}
              icon={<ShieldAlert className="size-4" />}
            />
            <Kpi
              label="Kinship-bounded leaks"
              value={String(oursLeaks.length)}
              detail="soundness rule"
              tone="safe"
              icon={<ShieldCheck className="size-4" />}
            />
            <Kpi
              label="Over-sharing prevented"
              value={String(prevented.length)}
              detail={
                prevented.length > 0
                  ? personNames(timeline, prevented).join(", ")
                  : "same audience at this date"
              }
              tone="safe"
              icon={<BadgeCheck className="size-4" />}
            />
            <Kpi
              label="Coverage / review"
              value={formatPercent(coverage)}
              detail={`${oursReview.length} waiting for a human`}
              tone="neutral"
              icon={<Users className="size-4" />}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <AudiencePanel
              timeline={timeline}
              title="Static ReBAC"
              subtitle="Relationships frozen, never re-checked"
              tone="danger"
              autoIds={snapshot.kinship_bounded_stale}
              leakIds={staleLeaks}
              reviewIds={snapshot.kinship_bounded_stale_review}
              truthIds={truth}
              deliveryYear={year}
              capturedAt={selectedItem.captured_at}
            />
            <AudiencePanel
              timeline={timeline}
              title="Kinship-bounded release"
              subtitle="Temporal edges + tier + consent"
              tone="safe"
              autoIds={snapshot.kinship_bounded}
              leakIds={oursLeaks}
              reviewIds={oursReview}
              truthIds={truth}
              deliveryYear={year}
              capturedAt={selectedItem.captured_at}
            />
          </div>

          <div
            className={cn(
              "flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm",
              prevented.length > 0
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-slate-200 bg-white text-slate-600",
            )}
          >
            {prevented.length > 0 ? (
              <ShieldCheck className="mt-0.5 size-4 shrink-0" />
            ) : (
              <CircleCheck className="mt-0.5 size-4 shrink-0" />
            )}
            <p className="leading-relaxed">
              {prevented.length > 0 ? (
                <>
                  <span className="font-semibold">
                    The temporal graph withholds this item from{" "}
                    {personNames(timeline, prevented).join(", ")}.
                  </span>{" "}
                  The static graph still sees the old marriage and household,
                  so it would have delivered there.
                </>
              ) : (
                <>
                  Both policies agree at this delivery date. Move the slider
                  across a divorce, move, opt-out, or death to see them diverge.
                </>
              )}
            </p>
          </div>

          {/* Capture-time audit */}
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Capture-time audit
                </h2>
                <p className="text-xs text-slate-500">
                  All six policies on {formatDate(selectedItem.captured_at)},
                  when the item was first routed.
                </p>
              </div>
              <span className="text-[11px] text-slate-400">
                {captureRows.length} policy runs
              </span>
            </header>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-left text-xs">
                <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="px-4 py-2 font-semibold">Policy</th>
                    <th className="px-3 py-2 font-semibold">Auto</th>
                    <th className="px-3 py-2 font-semibold">Leaks</th>
                    <th className="px-3 py-2 font-semibold">Coverage</th>
                    <th className="px-3 py-2 font-semibold">Review</th>
                    <th className="px-4 py-2 font-semibold">Why</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {captureRows.map(({ decision }) => (
                    <AuditRow
                      key={decision.policy}
                      decision={decision}
                      timeline={timeline}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* ---------------------------------------------------------------- */}
        {/* Live evaluation                                                  */}
        {/* ---------------------------------------------------------------- */}
        <aside className="space-y-4">
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <header className="border-b border-slate-100 px-4 py-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Live evaluation
              </h2>
              <p className="text-xs text-slate-500">
                Capture-time totals over {timeline.items.length} items.
              </p>
            </header>
            <table className="w-full text-left text-[11px]">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="px-3 py-2 font-semibold">Policy</th>
                  <th className="px-2 py-2 text-right font-semibold">Leaks</th>
                  <th className="px-2 py-2 text-right font-semibold">Cover</th>
                  <th className="px-3 py-2 text-right font-semibold">Review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {timeline.policies.map((policy) => {
                  const summary = timeline.summary[policy];
                  const ours = policy === "kinship_bounded";
                  const stale = policy === "kinship_bounded_stale";
                  return (
                    <tr
                      key={policy}
                      className={cn(
                        ours && "bg-emerald-50/70",
                        stale && "bg-rose-50/70",
                      )}
                    >
                      <td className="px-3 py-2">
                        <span
                          className={cn(
                            "font-medium",
                            ours
                              ? "text-emerald-800"
                              : stale
                                ? "text-rose-800"
                                : "text-slate-700",
                          )}
                        >
                          {POLICY_LABELS[policy]}
                        </span>
                      </td>
                      <td
                        className={cn(
                          "px-2 py-2 text-right font-semibold",
                          summary.total_leaks > 0
                            ? "text-rose-700"
                            : "text-emerald-700",
                        )}
                      >
                        {summary.total_leaks}
                      </td>
                      <td className="px-2 py-2 text-right text-slate-600">
                        {formatPercent(summary.avg_coverage)}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-600">
                        {formatPercent(summary.avg_review_load)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="border-t border-slate-100 px-4 py-3 text-[11px] leading-relaxed text-slate-500">
              <p>
                <span className="font-medium text-slate-700">
                  {timeline.summary.kinship_bounded_stale.total_leaks} leaked
                  recipients
                </span>{" "}
                from the stale graph vs{" "}
                <span className="font-medium text-emerald-700">
                  {timeline.summary.kinship_bounded.total_leaks}
                </span>{" "}
                from the temporal controller.
              </p>
              {captureStale && captureStale.leaks.length > 0 && (
                <p className="mt-1">
                  On this item at capture:{" "}
                  {personNames(timeline, captureStale.leaks).join(", ")}.
                </p>
              )}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-900">Legend</h2>
            <ul className="mt-3 space-y-2 text-[11px] text-slate-600">
              <li className="flex items-center gap-2">
                <span className="size-3 rounded-full bg-slate-400" />
                Inside the intended audience
              </li>
              <li className="flex items-center gap-2">
                <span className="size-3 rounded-full bg-rose-500" />
                Leak — auto-released outside the audience
              </li>
              <li className="flex items-center gap-2">
                <span className="size-3 rounded-full bg-amber-500" />
                Human review — minor or unconfirmed face
              </li>
              <li className="flex items-center gap-2">
                <span className="size-3 rounded-full border border-dashed border-slate-400" />
                Not reached
              </li>
            </ul>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <ArrowRight className="size-4 text-slate-400" />
              Computed scenarios
            </h2>
            <div className="mt-3 space-y-2">
              {scenarios.map((scenario) => (
                <button
                  key={`side-${scenario.key}`}
                  type="button"
                  onClick={() => jumpToScenario(scenario)}
                  className={cn(
                    "w-full rounded-xl border px-3 py-2 text-left transition",
                    SCENARIO_TONE[scenario.tone],
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold">
                      {scenario.title}
                    </span>
                    <span className="shrink-0 rounded-full bg-white/70 px-1.5 py-0.5 text-[10px] font-semibold">
                      {scenario.year}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] font-normal leading-relaxed opacity-80">
                    {scenario.blurb}
                  </p>
                </button>
              ))}
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
              Every number on this page is computed from{" "}
              <code>public/time-machine/timeline.json</code>. Regenerate it with{" "}
              <code>python -m simulation.run_sim --out frontend/public/time-machine/timeline.json</code>.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}

function Kpi({
  label,
  value,
  detail,
  tone,
  icon,
}: {
  label: string;
  value: string;
  detail: string;
  tone: "danger" | "safe" | "neutral";
  icon: ReactNode;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border bg-white p-3.5 shadow-sm",
        tone === "danger" && "border-rose-200",
        tone === "safe" && "border-emerald-200",
        tone === "neutral" && "border-slate-200",
      )}
    >
      <div
        className={cn(
          "flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide",
          tone === "danger" && "text-rose-600",
          tone === "safe" && "text-emerald-600",
          tone === "neutral" && "text-slate-500",
        )}
      >
        {icon}
        {label}
      </div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">
        {value}
      </div>
      <div
        className={cn(
          "mt-0.5 truncate text-[11px]",
          tone === "danger"
            ? "text-rose-600"
            : tone === "safe"
              ? "text-emerald-600"
              : "text-slate-500",
        )}
        title={detail}
      >
        {detail}
      </div>
    </div>
  );
}

function AuditRow({
  decision,
  timeline,
}: {
  decision: Decision;
  timeline: Timeline;
}) {
  const ours = decision.policy === "kinship_bounded";
  const stale = decision.policy === "kinship_bounded_stale";
  const policy = decision.policy as PolicyId;
  return (
    <tr
      className={cn(
        ours && "bg-emerald-50/60",
        stale && "bg-rose-50/60",
      )}
    >
      <td className="px-4 py-2.5">
        <div className="flex items-center gap-1.5 font-medium text-slate-800">
          {ours && <ShieldCheck className="size-3.5 text-emerald-600" />}
          {stale && <ShieldAlert className="size-3.5 text-rose-600" />}
          {POLICY_LABELS[policy]}
        </div>
        <div className="mt-0.5 text-[10px] text-slate-400">
          {POLICY_NOTES[policy]}
        </div>
      </td>
      <td className="px-3 py-2.5 tabular-nums text-slate-600">
        {decision.auto.length}
      </td>
      <td
        className={cn(
          "px-3 py-2.5 font-semibold tabular-nums",
          decision.leaks.length > 0 ? "text-rose-700" : "text-emerald-700",
        )}
      >
        {decision.leaks.length}
        {decision.leaks.length > 0 && (
          <span className="ml-1 font-normal text-rose-500">
            {personNames(timeline, decision.leaks).join(", ")}
          </span>
        )}
      </td>
      <td className="px-3 py-2.5 tabular-nums text-slate-600">
        {formatPercent(decision.coverage)}
      </td>
      <td className="px-3 py-2.5 tabular-nums text-slate-600">
        {formatPercent(decision.review_load)}
      </td>
      <td className="max-w-[220px] px-4 py-2.5 text-[11px] leading-relaxed text-slate-500">
        {decision.notes.length > 0 ? decision.notes.join("; ") : "—"}
      </td>
    </tr>
  );
}

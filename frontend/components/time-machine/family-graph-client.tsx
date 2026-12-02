"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import * as d3 from "d3";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  CircleAlert,
  Clock3,
  GitBranch,
  KeyRound,
  Lock,
  Pause,
  Play,
  RotateCcw,
  ScanFace,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  captureYear,
  eventLabel,
  itemLabel,
  personName,
  personNames,
  snapshotAt,
  staleLeaksAtCapture,
  tierLabel,
  type FamilyEvent,
  type RelationshipRecord,
  type Timeline,
  type TimelineItem,
} from "@/lib/time-machine";

const GRAPH_WIDTH = 1040;
const GRAPH_HEIGHT = 620;
const NODE_RADIUS = 27;

type Position = {
  x: number;
  y: number;
  generation: number;
};

type World = {
  asOf: string;
  born: Set<string>;
  alive: Set<string>;
  consent: Record<string, boolean>;
  households: Record<string, string | null>;
  active: RelationshipRecord[];
  closed: RelationshipRecord[];
  changed: FamilyEvent[];
  ledger: FamilyEvent[];
  revocationCount: number;
  epoch: number;
};

type GraphChange = {
  event: FamilyEvent;
  snapshotYear: number;
};

function clampYear(year: number, timeline: Timeline): number {
  return Math.min(
    timeline.span.end_year,
    Math.max(timeline.span.start_year, year),
  );
}

function pickWorstItem(timeline: Timeline): TimelineItem {
  return (
    [...timeline.items]
      .map((item) => ({
        item,
        leaks: staleLeaksAtCapture(timeline, item.id).length,
      }))
      .sort((a, b) => b.leaks - a.leaks)[0]?.item ?? timeline.items[0]
  );
}

function snapshotYear(event: FamilyEvent, timeline: Timeline): number {
  const eventYear = Number.parseInt(event.date.slice(0, 4), 10);
  // The simulator snapshots the world on 1 January. An event dated later in
  // the year first appears in the following snapshot.
  const year = event.date.slice(5) === "01-01" ? eventYear : eventYear + 1;
  return clampYear(year, timeline);
}

function buildWorld(timeline: Timeline, year: number): World {
  const asOf = `${year}-01-01`;
  const previousAsOf = `${year - 1}-01-01`;
  const persons = timeline.family_data.persons;
  const events = timeline.family_data.events;

  const born = new Set(
    persons
      .filter((person) => !person.birth_date || person.birth_date <= asOf)
      .map((person) => person.id),
  );
  const alive = new Set(
    persons
      .filter(
        (person) =>
          born.has(person.id) &&
          (!person.death_date || person.death_date > asOf),
      )
      .map((person) => person.id),
  );

  const consent: Record<string, boolean> = Object.fromEntries(
    persons.map((person) => [person.id, person.consent]),
  );
  const households: Record<string, string | null> = Object.fromEntries(
    persons.map((person) => [person.id, person.household]),
  );

  const ordered = [...events].sort((a, b) =>
    a.date === b.date ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date),
  );
  const ledger = ordered.filter(
    (event) =>
      event.date <= asOf &&
      ["MARRIAGE", "DIVORCE", "MOVE", "OPT_OUT", "DEATH"].includes(event.type),
  );

  for (const event of ledger) {
    if (event.type === "OPT_OUT") consent[event.subject] = false;
    if (event.type === "CONSENT_GRANT") consent[event.subject] = true;
    if (event.type === "MOVE") {
      const nextHousehold = event.meta.household;
      if (typeof nextHousehold === "string") {
        households[event.subject] = nextHousehold;
      }
    }
  }

  const active = timeline.family_data.relationships.filter(
    (relationship) =>
      (!relationship.valid_from || relationship.valid_from <= asOf) &&
      (!relationship.valid_to || asOf < relationship.valid_to),
  );
  const closed = timeline.family_data.relationships.filter(
    (relationship) =>
      relationship.type === "MARRIED_TO" &&
      Boolean(relationship.valid_to) &&
      asOf >= (relationship.valid_to ?? ""),
  );

  const changed = ordered.filter(
    (event) =>
      event.date > previousAsOf &&
      event.date <= asOf &&
      ["DIVORCE", "MOVE", "OPT_OUT", "DEATH"].includes(event.type),
  );
  const revocationCount = ledger.filter((event) =>
    ["DIVORCE", "OPT_OUT", "DEATH"].includes(event.type),
  ).length;

  return {
    asOf,
    born,
    alive,
    consent,
    households,
    active,
    closed,
    changed,
    ledger,
    revocationCount,
    epoch: 1 + revocationCount,
  };
}

function computeGenerations(timeline: Timeline): Record<string, number> {
  const persons = timeline.family_data.persons;
  const relationships = timeline.family_data.relationships;
  const generation: Record<string, number> = Object.fromEntries(
    persons.map((person) => [person.id, 0]),
  );

  for (let pass = 0; pass < persons.length; pass += 1) {
    let changed = false;

    for (const relationship of relationships) {
      if (relationship.type !== "PARENT_OF") continue;
      const next = (generation[relationship.source] ?? 0) + 1;
      if ((generation[relationship.target] ?? 0) < next) {
        generation[relationship.target] = next;
        changed = true;
      }
    }

    for (const relationship of relationships) {
      if (relationship.type !== "MARRIED_TO") continue;
      const same = Math.max(
        generation[relationship.source] ?? 0,
        generation[relationship.target] ?? 0,
      );
      if (generation[relationship.source] !== same) {
        generation[relationship.source] = same;
        changed = true;
      }
      if (generation[relationship.target] !== same) {
        generation[relationship.target] = same;
        changed = true;
      }
    }

    if (!changed) break;
  }

  return generation;
}

function useGraphLayout(timeline: Timeline): Record<string, Position> | null {
  const [layout, setLayout] = useState<Record<string, Position> | null>(null);

  useEffect(() => {
    // D3's force simulation is allowed to use randomness internally. Run it
    // after hydration so the server and client never disagree on positions.
    const frame = window.requestAnimationFrame(() => {
      const persons = timeline.family_data.persons;
      if (persons.length === 0) {
        setLayout({});
        return;
      }

      const generations = computeGenerations(timeline);
      const nodes: (d3.SimulationNodeDatum & {
        id: string;
        generation: number;
      })[] = persons.map((person, index) => ({
        id: person.id,
        generation: generations[person.id] ?? 0,
        x: GRAPH_WIDTH / 2 + ((index % 4) - 1.5) * 90,
        y: 100 + (generations[person.id] ?? 0) * 150,
      }));
      const links = timeline.family_data.relationships.map((relationship) => ({
        source: relationship.source,
        target: relationship.target,
        type: relationship.type,
      }));

      const simulation = d3
        .forceSimulation(nodes)
        .force(
          "link",
          d3
            .forceLink<
              (typeof nodes)[number],
              { source: string; target: string; type: string }
            >(links)
            .id((node) => node.id)
            .distance((link) => (link.type === "MARRIED_TO" ? 96 : 138))
            .strength((link) => (link.type === "MARRIED_TO" ? 0.7 : 0.55)),
        )
        .force("charge", d3.forceManyBody().strength(-430))
        .force("center", d3.forceCenter(GRAPH_WIDTH / 2, GRAPH_HEIGHT / 2))
        .force(
          "y",
          d3
            .forceY(
              (node) =>
                110 +
                (node as (typeof nodes)[number]).generation * 150,
            )
            .strength(0.62),
        )
        .force("x", d3.forceX(GRAPH_WIDTH / 2).strength(0.045))
        .force("collide", d3.forceCollide().radius(58))
        .stop();

      for (let tick = 0; tick < 360; tick += 1) simulation.tick();

      const next: Record<string, Position> = {};
      for (const node of nodes) {
        next[node.id] = {
          x: Math.min(
            GRAPH_WIDTH - 80,
            Math.max(80, node.x ?? GRAPH_WIDTH / 2),
          ),
          y: Math.min(
            GRAPH_HEIGHT - 70,
            Math.max(80, node.y ?? GRAPH_HEIGHT / 2),
          ),
          generation: node.generation,
        };
      }
      setLayout(next);
    });

    return () => window.cancelAnimationFrame(frame);
  }, [timeline]);

  return layout;
}

function householdTone(household: string | null) {
  switch (household) {
    case "Nuclear A":
      return { fill: "#dbeafe", stroke: "#2563eb", text: "#1e3a8a" };
    case "Nuclear B":
      return { fill: "#ede9fe", stroke: "#7c3aed", text: "#4c1d95" };
    case "Sarah Household":
      return { fill: "#fef3c7", stroke: "#d97706", text: "#92400e" };
    default:
      return { fill: "#f1f5f9", stroke: "#64748b", text: "#334155" };
  }
}

function eventEffect(timeline: Timeline, event: FamilyEvent): string {
  const subject = personName(timeline, event.subject);
  const target = event.target ? personName(timeline, event.target) : null;

  switch (event.type) {
    case "DIVORCE":
      return `${subject} and ${target ?? "partner"}: the marriage edge closes. A stale ReBAC graph keeps granting through it.`;
    case "MOVE":
      return `${subject} moves to ${String(event.meta.household ?? "a new household")}. A stale graph keeps the old address.`;
    case "OPT_OUT":
      return `${subject} withdraws consent. New release keys exclude them; old ciphertext stays sealed.`;
    case "DEATH":
      return `${subject}'s live authority is revoked. Historical records remain, future releases stop.`;
    case "MARRIAGE":
      return `${subject} and ${target ?? "partner"}: a new marriage edge opens.`;
    default:
      return eventLabel(event.type);
  }
}

function eventTone(type: string): string {
  if (type === "DEATH") return "border-slate-300 bg-slate-100 text-slate-700";
  if (type === "OPT_OUT") return "border-amber-200 bg-amber-50 text-amber-700";
  if (type === "DIVORCE") return "border-rose-200 bg-rose-50 text-rose-700";
  if (type === "MOVE") return "border-sky-200 bg-sky-50 text-sky-700";
  return "border-emerald-200 bg-emerald-50 text-emerald-700";
}

function shortName(name: string): string {
  return name.split(" ")[0] ?? name;
}

export function FamilyGraphClient({ timeline }: { timeline: Timeline }) {
  const initialItem = pickWorstItem(timeline);
  const [selectedItemId, setSelectedItemId] = useState(initialItem.id);
  const [year, setYear] = useState(() =>
    clampYear(captureYear(initialItem), timeline),
  );
  const [playing, setPlaying] = useState(false);
  const [showGhosts, setShowGhosts] = useState(true);

  const layout = useGraphLayout(timeline);
  const selectedItem =
    timeline.items.find((item) => item.id === selectedItemId) ??
    timeline.items[0];
  const world = useMemo(() => buildWorld(timeline, year), [timeline, year]);
  const captured = captureYear(selectedItem);
  const snapshot = year >= captured ? snapshotAt(selectedItem, year) : null;

  const auto = new Set(snapshot?.kinship_bounded ?? []);
  const review = new Set(snapshot?.kinship_bounded_review ?? []);
  const leaks = new Set(snapshot?.kinship_bounded_stale_leaks ?? []);
  const visiblePersons = timeline.family_data.persons.filter(
    (person) => world.born.has(person.id) && Boolean(layout?.[person.id]),
  );

  const ghostEdges = world.closed.filter(
    (relationship) =>
      world.born.has(relationship.source) &&
      world.born.has(relationship.target),
  );
  const activeById = new Set(world.active.map((relationship) => relationship.id));
  const pulseIds = new Set(
    world.changed.flatMap((event) => {
      if (event.type === "DIVORCE") {
        return [event.subject, event.target].filter(Boolean) as string[];
      }
      return [event.subject];
    }),
  );

  const changeMarkers: GraphChange[] = timeline.family_data.events
    .filter((event) => ["DIVORCE", "OPT_OUT", "DEATH"].includes(event.type))
    .map((event) => ({
      event,
      snapshotYear: snapshotYear(event, timeline),
    }))
    .sort((a, b) => a.snapshotYear - b.snapshotYear);

  const latestDeath = [...world.ledger]
    .reverse()
    .find((event) => event.type === "DEATH");
  const trusteeItem = latestDeath
    ? [...timeline.items]
        .filter(
          (item) =>
            item.trustees.length > 0 &&
            item.subjects.includes(latestDeath.subject),
        )
        .sort((a, b) => b.trustees.length - a.trustees.length)[0]
    : undefined;
  const quorum = trusteeItem
    ? Math.floor(trusteeItem.trustees.length / 2) + 1
    : 0;

  useEffect(() => {
    if (!playing || year >= timeline.span.end_year) return;
    const timer = window.setTimeout(() => {
      const next = Math.min(
        timeline.span.end_year,
        year + timeline.span.step_years,
      );
      setYear(next);
      if (next >= timeline.span.end_year) setPlaying(false);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [playing, year, timeline.span.end_year, timeline.span.step_years]);

  function selectItem(itemId: string) {
    setSelectedItemId(itemId);
    const item = timeline.items.find((candidate) => candidate.id === itemId);
    if (item) {
      setYear(clampYear(captureYear(item), timeline));
      setPlaying(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1600px] space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
            <GitBranch className="size-4" />
            Time Machine / family graph
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            The family graph has a memory, and a clock.
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">
            Drag the year. Marriages close, people move, consent is revoked, and
            a death removes live authority. The dashed red edge is the one a
            static ReBAC policy would still grant through.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm" className="bg-white">
            <Link href="/dashboard/time-machine">
              <ArrowLeft className="size-3.5" />
              Split screen
            </Link>
          </Button>
          <span className="text-[11px] text-slate-400">
            {timeline.family_data.persons.length} people /{" "}
            {timeline.family_data.relationships.length} edges / generated from{" "}
            <code>{timeline.generated_by}</code>
          </span>
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-5">
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-3">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                As of 1 Jan {year}
              </span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                {world.alive.size} living
              </span>
              <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-600">
                {ghostEdges.length} stale edge
                {ghostEdges.length === 1 ? "" : "s"}
              </span>
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-[11px] font-medium text-slate-500">
              <input
                type="checkbox"
                checked={showGhosts}
                onChange={(event) => setShowGhosts(event.target.checked)}
                className="size-3.5 accent-rose-600"
              />
              Show static-ReBAC ghosts
            </label>
          </div>

          <div className="relative bg-slate-50/60">
            {!layout ? (
              <div className="flex h-[420px] items-center justify-center text-sm text-slate-400">
                Laying out the family graph...
              </div>
            ) : (
              <svg
                role="img"
                aria-label={`Temporal family graph on 1 January ${year}`}
                viewBox={`0 0 ${GRAPH_WIDTH} ${GRAPH_HEIGHT}`}
                className="h-auto w-full"
              >
                <defs>
                  <pattern
                    id="tm-grid"
                    width="32"
                    height="32"
                    patternUnits="userSpaceOnUse"
                  >
                    <circle cx="1" cy="1" r="1" fill="#e2e8f0" />
                  </pattern>
                  <marker
                    id="tm-parent-arrow"
                    viewBox="0 0 10 10"
                    refX="9"
                    refY="5"
                    markerWidth="5"
                    markerHeight="5"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="#cbd5e1" />
                  </marker>
                </defs>
                <rect width={GRAPH_WIDTH} height={GRAPH_HEIGHT} fill="url(#tm-grid)" />

                {timeline.family_data.relationships.map((relationship) => {
                  const from = layout[relationship.source];
                  const to = layout[relationship.target];
                  if (!from || !to) return null;

                  const active = activeById.has(relationship.id);
                  const ghost =
                    showGhosts &&
                    relationship.type === "MARRIED_TO" &&
                    !active &&
                    Boolean(relationship.valid_to) &&
                    world.asOf >= (relationship.valid_to ?? "");
                  if (!active && !ghost) return null;

                  const deadEndpoint =
                    !world.alive.has(relationship.source) ||
                    !world.alive.has(relationship.target);
                  const midpointX = (from.x + to.x) / 2;
                  const midpointY = (from.y + to.y) / 2;

                  if (ghost) {
                    return (
                      <g key={relationship.id}>
                        <line
                          x1={from.x}
                          y1={from.y}
                          x2={to.x}
                          y2={to.y}
                          stroke="#e11d48"
                          strokeWidth={2.5}
                          strokeDasharray="7 6"
                          opacity={0.7}
                        />
                        <text
                          x={midpointX}
                          y={midpointY - 6}
                          textAnchor="middle"
                          className="fill-rose-600 text-[10px] font-semibold"
                        >
                          static still grants
                        </text>
                      </g>
                    );
                  }

                  if (relationship.type === "MARRIED_TO") {
                    return (
                      <line
                        key={relationship.id}
                        x1={from.x}
                        y1={from.y}
                        x2={to.x}
                        y2={to.y}
                        stroke="#fb7185"
                        strokeWidth={3}
                        opacity={deadEndpoint ? 0.25 : 0.58}
                      />
                    );
                  }

                  return (
                    <line
                      key={relationship.id}
                      x1={from.x}
                      y1={from.y}
                      x2={to.x}
                      y2={to.y}
                      stroke="#cbd5e1"
                      strokeWidth={2}
                      markerEnd="url(#tm-parent-arrow)"
                      opacity={deadEndpoint ? 0.25 : 0.8}
                    />
                  );
                })}

                {visiblePersons.map((person) => {
                  const position = layout[person.id];
                  const isAlive = world.alive.has(person.id);
                  const hasConsent = world.consent[person.id] !== false;
                  const household = world.households[person.id] ?? null;
                  const tone = householdTone(household);
                  const leak = leaks.has(person.id);
                  const needsReview = review.has(person.id);
                  const autoRelease = auto.has(person.id);
                  const pulse = pulseIds.has(person.id);
                  const ringColor = leak
                    ? "#e11d48"
                    : needsReview
                      ? "#d97706"
                      : autoRelease
                        ? "#059669"
                        : null;
                  const ringDash = needsReview && !leak ? "5 4" : undefined;
                  const secondary = !isAlive
                    ? "deceased"
                    : !hasConsent
                      ? "consent revoked"
                      : null;

                  return (
                    <g
                      key={person.id}
                      transform={`translate(${position.x},${position.y})`}
                      opacity={isAlive ? 1 : 0.56}
                      className="transition-opacity duration-300"
                    >
                      <title>
                        {person.name}
                        {household ? ` / ${household}` : ""}
                        {secondary ? ` / ${secondary}` : ""}
                      </title>
                      {pulse ? (
                        <circle
                          r={NODE_RADIUS + 5}
                          fill="none"
                          stroke={leak ? "#e11d48" : "#0f172a"}
                          strokeWidth={2}
                          opacity={0.7}
                        >
                          <animate
                            attributeName="r"
                            values={`${NODE_RADIUS + 5};${NODE_RADIUS + 34}`}
                            dur="1.7s"
                            repeatCount="indefinite"
                          />
                          <animate
                            attributeName="opacity"
                            values="0.7;0"
                            dur="1.7s"
                            repeatCount="indefinite"
                          />
                        </circle>
                      ) : null}
                      {ringColor ? (
                        <circle
                          r={NODE_RADIUS + 7}
                          fill="none"
                          stroke={ringColor}
                          strokeWidth={3}
                          strokeDasharray={ringDash}
                        />
                      ) : null}
                      <circle
                        r={NODE_RADIUS}
                        fill={isAlive ? tone.fill : "#f1f5f9"}
                        stroke={isAlive ? tone.stroke : "#94a3b8"}
                        strokeWidth={isAlive ? 2.5 : 1.5}
                        strokeDasharray={isAlive ? undefined : "4 4"}
                      />
                      <text
                        textAnchor="middle"
                        dominantBaseline="central"
                        className="pointer-events-none text-[13px] font-bold"
                        fill={isAlive ? tone.text : "#64748b"}
                      >
                        {person.name.charAt(0)}
                      </text>
                      <text
                        y={NODE_RADIUS + 15}
                        textAnchor="middle"
                        className="pointer-events-none fill-slate-700 text-[11px] font-semibold"
                      >
                        {shortName(person.name)}
                      </text>
                      {secondary ? (
                        <text
                          y={NODE_RADIUS + 28}
                          textAnchor="middle"
                          className={cn(
                            "pointer-events-none text-[9px] font-medium",
                            !isAlive ? "fill-slate-400" : "fill-amber-600",
                          )}
                        >
                          {secondary}
                        </text>
                      ) : null}
                      {needsReview ? (
                        <g transform={`translate(${NODE_RADIUS - 4},${-NODE_RADIUS + 1})`}>
                          <circle r="9" fill="#fffbeb" stroke="#d97706" />
                          <text
                            textAnchor="middle"
                            dominantBaseline="central"
                            className="fill-amber-700 text-[9px] font-bold"
                          >
                            ?
                          </text>
                        </g>
                      ) : null}
                      {leak ? (
                        <g transform={`translate(${NODE_RADIUS - 4},-${NODE_RADIUS - 1})`}>
                          <circle r="9" fill="#fff1f2" stroke="#e11d48" />
                          <text
                            textAnchor="middle"
                            dominantBaseline="central"
                            className="fill-rose-700 text-[9px] font-bold"
                          >
                            !
                          </text>
                        </g>
                      ) : null}
                    </g>
                  );
                })}
              </svg>
            )}

            {layout && visiblePersons.length === 0 ? (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="rounded-xl border border-slate-200 bg-white/90 px-4 py-3 text-sm text-slate-500 shadow-sm">
                  No family member is born by 1 Jan {year}.
                </div>
              </div>
            ) : null}

            <div className="pointer-events-none absolute bottom-3 left-4 flex flex-wrap gap-x-4 gap-y-1 rounded-xl border border-slate-200 bg-white/90 px-3 py-2 text-[10px] text-slate-500 shadow-sm backdrop-blur">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full border-2 border-blue-600 bg-blue-100" />
                Nuclear A
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full border-2 border-violet-600 bg-violet-100" />
                Nuclear B
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full border-2 border-amber-600 bg-amber-100" />
                Sarah household
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full border-2 border-emerald-600 bg-white" />
                auto-release
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full border-2 border-dashed border-amber-600 bg-white" />
                review
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full border-2 border-rose-600 bg-white" />
                stale leak
              </span>
            </div>
          </div>

          <div className="space-y-3 border-t border-slate-100 px-4 py-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  <CalendarDays className="size-3.5" />
                  World snapshot
                </div>
                <div className="mt-0.5 text-2xl font-semibold tabular-nums text-slate-900">
                  {year}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="bg-white"
                  onClick={() => {
                    setYear(clampYear(captured, timeline));
                    setPlaying(false);
                  }}
                >
                  <RotateCcw className="size-3.5" />
                  Capture year
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    if (!playing && year >= timeline.span.end_year) {
                      setYear(timeline.span.start_year);
                    }
                    setPlaying((value) => !value);
                  }}
                  aria-label={playing ? "Pause timeline" : "Play timeline"}
                >
                  {playing ? (
                    <Pause className="size-3.5" />
                  ) : (
                    <Play className="size-3.5" />
                  )}
                  {playing ? "Pause" : "Play"}
                </Button>
              </div>
            </div>
            <input
              type="range"
              min={timeline.span.start_year}
              max={timeline.span.end_year}
              step={timeline.span.step_years}
              value={year}
              aria-label="Timeline year"
              onChange={(event) => {
                setYear(Number(event.target.value));
                setPlaying(false);
              }}
              className="h-2 w-full cursor-pointer appearance-none rounded-full bg-slate-200 accent-slate-900"
            />
            <div className="flex flex-wrap items-center gap-2">
              {changeMarkers.map(({ event, snapshotYear: markerYear }) => (
                <button
                  key={event.id}
                  type="button"
                  onClick={() => {
                    setYear(markerYear);
                    setPlaying(false);
                  }}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-[11px] font-medium transition",
                    eventTone(event.type),
                    year === markerYear ? "ring-2 ring-slate-900/10" : "",
                  )}
                  title={`${eventLabel(event.type)} on ${event.date}; first visible in the ${markerYear} snapshot`}
                >
                  {eventLabel(event.type)} {event.date.slice(0, 4)} → {markerYear}
                </button>
              ))}
              <span className="ml-auto text-[10px] text-slate-400">
                snapshot date {world.asOf}
              </span>
            </div>
          </div>
        </div>

        <aside className="space-y-4 lg:col-span-2">
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <ScanFace className="size-3.5" />
                Release lens
              </div>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500">
                {year >= captured ? year : `captured ${captured}`}
              </span>
            </div>
            <select
              value={selectedItemId}
              onChange={(event) => selectItem(event.target.value)}
              aria-label="Item shown on the graph"
              className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm font-medium text-slate-800 outline-none focus:border-slate-400"
            >
              {timeline.items.map((item) => (
                <option key={item.id} value={item.id}>
                  {itemLabel(item.id)}
                </option>
              ))}
            </select>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
              <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium">
                {tierLabel(selectedItem.tier)}
              </span>
              <span>captured {selectedItem.captured_at.slice(0, 10)}</span>
            </div>

            {snapshot ? (
              <>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-2 py-2 text-center">
                    <div className="text-lg font-semibold tabular-nums text-emerald-700">
                      {auto.size}
                    </div>
                    <div className="text-[10px] font-medium uppercase tracking-wide text-emerald-700/70">
                      auto
                    </div>
                  </div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-2 py-2 text-center">
                    <div className="text-lg font-semibold tabular-nums text-amber-700">
                      {review.size}
                    </div>
                    <div className="text-[10px] font-medium uppercase tracking-wide text-amber-700/70">
                      review
                    </div>
                  </div>
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-2 py-2 text-center">
                    <div className="text-lg font-semibold tabular-nums text-rose-700">
                      {leaks.size}
                    </div>
                    <div className="text-[10px] font-medium uppercase tracking-wide text-rose-700/70">
                      stale leaks
                    </div>
                  </div>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-slate-600">
                  {leaks.size > 0 ? (
                    <>
                      <span className="font-semibold text-rose-700">
                        The static graph would deliver this to{" "}
                        {personNames(timeline, [...leaks]).join(", ")}.
                      </span>{" "}
                      The temporal graph withholds it.
                    </>
                  ) : (
                    <span className="font-semibold text-emerald-700">
                      Both policies agree for this item at this snapshot.
                    </span>
                  )}
                </p>
              </>
            ) : (
              <p className="mt-3 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
                This item is not captured until {selectedItem.captured_at.slice(0, 10)}. Move
                the year forward to see its release audience.
              </p>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <KeyRound className="size-3.5" />
                Revocation ledger
              </div>
              <span className="rounded-full bg-slate-900 px-2 py-0.5 font-mono text-[10px] font-medium text-white">
                key epoch {String(world.epoch).padStart(2, "0")}
              </span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
              Each divorce, opt-out, or death bumps the epoch. This page models
              the receipt; it does not perform real encryption.
            </p>
            <div className="mt-3 space-y-2">
              {[...world.ledger].reverse().map((event) => (
                <div
                  key={event.id}
                  className={cn(
                    "rounded-xl border px-2.5 py-2",
                    eventTone(event.type),
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold">
                      {eventLabel(event.type)} · {event.date.slice(0, 10)}
                    </span>
                    <span className="font-mono text-[9px] opacity-60">
                      {event.id}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] font-normal leading-relaxed opacity-85">
                    {eventEffect(timeline, event)}
                  </p>
                </div>
              ))}
              {world.ledger.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-3 text-xs text-slate-500">
                  No relationship, consent, or death event has happened by this
                  snapshot.
                </p>
              ) : null}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
              {latestDeath ? (
                <ShieldCheck className="size-3.5" />
              ) : (
                <ShieldAlert className="size-3.5" />
              )}
              Death-quorum gate
            </div>
            {latestDeath && trusteeItem ? (
              <>
                <p className="mt-2 text-xs leading-relaxed text-slate-600">
                  <span className="font-semibold text-slate-900">
                    {personName(timeline, latestDeath.subject)}
                  </span>{" "}
                  is deceased. {itemLabel(trusteeItem.id)} is held for{" "}
                  {trusteeItem.trustees.length} named trustees; a majority (
                  {quorum}) is the demo release threshold.
                </p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {trusteeItem.trustees.map((trusteeId) => (
                    <span
                      key={trusteeId}
                      className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-medium text-slate-600"
                    >
                      <Check className="size-2.5 text-slate-400" />
                      {personName(timeline, trusteeId)}
                    </span>
                  ))}
                </div>
                <p className="mt-2 flex items-center gap-1.5 text-[10px] text-slate-400">
                  <Lock className="size-3" />
                  Signature collection is not executed by this simulator.
                </p>
              </>
            ) : (
              <p className="mt-2 text-xs leading-relaxed text-slate-500">
                No death has been recorded by {world.asOf}. The trustee gate
                stays closed until a death is confirmed.
              </p>
            )}
          </section>

          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
              <div className="flex items-center gap-1.5 text-slate-400">
                <Users className="size-3.5" /> living
              </div>
              <div className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">
                {world.alive.size}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
              <div className="flex items-center gap-1.5 text-slate-400">
                <GitBranch className="size-3.5" /> active marriages
              </div>
              <div className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">
                {
                  world.active.filter(
                    (relationship) => relationship.type === "MARRIED_TO",
                  ).length
                }
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
              <div className="flex items-center gap-1.5 text-slate-400">
                <CircleAlert className="size-3.5" /> closed marriages
              </div>
              <div className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">
                {world.closed.length}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
              <div className="flex items-center gap-1.5 text-slate-400">
                <KeyRound className="size-3.5" /> revocations
              </div>
              <div className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">
                {world.revocationCount}
              </div>
            </div>
          </div>
        </aside>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-[11px] text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <Clock3 className="size-3.5" />
          The slider and the split-screen read the same generated timeline.
        </span>
        <span>
          Regenerate with{" "}
          <code className="rounded bg-slate-100 px-1 py-0.5 text-slate-600">
            npm run timeline
          </code>
        </span>
      </div>
    </div>
  );
}

// Shape of simulation/out/timeline.json, produced by
// `python -m simulation.run_sim`.
//
// The file is generated, never hand-edited. The Time Machine page reads it
// from public/time-machine/timeline.json and every number it shows is
// computed from these records.

export type PolicyId =
  | "flat_clan"
  | "identity_only"
  | "household_only"
  | "role_based"
  | "kinship_bounded_stale"
  | "kinship_bounded";

export type PersonRecord = {
  id: string;
  name: string;
  gender: "male" | "female" | null;
  birth_date: string | null;
  death_date: string | null;
  household: string | null;
  role: string;
  consent: boolean;
};

export type RelationshipRecord = {
  id: string;
  type: "PARENT_OF" | "MARRIED_TO" | string;
  source: string;
  target: string;
  valid_from: string | null;
  valid_to: string | null;
  status: string;
};

export type FamilyEvent = {
  id: string;
  type: string;
  date: string;
  subject: string;
  target: string | null;
  meta: Record<string, unknown>;
};

export type ItemRecord = {
  id: string;
  tier: "JOINT_CLAN" | "NUCLEAR_HOUSEHOLD" | "PRIVATE_STRICT" | string;
  subjects: string[];
  candidate_subjects: string[];
  trustees: string[];
  uploader: string;
  captured_at: string;
  audience_timeline: AudienceSnapshot[];
};

export type TimelineItem = ItemRecord;

export type AudienceSnapshot = {
  year: number;
  as_of: string;
  truth: string[];
  kinship_bounded: string[];
  kinship_bounded_review: string[];
  kinship_bounded_leaks: string[];
  kinship_bounded_stale: string[];
  kinship_bounded_stale_review: string[];
  kinship_bounded_stale_leaks: string[];
};

export type Decision = {
  policy: PolicyId;
  truth: string[];
  audience: string[];
  auto: string[];
  review: string[];
  blocked: string[];
  leaks: string[];
  missed: string[];
  leak_count: number;
  coverage: number;
  auto_precision: number;
  review_load: number;
  notes: string[];
};

export type EvaluationRow = {
  item_id: string;
  tier: string;
  as_of: string;
  decision: Decision;
};

export type PolicySummary = {
  items: number;
  leaking_items: number;
  total_leaks: number;
  leak_rate: number;
  avg_coverage: number;
  avg_auto_precision: number;
  avg_review_load: number;
};

export type Timeline = {
  generated_by: string;
  family: string;
  span: { start_year: number; end_year: number; step_years: number };
  max_kin_distance: number;
  policies: PolicyId[];
  family_data: {
    persons: PersonRecord[];
    relationships: RelationshipRecord[];
    events: FamilyEvent[];
    items: ItemRecord[];
  };
  summary: Record<PolicyId, PolicySummary>;
  items: ItemRecord[];
  evaluation_rows: EvaluationRow[];
};

export const POLICY_LABELS: Record<PolicyId, string> = {
  flat_clan: "Flat clan",
  identity_only: "Identity only",
  household_only: "Household only",
  role_based: "Role ACL",
  kinship_bounded_stale: "Static ReBAC",
  kinship_bounded: "Kinship-bounded",
};

export const POLICY_NOTES: Record<PolicyId, string> = {
  flat_clan: "Send to the whole clan.",
  identity_only: "Matched person, one hop, their household.",
  household_only: "Uploader's household only.",
  role_based: "Admins only; kinship ignored.",
  kinship_bounded_stale: "Our policy, but relationships never expire.",
  kinship_bounded: "Temporal kinship + tier + consent.",
};

// Display names only. All counts and dates come from the generated timeline.
const ITEM_LABELS: Record<string, string> = {
  item_anniversary_2018: "Anniversary photo",
  item_medical_2020: "Arthur's medical record",
  item_wedding_2004: "David & Sarah's wedding",
  item_david_promo_2014: "David's promotion",
  item_lucas_bday_2018: "Lucas's birthday",
  item_diwali_2012: "Diwali at the old house",
  item_will_2020: "Arthur's will",
  item_sarah_home_2018: "Sarah's new home",
  item_diwali_2020: "Diwali after the opt-out",
  item_school_2019: "Lucas's school photo",
};

const TIER_LABELS: Record<string, string> = {
  JOINT_CLAN: "Joint clan",
  NUCLEAR_HOUSEHOLD: "Nuclear household",
  PRIVATE_STRICT: "Private + trustees",
};

const EVENT_LABELS: Record<string, string> = {
  MARRIAGE: "Marriage",
  DIVORCE: "Divorce",
  MOVE: "Household move",
  OPT_OUT: "Consent opt-out",
  DEATH: "Death",
  BIRTH: "Birth",
};

export function itemLabel(itemId: string): string {
  return ITEM_LABELS[itemId] ?? itemId.replaceAll("_", " ");
}

export function tierLabel(tier: string): string {
  return TIER_LABELS[tier] ?? tier;
}

export function eventLabel(type: string): string {
  return EVENT_LABELS[type] ?? type;
}

export function captureYear(item: ItemRecord): number {
  return Number.parseInt(item.captured_at.slice(0, 4), 10);
}

export function personName(timeline: Timeline, id: string): string {
  return timeline.family_data.persons.find((p) => p.id === id)?.name ?? id;
}

export function personNames(timeline: Timeline, ids: string[]): string[] {
  return ids.map((id) => personName(timeline, id));
}

export function snapshotAt(item: ItemRecord, year: number): AudienceSnapshot {
  return (
    item.audience_timeline.find((snapshot) => snapshot.year === year) ??
    item.audience_timeline[0]
  );
}

export function decisionAtCapture(
  timeline: Timeline,
  itemId: string,
  policy: PolicyId,
): Decision | undefined {
  return timeline.evaluation_rows.find(
    (row) =>
      row.item_id === itemId &&
      row.decision.policy === policy &&
      row.as_of ===
        timeline.items.find((item) => item.id === itemId)?.captured_at,
  )?.decision;
}

export function staleLeaksAtCapture(
  timeline: Timeline,
  itemId: string,
): string[] {
  return decisionAtCapture(timeline, itemId, "kinship_bounded_stale")?.leaks ?? [];
}

export function formatPercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

export function eventYears(timeline: Timeline, from: number, to: number) {
  const seen = new Set<number>();
  return timeline.family_data.events
    .map((event) => ({
      year: Number.parseInt(event.date.slice(0, 4), 10),
      type: event.type,
      label: eventLabel(event.type),
    }))
    .filter((event) => {
      if (event.year < from || event.year > to || seen.has(event.year)) {
        return false;
      }
      if (!["DIVORCE", "OPT_OUT", "DEATH"].includes(event.type)) {
        return false;
      }
      seen.add(event.year);
      return true;
    })
    .sort((a, b) => a.year - b.year);
}

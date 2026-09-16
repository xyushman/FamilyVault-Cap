// Mock data layer for the Nuclear Family dashboard views.
//
// Contracts-first approach (protocol Section 2): shapes here mirror what
// Runeet's CRUD endpoints (Section 5 — Document Vault, Property, Pets,
// Health records) are expected to return, based on contracts/schema.sql.
// Once those endpoints are merged, replace the get*() functions below with
// real fetch calls and delete the mock arrays — the components consuming
// these types should not need to change.
//
// Visibility values match the three-tier RLS from the protocol (Section 11.1):
// JOINT_CLAN (whole extended family), NUCLEAR_HOUSEHOLD (this household only),
// PRIVATE_STRICT (owner + trustees only). NOTE: only `documents` carries a
// visibility_tier column. health_records and pets have no visibility tier —
// access there is governed purely by nuclear-family membership (plus
// is_emergency_visible for health_records). Do not add a visibility field
// to HealthReminder or PetVaccination.
//
// Data below mirrors NUCLEAR_A_ID ("David & Sarah Household") from
// backend/scripts/seed.py — Arthur & Eleanor (grandparents/heads), David &
// Sarah (parents), Robert (Arthur/Eleanor's other child), Lucas (David &
// Sarah's son), and pet Barnaby. Matches seed.py's deterministic UUIDs'
// role/relation_to_head values exactly (confirmed against PERSON_IDS and
// memberships_data in seed.py).

// Mirrors `family_memberships.role` (schema.sql)
export type MembershipRole = "ADMIN" | "MEMBER" | "CHILD" | "VIEWER";

// Mirrors `family_memberships.relation_to_head` (schema.sql)
export type RelationToHead =
  | "HEAD"
  | "SPOUSE"
  | "CHILD"
  | "PARENT"
  | "SIBLING"
  | "EXTENDED";

// Mirrors `users` joined with `family_memberships` for one nuclear household.
// initials/accent are UI-only — computed client-side, not stored in the DB.
export type FamilyMember = {
  id: string; // users.id (UUID)
  fullName: string; // users.full_name
  avatarUrl?: string; // users.avatar_url
  role: MembershipRole; // family_memberships.role
  relationToHead: RelationToHead; // family_memberships.relation_to_head
  initials: string; // derived client-side from fullName
  accent: "chart-1" | "chart-2" | "chart-3" | "chart-4" | "chart-5"; // derived client-side
};

// Pets are NOT FamilyMembers in the real schema — separate table, no
// shared identity with `users`, no `role`/`relation_to_head`.
export type Pet = {
  id: string; // pets.id
  nuclearFamilyId: string;
  name: string;
  petType: "DOG" | "CAT" | "BIRD" | "OTHER"; // pets.pet_type
  breed?: string;
  initials: string; // derived client-side
  accent: "chart-1" | "chart-2" | "chart-3" | "chart-4" | "chart-5"; // derived client-side
};

export type Visibility = "JOINT_CLAN" | "NUCLEAR_HOUSEHOLD" | "PRIVATE_STRICT";

// Mirrors `documents` (only table with visibility_tier)
export type PersonalRecord = {
  id: string;
  title: string;
  category: "document" | "property";
  ownerId: string; // documents.uploader_id -> FamilyMember id
  visibility: Visibility; // documents.visibility_tier
  updatedAt: string; // ISO date
};

// Mirrors `health_records` — NO visibility_tier column.
// Access = owner OR nuclear-family member OR (is_emergency_visible AND same joint family).
export type HealthReminder = {
  id: string;
  personId: string; // health_records.user_id -> FamilyMember id
  label: string;
  dueDate: string; // ISO date
  status: "upcoming" | "overdue" | "done";
};

// Mirrors an entry inside `pets.vaccination_schedule` JSONB.
// Access = is_member_of_nuclear_family only — no visibility concept.
export type PetVaccination = {
  id: string;
  petId: string; // Pet id
  vaccine: string;
  dueDate: string; // ISO date
  status: "upcoming" | "overdue" | "done";
};

const ACCENTS = ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5"] as const;

function initialsOf(name: string) {
  return name.slice(0, 2).toUpperCase();
}

const mockFamilyMembers: FamilyMember[] = [
  {
    id: "arthur",
    fullName: "Arthur Vance",
    role: "ADMIN",
    relationToHead: "HEAD",
    initials: initialsOf("Arthur Vance"),
    accent: ACCENTS[0],
  },
  {
    id: "eleanor",
    fullName: "Eleanor Vance",
    role: "ADMIN",
    relationToHead: "SPOUSE",
    initials: initialsOf("Eleanor Vance"),
    accent: ACCENTS[1],
  },
  {
    id: "david",
    fullName: "David Vance",
    role: "MEMBER",
    relationToHead: "CHILD",
    initials: initialsOf("David Vance"),
    accent: ACCENTS[2],
  },
  {
    id: "sarah",
    fullName: "Sarah Vance",
    role: "MEMBER",
    relationToHead: "SPOUSE",
    initials: initialsOf("Sarah Vance"),
    accent: ACCENTS[3],
  },
  {
    id: "robert",
    fullName: "Robert Vance",
    role: "MEMBER",
    relationToHead: "CHILD",
    initials: initialsOf("Robert Vance"),
    accent: ACCENTS[4],
  },
  {
    id: "lucas",
    fullName: "Lucas Vance",
    role: "CHILD",
    relationToHead: "EXTENDED",
    initials: initialsOf("Lucas Vance"),
    accent: ACCENTS[0],
  },
];

const mockPets: Pet[] = [
  {
    id: "barnaby",
    nuclearFamilyId: "nuclear-a",
    name: "Barnaby",
    petType: "DOG",
    breed: "Golden Retriever",
    initials: initialsOf("Barnaby"),
    accent: ACCENTS[1],
  },
];

const mockPersonalRecords: PersonalRecord[] = [
  {
    id: "rec-1",
    title: "Vance Ancestral Haveli & Estate Deed",
    category: "property",
    ownerId: "arthur",
    visibility: "JOINT_CLAN",
    updatedAt: "2026-08-12",
  },
  {
    id: "rec-2",
    title: "Arthur's Living Will & Succession Trust",
    category: "document",
    ownerId: "arthur",
    visibility: "PRIVATE_STRICT",
    updatedAt: "2026-07-30",
  },
  {
    id: "rec-3",
    title: "Household A Medical Insurance Policy 2026",
    category: "document",
    ownerId: "david",
    visibility: "NUCLEAR_HOUSEHOLD",
    updatedAt: "2026-06-18",
  },
  {
    id: "rec-4",
    title: "Eleanor's Medical Records",
    category: "document",
    ownerId: "eleanor",
    visibility: "PRIVATE_STRICT",
    updatedAt: "2026-08-02",
  },
  {
    id: "rec-5",
    title: "Lucas's School Report Card",
    category: "document",
    ownerId: "lucas",
    visibility: "NUCLEAR_HOUSEHOLD",
    updatedAt: "2026-07-14",
  },
  {
    id: "rec-6",
    title: "Robert's Passport Copy",
    category: "document",
    ownerId: "robert",
    visibility: "PRIVATE_STRICT",
    updatedAt: "2026-05-22",
  },
];

const mockHealthReminders: HealthReminder[] = [
  { id: "health-1", personId: "eleanor", label: "Cardiac pacemaker checkup", dueDate: "2026-09-20", status: "upcoming" },
  { id: "health-2", personId: "eleanor", label: "Blood pressure review", dueDate: "2026-09-05", status: "overdue" },
  { id: "health-3", personId: "arthur", label: "Arthritis follow-up", dueDate: "2026-09-25", status: "upcoming" },
  { id: "health-4", personId: "lucas", label: "Allergy checkup (EpiPen renewal)", dueDate: "2026-08-30", status: "done" },
  { id: "health-5", personId: "sarah", label: "Dental cleaning", dueDate: "2026-09-18", status: "upcoming" },
];

const mockPetVaccinations: PetVaccination[] = [
  { id: "pet-vax-1", petId: "barnaby", vaccine: "Rabies booster", dueDate: "2026-09-15", status: "upcoming" },
  { id: "pet-vax-2", petId: "barnaby", vaccine: "DHPP 7-in-1", dueDate: "2026-08-25", status: "overdue" },
];

const API_URL = process.env.NEXT_PUBLIC_API_URL;

// Generic fetch helper: hits the live backend, falls back to mock data on
// any network/parse error so the dashboard still renders offline or if the
// backend is briefly down. Logs a warning so the fallback isn't silent.
async function fetchWithFallback<T>(path: string, fallback: T, label: string): Promise<T> {
  try {
    const res = await fetch(`${API_URL}${path}`);
    if (!res.ok) throw new Error(`${label} fetch failed: ${res.status}`);
    return (await res.json()) as T;
  } catch (err) {
    console.warn(`[nuclear-family] ${label} falling back to mock data:`, err);
    return fallback;
  }
}

// Household id for the currently viewed nuclear family. TODO: replace with
// the real value once auth/session context is wired (currently hardcoded to
// seed.py's NUCLEAR_A_ID / "David & Sarah Household").
const NUCLEAR_FAMILY_ID = "22222222-2222-2222-2222-222222222222";

export async function getFamilyMembers(): Promise<FamilyMember[]> {
  return fetchWithFallback(
    `/api/v1/household/members?nuclear_family_id=${NUCLEAR_FAMILY_ID}`,
    mockFamilyMembers,
    "getFamilyMembers"
  );
}

export async function getPets(): Promise<Pet[]> {
  return fetchWithFallback(
    `/api/v1/household/pets?nuclear_family_id=${NUCLEAR_FAMILY_ID}`,
    mockPets,
    "getPets"
  );
}

export async function getPersonalRecords(): Promise<PersonalRecord[]> {
  return fetchWithFallback("/api/vault/records", mockPersonalRecords, "getPersonalRecords");
}

// NOTE: no visibility_tier filtering here — RLS on health_records handles
// owner / nuclear-family / emergency-visible access server-side.
export async function getHealthReminders(): Promise<HealthReminder[]> {
  return fetchWithFallback("/api/health/reminders", mockHealthReminders, "getHealthReminders");
}

export async function getPetVaccinations(): Promise<PetVaccination[]> {
  return fetchWithFallback("/api/pets/vaccinations", mockPetVaccinations, "getPetVaccinations");
}
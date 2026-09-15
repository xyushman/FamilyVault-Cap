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
    id: "amit",
    fullName: "Amit Sharma",
    role: "ADMIN",
    relationToHead: "HEAD",
    initials: initialsOf("Amit Sharma"),
    accent: ACCENTS[0],
  },
  {
    id: "anita",
    fullName: "Anita Sharma",
    role: "MEMBER",
    relationToHead: "SPOUSE",
    initials: initialsOf("Anita Sharma"),
    accent: ACCENTS[1],
  },
  {
    id: "anuj",
    fullName: "Anuj Sharma",
    role: "MEMBER",
    relationToHead: "CHILD",
    initials: initialsOf("Anuj Sharma"),
    accent: ACCENTS[2],
  },
  {
    id: "anisha",
    fullName: "Anisha Sharma",
    role: "CHILD",
    relationToHead: "CHILD",
    initials: initialsOf("Anisha Sharma"),
    accent: ACCENTS[3],
  },
];

const mockPets: Pet[] = [
  {
    id: "bruno",
    nuclearFamilyId: "sharma-household",
    name: "Bruno",
    petType: "DOG",
    initials: initialsOf("Bruno"),
    accent: ACCENTS[4],
  },
];

const mockPersonalRecords: PersonalRecord[] = [
  {
    id: "rec-1",
    title: "Property Deed - Ashta House",
    category: "property",
    ownerId: "amit",
    visibility: "JOINT_CLAN",
    updatedAt: "2026-08-12",
  },
  {
    id: "rec-2",
    title: "Amit's Passport Copy",
    category: "document",
    ownerId: "amit",
    visibility: "PRIVATE_STRICT",
    updatedAt: "2026-07-30",
  },
  {
    id: "rec-3",
    title: "Household Insurance Policy",
    category: "document",
    ownerId: "amit",
    visibility: "NUCLEAR_HOUSEHOLD",
    updatedAt: "2026-06-18",
  },
  {
    id: "rec-4",
    title: "Anita's Medical Records",
    category: "document",
    ownerId: "anita",
    visibility: "PRIVATE_STRICT",
    updatedAt: "2026-08-02",
  },
  {
    id: "rec-5",
    title: "Anuj's School Report Card",
    category: "document",
    ownerId: "anuj",
    visibility: "NUCLEAR_HOUSEHOLD",
    updatedAt: "2026-07-14",
  },
  {
    id: "rec-6",
    title: "Anisha's Birth Certificate",
    category: "document",
    ownerId: "anisha",
    visibility: "NUCLEAR_HOUSEHOLD",
    updatedAt: "2026-05-22",
  },
];

const mockHealthReminders: HealthReminder[] = [
  { id: "health-1", personId: "amit", label: "Annual checkup", dueDate: "2026-09-20", status: "upcoming" },
  { id: "health-2", personId: "amit", label: "Blood pressure review", dueDate: "2026-09-05", status: "overdue" },
  { id: "health-3", personId: "anita", label: "Dental cleaning", dueDate: "2026-09-25", status: "upcoming" },
  { id: "health-4", personId: "anuj", label: "Eye checkup", dueDate: "2026-08-30", status: "done" },
  { id: "health-5", personId: "anisha", label: "Pediatric vaccination", dueDate: "2026-09-18", status: "upcoming" },
];

const mockPetVaccinations: PetVaccination[] = [
  { id: "pet-vax-1", petId: "bruno", vaccine: "Rabies booster", dueDate: "2026-09-15", status: "upcoming" },
  { id: "pet-vax-2", petId: "bruno", vaccine: "DHPP booster", dueDate: "2026-08-25", status: "overdue" },
];

// TODO(Sprint 2): swap for a Supabase query joining users + family_memberships
// for the current nuclear_family_id, e.g.:
//   supabase.from("family_memberships").select("role, relation_to_head, users(*)")
//     .eq("nuclear_family_id", nuclearFamilyId)
export async function getFamilyMembers(): Promise<FamilyMember[]> {
  return mockFamilyMembers;
}

// TODO(Sprint 2): swap for `supabase.from("pets").select("*").eq("nuclear_family_id", ...)`
export async function getPets(): Promise<Pet[]> {
  return mockPets;
}

// TODO(Sprint 2): swap for `fetch(process.env.NEXT_PUBLIC_API_URL + "/api/vault/records")`
// once Runeet's feature/runeet-vault-crud is merged into develop.
export async function getPersonalRecords(): Promise<PersonalRecord[]> {
  return mockPersonalRecords;
}

// TODO(Sprint 2): swap for `fetch(process.env.NEXT_PUBLIC_API_URL + "/api/health/reminders")`
// NOTE: no visibility_tier filtering here — RLS on health_records handles
// owner / nuclear-family / emergency-visible access server-side.
export async function getHealthReminders(): Promise<HealthReminder[]> {
  return mockHealthReminders;
}

// TODO(Sprint 2): swap for `fetch(process.env.NEXT_PUBLIC_API_URL + "/api/pets/vaccinations")`
export async function getPetVaccinations(): Promise<PetVaccination[]> {
  return mockPetVaccinations;
}
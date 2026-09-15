// Mock data layer for the Nuclear Family dashboard views.
//
// Contracts-first approach (protocol Section 2): shapes here mirror what
// Runeet's CRUD endpoints (Section 5 — Document Vault, Property, Pets,
// Health records) are expected to return. Once those endpoints are merged,
// replace the get*() functions below with real fetch calls and delete the
// mock arrays — the components consuming these types should not need to change.
//
// Visibility values match the three-tier RLS from the protocol (Section 11.1):
// JOINT_CLAN (whole extended family), NUCLEAR_HOUSEHOLD (this household only),
// PRIVATE_STRICT (owner + trustees only).

export type Role = "Head" | "Spouse" | "Son" | "Daughter" | "Pet";

export type FamilyMember = {
  id: string;
  name: string;
  role: Role;
  initials: string;
  accent: "chart-1" | "chart-2" | "chart-3" | "chart-4" | "chart-5";
  species?: string; // only set for role "Pet"
};

export type Visibility = "JOINT_CLAN" | "NUCLEAR_HOUSEHOLD" | "PRIVATE_STRICT";

export type PersonalRecord = {
  id: string;
  title: string;
  category: "document" | "property";
  ownerId: string; // FamilyMember id
  visibility: Visibility;
  updatedAt: string; // ISO date
};

export type HealthReminder = {
  id: string;
  personId: string; // FamilyMember id
  label: string;
  dueDate: string; // ISO date
  status: "upcoming" | "overdue" | "done";
};

export type PetVaccination = {
  id: string;
  petId: string; // FamilyMember id with role "Pet"
  vaccine: string;
  dueDate: string; // ISO date
  status: "upcoming" | "overdue" | "done";
};

const mockFamilyMembers: FamilyMember[] = [
  { id: "amit", name: "Amit Sharma", role: "Head", initials: "AM", accent: "chart-1" },
  { id: "anita", name: "Anita Sharma", role: "Spouse", initials: "AT", accent: "chart-2" },
  { id: "anuj", name: "Anuj Sharma", role: "Son", initials: "AJ", accent: "chart-3" },
  { id: "anisha", name: "Anisha Sharma", role: "Daughter", initials: "AH", accent: "chart-4" },
  { id: "bruno", name: "Bruno", role: "Pet", initials: "BR", accent: "chart-5", species: "Dog" },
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
  {
    id: "health-1",
    personId: "amit",
    label: "Annual checkup",
    dueDate: "2026-09-20",
    status: "upcoming",
  },
  {
    id: "health-2",
    personId: "amit",
    label: "Blood pressure review",
    dueDate: "2026-09-05",
    status: "overdue",
  },
  {
    id: "health-3",
    personId: "anita",
    label: "Dental cleaning",
    dueDate: "2026-09-25",
    status: "upcoming",
  },
  {
    id: "health-4",
    personId: "anuj",
    label: "Eye checkup",
    dueDate: "2026-08-30",
    status: "done",
  },
  {
    id: "health-5",
    personId: "anisha",
    label: "Pediatric vaccination",
    dueDate: "2026-09-18",
    status: "upcoming",
  },
];

const mockPetVaccinations: PetVaccination[] = [
  {
    id: "pet-vax-1",
    petId: "bruno",
    vaccine: "Rabies booster",
    dueDate: "2026-09-15",
    status: "upcoming",
  },
  {
    id: "pet-vax-2",
    petId: "bruno",
    vaccine: "DHPP booster",
    dueDate: "2026-08-25",
    status: "overdue",
  },
];

// TODO(Sprint 2): swap for `fetch(process.env.NEXT_PUBLIC_API_URL + "/api/household/members")`
export async function getFamilyMembers(): Promise<FamilyMember[]> {
  return mockFamilyMembers;
}

// TODO(Sprint 2): swap for `fetch(process.env.NEXT_PUBLIC_API_URL + "/api/vault/records")`
// once Runeet's feature/runeet-vault-crud is merged into develop.
export async function getPersonalRecords(): Promise<PersonalRecord[]> {
  return mockPersonalRecords;
}

// TODO(Sprint 2): swap for `fetch(process.env.NEXT_PUBLIC_API_URL + "/api/health/reminders")`
export async function getHealthReminders(): Promise<HealthReminder[]> {
  return mockHealthReminders;
}

// TODO(Sprint 2): swap for `fetch(process.env.NEXT_PUBLIC_API_URL + "/api/pets/vaccinations")`
export async function getPetVaccinations(): Promise<PetVaccination[]> {
  return mockPetVaccinations;
}

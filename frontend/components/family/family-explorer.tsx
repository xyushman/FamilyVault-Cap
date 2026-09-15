"use client";

import * as React from "react";
import {
  FileText,
  HeartPulse,
  Syringe,
  ChevronRight,
  Plus,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type {
  FamilyMember,
  Role,
  PersonalRecord,
  HealthReminder,
  PetVaccination,
  Visibility,
} from "@/lib/nuclear-family";

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

// Deterministic date formatting (no Intl locale calls) so server and
// client always render identical text — toLocaleDateString can format
// "Sep" vs "Sept" differently between Node's ICU data and the browser's,
// which causes a hydration mismatch.
function formatDate(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

const visibilityLabel: Record<Visibility, string> = {
  JOINT_CLAN: "joint clan",
  NUCLEAR_HOUSEHOLD: "household",
  PRIVATE_STRICT: "private",
};

const visibilityStatus: Record<
  Visibility,
  "joint_clan" | "nuclear_household" | "private_strict"
> = {
  JOINT_CLAN: "joint_clan",
  NUCLEAR_HOUSEHOLD: "nuclear_household",
  PRIVATE_STRICT: "private_strict",
};

const ACCENTS = ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5"] as const;

// Stand-in for Riya's Neo4j kinship-title service (protocol Section 11.4)
// until that service exists — computes what the *viewer* should call the
// *target*, e.g. viewer=Anuj (Son) sees Amit (Head) labeled "Father".
function relationLabel(viewer: FamilyMember | null, target: FamilyMember): string {
  if (!viewer) return target.role;
  if (viewer.id === target.id) return "You";
  if (target.role === "Pet") return "Pet";

  const viewerRole = viewer.role;
  const targetRole = target.role;

  if (viewerRole === "Head") {
    if (targetRole === "Spouse") return "Spouse";
    return targetRole; // Son / Daughter
  }
  if (viewerRole === "Spouse") {
    if (targetRole === "Head") return "Spouse";
    return targetRole; // Son / Daughter
  }
  // Viewer is Son or Daughter
  if (targetRole === "Head") return "Father";
  if (targetRole === "Spouse") return "Mother";
  if (targetRole === "Son") return "Brother";
  if (targetRole === "Daughter") return "Sister";
  return target.role;
}

function MemberAvatar({
  member,
  size = "sm",
}: {
  member: FamilyMember;
  size?: "sm" | "md";
}) {
  const dimension = size === "md" ? "size-9 text-sm" : "size-6 text-[0.65rem]";
  return (
    <span
      className={`inline-flex ${dimension} shrink-0 items-center justify-center rounded-full font-semibold text-white`}
      style={{ backgroundColor: `var(--${member.accent})` }}
    >
      {member.initials}
    </span>
  );
}

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
    >
      <Plus className="size-3.5" />
      {label}
    </button>
  );
}

function AddMemberForm({
  onSubmit,
  onCancel,
}: {
  onSubmit: (name: string, role: Role) => void;
  onCancel: () => void;
}) {
  const [name, setName] = React.useState("");
  const [role, setRole] = React.useState<Role>("Son");

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        onSubmit(name.trim(), role);
      }}
      className="flex flex-wrap items-end gap-3 rounded-md border border-border p-3 mt-3"
    >
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Name
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Raghav Sharma"
          className="rounded-md border border-border bg-transparent px-2 py-1.5 text-sm text-foreground w-48"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Who is this in the family?
        <select
          value={role}
          onChange={(e) => setRole(e.target.value as Role)}
          className="rounded-md border border-border bg-transparent px-2 py-1.5 text-sm text-foreground"
        >
          <option value="Head">Head (father)</option>
          <option value="Spouse">Spouse (mother)</option>
          <option value="Son">Son</option>
          <option value="Daughter">Daughter</option>
        </select>
      </label>
      <button
        type="submit"
        className="rounded-md bg-foreground text-background px-3 py-1.5 text-sm font-medium"
      >
        Add member
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground px-2 py-1.5"
      >
        <X className="size-4" /> Cancel
      </button>
    </form>
  );
}

function AddPetForm({
  onSubmit,
  onCancel,
}: {
  onSubmit: (name: string, species: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = React.useState("");
  const [species, setSpecies] = React.useState("");

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        onSubmit(name.trim(), species.trim() || "Pet");
      }}
      className="flex flex-wrap items-end gap-3 rounded-md border border-border p-3 mt-3"
    >
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Name
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Bruno"
          className="rounded-md border border-border bg-transparent px-2 py-1.5 text-sm text-foreground w-40"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Species
        <input
          value={species}
          onChange={(e) => setSpecies(e.target.value)}
          placeholder="e.g. Dog"
          className="rounded-md border border-border bg-transparent px-2 py-1.5 text-sm text-foreground w-32"
        />
      </label>
      <button
        type="submit"
        className="rounded-md bg-foreground text-background px-3 py-1.5 text-sm font-medium"
      >
        Add pet
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground px-2 py-1.5"
      >
        <X className="size-4" /> Cancel
      </button>
    </form>
  );
}

function MemberCard({
  member,
  label,
  selected,
  onClick,
}: {
  member: FamilyMember;
  label: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-2 rounded-md border px-3 py-2 text-left transition-colors ${
        selected ? "border-foreground bg-foreground text-background" : "border-border hover:bg-muted"
      }`}
    >
      <MemberAvatar member={member} size="md" />
      <span className="flex flex-col leading-tight">
        <span className="text-sm font-medium">{member.name}</span>
        <span className={`text-xs ${selected ? "text-background/70" : "text-muted-foreground"}`}>
          {label}
        </span>
      </span>
    </button>
  );
}

function FileSection<T extends { id: string }>({
  path,
  icon: Icon,
  items,
  emptyLabel,
  renderRow,
}: {
  path: string;
  icon: React.ComponentType<{ className?: string }>;
  items: T[];
  emptyLabel: string;
  renderRow: (item: T) => React.ReactNode;
}) {
  return (
    <details open className="group border border-border rounded-lg">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 select-none">
        <ChevronRight className="size-4 text-muted-foreground transition-transform group-open:rotate-90" />
        <Icon className="size-4 text-muted-foreground" />
        <span className="font-mono text-sm text-foreground">{path}</span>
        <span className="text-xs text-muted-foreground">({items.length})</span>
      </summary>
      <div className="border-t border-border divide-y divide-border">
        {items.length === 0 ? (
          <p className="px-4 py-4 text-sm text-muted-foreground">{emptyLabel}</p>
        ) : (
          items.map(renderRow)
        )}
      </div>
    </details>
  );
}

function FileRow({
  name,
  date,
  rightBadge,
}: {
  name: string;
  date: string;
  rightBadge: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-muted/50">
      <span className="text-sm text-foreground">{name}</span>
      <span className="ml-auto flex items-center gap-3">
        <span className="font-mono text-xs text-muted-foreground">{formatDate(date)}</span>
        {rightBadge}
      </span>
    </div>
  );
}

export function FamilyExplorer({
  members: initialMembers,
  records,
  reminders,
  vaccinations,
}: {
  members: FamilyMember[];
  records: PersonalRecord[];
  reminders: HealthReminder[];
  vaccinations: PetVaccination[];
}) {
  const [members, setMembers] = React.useState(initialMembers);
  const [selectedId, setSelectedId] = React.useState<string>("all");
  const [showAddMember, setShowAddMember] = React.useState(false);
  const [showAddPet, setShowAddPet] = React.useState(false);

  const humans = members.filter((m) => m.role !== "Pet");
  const pets = members.filter((m) => m.role === "Pet");
  const selectedMember = members.find((m) => m.id === selectedId) ?? null;
  const viewerForLabels = selectedMember && selectedMember.role !== "Pet" ? selectedMember : null;

  function addMember(name: string, role: Role) {
    const id = `${name.toLowerCase().replace(/\s+/g, "-")}-${Date.now()}`;
    setMembers((prev) => [
      ...prev,
      {
        id,
        name,
        role,
        initials: name.slice(0, 2).toUpperCase(),
        accent: ACCENTS[prev.length % ACCENTS.length],
      },
    ]);
    setShowAddMember(false);
  }

  function addPet(name: string, species: string) {
    const id = `${name.toLowerCase().replace(/\s+/g, "-")}-${Date.now()}`;
    setMembers((prev) => [
      ...prev,
      {
        id,
        name,
        role: "Pet",
        initials: name.slice(0, 2).toUpperCase(),
        accent: ACCENTS[prev.length % ACCENTS.length],
        species,
      },
    ]);
    setShowAddPet(false);
  }

    const filteredRecords =
    selectedId === "all"
      ? records.filter((r) => r.visibility !== "PRIVATE_STRICT")
      : records.filter((r) => r.ownerId === selectedId);
  const filteredReminders =
    selectedId === "all" ? reminders : reminders.filter((r) => r.personId === selectedId);
  const filteredVaccinations =
    selectedId === "all" ? vaccinations : vaccinations.filter((v) => v.petId === selectedId);

  return (
    <div className="space-y-8">
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-medium text-foreground">Household</h2>
          <AddButton label="Add member" onClick={() => setShowAddMember((v) => !v)} />
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            onClick={() => setSelectedId("all")}
            className={`rounded-md border px-3 py-2 text-sm ${
              selectedId === "all"
                ? "border-foreground bg-foreground text-background"
                : "border-border hover:bg-muted"
            }`}
          >
            All members
          </button>
          {humans.map((member) => (
            <MemberCard
              key={member.id}
              member={member}
              label={relationLabel(viewerForLabels, member)}
              selected={selectedId === member.id}
              onClick={() => setSelectedId(member.id)}
            />
          ))}
        </div>
        {showAddMember && <AddMemberForm onSubmit={addMember} onCancel={() => setShowAddMember(false)} />}
      </div>

      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-medium text-foreground">Pets</h2>
          <AddButton label="Add pet" onClick={() => setShowAddPet((v) => !v)} />
        </div>
        <div className="flex flex-wrap gap-3">
          {pets.length === 0 ? (
            <p className="text-sm text-muted-foreground">No pets yet.</p>
          ) : (
            pets.map((pet) => (
              <MemberCard
                key={pet.id}
                member={pet}
                label={pet.species ?? "Pet"}
                selected={selectedId === pet.id}
                onClick={() => setSelectedId(pet.id)}
              />
            ))
          )}
        </div>
        {showAddPet && <AddPetForm onSubmit={addPet} onCancel={() => setShowAddPet(false)} />}
      </div>

      <p className="text-xs text-muted-foreground -mt-2">
        {selectedMember
          ? `Viewing as ${selectedMember.name}${
              viewerForLabels ? ` — every household member can still see everyone's records.` : "."
            }`
          : "Select a family member to see just their records, or add someone new."}
      </p>

      <div className="space-y-4">
        <FileSection
          path="personal-records/"
          icon={FileText}
          items={filteredRecords}
          emptyLabel="No records for this selection."
          renderRow={(record: PersonalRecord) => (
            <FileRow
              key={record.id}
              name={record.title}
              date={record.updatedAt}
              rightBadge={
                <Badge status={visibilityStatus[record.visibility]}>
                  {visibilityLabel[record.visibility]}
                </Badge>
              }
            />
          )}
        />

        <FileSection
          path="health-reminders/"
          icon={HeartPulse}
          items={filteredReminders}
          emptyLabel="No health reminders for this selection."
          renderRow={(reminder: HealthReminder) => (
            <FileRow
              key={reminder.id}
              name={reminder.label}
              date={reminder.dueDate}
              rightBadge={<Badge status={reminder.status}>{reminder.status}</Badge>}
            />
          )}
        />

        <FileSection
          path="pet-vaccinations/"
          icon={Syringe}
          items={filteredVaccinations}
          emptyLabel="No vaccination records for this selection."
          renderRow={(vax: PetVaccination) => (
            <FileRow
              key={vax.id}
              name={vax.vaccine}
              date={vax.dueDate}
              rightBadge={<Badge status={vax.status}>{vax.status}</Badge>}
            />
          )}
        />
      </div>
    </div>
  );
}

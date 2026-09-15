import { FamilyExplorer } from "@/components/family/family-explorer";
import {
  getFamilyMembers,
  getPersonalRecords,
  getHealthReminders,
  getPetVaccinations,
} from "@/lib/nuclear-family";

export default async function NuclearFamilyPage() {
  const [members, records, reminders, vaccinations] = await Promise.all([
    getFamilyMembers(),
    getPersonalRecords(),
    getHealthReminders(),
    getPetVaccinations(),
  ]);

  const humanCount = members.filter((member) => member.role !== "Pet").length;
  const petCount = members.filter((member) => member.role === "Pet").length;

  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono text-sm text-muted-foreground">
          FamilyVault / Sharma Household
        </p>
        <h1 className="text-2xl font-semibold mt-1">Nuclear Family</h1>
        <p className="text-sm text-muted-foreground">
          {humanCount} members · {petCount} pet — personal records, health
          reminders, and vaccination timelines.
        </p>
      </div>

      <FamilyExplorer
        members={members}
        records={records}
        reminders={reminders}
        vaccinations={vaccinations}
      />
    </div>
  );
}

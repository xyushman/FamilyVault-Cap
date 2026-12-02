"""Kinship-bounded release controller.

This module is the heart of the capstone thesis. It answers one question for
every media item / record:

    Who is allowed to receive this, *as of a given date*?

Three gates are applied in order:

    1. IDENTITY  -- which enrolled people are actually in the item
    2. AUDIENCE  -- the kinship-bounded relevance set for the item's tier
    3. CONSENT   -- opt-outs, per-item exclusions, and minors (guardian review)

The key design rule ("soundness") is that an unconfirmed face may route an
item to human review, but it can never *widen* the audience. That bounds
over-sharing to false accepts among already-enrolled members, instead of
letting one bad match leak an item to the whole clan.

All functions are pure and Neo4j-free. `simulation.run_sim` is the CLI that
writes the same timeline the UI replays.
"""

from collections import deque
from dataclasses import dataclass, field
from typing import Dict, Iterable, List, Optional, Sequence, Set

from .model import Family, Item, Person, Relationship

# -- policy identifiers ------------------------------------------------------

FLAT_CLAN = "flat_clan"                      # WhatsApp status quo: everyone
IDENTITY_ONLY = "identity_only"              # matched person + immediate ties
HOUSEHOLD_ONLY = "household_only"            # uploader's household only
ROLE_BASED = "role_based"                    # admin/editor/viewer ACL
KINSHIP_BOUNDED = "kinship_bounded"          # ours: temporal + tier + consent
KINSHIP_BOUNDED_STALE = "kinship_bounded_stale"  # ours, but on a stale graph

POLICIES: Sequence[str] = (
    FLAT_CLAN,
    IDENTITY_ONLY,
    HOUSEHOLD_ONLY,
    ROLE_BASED,
    KINSHIP_BOUNDED_STALE,
    KINSHIP_BOUNDED,
)

# -- tiers -------------------------------------------------------------------

JOINT_CLAN = "JOINT_CLAN"
NUCLEAR_HOUSEHOLD = "NUCLEAR_HOUSEHOLD"
PRIVATE_STRICT = "PRIVATE_STRICT"

TIERS = (JOINT_CLAN, NUCLEAR_HOUSEHOLD, PRIVATE_STRICT)

# How far through the kinship graph a JOINT_CLAN item may legitimately travel.
# Beyond this, a "relative" is really an in-law-of-an-in-law and should not be
# in the default audience.
DEFAULT_MAX_KIN_DISTANCE = 4

# Anyone younger than this at delivery time is routed to guardian review
# instead of being auto-released.
MAJORITY_AGE = 18


# -- date helpers ------------------------------------------------------------

def _iso(value: Optional[str]) -> Optional[str]:
    """Normalises a date-ish value to a sortable 'YYYY-MM-DD' (or None)."""
    if not value:
        return None
    text = str(value)
    return text[:10] if len(text) >= 10 else text


def _parts(value: str):
    year, month, day = (int(x) for x in _iso(value).split("-")[:3])
    return year, month, day


def age_at(person: Person, as_of: str) -> Optional[int]:
    """Age in whole years on `as_of`, or None when the birth date is unknown."""
    if not person.birth_date:
        return None
    by, bm, bd = _parts(person.birth_date)
    ay, am, ad = _parts(as_of)
    age = ay - by
    if (am, ad) < (bm, bd):
        age -= 1
    return age


def is_minor(person: Person, as_of: str) -> bool:
    age = age_at(person, as_of)
    return age is not None and age < MAJORITY_AGE


def _alive(person: Person, as_of: str) -> bool:
    birth = _iso(person.birth_date)
    death = _iso(person.death_date)
    if birth and birth > as_of:
        return False
    if death and death <= as_of:
        return False
    return True


def _edge_active(rel: Relationship, as_of: str, stale: bool) -> bool:
    """True when the relationship exists on `as_of`.

    `stale=True` models a static ReBAC graph that was built once and never
    updated: relationships never expire (a divorce is not reflected) and
    household moves are ignored. They still cannot exist before they began.
    """
    valid_from = _iso(rel.valid_from)
    if valid_from and valid_from > as_of:
        return False
    if stale:
        return True
    valid_to = _iso(rel.valid_to)
    if valid_to and as_of >= valid_to:
        return False
    return True


# -- world snapshot ----------------------------------------------------------

class World:
    """The family as it existed on one date, plus the consent state.

    Built by `build_world`. Immutable in spirit: policies read it, never mutate
    it. Adjacency and BFS distances are cached lazily.
    """

    def __init__(
        self,
        as_of: str,
        stale: bool,
        persons: Dict[str, Person],
        households: Dict[str, str],
        consent: Dict[str, bool],
        edges: List[Relationship],
    ):
        self.as_of = as_of
        self.stale = stale
        self.persons = persons
        self.households = households
        self.consent = consent
        self.edges = edges
        self._adj: Optional[Dict[str, Set[str]]] = None
        self._dist: Dict[str, Dict[str, int]] = {}

    def adjacency(self) -> Dict[str, Set[str]]:
        if self._adj is None:
            adj: Dict[str, Set[str]] = {pid: set() for pid in self.persons}
            for edge in self.edges:
                if edge.source in adj and edge.target in adj:
                    adj[edge.source].add(edge.target)
                    adj[edge.target].add(edge.source)
            self._adj = adj
        return self._adj

    def distances_from(self, source: str) -> Dict[str, int]:
        """BFS hop distance from `source` to every reachable person."""
        if source in self._dist:
            return self._dist[source]
        distances = {source: 0}
        queue = deque([source])
        adj = self.adjacency()
        while queue:
            current = queue.popleft()
            for neighbour in adj.get(current, ()):  # noqa: B007
                if neighbour not in distances:
                    distances[neighbour] = distances[current] + 1
                    queue.append(neighbour)
        self._dist[source] = distances
        return distances

    def kin_distance(self, a: str, b: str) -> Optional[int]:
        if a == b:
            return 0
        return self.distances_from(a).get(b)

    def neighbours(self, person_id: str, hops: int = 1) -> Set[str]:
        distances = self.distances_from(person_id)
        return {pid for pid, d in distances.items() if 0 < d <= hops}

    def household_members(self, household: Optional[str]) -> Set[str]:
        if not household:
            return set()
        return {
            pid
            for pid, home in self.households.items()
            if home == household and pid in self.persons
        }

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return (
            f"World(as_of={self.as_of!r}, stale={self.stale}, "
            f"persons={len(self.persons)}, edges={len(self.edges)})"
        )


def build_world(family: Family, as_of: str, stale: bool = False) -> World:
    """Replays the family up to `as_of` and returns the resulting world.

    People are filtered by birth/death dates. Relationship intervals come from
    the ground-truth `valid_from`/`valid_to` on each edge. Consent and
    household moves are replayed from the event stream, because they are not
    encoded on the relationship itself.
    """
    as_of = _iso(as_of)
    persons = {p.id: p for p in family.persons if _alive(p, as_of)}
    households = {p.id: p.household for p in family.persons}
    consent = {p.id: p.consent for p in family.persons}
    edges = [r for r in family.relationships if _edge_active(r, as_of, stale)]

    for event in sorted(family.events, key=lambda e: (_iso(e.date), e.id)):
        if _iso(event.date) > as_of:
            break
        if event.type == "MOVE" and not stale:
            households[event.subject] = event.meta.get("household")
        elif event.type == "OPT_OUT":
            consent[event.subject] = False
        elif event.type == "CONSENT_GRANT":
            consent[event.subject] = True

    return World(as_of, stale, persons, households, consent, edges)


# -- audience ----------------------------------------------------------------

def _consent_filtered(world: World, item: Item, audience: Iterable[str]) -> Set[str]:
    """Drops anyone who opted out globally or excluded themselves from `item`."""
    opt_outs = set(item.opt_outs)
    return {
        pid
        for pid in audience
        if world.consent.get(pid, True) and pid not in opt_outs
    }


def audience_for(
    world: World,
    item: Item,
    max_kin_distance: int = DEFAULT_MAX_KIN_DISTANCE,
) -> Set[str]:
    """The kinship-bounded relevance set for `item`, before the consent gate.

    * JOINT_CLAN         -- clan members within `max_kin_distance` of a subject
    * NUCLEAR_HOUSEHOLD  -- members of the subjects' households
    * PRIVATE_STRICT     -- the subjects themselves plus named trustees

    Only *confirmed* subjects (`item.subjects`) are used. `candidate_subjects`
    are deliberately ignored here so a low-confidence face can never widen the
    audience.
    """
    subjects = [s for s in item.subjects if s in world.persons]
    if not subjects:
        return set()

    if item.tier == JOINT_CLAN:
        reachable: Set[str] = set()
        for subject in subjects:
            distances = world.distances_from(subject)
            reachable.update(
                pid for pid, distance in distances.items()
                if distance <= max_kin_distance
            )
        return reachable

    if item.tier == NUCLEAR_HOUSEHOLD:
        households = {world.households.get(s) for s in subjects} - {None}
        members: Set[str] = set(subjects)
        for household in households:
            members |= world.household_members(household)
        return members

    if item.tier == PRIVATE_STRICT:
        return set(subjects) | {
            t for t in item.trustees if t in world.persons
        }

    return set()


def ground_truth(
    family: Family,
    item: Item,
    as_of: Optional[str] = None,
    max_kin_distance: int = DEFAULT_MAX_KIN_DISTANCE,
) -> Set[str]:
    """The ideal audience, computed with perfect, current information.

    This is the yardstick every policy is measured against. It always uses the
    *temporal* world (never the stale one) and applies the consent gate.
    """
    as_of = _iso(as_of or item.captured_at)
    world = build_world(family, as_of, stale=False)
    return _consent_filtered(world, item, audience_for(world, item, max_kin_distance))


# -- decisions ---------------------------------------------------------------

@dataclass
class Decision:
    """What one policy would do with one item on one date."""

    policy: str
    truth: Set[str] = field(default_factory=set)
    audience: Set[str] = field(default_factory=set)
    auto: Set[str] = field(default_factory=set)
    review: Set[str] = field(default_factory=set)
    blocked: Set[str] = field(default_factory=set)
    notes: List[str] = field(default_factory=list)

    @property
    def leaks(self) -> Set[str]:
        """Auto-released recipients outside the ground-truth audience."""
        return self.auto - self.truth

    @property
    def covered(self) -> Set[str]:
        """Truth recipients who are auto-released or queued for review."""
        return (self.auto | self.review) & self.truth

    @property
    def missed(self) -> Set[str]:
        return self.truth - (self.auto | self.review)

    @property
    def leak_count(self) -> int:
        return len(self.leaks)

    @property
    def coverage(self) -> float:
        return len(self.covered) / len(self.truth) if self.truth else 1.0

    @property
    def auto_precision(self) -> float:
        return len(self.auto & self.truth) / len(self.auto) if self.auto else 1.0

    @property
    def review_load(self) -> float:
        candidates = self.auto | self.review
        return len(self.review) / len(candidates) if candidates else 0.0

    def to_dict(self) -> Dict[str, object]:
        return {
            "policy": self.policy,
            "truth": sorted(self.truth),
            "audience": sorted(self.audience),
            "auto": sorted(self.auto),
            "review": sorted(self.review),
            "blocked": sorted(self.blocked),
            "leaks": sorted(self.leaks),
            "missed": sorted(self.missed),
            "leak_count": self.leak_count,
            "coverage": round(self.coverage, 4),
            "auto_precision": round(self.auto_precision, 4),
            "review_load": round(self.review_load, 4),
            "notes": list(self.notes),
        }


def _decide_kinship(world: World, item: Item, decision: Decision, max_kin_distance: int) -> None:
    audience = audience_for(world, item, max_kin_distance)
    decision.audience = audience

    allowed = _consent_filtered(world, item, audience)
    minors = {
        pid for pid in allowed
        if is_minor(world.persons[pid], world.as_of)
    }

    # Soundness rule: uncertainty can add work, never reach. Unconfirmed faces
    # and minors go to a human, but they cannot add names to `auto`.
    unconfirmed = {
        pid for pid in item.candidate_subjects
        if pid in world.persons
    } - allowed

    decision.auto = allowed - minors
    decision.review = minors | unconfirmed

    if minors:
        decision.notes.append(
            f"{len(minors)} minor(s) routed to guardian review"
        )
    if unconfirmed:
        decision.notes.append(
            f"{len(unconfirmed)} unconfirmed face(s) held for review"
        )
    denied = audience - allowed
    if denied:
        decision.notes.append(
            f"{len(denied)} opted-out person(s) blocked"
        )


def _decide_identity(world: World, item: Item, decision: Decision) -> None:
    subjects = {s for s in item.subjects if s in world.persons}
    related: Set[str] = set(subjects)
    for subject in subjects:
        related |= world.neighbours(subject)
        related |= world.household_members(world.households.get(subject))
    related &= set(world.persons)
    decision.audience = related
    decision.auto = related


def join_decision(
    family: Family,
    item: Item,
    policy: str,
    as_of: Optional[str] = None,
    max_kin_distance: int = DEFAULT_MAX_KIN_DISTANCE,
) -> Decision:
    """Runs one policy over one item and returns a fully-computed Decision."""
    as_of = _iso(as_of or item.captured_at)
    if as_of is None:
        raise ValueError(f"Item {item.id!r} has no captured_at and no as_of given")

    stale = policy == KINSHIP_BOUNDED_STALE
    world = build_world(family, as_of, stale=stale)
    decision = Decision(policy=policy)
    decision.truth = ground_truth(family, item, as_of, max_kin_distance)

    if policy in (KINSHIP_BOUNDED, KINSHIP_BOUNDED_STALE):
        _decide_kinship(world, item, decision, max_kin_distance)
        if stale:
            decision.notes.append("static graph: expired relationships still visible")
    elif policy == FLAT_CLAN:
        decision.audience = set(world.persons)
        decision.auto = set(world.persons)
        decision.notes.append("everyone in the clan, no gate")
    elif policy == IDENTITY_ONLY:
        _decide_identity(world, item, decision)
        decision.notes.append("matched people and immediate ties, no tier/consent")
    elif policy == HOUSEHOLD_ONLY:
        household = world.households.get(item.uploader) or item.household
        members = world.household_members(household) or {item.uploader}
        decision.audience = members & set(world.persons)
        decision.auto = set(decision.audience)
        decision.notes.append("uploader's household only")
    elif policy == ROLE_BASED:
        admins = {pid for pid, p in world.persons.items() if p.role == "ADMIN"}
        decision.audience = admins
        decision.auto = set(admins)
        decision.notes.append("admin/editor/viewer ACL, kinship ignored")
    else:
        raise ValueError(f"Unknown policy {policy!r}")

    decision.blocked = set(world.persons) - decision.auto - decision.review
    return decision


# -- evaluation --------------------------------------------------------------

def evaluate(
    family: Family,
    policies: Sequence[str] = POLICIES,
    as_of: Optional[str] = None,
    max_kin_distance: int = DEFAULT_MAX_KIN_DISTANCE,
) -> Dict[str, object]:
    """Runs every policy over every item and returns decisions + a summary."""
    rows = []
    summary: Dict[str, Dict[str, object]] = {}

    for policy in policies:
        summary[policy] = {
            "items": 0,
            "leaking_items": 0,
            "total_leaks": 0,
            "leak_rate": 0.0,
            "avg_coverage": 0.0,
            "avg_auto_precision": 0.0,
            "avg_review_load": 0.0,
        }

    for item in family.items:
        when = as_of or item.captured_at
        for policy in policies:
            decision = join_decision(family, item, policy, when, max_kin_distance)
            rows.append({
                "item_id": item.id,
                "tier": item.tier,
                "as_of": when,
                "decision": decision.to_dict(),
            })
            bucket = summary[policy]
            bucket["items"] += 1
            bucket["total_leaks"] += decision.leak_count
            bucket["leaking_items"] += 1 if decision.leak_count else 0
            bucket["avg_coverage"] += decision.coverage
            bucket["avg_auto_precision"] += decision.auto_precision
            bucket["avg_review_load"] += decision.review_load

    for bucket in summary.values():
        items = bucket["items"] or 1
        bucket["leak_rate"] = round(bucket["leaking_items"] / items, 4)
        for key in ("avg_coverage", "avg_auto_precision", "avg_review_load"):
            bucket[key] = round(bucket[key] / items, 4)

    return {"rows": rows, "summary": summary}


def audience_timeline(
    family: Family,
    item: Item,
    start_year: int,
    end_year: int,
    step_years: int = 1,
    policies: Sequence[str] = (KINSHIP_BOUNDED, KINSHIP_BOUNDED_STALE),
    max_kin_distance: int = DEFAULT_MAX_KIN_DISTANCE,
) -> List[Dict[str, object]]:
    """Audience for one item at fixed yearly checkpoints.

    Access control is evaluated at *delivery* time, not capture time, so the
    same photo has a different audience before and after a divorce or a death.
    That is exactly what the time-slider visualises.
    """
    if step_years < 1:
        raise ValueError("step_years must be >= 1")

    snapshots = []
    for year in range(start_year, end_year + 1, step_years):
        as_of = f"{year:04d}-01-01"
        snapshot: Dict[str, object] = {
            "year": year,
            "as_of": as_of,
            "truth": sorted(ground_truth(family, item, as_of, max_kin_distance)),
        }
        for policy in policies:
            decision = join_decision(family, item, policy, as_of, max_kin_distance)
            snapshot[policy] = sorted(decision.auto)
            snapshot[f"{policy}_review"] = sorted(decision.review)
            snapshot[f"{policy}_leaks"] = sorted(decision.leaks)
        snapshots.append(snapshot)
    return snapshots

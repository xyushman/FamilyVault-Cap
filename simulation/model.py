"""Plain data models for the simulator.

All dates are ISO `YYYY-MM-DD` strings. Lexicographic comparison of ISO dates
is chronological, so the audience engine never needs a date parser.

Two ideas to keep straight:

* `Relationship` stores the *ground-truth* interval (`valid_from`/`valid_to`).
  A divorce is represented by closing `valid_to`; history is never deleted.
* `Event` is the narrative timeline shown to humans. Relationship/ birth/ death
  effects are already encoded in the dates above; events additionally carry the
  mutable state changes (opt-outs, consent grants, household moves) that the
  audience engine replays when building a world at a given date.
"""

from dataclasses import asdict, dataclass, field
from typing import Any, Dict, List, Optional


@dataclass
class Person:
    id: str
    name: str
    gender: str = "unknown"
    birth_date: Optional[str] = None
    death_date: Optional[str] = None
    household: Optional[str] = None
    role: str = "MEMBER"  # ADMIN | MEMBER | VIEWER -- only used by the role ACL baseline
    consent: bool = True  # False means "never auto-release anything involving me"

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class Relationship:
    id: str
    type: str  # PARENT_OF | MARRIED_TO
    source: str
    target: str
    valid_from: Optional[str] = None
    valid_to: Optional[str] = None
    status: str = "active"  # active | married | divorced | widowed

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class Event:
    id: str
    type: str  # BIRTH | MARRIAGE | DIVORCE | DEATH | OPT_OUT | CONSENT_GRANT | MOVE
    date: str
    subject: str
    target: Optional[str] = None
    meta: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class Item:
    id: str
    media_type: str
    subjects: List[str]
    tier: str  # JOINT_CLAN | NUCLEAR_HOUSEHOLD | PRIVATE_STRICT
    uploader: str
    household: Optional[str] = None
    captured_at: Optional[str] = None
    trustees: List[str] = field(default_factory=list)
    opt_outs: List[str] = field(default_factory=list)
    # Faces the matcher flagged but could not confirm. They may route an item
    # to review, but the soundness rule forbids them from *widening* the
    # audience -- see simulation/audience.py.
    candidate_subjects: List[str] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class Family:
    persons: List[Person]
    relationships: List[Relationship]
    events: List[Event]
    items: List[Item]

    def to_dict(self) -> Dict[str, Any]:
        return {
            "persons": [p.to_dict() for p in self.persons],
            "relationships": [r.to_dict() for r in self.relationships],
            "events": [e.to_dict() for e in self.events],
            "items": [i.to_dict() for i in self.items],
        }

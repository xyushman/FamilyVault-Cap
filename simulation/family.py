"""Family fixtures for the simulator.

`vance_family()` mirrors the canonical seed family in `backend/scripts/seed.py`
and `contracts/graph-tree-response.json`:

* Arthur and Eleanor marry in 1972 and have David, Michael and Robert.
* David marries Sarah in 2004; they divorce in 2016 and Sarah moves out.
* Michael marries Clara in 2007; they live in Nuclear Household B.
* Lucas is David and Sarah's son; Sophia and Emma are Michael and Clara's.
* Sarah opts out of auto-release in 2019.
* Arthur dies in 2021.
* Lucas, Sophia and Emma are minors in the 2010s.

Household A is a joint household (grandparents + David + Robert + Lucas), which
is why a NUCLEAR_HOUSEHOLD item can legitimately reach six people.

`synthetic_family()` generates larger families for the evaluation harness, so
the over-sharing / review-load numbers do not depend on ten hand-written
people.
"""

import itertools
import random
from typing import Dict, List, Optional

from .model import Event, Family, Item, Person, Relationship

# -- hand-built demo family --------------------------------------------------


def vance_family() -> Family:
    persons = [
        Person("arthur", "Arthur Vance", "male", "1948-03-15", "2021-09-30", "Nuclear A", "ADMIN"),
        Person("eleanor", "Eleanor Vance", "female", "1952-08-22", None, "Nuclear A", "ADMIN"),
        Person("david", "David Vance", "male", "1975-11-10", None, "Nuclear A"),
        Person("sarah", "Sarah Vance", "female", "1978-05-18", None, "Nuclear A"),
        Person("michael", "Michael Vance", "male", "1980-02-14", None, "Nuclear B"),
        Person("clara", "Clara Vance", "female", "1982-09-30", None, "Nuclear B"),
        Person("robert", "Robert Vance", "male", "1985-07-04", None, "Nuclear A"),
        Person("lucas", "Lucas Vance", "male", "2005-06-12", None, "Nuclear A"),
        Person("sophia", "Sophia Vance", "female", "2008-11-20", None, "Nuclear B"),
        Person("emma", "Emma Vance", "female", "2012-01-08", None, "Nuclear B"),
    ]

    relationships = [
        Relationship("r_arthur_eleanor", "MARRIED_TO", "arthur", "eleanor", "1972-05-12", None, "married"),
        Relationship("r_arthur_david", "PARENT_OF", "arthur", "david", "1975-11-10"),
        Relationship("r_eleanor_david", "PARENT_OF", "eleanor", "david", "1975-11-10"),
        Relationship("r_arthur_michael", "PARENT_OF", "arthur", "michael", "1980-02-14"),
        Relationship("r_eleanor_michael", "PARENT_OF", "eleanor", "michael", "1980-02-14"),
        Relationship("r_arthur_robert", "PARENT_OF", "arthur", "robert", "1985-07-04"),
        Relationship("r_eleanor_robert", "PARENT_OF", "eleanor", "robert", "1985-07-04"),
        # David + Sarah: divorce closes the interval, history stays.
        Relationship("r_david_sarah", "MARRIED_TO", "david", "sarah", "2004-02-14", "2016-03-01", "divorced"),
        Relationship("r_david_lucas", "PARENT_OF", "david", "lucas", "2005-06-12"),
        Relationship("r_sarah_lucas", "PARENT_OF", "sarah", "lucas", "2005-06-12"),
        Relationship("r_michael_clara", "MARRIED_TO", "michael", "clara", "2007-11-11", None, "married"),
        Relationship("r_michael_sophia", "PARENT_OF", "michael", "sophia", "2008-11-20"),
        Relationship("r_clara_sophia", "PARENT_OF", "clara", "sophia", "2008-11-20"),
        Relationship("r_michael_emma", "PARENT_OF", "michael", "emma", "2012-01-08"),
        Relationship("r_clara_emma", "PARENT_OF", "clara", "emma", "2012-01-08"),
    ]

    events = [
        Event("e_birth_arthur", "BIRTH", "1948-03-15", "arthur"),
        Event("e_birth_eleanor", "BIRTH", "1952-08-22", "eleanor"),
        Event("e_birth_david", "BIRTH", "1975-11-10", "david"),
        Event("e_birth_sarah", "BIRTH", "1978-05-18", "sarah"),
        Event("e_birth_michael", "BIRTH", "1980-02-14", "michael"),
        Event("e_birth_clara", "BIRTH", "1982-09-30", "clara"),
        Event("e_birth_robert", "BIRTH", "1985-07-04", "robert"),
        Event("e_birth_lucas", "BIRTH", "2005-06-12", "lucas"),
        Event("e_birth_sophia", "BIRTH", "2008-11-20", "sophia"),
        Event("e_birth_emma", "BIRTH", "2012-01-08", "emma"),
        Event("e_mar_arthur_eleanor", "MARRIAGE", "1972-05-12", "arthur", "eleanor"),
        Event("e_mar_david_sarah", "MARRIAGE", "2004-02-14", "david", "sarah"),
        Event("e_mar_michael_clara", "MARRIAGE", "2007-11-11", "michael", "clara"),
        Event("e_div_david_sarah", "DIVORCE", "2016-03-01", "david", "sarah"),
        Event(
            "e_move_sarah", "MOVE", "2016-03-01", "sarah",
            meta={"household": "Sarah Household"},
        ),
        Event("e_optout_sarah", "OPT_OUT", "2019-06-01", "sarah"),
        Event("e_death_arthur", "DEATH", "2021-09-30", "arthur"),
    ]

    items = [
        Item(
            "item_anniversary_2018", "photo", ["arthur", "eleanor"], "JOINT_CLAN",
            uploader="eleanor", captured_at="2018-05-12",
        ),
        Item(
            "item_medical_2020", "document", ["arthur"], "PRIVATE_STRICT",
            uploader="arthur", captured_at="2020-06-01",
            trustees=["eleanor", "david"],
        ),
        Item(
            "item_wedding_2004", "photo", ["david", "sarah"], "NUCLEAR_HOUSEHOLD",
            uploader="sarah", captured_at="2004-02-14",
        ),
        # Captured while David and Sarah were still married, but delivered
        # after the divorce. The temporal audience loses Sarah; the stale
        # graph still puts her in Nuclear A and leaks to her.
        Item(
            "item_david_promo_2014", "photo", ["david"], "NUCLEAR_HOUSEHOLD",
            uploader="david", captured_at="2014-04-01",
        ),
        # The same tier, after the divorce: the audience must have shrunk.
        Item(
            "item_lucas_bday_2018", "photo", ["lucas", "david"], "NUCLEAR_HOUSEHOLD",
            uploader="david", captured_at="2018-09-09",
        ),
        Item(
            "item_diwali_2012", "photo", ["arthur", "eleanor", "david", "michael"],
            "JOINT_CLAN", uploader="michael", captured_at="2012-11-13",
        ),
        Item(
            "item_will_2020", "document", ["arthur"], "PRIVATE_STRICT",
            uploader="arthur", captured_at="2020-01-01",
            trustees=["eleanor", "david", "michael"],
        ),
        # Sarah's own post-divorce photo: a stale graph still puts her in
        # Nuclear A, so it leaks to her ex-husband's household.
        Item(
            "item_sarah_home_2018", "photo", ["sarah"], "NUCLEAR_HOUSEHOLD",
            uploader="sarah", captured_at="2018-01-01",
        ),
        # Sarah opted out in 2019, so a 2020 clan photo must not reach her.
        Item(
            "item_diwali_2020", "photo", ["arthur", "eleanor"], "JOINT_CLAN",
            uploader="eleanor", captured_at="2020-12-01",
        ),
        # A low-confidence second face (Emma) is held for review but cannot
        # widen Lucas's household audience.
        Item(
            "item_school_2019", "photo", ["lucas"], "NUCLEAR_HOUSEHOLD",
            uploader="david", captured_at="2019-06-01",
            candidate_subjects=["emma"],
        ),
    ]

    return Family(persons, relationships, events, items)


# -- synthetic families ------------------------------------------------------

DEFAULT_MAX_PERSONS = 120


def synthetic_family(
    generations: int = 3,
    children_per_couple: int = 2,
    divorce_rate: float = 0.3,
    death_rate: float = 0.15,
    opt_out_rate: float = 0.1,
    seed: int = 7,
    start_year: int = 1940,
    max_persons: int = DEFAULT_MAX_PERSONS,
) -> Family:
    """Builds a deterministic multi-generation family for scale experiments.

    Each couple has `children_per_couple` children; every child marries an
    outsider and starts a new household, so the tree grows geometrically until
    `max_persons` is reached. Marriages may end in divorce, some people die,
    and a fraction opt out of auto-release.
    """
    rng = random.Random(seed)
    persons: List[Person] = []
    relationships: List[Relationship] = []
    events: List[Event] = []
    counter = itertools.count(1)
    spouse_of: Dict[str, str] = {}

    def add_person(tag: str, name: str, birth_year: int, household: str) -> Person:
        person = Person(
            id=f"p{next(counter):03d}_{tag}",
            name=name,
            birth_date=f"{birth_year}-01-01",
            household=household,
        )
        persons.append(person)
        events.append(Event(f"e_birth_{person.id}", "BIRTH", person.birth_date, person.id))
        return person

    def marry(a: Person, b: Person, year: int) -> Relationship:
        relationship = Relationship(
            id=f"r_mar_{a.id}_{b.id}", type="MARRIED_TO",
            source=a.id, target=b.id, valid_from=f"{year}-01-01", status="married",
        )
        relationships.append(relationship)
        events.append(Event(
            f"e_mar_{a.id}_{b.id}", "MARRIAGE", relationship.valid_from, a.id, b.id,
        ))
        spouse_of[a.id] = b.id
        spouse_of[b.id] = a.id
        return relationship

    def parent_of(a: Person, b: Person) -> None:
        relationships.append(Relationship(
            id=f"r_par_{a.id}_{b.id}", type="PARENT_OF",
            source=a.id, target=b.id, valid_from=b.birth_date,
        ))

    founder_a = add_person("g0a", "Founder A", start_year, "Household 0")
    founder_b = add_person("g0b", "Founder B", start_year + 2, "Household 0")
    # Give the founders ADMIN so the role-ACL baseline is "send to the admins"
    # rather than "send to nobody".
    founder_a.role = "ADMIN"
    founder_b.role = "ADMIN"
    founder_marriage_year = start_year + 20
    marry(founder_a, founder_b, founder_marriage_year)
    couples: List[tuple] = [(founder_a, founder_b, founder_marriage_year)]

    for generation in range(1, generations + 1):
        next_couples: List[tuple] = []
        for household_index, (parent_a, parent_b, _) in enumerate(couples):
            if len(persons) >= max_persons:
                break
            household = f"Household {generation}.{household_index}"
            birth_year = start_year + 22 * generation
            for child_index in range(children_per_couple):
                if len(persons) >= max_persons:
                    break
                child = add_person(
                    f"g{generation}c{household_index}_{child_index}",
                    f"Gen{generation} Child {household_index}.{child_index}",
                    birth_year + child_index,
                    household,
                )
                parent_of(parent_a, child)
                parent_of(parent_b, child)

                partner = add_person(
                    f"g{generation}s{household_index}_{child_index}",
                    f"Gen{generation} Spouse {household_index}.{child_index}",
                    birth_year + child_index - 2,
                    household,
                )
                marriage_year = birth_year + 24
                relationship = marry(child, partner, marriage_year)

                if rng.random() < divorce_rate:
                    end_year = marriage_year + rng.randint(3, 15)
                    relationship.valid_to = f"{end_year}-01-01"
                    relationship.status = "divorced"
                    events.append(Event(
                        f"e_div_{child.id}_{partner.id}", "DIVORCE",
                        relationship.valid_to, child.id, partner.id,
                    ))
                    events.append(Event(
                        f"e_move_{child.id}", "MOVE", relationship.valid_to,
                        child.id, meta={"household": f"Household {generation}.{household_index} (post-divorce)"},
                    ))

                if rng.random() < death_rate:
                    death_year = max(
                        birth_year + 60,
                        start_year + 70 + rng.randint(0, 20),
                    )
                    child.death_date = f"{death_year}-01-01"
                    events.append(Event(
                        f"e_death_{child.id}", "DEATH", child.death_date, child.id,
                    ))

                if rng.random() < opt_out_rate:
                    opt_year = max(
                        birth_year + 18,
                        start_year + 60 + rng.randint(0, 20),
                    )
                    # Consent is granted by default and *revoked* on the event
                    # date. Do not flip `child.consent` here: the replay in
                    # build_world() would then treat the person as opted out
                    # from birth, which is wrong before opt_year.
                    events.append(Event(
                        f"e_optout_{child.id}", "OPT_OUT", f"{opt_year}-01-01", child.id,
                    ))

                next_couples.append((child, partner, marriage_year))
        if not next_couples:
            break
        couples = next_couples

    # One item per couple at each tier, plus a private item per adult, so the
    # evaluator sees a realistic mix of audiences.
    items: List[Item] = []
    for index, (a, b, marriage_year) in enumerate(couples):
        if len(items) >= max_persons:
            break
        family_photo_year = marriage_year + 5
        private_year = marriage_year + 10
        items.append(Item(
            f"item_joint_{index}", "photo", [a.id, b.id], "JOINT_CLAN",
            uploader=a.id, captured_at=f"{family_photo_year}-06-01",
        ))
        items.append(Item(
            f"item_house_{index}", "photo", [a.id, b.id], "NUCLEAR_HOUSEHOLD",
            uploader=a.id, captured_at=f"{family_photo_year}-06-01",
        ))
        items.append(Item(
            f"item_private_{index}", "document", [a.id], "PRIVATE_STRICT",
            uploader=a.id, captured_at=f"{private_year}-06-01", trustees=[b.id],
        ))

    return Family(persons, relationships, events, items)

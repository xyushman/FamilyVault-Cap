"""Tests for the temporal simulator and kinship-bounded release controller.

Pure standard library, so they run on the host as well as in a container:

    python -m unittest simulation.tests.test_simulation -v
    # or, where pytest is available:
    pytest simulation/tests/test_simulation.py -v
"""

import unittest

from simulation.audience import (
    FLAT_CLAN,
    HOUSEHOLD_ONLY,
    IDENTITY_ONLY,
    KINSHIP_BOUNDED,
    KINSHIP_BOUNDED_STALE,
    audience_for,
    audience_timeline,
    build_world,
    evaluate,
    ground_truth,
    join_decision,
)
from simulation.family import synthetic_family, vance_family
from simulation.run_sim import build_timeline


def _item(family, item_id):
    return next(item for item in family.items if item.id == item_id)


class WorldTests(unittest.TestCase):
    def setUp(self):
        self.family = vance_family()

    def test_divorce_moves_sarah_out_of_nuclear_a(self):
        before = build_world(self.family, "2015-06-01")
        after = build_world(self.family, "2017-06-01")
        self.assertEqual(before.households["sarah"], "Nuclear A")
        self.assertEqual(after.households["sarah"], "Sarah Household")

    def test_closed_marriage_edge_disappears_after_divorce_but_not_before(self):
        before = build_world(self.family, "2015-06-01")
        after = build_world(self.family, "2017-06-01")
        self.assertEqual(before.kin_distance("david", "sarah"), 1)
        # They remain connected through their shared child, but not as spouses.
        self.assertGreater(after.kin_distance("david", "sarah"), 1)

    def test_death_removes_person_from_later_worlds(self):
        self.assertIn("arthur", build_world(self.family, "2020-01-01").persons)
        self.assertNotIn("arthur", build_world(self.family, "2022-01-01").persons)

    def test_stale_world_keeps_expired_marriage_and_old_household(self):
        stale = build_world(self.family, "2017-06-01", stale=True)
        fresh = build_world(self.family, "2017-06-01", stale=False)
        self.assertEqual(stale.kin_distance("david", "sarah"), 1)
        self.assertEqual(stale.households["sarah"], "Nuclear A")
        self.assertEqual(fresh.households["sarah"], "Sarah Household")

    def test_synthetic_opt_out_starts_on_the_event_date_not_at_birth(self):
        # A regression guard: setting Person.consent=False in the generator made
        # synthetic people opted out for their entire life, which understated
        # their pre-revocation audience.
        family = synthetic_family(generations=2, seed=7)
        event = next(e for e in family.events if e.type == "OPT_OUT")
        year = int(event.date[:4])
        before = build_world(family, f"{year - 1}-01-01")
        after = build_world(family, event.date)
        self.assertTrue(before.consent[event.subject])
        self.assertFalse(after.consent[event.subject])


class AudienceTests(unittest.TestCase):
    def setUp(self):
        self.family = vance_family()

    def test_nuclear_household_audience_is_the_household(self):
        world = build_world(self.family, "2018-09-09")
        item = _item(self.family, "item_lucas_bday_2018")
        # Sarah divorced out in 2016, so she is no longer in Nuclear A.
        self.assertEqual(
            audience_for(world, item),
            {"arthur", "eleanor", "david", "robert", "lucas"},
        )

    def test_private_audience_is_subjects_plus_trustees(self):
        item = _item(self.family, "item_will_2020")
        truth = ground_truth(self.family, item, "2020-01-01")
        self.assertEqual(truth, {"arthur", "eleanor", "david", "michael"})

    def test_opt_out_removes_person_from_joint_clan_truth(self):
        item = _item(self.family, "item_diwali_2020")
        truth = ground_truth(self.family, item, "2020-12-01")
        self.assertNotIn("sarah", truth)
        self.assertIn("sophia", truth)

    def test_unconfirmed_candidate_cannot_widen_auto(self):
        item = _item(self.family, "item_school_2019")
        decision = join_decision(self.family, item, KINSHIP_BOUNDED, "2019-06-01")
        self.assertNotIn("emma", decision.auto)
        self.assertIn("emma", decision.review)

    def test_minors_go_to_review_not_auto(self):
        item = _item(self.family, "item_lucas_bday_2018")
        decision = join_decision(self.family, item, KINSHIP_BOUNDED, "2018-09-09")
        self.assertIn("lucas", decision.review)
        self.assertNotIn("lucas", decision.auto)
        self.assertIn("lucas", decision.truth)


class PolicyTests(unittest.TestCase):
    def setUp(self):
        self.family = vance_family()

    def test_stale_rebac_leaks_after_divorce_but_temporal_does_not(self):
        item = _item(self.family, "item_lucas_bday_2018")
        stale = join_decision(self.family, item, KINSHIP_BOUNDED_STALE, "2018-09-09")
        fresh = join_decision(self.family, item, KINSHIP_BOUNDED, "2018-09-09")
        self.assertEqual(stale.leaks, {"sarah"})
        self.assertEqual(fresh.leaks, set())

    def test_photo_captured_before_divorce_changes_audience_at_delivery(self):
        item = _item(self.family, "item_david_promo_2014")
        before = join_decision(self.family, item, KINSHIP_BOUNDED, "2014-04-01")
        after = join_decision(self.family, item, KINSHIP_BOUNDED, "2018-01-01")
        stale = join_decision(
            self.family, item, KINSHIP_BOUNDED_STALE, "2018-01-01"
        )
        # Before the divorce Sarah is legitimately in David's household.
        self.assertIn("sarah", before.auto)
        # After it, the temporal controller drops her; the stale graph does not.
        self.assertNotIn("sarah", after.auto)
        self.assertIn("sarah", stale.leaks)

    def test_flat_clan_overshares_a_private_document(self):
        item = _item(self.family, "item_medical_2020")
        decision = join_decision(self.family, item, FLAT_CLAN, "2020-06-01")
        self.assertTrue(decision.leaks)
        # Arthur's private letter must not reach his grandchildren.
        self.assertIn("lucas", decision.leaks)
        self.assertIn("emma", decision.leaks)

    def test_identity_only_overshares_private_document(self):
        item = _item(self.family, "item_medical_2020")
        decision = join_decision(self.family, item, IDENTITY_ONLY, "2020-06-01")
        # Arthur's brothers-in-household and his other son are not trustees.
        self.assertIn("michael", decision.leaks)
        self.assertIn("robert", decision.leaks)

    def test_household_only_undershares_joint_clan_item(self):
        item = _item(self.family, "item_diwali_2012")
        decision = join_decision(self.family, item, HOUSEHOLD_ONLY, "2012-11-13")
        self.assertLess(decision.coverage, 1.0)
        self.assertEqual(decision.leaks, set())

    def test_kinship_bounded_matches_truth_by_construction(self):
        for item in self.family.items:
            decision = join_decision(self.family, item, KINSHIP_BOUNDED)
            self.assertEqual(decision.leaks, set(), item.id)


class TimelineTests(unittest.TestCase):
    def setUp(self):
        self.family = vance_family()

    def test_audience_shrinks_when_the_divorce_lands(self):
        item = _item(self.family, "item_lucas_bday_2018")
        series = {
            snap["year"]: snap
            for snap in audience_timeline(self.family, item, 2015, 2017)
        }
        self.assertIn("sarah", series[2015]["truth"])
        self.assertNotIn("sarah", series[2017]["truth"])
        self.assertEqual(series[2017][f"{KINSHIP_BOUNDED_STALE}_leaks"], ["sarah"])

    def test_build_timeline_contains_every_item_and_policy(self):
        timeline = build_timeline(self.family, "vance", start_year=2010, end_year=2020)
        self.assertEqual(len(timeline["items"]), len(self.family.items))
        for item in timeline["items"]:
            self.assertEqual(len(item["audience_timeline"]), 11)
        for policy in (FLAT_CLAN, IDENTITY_ONLY, HOUSEHOLD_ONLY,
                       KINSHIP_BOUNDED_STALE, KINSHIP_BOUNDED):
            self.assertIn(policy, timeline["summary"])


class SummaryTests(unittest.TestCase):
    def test_kinship_bounded_has_zero_leaks_and_flat_clan_does_not(self):
        summary = evaluate(vance_family())["summary"]
        self.assertEqual(summary[KINSHIP_BOUNDED]["total_leaks"], 0)
        self.assertGreater(summary[FLAT_CLAN]["total_leaks"], 0)
        self.assertGreater(summary[KINSHIP_BOUNDED_STALE]["total_leaks"], 0)
        self.assertEqual(summary[KINSHIP_BOUNDED]["avg_coverage"], 1.0)

    def test_synthetic_family_is_deterministic_for_a_seed(self):
        first = synthetic_family(generations=2, seed=3)
        second = synthetic_family(generations=2, seed=3)
        self.assertEqual(
            [p.id for p in first.persons],
            [p.id for p in second.persons],
        )
        self.assertTrue(first.items)
        self.assertTrue(first.relationships)


class CommittedTimelineTests(unittest.TestCase):
    """Guards the JSON the dashboard ships against simulator drift."""

    def test_frontend_timeline_matches_the_simulator(self):
        import json
        from pathlib import Path

        path = (
            Path(__file__).resolve().parents[2]
            / "frontend"
            / "public"
            / "time-machine"
            / "timeline.json"
        )
        if not path.exists():
            self.skipTest("frontend timeline has not been generated")
        committed = json.loads(path.read_text(encoding="utf-8"))
        fresh = build_timeline(vance_family(), "vance")
        self.assertEqual(committed["summary"], fresh["summary"])
        self.assertEqual(committed["span"], fresh["span"])

    def test_committed_timeline_exposes_review_and_leaks(self):
        import json
        from pathlib import Path

        path = (
            Path(__file__).resolve().parents[2]
            / "frontend"
            / "public"
            / "time-machine"
            / "timeline.json"
        )
        if not path.exists():
            self.skipTest("frontend timeline has not been generated")
        timeline = json.loads(path.read_text(encoding="utf-8"))
        item = next(i for i in timeline["items"] if i["id"] == "item_school_2019")
        snapshot = next(s for s in item["audience_timeline"] if s["year"] == 2019)
        # The unconfirmed face is review work, never an auto-release recipient.
        self.assertIn("emma", snapshot["kinship_bounded_review"])
        self.assertNotIn("emma", snapshot["kinship_bounded"])


if __name__ == "__main__":
    unittest.main()

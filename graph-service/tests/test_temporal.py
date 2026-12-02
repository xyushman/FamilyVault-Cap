"""Temporal (as-of) graph tests.

Covers the pure logic in `kinship.py`: edge validity, person alive-at-date,
and the reachability-based snapshot that removes a divorced spouse. Loaded
under a private module name so it never clobbers the `kinship` stub used by
the other graph-service test suites.
"""

import importlib.util
import os
import sys
import types

import pytest

# -- stub db (no Neo4j connection is opened by the pure functions) -----------
if "db" not in sys.modules:
    _fake_db = types.ModuleType("db")
    _fake_db.get_driver = lambda: None
    _fake_db.NEO4J_DATABASE = "neo4j"
    sys.modules["db"] = _fake_db

_KINSHIP_PATH = os.path.join(os.path.dirname(__file__), "..", "kinship.py")
_spec = importlib.util.spec_from_file_location("kinship_temporal_under_test", _KINSHIP_PATH)
kinship = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(kinship)


def _node(pid, birth=None, death=None):
    return {"id": pid, "data": {"birth_date": birth, "death_date": death}}


def _edge(source, target, valid_from=None, valid_to=None):
    return {
        "id": f"{source}-{target}",
        "source": source,
        "target": target,
        "valid_from": valid_from,
        "valid_to": valid_to,
    }


def test_iso_date_truncates_timestamps():
    assert kinship._iso_date("1995-05-12T00:00:00") == "1995-05-12"
    assert kinship._iso_date(None) is None


def test_edge_validity_window():
    edge = _edge("a", "b", "1990-01-01", "2000-01-01")
    assert kinship.is_edge_valid(edge, "1989-12-31") is False
    assert kinship.is_edge_valid(edge, "1990-01-01") is True
    assert kinship.is_edge_valid(edge, "1999-12-31") is True
    assert kinship.is_edge_valid(edge, "2000-01-01") is False
    # Omitting as_of preserves the old current-graph behaviour.
    assert kinship.is_edge_valid(edge, None) is True


def test_edge_without_dates_is_always_valid():
    edge = _edge("a", "b")
    assert kinship.is_edge_valid(edge, "1900-01-01") is True
    assert kinship.is_edge_valid(edge, "2100-01-01") is True


def test_person_alive_at_date():
    assert kinship._person_alive_at({"birth_date": "1948-03-15", "death_date": "2021-09-30"}, "1947-01-01") is False
    assert kinship._person_alive_at({"birth_date": "1948-03-15", "death_date": "2021-09-30"}, "2020-01-01") is True
    assert kinship._person_alive_at({"birth_date": "1948-03-15", "death_date": "2021-09-30"}, "2021-09-30") is False


def test_unknown_dates_are_permissive():
    assert kinship._person_alive_at({}, "1900-01-01") is True


def test_snapshot_drops_divorced_spouse_once_the_interval_ends():
    nodes = [
        _node("david", "1975-01-10"),
        _node("clara", "1977-06-05"),
        _node("lucas", "2003-09-09"),
    ]
    edges = [
        _edge("david", "clara", "2000-02-14", "2014-03-01"),
        _edge("david", "lucas", "2003-09-09"),
        _edge("clara", "lucas", "2003-09-09"),
    ]

    before_nodes, before_edges = kinship.filter_tree_by_time(
        nodes, edges, "2013-06-01", root_id="david"
    )
    after_nodes, after_edges = kinship.filter_tree_by_time(
        nodes, edges, "2015-06-01", root_id="david"
    )

    assert {n["id"] for n in before_nodes} == {"david", "clara", "lucas"}
    # Clara is still reachable through Lucas (co-parent), but the marriage
    # edge itself is gone and she is no longer a spouse.
    assert ("david", "clara") not in {(e["source"], e["target"]) for e in after_edges}
    assert {n["id"] for n in after_nodes} == {"david", "clara", "lucas"}


def test_snapshot_removes_unreachable_ex_spouse():
    nodes = [_node("david"), _node("clara")]
    edges = [_edge("david", "clara", "2000-02-14", "2014-03-01")]
    after_nodes, after_edges = kinship.filter_tree_by_time(
        nodes, edges, "2015-06-01", root_id="david"
    )
    assert {n["id"] for n in after_nodes} == {"david"}
    assert after_edges == []


def test_snapshot_removes_people_not_yet_born_and_keeps_root_as_anchor():
    nodes = [
        _node("arthur", "1948-03-15", "2021-09-30"),
        _node("lucas", "2003-09-09"),
    ]
    edges = [_edge("arthur", "lucas", "2003-09-09")]

    early_nodes, _ = kinship.filter_tree_by_time(nodes, edges, "2000-01-01", root_id="arthur")
    late_nodes, _ = kinship.filter_tree_by_time(nodes, edges, "2022-01-01", root_id="arthur")

    # Lucas is not born yet in 2000.
    assert {n["id"] for n in early_nodes} == {"arthur"}
    # By 2022 Arthur has died, but the root stays so the canvas has an anchor;
    # Lucas is alive and reachable, so he stays too.
    assert {n["id"] for n in late_nodes} == {"arthur", "lucas"}


def test_no_as_of_is_a_noop():
    nodes = [_node("a"), _node("b")]
    edges = [_edge("a", "b")]
    out_nodes, out_edges = kinship.filter_tree_by_time(nodes, edges, None, root_id="a")
    assert out_nodes == nodes
    assert out_edges == edges

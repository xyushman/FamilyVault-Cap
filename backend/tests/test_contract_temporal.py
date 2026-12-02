"""Guards the temporal fields the live graph depends on.

`contracts/graph-tree-response.json` is both the frontend/Neo4j contract and
the fixture the sync script uses to seed relationship intervals and death
dates. If those fields disappear, the `as_of` tree silently stops telling the
divorce/death story even though the simulator still does.
"""
import json
from pathlib import Path

import pytest


def _contract():
    root_dir = Path(__file__).resolve().parent.parent.parent
    contract_file = root_dir / "contracts" / "graph-tree-response.json"
    assert contract_file.exists(), f"Contract file not found at: {contract_file}"
    with open(contract_file, "r", encoding="utf-8") as f:
        return json.load(f)


def _node_by_name(contract, name):
    for node in contract["nodes"]:
        if node["data"]["full_name"] == name:
            return node
    pytest.fail(f"Contract is missing {name}")


def test_every_edge_has_a_start_date():
    contract = _contract()
    for edge in contract["edges"]:
        assert edge.get("valid_from"), f"{edge['id']} has no valid_from"


def test_divorce_closes_the_marriage_interval():
    contract = _contract()
    marriage = next(e for e in contract["edges"] if e["id"] == "e_david_sarah_spouse")
    assert marriage["label"] == "MARRIED_TO"
    assert marriage["valid_from"] < marriage["valid_to"]
    assert marriage["status"] == "divorced"


def test_arthur_has_a_death_date():
    contract = _contract()
    arthur = _node_by_name(contract, "Arthur Vance")
    assert arthur["data"]["death_date"] == "2021-09-30"
    assert arthur["data"]["is_living"] is False


def test_both_parents_are_in_the_graph():
    contract = _contract()
    names = {node["id"]: node["data"]["full_name"] for node in contract["nodes"]}
    pairs = {
        (names[edge["source"]], names[edge["target"]])
        for edge in contract["edges"]
        if edge["label"] == "PARENT_OF"
    }
    # The live tree previously dropped every mother edge, which made the
    # kinship paths wrong even though the node list looked complete.
    for pair in (
        ("Eleanor Vance", "David Vance"),
        ("Eleanor Vance", "Michael Vance"),
        ("Eleanor Vance", "Robert Vance"),
        ("Sarah Vance", "Lucas Vance"),
        ("Clara Vance", "Sophia Vance"),
        ("Clara Vance", "Emma Vance"),
    ):
        assert pair in pairs, f"Missing parent edge {pair[0]} -> {pair[1]}"

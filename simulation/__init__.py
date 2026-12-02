"""Temporal family simulator + kinship-bounded audience engine.

Phase 0 of the "Time Machine" capstone demo. This package is pure standard
library so it can run anywhere (host, backend container, CI) without Neo4j or
a model runtime.

Public surface:

    from simulation.family import vance_family, synthetic_family
    from simulation.audience import audience_for, ground_truth, evaluate
    from simulation.run_sim import build_timeline

The CLI writes the same `timeline.json` the UI consumes:

    python -m simulation.run_sim --out simulation/out/timeline.json
"""

from .audience import (  # noqa: F401
    FLAT_CLAN,
    HOUSEHOLD_ONLY,
    IDENTITY_ONLY,
    KINSHIP_BOUNDED,
    KINSHIP_BOUNDED_STALE,
    POLICIES,
    ROLE_BASED,
    Decision,
    World,
    audience_for,
    build_world,
    evaluate,
    ground_truth,
    join_decision,
)
from .family import synthetic_family, vance_family  # noqa: F401

__all__ = [
    "FLAT_CLAN",
    "HOUSEHOLD_ONLY",
    "IDENTITY_ONLY",
    "KINSHIP_BOUNDED",
    "KINSHIP_BOUNDED_STALE",
    "POLICIES",
    "ROLE_BASED",
    "Decision",
    "World",
    "audience_for",
    "build_world",
    "evaluate",
    "ground_truth",
    "join_decision",
    "synthetic_family",
    "vance_family",
]

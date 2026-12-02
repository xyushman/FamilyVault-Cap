"""Builds the `timeline.json` consumed by the Time Machine and split-screen.

Usage (from the repository root):

    python -m simulation.run_sim --out simulation/out/timeline.json
    python -m simulation.run_sim --family synthetic --generations 4 --step 5
    python -m simulation.run_sim --print-summary

The output is deliberately plain JSON: no Neo4j, no model runtime, no network.
That keeps the demo reproducible and lets the same file drive the evaluation
report.
"""

import argparse
import json
import os
from typing import Dict, Iterable, List

from .audience import (
    DEFAULT_MAX_KIN_DISTANCE,
    KINSHIP_BOUNDED,
    KINSHIP_BOUNDED_STALE,
    POLICIES,
    audience_timeline,
    evaluate,
)
from .family import synthetic_family, vance_family
from .model import Family

DEFAULT_OUT = os.path.join("simulation", "out", "timeline.json")


def _years_in(family: Family) -> List[int]:
    years: List[int] = []
    for person in family.persons:
        for value in (person.birth_date, person.death_date):
            if value:
                years.append(int(str(value)[:4]))
    for event in family.events:
        years.append(int(str(event.date)[:4]))
    for item in family.items:
        if item.captured_at:
            years.append(int(str(item.captured_at)[:4]))
    return years


def build_timeline(
    family: Family,
    family_name: str,
    start_year: int = None,
    end_year: int = None,
    step_years: int = 1,
    max_kin_distance: int = DEFAULT_MAX_KIN_DISTANCE,
    include_rows: bool = True,
) -> Dict[str, object]:
    years = _years_in(family)
    start_year = start_year or (min(years) if years else 1948)
    end_year = end_year or max(years + [2026])

    evaluation = evaluate(
        family,
        policies=POLICIES,
        max_kin_distance=max_kin_distance,
    )

    items = []
    for item in family.items:
        items.append({
            "id": item.id,
            "tier": item.tier,
            "subjects": list(item.subjects),
            "candidate_subjects": list(item.candidate_subjects),
            "trustees": list(item.trustees),
            "uploader": item.uploader,
            "captured_at": item.captured_at,
            "audience_timeline": audience_timeline(
                family,
                item,
                start_year=start_year,
                end_year=end_year,
                step_years=step_years,
                policies=(KINSHIP_BOUNDED, KINSHIP_BOUNDED_STALE),
                max_kin_distance=max_kin_distance,
            ),
        })

    timeline = {
        "generated_by": "simulation.run_sim",
        "family": family_name,
        "span": {"start_year": start_year, "end_year": end_year, "step_years": step_years},
        "max_kin_distance": max_kin_distance,
        "policies": list(POLICIES),
        "family_data": family.to_dict(),
        "summary": evaluation["summary"],
        "items": items,
    }
    if include_rows:
        timeline["evaluation_rows"] = evaluation["rows"]
    return timeline


def _print_summary(summary: Dict[str, Dict[str, object]]) -> None:
    header = f"{'policy':<24}{'items':>6}{'leaks':>7}{'leak%':>8}{'cover':>8}{'prec':>8}{'review':>8}"
    print(header)
    print("-" * len(header))
    for policy in POLICIES:
        row = summary.get(policy, {})
        print(
            f"{policy:<24}"
            f"{row.get('items', 0):>6}"
            f"{row.get('total_leaks', 0):>7}"
            f"{row.get('leak_rate', 0.0):>8.2f}"
            f"{row.get('avg_coverage', 0.0):>8.2f}"
            f"{row.get('avg_auto_precision', 0.0):>8.2f}"
            f"{row.get('avg_review_load', 0.0):>8.2f}"
        )


def main(argv: Iterable[str] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--family", choices=("vance", "synthetic"), default="vance")
    parser.add_argument("--out", default=DEFAULT_OUT)
    parser.add_argument("--start-year", type=int)
    parser.add_argument("--end-year", type=int)
    parser.add_argument("--step", type=int, default=1)
    parser.add_argument("--max-kin-distance", type=int, default=DEFAULT_MAX_KIN_DISTANCE)
    parser.add_argument("--generations", type=int, default=3)
    parser.add_argument("--children", type=int, default=2)
    parser.add_argument("--seed", type=int, default=7)
    parser.add_argument("--no-rows", action="store_true")
    parser.add_argument("--print-summary", action="store_true")
    args = parser.parse_args(list(argv) if argv is not None else None)

    if args.family == "synthetic":
        family = synthetic_family(
            generations=args.generations,
            children_per_couple=args.children,
            seed=args.seed,
        )
    else:
        family = vance_family()

    timeline = build_timeline(
        family,
        family_name=args.family,
        start_year=args.start_year,
        end_year=args.end_year,
        step_years=args.step,
        max_kin_distance=args.max_kin_distance,
        include_rows=not args.no_rows,
    )

    out_dir = os.path.dirname(os.path.abspath(args.out))
    os.makedirs(out_dir, exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as handle:
        json.dump(timeline, handle, indent=2)
        handle.write("\n")

    if args.print_summary:
        _print_summary(timeline["summary"])
    print(f"wrote {args.out}")

    weak = timeline["summary"].get(KINSHIP_BOUNDED, {}).get("total_leaks", 0)
    stale = timeline["summary"].get(KINSHIP_BOUNDED_STALE, {}).get("total_leaks", 0)
    flat = timeline["summary"].get("flat_clan", {}).get("total_leaks", 0)
    print(
        f"over-share: flat_clan={flat}, stale_rebac={stale}, "
        f"kinship_bounded={weak}"
    )
    return 0


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())

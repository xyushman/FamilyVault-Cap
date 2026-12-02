# Time Machine — Phase 0 Implementation

**Status:** complete (engine + data contract + tests)
**Last updated:** 2026-12-02
**Related:** [Project concept](../deliverables/PROJECT_CONCEPT.md)

---

## What Phase 0 delivers

Three things, in the order they matter:

1. **Temporal family graph** — relationships carry `valid_from` / `valid_to`
   and people carry `death_date`, so the graph can be queried *as of a date*.
2. **Event simulator** — a deterministic Vance family and a synthetic family
   generator that replay births, marriages, divorces, moves, opt-outs, and
   deaths over time.
3. **Kinship-bounded audience engine** — computes the correct audience for an
   item, compares six release policies, and emits one `timeline.json` that both
   the split-screen and the time slider will consume.

The engine is pure standard library. No Neo4j, no model runtime, no network.

---

## 1. Temporal graph (`graph-service/`)

### Schema additions

| Field | Where | Meaning |
|---|---|---|
| `Person.death_date` | `schemas.py`, `main.py`, `kinship.py` | Date the person died; omitted for living people |
| `Relationship.valid_from` | `PARENT_OF`, `MARRIED_TO` | Start of the relationship interval |
| `Relationship.valid_to` | `MARRIED_TO` (and future edges) | End of the interval; divorce closes it |
| `Relationship.status` | `MARRIED_TO` | `married` / `divorced` / `widowed` |

Edges without dates stay **always valid**, so existing seeded data keeps
working unchanged.

### API additions

- `GET /api/graph/tree?person_id=…&as_of=YYYY-MM-DD`
  Returns the family as it existed on that date. People not yet born or already
  dead are removed; relationships whose interval has ended are removed. The
  root always stays as a canvas anchor.
- `POST /api/graph/relationship/close?source=…&target=…&end_date=…&status=divorced`
  Closes a `MARRIED_TO` interval without deleting history. This is the
  primitive that stops stale access after a divorce.

### Semantics

`kinship.filter_tree_by_time(nodes, edges, as_of, root_id)`:

1. Keep only edges valid on `as_of`.
2. Keep only people alive on `as_of`.
3. Keep only people reachable from the root through valid edges.

A divorced spouse who has no other connection disappears; a co-parent stays
connected through the child, which is intentional and realistic.

---

## 2. Simulator (`simulation/`)

```
simulation/
├── model.py       dataclasses: Person, Relationship, Event, Item, Family
├── family.py      vance_family() + synthetic_family()
├── audience.py    World, three gates, six policies, metrics
├── run_sim.py     CLI → timeline.json
└── tests/         18 unit tests (stdlib unittest; pytest-compatible)
```

### The demo family matches the canonical seed

`vance_family()` mirrors `backend/scripts/seed.py` and
`contracts/graph-tree-response.json`:

- Arthur + Eleanor → David, Michael, Robert.
- David + Sarah → Lucas. They divorce in 2016; Sarah moves out.
- Michael + Clara → Sophia and Emma.
- Sarah opts out in 2019.
- Arthur dies in 2021.

Household A is a joint household (Arthur, Eleanor, David, Robert, Lucas), so a
`NUCLEAR_HOUSEHOLD` item can legitimately reach six people. Household B is
Michael, Clara, Sophia, Emma.

### Worlds

`build_world(family, as_of, stale=False)` returns the family on a date:

- people filtered by birth/death,
- edges filtered by interval,
- consent and household moves replayed from the event stream.

`stale=True` models a static ReBAC graph built once and never updated:
relationships never expire and moves are ignored. Consent changes still apply,
because consent is a separate gate. This is the baseline the split-screen
compares against.

---

## 3. Audience engine

### Policies

| Policy | Behaviour |
|---|---|
| `flat_clan` | everyone in the clan, no gate |
| `identity_only` | matched people + one hop + their household |
| `household_only` | uploader's household |
| `role_based` | admins only |
| `kinship_bounded_stale` | the proposed policy, but on a stale graph |
| `kinship_bounded` | temporal + tier + consent (proposed) |

### Soundness rule

Unconfirmed faces (`candidate_subjects`) and minors are added to **review**, not
to **auto**. An unconfirmed face can never widen the audience. This is the
property the paper measures.

### Metrics per decision

`leaks` (auto − truth), `coverage` ((auto ∪ review) ∩ truth / truth),
`auto_precision`, `review_load`. The ground truth is computed with perfect,
current information and always uses the temporal (non-stale) world.

---

## How to run

From the repository root:

```powershell
# Demo timeline for the Time Machine / split-screen
python -m simulation.run_sim --out simulation/out/timeline.json --print-summary

# The exact file the dashboard ships (also available as `npm run timeline`)
python -m simulation.run_sim --out frontend/public/time-machine/timeline.json --print-summary

# Larger synthetic family for the evaluation harness
python -m simulation.run_sim --family synthetic --generations 4 --step 5 --no-rows

# Tests
python -m unittest simulation.tests.test_simulation -v
```

`simulation/out/` is git-ignored. `frontend/public/time-machine/timeline.json`
is committed because it is the artifact the deployed demo serves; the simulator
tests fail if it drifts from a fresh run.

### `timeline.json`

```jsonc
{
  "family": "vance",
  "span": { "start_year": 1948, "end_year": 2026, "step_years": 1 },
  "policies": ["flat_clan", "...", "kinship_bounded"],
  "family_data": { "persons": [], "relationships": [], "events": [], "items": [] },
  "summary": { "<policy>": { "total_leaks": 0, "avg_coverage": 1.0, "...": 0 } },
  "items": [
    {
      "id": "item_lucas_bday_2018",
      "tier": "NUCLEAR_HOUSEHOLD",
      "captured_at": "2018-09-09",
      "audience_timeline": [
        { "year": 2015, "truth": [], "kinship_bounded": [], "kinship_bounded_stale_leaks": [] }
      ]
    }
  ],
  "evaluation_rows": [ { "item_id": "...", "decision": { "auto": [], "leaks": [] } } ]
}
```

The `audience_timeline` is evaluated at **delivery** time, so the same photo has
a different audience before and after a divorce or a death. That is exactly what
the slider shows.

---

## Current results (Vance fixture, 10 items)

| Policy | Items with a leak | Leaked recipients | Coverage | Auto precision | Review load |
|---|---:|---:|---:|---:|---:|
| `flat_clan` | 80% | 39 | 1.00 | 0.60 | 0.00 |
| `identity_only` | 50% | 8 | 0.93 | 0.83 | 0.00 |
| `household_only` | 20% | 4 | 0.82 | 0.92 | 0.00 |
| `role_based` | 10% | 2 | 0.33 | 0.90 | 0.00 |
| `kinship_bounded_stale` | 20% | 5 | 1.00 | 0.90 | 0.18 |
| **`kinship_bounded`** | **0%** | **0** | **1.00** | **1.00** | **0.16** |

The stale leaks are the demo's counterfactual:

- `item_lucas_bday_2018` → leaks to **Sarah** (still in Nuclear A in the stale graph).
- `item_sarah_home_2018` → leaks to **Arthur, Eleanor, David, Robert** (Sarah's stale household).
- `item_david_promo_2014` → captured before the divorce, leaks to **Sarah** from 2017 on.

The temporal controller leaks to nobody, and its cost is a 16% review load
(minors and one unconfirmed face), not a loss of coverage.

### Tests

- `python -m unittest simulation.tests.test_simulation` — **22 passed**
  (includes a drift guard that the committed frontend timeline still matches
  a fresh simulator run)
- graph-service suite (existing 76 + 9 new temporal tests) — **85 passed**
- backend suite (including the contract temporal guard) — **22 passed**

---

## Limitations and next steps

1. ~~**The live Neo4j graph is not yet temporal.**~~ **Done:** the contract now
   carries `valid_from` / `valid_to` / `status` per edge and `death_date` /
   `is_living` per person; `backend/scripts/sync_postgres_to_neo4j.py` forwards
   them, so `GET /api/graph/tree?as_of=` tells the same divorce/death story
   live. See [Phase 1](./TIME_MACHINE_PHASE_1.md).
2. **Ground truth is modelled.** The evaluation assumes a known intended
   audience and known consent. Phase 1 reports the over-share / review
   trade-off on the fixture; the synthetic family generator still needs a
   sweep, not a single fixture.
3. **Biometric uncertainty is not injected yet.** `candidate_subjects` models
   one unconfirmed face. The breach-vs-FAR experiment needs a controlled
   false-accept / false-reject injection.
4. ~~**No UI yet.**~~ **Done:** `/dashboard/time-machine` renders the
   split-screen and year scrubber over `timeline.json`.

---

## Why this is the right Phase 0

The old demo risk was building the animation first and discovering there was no
claim underneath. Phase 0 builds the claim first:

- the temporal model makes "stale ReBAC leaks" a computable fact,
- the simulator makes the numbers reproducible,
- the engine makes "ours leaks to nobody" a measured result rather than a
  slogan.

The slider and split-screen are now views over data that already exists.

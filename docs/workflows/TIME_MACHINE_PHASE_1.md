# Time Machine — Phase 1 Implementation

**Status:** complete (live temporal graph + split-screen UI)
**Last updated:** 2026-12-02
**Related:** [Project concept](../deliverables/PROJECT_CONCEPT.md) ·
[Phase 0](./TIME_MACHINE_PHASE_0.md)

---

## What Phase 1 delivers

Phase 0 proved the claim in Python. Phase 1 makes it visible:

1. **The live Neo4j graph is temporal.** `GET /api/graph/tree?as_of=` returns
   the family as it existed on a date, not just the simulator.
2. **A split-screen demo at `/dashboard/time-machine`.** The same item is routed
   twice — once through a static ReBAC graph, once through the kinship-bounded
   controller — and the two audiences are shown side by side.
3. **A year scrubber** over the same `timeline.json`, so the divergence can be
   walked forward through a divorce, an opt-out, and a death.

Every number on the page is computed from the generated timeline. Nothing is
typed into the UI.

---

## 1. Live temporal graph

### Contract is now the historical fixture

`contracts/graph-tree-response.json` carries the temporal truth the live graph
needs:

| Field | Where | Meaning |
|---|---|---|
| `data.death_date` | `:Person` node | Date of death; `null` while living |
| `data.is_living` | `:Person` node | Convenience flag, kept consistent with `death_date` |
| `valid_from` | every `PARENT_OF` / `MARRIED_TO` edge | Start of the interval |
| `valid_to` | ended edges (`MARRIED_TO`) | End of the interval |
| `status` | edges | `married` / `divorced` / `active` |

The contract is the authoritative fixture for those fields because Postgres
still has no `date_of_death`, `parent_id`, or `spouse_id` columns. When Runeet
models real relationship rows, the sync script becomes a thin pass-through.

### Sync

`backend/scripts/sync_postgres_to_neo4j.py`:

1. Pulls person identity from Postgres (`/api/v1/users/sync/persons`).
2. Merges the contract's `death_date` / `is_living` onto each person.
3. Forwards `valid_from` / `valid_to` / `status` on every relationship.

Rebuild the service (it has no hot-reload volume) and re-sync:

```powershell
docker compose up -d --build graph-service
docker compose cp backend/scripts/sync_postgres_to_neo4j.py backend:/tmp/sync.py
docker compose exec -T backend sh -lc `
  "BACKEND_API_URL=http://localhost:8000 GRAPH_SERVICE_URL=http://graph-service:8001 python /tmp/sync.py"
```

### Verified behaviour

```
david  as_of=2015-06-01  nodes=7 edges=10  david–sarah marriage = True
david  as_of=2017-06-01  nodes=7 edges=9   david–sarah marriage = False

eleanor as_of=2021-01-01  → includes Arthur Vance
eleanor as_of=2022-01-01  → Arthur Vance is gone
```

Sarah stays reachable from David through Lucas after the divorce, which is the
intended behaviour: the marriage ends, the co-parent path does not. Arthur stays
in the graph as a historical node but is validated out for dates after
`2021-09-30`.

`backend/tests/test_contract_temporal.py` guards this: every edge must have a
`valid_from`, the David–Sarah interval must close as `divorced`, Arthur must
carry a death date, and all six parent edges (both parents for all three
children paths) must exist. The earlier fixture silently dropped every mother
edge, which made every kinship distance wrong even though the node list looked
complete.

---

## 2. The page

**Route:** `/dashboard/time-machine` (added to the dashboard dock).
**Data:** `frontend/public/time-machine/timeline.json`, read on the server at
request time. The page shows a "timeline has not been generated yet" card with
the exact command if the file is missing.

```
frontend/
├── app/dashboard/time-machine/page.tsx        server component, loads the JSON
├── components/time-machine/time-machine-client.tsx   all state + layout
├── components/time-machine/audience-panel.tsx        one side of the split
├── lib/time-machine.ts                        types + derived helpers
└── public/time-machine/timeline.json          generated, committed
```

### Layout

| Region | What it shows |
|---|---|
| Left | Item list (with capture-year stale-leak badge), "World at `<year>`" counters |
| Centre | Item header, subject/unconfirmed/trustee chips, year scrubber, KPI strip, split panels, verdict banner, capture-time audit table |
| Right | Capture-time totals for all six policies, legend, computed scenarios |

### What is computed, not hardcoded

- **Default item** — the item with the most stale leaks at its own capture year
  (currently `item_sarah_home_2018`, 4 recipients).
- **Scenarios** — discovered by scanning `audience_timeline`, so a button can
  never point at a year where the two policies actually agree:
  1. *The ex-spouse who was never removed* — worst leak at capture time.
  2. *Safe on the day, wrong in a later year* — an item captured clean that the
     static graph leaks later (the photo-taken-before-the-divorce case).
  3. *A guess can only add review work* — the unconfirmed-face case, with the
     decision notes that explain each person sent to review.
- **World counters** — alive people, active marriages, closed marriages,
  consent opt-outs, rebuilt from the event stream for the selected year.
- **KPI strip** — static leaks, our leaks, over-sharing prevented, coverage and
  review load for the selected year.
- **Audit table** — the six capture-time decisions, including the notes each
  policy emitted.

### Verified interaction (headless Chrome, 1600×1200)

```
default item   Sarah's new home      delivery 2018
static panel   4 over-shared → Arthur, David, Eleanor, Robert
ours           No over-sharing

scenario 0     2018  4 over-shared
scenario 1     2017  1 over-shared (Sarah) — captured 2014, delivered 2017
scenario 2     2019  1 over-shared (stale) + Emma/Lucas to review
console errors none
```

### The stale baseline, stated precisely

`kinship_bounded_stale` is a graph **built once and never updated**:

- relationships never expire (a divorce is invisible),
- household moves are ignored,
- but people still age, die, and opt out, because those are attributes any
  ReBAC system re-reads.

That choice is deliberate and honest: it isolates *kinship staleness* as the
variable under test. It also means the opt-out and death moments do **not** show
a leak in the static panel — both policies honour consent and mortality. The
death story is therefore a reachability/intended-audience story, not a leak
story, and the page says so rather than manufacturing red names.

---

## 3. Running it

```powershell
# Regenerate the exact file the dashboard serves (also: npm run timeline)
python -m simulation.run_sim --out frontend/public/time-machine/timeline.json --print-summary

# Frontend checks
docker compose exec -T frontend sh -lc "cd /app && npm run lint && npm run typecheck"

# Open it
start http://localhost:1111/dashboard/time-machine
```

### Tests run for this phase

| Suite | Result |
|---|---|
| `python -m unittest simulation.tests.test_simulation` | **22 passed** |
| graph-service `pytest tests` | **85 passed** |
| backend `pytest tests` | **22 passed** |
| frontend `eslint` + `tsc --noEmit` | clean |
| headless-Chrome smoke of the page | pass, no console errors |

The simulator suite includes a drift guard: if
`frontend/public/time-machine/timeline.json` no longer matches a fresh
`build_timeline(vance_family())`, the tests fail.

---

## Limitations

1. ~~**No graph visualisation yet.**~~ **Done:** the D3 force graph and
   event-aware slider are at `/dashboard/time-machine/graph`, over the same
   `timeline.json`. See [Phase 2](./TIME_MACHINE_PHASE_2.md).
2. **One fixture.** The page demonstrates the Vance family. The synthetic
   generator exists but is not wired into the page.
3. **Ground truth is still modelled** (Phase 0 limitation 2) and **biometric
   uncertainty is still injected by hand** (limitation 3). Phase 1 does not
   change the science, only the evidence surface.
4. **Dev-server quirk.** Turbopack occasionally serves a stale module graph
   after a burst of edits; `docker compose restart frontend` clears it. Treat a
   missing UI change as a reload problem before treating it as a bug.

# Time Machine — Phase 2 Implementation

**Status:** complete (D3 temporal graph + event slider)
**Last updated:** 2026-12-02
**Related:** [Project concept](../deliverables/PROJECT_CONCEPT.md) ·
[Phase 0](./TIME_MACHINE_PHASE_0.md) · [Phase 1](./TIME_MACHINE_PHASE_1.md)

---

## What Phase 2 delivers

Phase 1 showed the split-screen as text and chips. Phase 2 makes the family
graph itself temporal and scrubbable:

1. **A D3 force graph** at `/dashboard/time-machine/graph`, laid out from the
   same `timeline.json` the split-screen reads.
2. **A year slider** that walks the family through marriage, divorce, a
   household move, a consent opt-out, and a death.
3. **A release lens** that colours the graph by the selected item's audience at
   the selected snapshot: temporal auto-release, review, and stale-ReBAC leaks.
4. **Revocation receipts** and a death-quorum gate in the side panel.

Nothing on the graph is hand-entered. Node positions come from the generated
relationship list; event state is replayed from the generated event stream;
audience rings come from the generated `audience_timeline`.

---

## 1. The graph

**Route:** `/dashboard/time-machine/graph`
**Data:** `frontend/public/time-machine/timeline.json` (server-read)
**Renderer:** SVG with `d3-force` for the layout

```
frontend/
├── app/dashboard/time-machine/graph/page.tsx         server component
├── components/time-machine/family-graph-client.tsx   graph + slider + panels
└── lib/time-machine-server.ts                        shared server loader
```

### Layout

The layout is computed after hydration, then held stable while the year moves.
That keeps server and client markup identical and avoids re-running the force
simulation on every slider tick.

- `PARENT_OF` edges pull children below parents.
- `MARRIED_TO` edges pull partners together.
- A weak `forceY` keeps generations on their bands.
- Nodes are clamped to the viewBox, so no one leaves the canvas.

### What the year changes

The graph replays the same event stream the audience engine uses:

| Year move | Graph change |
|---|---|
| before a birth | the person is absent |
| after a death | the person is faded, marked `deceased` |
| after a divorce | the marriage edge is gone from the temporal graph |
| after an opt-out | the person is marked `consent revoked` |
| after a move | the node takes the new household colour |

The **Show static-ReBAC ghosts** toggle keeps the closed marriage edge as a
dashed red line labelled `static still grants`. That is the failure mode the
project measures: the temporal graph has closed the edge, but the baseline never
forgets it.

### Release lens

The right panel selects any item from the timeline. At a year at or after its
capture date, three computed audiences are drawn as rings:

| Ring | Meaning |
|---|---|
| solid green | `kinship_bounded` auto-release |
| dashed amber + `?` badge | `kinship_bounded_review` |
| solid rose + `!` badge | `kinship_bounded_stale_leaks` |

The ring is a view over `audience_timeline`, not a separate calculation, so the
graph cannot disagree with the split-screen.

---

## 2. Events, revocation, and the death gate

### Revocation ledger

Every `DIVORCE`, `MOVE`, `OPT_OUT`, `MARRIAGE`, and `DEATH` at or before the
selected snapshot is listed with its computed effect. A **key epoch** counter
starts at 1 and bumps for each divorce, opt-out, or death. The page says
explicitly that it models the receipt and does not perform real encryption.

### Pulse animation

When the selected snapshot is the first one after an event, the affected node
gets an animated ring. The graph therefore shows a divorce on both partners, a
consent revocation on the opting-out person, and a death on the deceased person.

### Death-quorum gate

When a death is in the ledger, the panel finds the deceased person's item with
the most named trustees, computes a majority quorum from that trustee list, and
shows the named trustees. This is deliberately labelled as a demo gate: the
simulator does not collect signatures, and the page says so instead of
inventing signed counts.

---

## 3. Verified interaction

Headless Chrome, 1600×1200, no console or page errors:

```text
default item        Sarah's new home
default year        2018
default stale leak  Arthur Vance, David Vance, Eleanor Vance, Robert Vance

2014                0 stale edges, key epoch 01, no death
2015                0 stale edges
2017                1 stale edge, key epoch 02 (divorce)
2020                1 stale edge, key epoch 03 (opt-out)
2022                1 stale edge, key epoch 04 (death), trustee gate open
2026                1 stale edge, key epoch 04

event buttons       Divorce 2016 → 2017
                    Consent opt-out 2019 → 2020
                    Death 2021 → 2022

play                advances one snapshot per 900 ms and stops at the end
graph nodes         10 people, no node overflow outside the SVG
```

The split-screen page now links to the graph, and the graph links back.

---

## 4. Running it

```powershell
# The graph and split-screen share this file.
npm run timeline

# Frontend checks
docker compose exec -T frontend sh -lc "cd /app && npm run lint && npm run typecheck"

# Open the graph
start http://localhost:1111/dashboard/time-machine/graph
```

`d3@7` and `@types/d3` were added to the frontend package.

### Checks run for this phase

| Check | Result |
|---|---|
| frontend `eslint` | clean |
| frontend `tsc --noEmit` | clean |
| graph route HTTP | 200 |
| split-screen route HTTP | 200, contains graph link |
| headless-Chrome interaction smoke | pass, no console/page errors |

---

## Limitations

1. **The graph is a view, not a second policy engine.** It replays the event
   stream and reads the generated snapshots. The measured policy is still
   `simulation/audience.py`; that is intentional.
2. **The death-quorum gate is presentational.** It computes the named trustee
   set and majority threshold from the generated item, but signature collection
   is not simulated. The live quorum API is a separate Sprint 5 feature.
3. **The animation is illustrative, not cryptographic.** The key epoch and
   revocation receipt explain the idea; no key material is derived or rotated
   in this page.
4. **One fixture.** The Vance family is still the demo. The synthetic-family
   sweep belongs with the evaluation harness, not this page.

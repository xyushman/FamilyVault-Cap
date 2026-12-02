# FamilyVault — Project Concept

**Status:** working thesis (capstone + paper framing)
**Last updated:** 2026-12-02

---

## Thesis

> **The hard problem in family media is not recognising relatives. It is deciding who is allowed to receive a memory, and proving the system got that right.**

FamilyVault is a **kinship-bounded release controller** for multi-generational family media and records. It computes an audience for every item from the family graph, the item's privacy tier, and each person's consent, then either releases it to exactly that audience or sends it to a human. Face recognition is one input to the identity gate, not the product.

Working title: *Kinship-Bounded Release: Preventing Over-Sharing in Multi-Generational Family Media.*

---

## Problem

A joint family is not a flat contact list. It is an asymmetric graph with:

- **Different views** — your *Mama* and your *Tauji* are related to you differently.
- **Sensitivity** — medical records, wills, old conflicts, minors, deceased members.
- **Time** — marriages end, people die, children grow up, consent changes.
- **All-or-nothing tools** — WhatsApp groups and shared drives cannot express "share with the right people only."

Families therefore choose between **over-sharing** (send to the 200-person clan group) and **under-sharing** (keep it on one phone). Neither is correct, and neither is auditable.

---

## Gap

Existing systems solve adjacent problems:

- Face recognition is a commodity (ArcFace, AdaFace, MagFace, SCRFD).
- Relationship-based access control (ReBAC) exists (Fong 2011; Google Zanzibar).
- Family-photo privacy has been studied, but not as a **release-control** problem over a **temporal kinship graph** with a **biometric gate**.

What has not been evaluated is the composition: *how a probabilistic face matcher feeds a deterministic kinship/consent policy, and what that costs in over-sharing and human review.* That composition is the contribution.

---

## Hypothesis (falsifiable)

> At a fixed human-review budget, kinship-bounded release reduces wrong-recipient exposure to near zero compared with flat clan sharing and identity-only routing, without reducing coverage of the intended audience.

The word *near* matters. The controller cannot be perfect when its inputs are wrong; the experiment must therefore couple **biometric error** to **privacy breaches**.

---

## Mechanism — three gates

Every item passes through:

```
media / record
      │
      ▼
GATE 1 — IDENTITY     Who is in this?        face match ≥ τ, multi-sample bank
      │
      ▼
GATE 2 — AUDIENCE     Who is this for?       temporal kinship graph + privacy tier
      │
      ▼
GATE 3 — CONSENT      Who is allowed?        opt-outs, minors, trustees, time locks
      │
      ▼
all confident? ── yes ─► release to the computed audience
              └─ no  ─► human review queue (never dropped)
```

Gate 2 is the part the current demo under-uses: the family tree must become the **routing table**, not a drawing.

### Audience by tier

| Tier | Audience |
|---|---|
| `JOINT_CLAN` | clan members within `k` kinship hops of a confirmed subject |
| `NUCLEAR_HOUSEHOLD` | members of the subjects' households |
| `PRIVATE_STRICT` | the subjects themselves plus named trustees |

"Household" and "kinship" are evaluated **at delivery time**, not capture time. A 2018 photo has a different audience in 2015, 2018, and 2022.

### Guarantees

| Property | Meaning | Enforcement |
|---|---|---|
| **Soundness** | The system never auto-releases to someone outside the correct audience | Unknown or unconfirmed faces can route an item to review but can never *widen* the audience |
| **Coverage** | Everyone who should receive it eventually does | Unresolved cases go to review, never silently dropped |

### The technical crux

> **A biometric false-accept can become a privacy breach.**

If a stranger is falsely matched to Arthur and the router sends Arthur's medical letter to "Arthur," the face model's error rate has become an access-control violation. The soundness rule above contains this, but the containment must be measured. That is the experiment.

---

## Contributions

1. **A release controller** that composes a temporal kinship graph, privacy tiers, and consent into a per-item audience and a human-review split.
2. **A soundness rule** for probabilistic identity inputs feeding deterministic access control: *uncertainty may add review work, never reach.*
3. **An evaluation harness** comparing five policies (flat clan, identity-only, household-only, role ACL, kinship-bounded) on over-sharing, coverage, review load, and breach-vs-false-accept rate.
4. **A reproducible demo** — a temporal "Time Machine" family graph and a split-screen stale-ReBAC vs kinship-bounded leak comparison, both driven by one `timeline.json`.

Honest positioning: this is an **applied systems + security** contribution, not a new recognition algorithm. It does not claim to invent ReBAC.

---

## Evaluation plan

### Baselines

| Policy | What it does | Expected failure |
|---|---|---|
| Flat clan | send to everyone | massive over-sharing |
| Identity-only | matched person + immediate ties | over-shares private items |
| Household-only | uploader's household | under-shares clan items |
| Role ACL | admin/editor/viewer | ignores kinship entirely |
| Stale ReBAC | kinship, but edges never expire | leaks after divorce/death |
| **Kinship-bounded** | temporal + tier + consent | the proposed policy |

### Metrics

- **Over-share rate (OSR)** — items auto-delivered to ≥1 recipient outside ground truth.
- **Coverage** — share of the ground-truth audience reached (auto + review).
- **Auto-release precision** — correct auto-releases / all auto-releases.
- **Review load** — share of candidates needing a human.
- **Breach-vs-FAR curve** — over-share as a function of injected face false-accept rate.
- **Latency / throughput** — per-item routing cost.

### Two-part evidence

1. **Component** — characterise the face model on public benchmarks (LFW, CFP-FP, AgeDB-30, TinyFace, IJB-C) so accuracy claims do not depend on ten private portraits.
2. **System** — simulate families (3–4 generations, 2–8 households, 10–500 people) with ground-truth consent and event streams, then run every policy. This scales to thousands of trials.

The ten Vance identities are the **live demo**, not the scientific evidence.

### Ablations

Drop the consent gate; drop the audience gate; vary the identity threshold τ; vary the kinship-distance bound; vary family size and generation depth.

---

## Scope

**In**

- Identity gate: pretrained models, multi-sample bank, quality gate, τ sweep.
- Temporal kinship audience over Neo4j.
- Consent gate: opt-outs, per-item exclusions, minors, trustees.
- Conservative controller, soundness rule, review queue, audit trail.
- Simulated-family evaluation + real-face live demo.

**Out (stated, not faked)**

- Liveness / anti-spoofing.
- Beating state-of-the-art recognition.
- Video/audio understanding.
- Production multi-tenancy.
- Training a model from scratch.

Naming non-goals is a strength; it shows scoping judgment.

---

## Threats to validity

- Simulated families may not capture real kinship complexity.
- Ground-truth consent is modelled, not observed.
- The real face bank is small, so it supports the demo only.
- Kinship data errors can cause under-sharing; review mitigates but does not eliminate this.

---

## Milestones

| Week | Deliverable |
|---|---|
| 1 | This concept + formal policy spec |
| 2 | Temporal graph + simulator + audience engine |
| 3 | Split-screen comparator + audit log |
| 4 | Family-graph scale experiments + baselines |
| 5 | Face FAR → breach experiment |
| 6 | Time-slider demo |
| 7 | Report, figures, threats to validity |
| 8 | Demo script + rehearsal |

---

## One-sentence version

> We built a release controller that computes who a family memory is for, proves it never over-shares to anyone else, and measures what that safety costs.

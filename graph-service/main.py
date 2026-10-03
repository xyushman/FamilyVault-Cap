from fastapi import FastAPI, HTTPException

from db import get_driver, NEO4J_DATABASE, run_schema_init
from schemas import PersonIn
import kinship

app = FastAPI(title="FamilyVault Graph Service")


@app.on_event("startup")
def startup():
    run_schema_init()


@app.get("/health")
def health():
    return {"status": "ok", "service": "graph-service"}


@app.post("/api/graph/person")
def create_person(person: PersonIn):
    """
    Creates or updates a :Person node carrying every field the tree
    contract's node.data object needs, plus clan_id/clan_name and an
    optional pinned canvas position. person_id MUST be the same UUID as
    users.id in Postgres -- called by Runeet's seed script / signup flow,
    never generates its own ID.
    """
    driver = get_driver()

    def _create(tx):
        result = tx.run(
            """
            MERGE (p:Person {id: $id})
            SET p.full_name        = $full_name,
                p.role              = $role,
                p.relation_to_head  = $relation_to_head,
                p.generation        = $generation,
                p.gender            = $gender,
                p.birth_date        = $birth_date,
                p.is_living         = $is_living,
                p.avatar_url        = $avatar_url,
                p.nuclear_household = $nuclear_household,
                p.clan_id           = $clan_id,
                p.clan_name         = $clan_name,
                p.position_x        = $position_x,
                p.position_y        = $position_y,
                p.gotra              = $gotra
            RETURN p.id AS id
            """,
            id=person.person_id,
            full_name=person.full_name,
            role=person.role,
            relation_to_head=person.relation_to_head,
            generation=person.generation,
            gender=person.gender,
            birth_date=person.birth_date,
            is_living=person.is_living,
            avatar_url=person.avatar_url,
            nuclear_household=person.nuclear_household,
            clan_id=person.clan_id,
            clan_name=person.clan_name,
            position_x=person.position_x,
            position_y=person.position_y,
            gotra=person.gotra,
        )
        return result.single()

    with driver.session(database=NEO4J_DATABASE) as session:
        # execute_write guarantees the write is actually committed before
        # this returns -- session.run() alone does not.
        record = session.execute_write(_create)

    if record is None:
        raise HTTPException(status_code=500, detail=f"Failed to create person {person.person_id}")

    return {"status": "created", "id": record["id"]}


@app.post("/api/graph/relationship")
def create_relationship(
    parent_id: str = None,
    child_id: str = None,
    spouse_a: str = None,
    spouse_b: str = None,
):
    driver = get_driver()

    def _create_parent(tx):
        # Sprint 3 (Riya): paradox / ancestry-cycle validation, run inside
        # the same transaction as the write so there's no race between
        # checking and creating.
        if parent_id == child_id:
            raise ValueError("A person cannot be their own parent.")

        check = tx.run(
            """
            MATCH (parent:Person {id: $pid}), (child:Person {id: $cid})
            RETURN parent.birth_date AS parentBirthDate,
                   child.birth_date  AS childBirthDate,
                   exists((child)-[:PARENT_OF*1..20]->(parent)) AS wouldCreateCycle
            """,
            pid=parent_id, cid=child_id,
        ).single()

        if check is None:
            return None  # one or both nodes don't exist -- 404 path below

        if check["wouldCreateCycle"]:
            raise ValueError(
                f"Cannot make {parent_id} the parent of {child_id}: "
                f"{child_id} is already an ancestor of {parent_id} -- "
                "this would create a cycle in the family tree."
            )

        parent_dob, child_dob = check["parentBirthDate"], check["childBirthDate"]
        if parent_dob and child_dob and child_dob <= parent_dob:
            raise ValueError(
                f"Cannot make {parent_id} the parent of {child_id}: "
                f"child's birth_date ({child_dob}) is not after "
                f"parent's birth_date ({parent_dob})."
            )

        result = tx.run(
            "MATCH (a:Person {id: $pid}), (b:Person {id: $cid}) "
            "MERGE (a)-[:PARENT_OF]->(b) "
            "RETURN a.id AS parent, b.id AS child",
            pid=parent_id, cid=child_id,
        )
        return result.single()

    def _create_spouse(tx):
        # A person can't marry their own ancestor or descendant.
        check = tx.run(
            """
            MATCH (a:Person {id: $a}), (b:Person {id: $b})
            RETURN exists((a)-[:PARENT_OF*1..20]->(b)) OR
                   exists((b)-[:PARENT_OF*1..20]->(a)) AS wouldBeParadox
            """,
            a=spouse_a, b=spouse_b,
        ).single()

        if check is None:
            return None

        if check["wouldBeParadox"]:
            raise ValueError(
                f"Cannot marry {spouse_a} and {spouse_b}: "
                "one is a direct ancestor/descendant of the other."
            )

        result = tx.run(
            "MATCH (a:Person {id: $a}), (b:Person {id: $b}) "
            "MERGE (a)-[:MARRIED_TO]-(b) "
            "RETURN a.id AS spouseA, b.id AS spouseB",
            a=spouse_a, b=spouse_b,
        )
        return result.single()

    with driver.session(database=NEO4J_DATABASE) as session:
        if parent_id and child_id:
            try:
                record = session.execute_write(_create_parent)
            except ValueError as exc:
                raise HTTPException(status_code=409, detail=str(exc))
            if record is None:
                # The MATCH found no such parent and/or child -- meaning
                # at least one Person node doesn't exist yet. Fail loudly
                # instead of returning a "created" status Neo4j never
                # confirmed.
                raise HTTPException(
                    status_code=404,
                    detail=(
                        f"Cannot link parent {parent_id} -> child {child_id}: "
                        "one or both Person nodes do not exist in the graph."
                    ),
                )
            return {"status": "created", "type": "PARENT_OF", "from": parent_id, "to": child_id}

        if spouse_a and spouse_b:
            try:
                record = session.execute_write(_create_spouse)
            except ValueError as exc:
                raise HTTPException(status_code=409, detail=str(exc))
            if record is None:
                raise HTTPException(
                    status_code=404,
                    detail=(
                        f"Cannot link spouses {spouse_a} <-> {spouse_b}: "
                        "one or both Person nodes do not exist in the graph."
                    ),
                )
            return {"status": "created", "type": "MARRIED_TO", "a": spouse_a, "b": spouse_b}

    raise HTTPException(
        status_code=400,
        detail="Provide either parent_id+child_id or spouse_a+spouse_b",
    )


@app.get("/api/graph/tree")
def get_tree(person_id: str, max_depth: int = 4):
    """Returns {endpoint, clan_id, clan_name, nodes, edges} exactly per
    contracts/graph-tree-response.json."""
    tree = kinship.get_family_tree_graph(person_id, max_depth=max_depth)
    if tree is None:
        raise HTTPException(status_code=404, detail=f"Person {person_id} not found in graph")
    return tree


@app.get("/api/graph/persons")
def list_persons():
    """Lists every Person node currently in the graph (id + full_name).
    Backs the Sprint 3 UUID-sync verification script, and doubles as a
    quick sanity-check for Runeet/Ayush without needing direct DB access."""
    driver = get_driver()

    def _read(tx):
        result = tx.run(
            "MATCH (p:Person) RETURN p.id AS id, p.full_name AS full_name "
            "ORDER BY p.full_name"
        )
        return [{"id": r["id"], "full_name": r["full_name"]} for r in result]

    with driver.session(database=NEO4J_DATABASE) as session:
        persons = session.execute_read(_read)

    return {"count": len(persons), "persons": persons}


@app.get("/api/graph/kinship")
def get_kinship(person_a: str, person_b: str, max_depth: int = 8):
    result = kinship.get_kinship_path(person_a, person_b, max_depth=max_depth)
    if result is None:
        raise HTTPException(
            status_code=404,
            detail=(
                f"No path found between {person_a} and {person_b} "
                "(or one/both do not exist in the graph)"
            ),
        )
    return result


# ---------------------------------------------------------------------------
# Sprint 4 — Deliverable 5 (Riya)
# Path-parameterized rich kinship endpoint.
# Output contract consumed by Anushka's KinshipPathGlow (D6).
# ---------------------------------------------------------------------------
@app.get("/api/graph/kinship/{from_id}/{to_id}")
def get_kinship_rich(from_id: str, to_id: str, max_depth: int = 8):
    """Sprint 4 D5 (Riya) — returns the shortest ancestral/marital traversal
    path between two clan members with:
      - kinship_label: Indian cultural term (Chacha, Tauji, Mama, Bua, Masi)
        or a generic hop-based fallback.
      - path_node_ids: ordered list of Person UUIDs along the path, consumed
        by Anushka's KinshipPathGlow to highlight the glowing SVG route on
        the React Flow canvas.
      - path_edges: ordered list of {source, target, rel_type} dicts.
      - from_node / to_node: minimal node metadata.
    """
    result = kinship.get_kinship_path_rich(from_id, to_id, max_depth=max_depth)
    if result is None:
        raise HTTPException(
            status_code=404,
            detail=(
                f"No path found between {from_id} and {to_id} "
                "(or one/both Person nodes do not exist in the graph)"
            ),
        )
    return result
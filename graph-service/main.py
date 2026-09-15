from fastapi import FastAPI, HTTPException

from db import get_driver, NEO4J_DATABASE, run_schema_init
import kinship

app = FastAPI(title="FamilyVault Graph Service")


@app.on_event("startup")
def startup():
    run_schema_init()


@app.get("/health")
def health():
    return {"status": "ok", "service": "graph-service"}


@app.post("/api/graph/person")
def create_person(person_id: str, name: str):
    """
    Creates or updates a :Person node. person_id MUST be the same UUID as
    users.id in Postgres — called by Runeet's seed script / signup flow,
    never generates its own ID.
    """
    driver = get_driver()

    def _create(tx):
        result = tx.run(
            "MERGE (p:Person {id: $id}) "
            "SET p.name = $name "
            "RETURN p.id AS id",
            id=person_id, name=name,
        )
        return result.single()

    with driver.session(database=NEO4J_DATABASE) as session:
        # execute_write wraps this in a managed transaction that only
        # returns once the write is actually committed. session.run()
        # alone does NOT guarantee that — it's lazy and only commits once
        # the result is consumed, which is the bug that caused every
        # "created" person to silently not exist.
        record = session.execute_write(_create)

    if record is None:
        # MERGE ... RETURN always produces a row on success, so landing
        # here means the write genuinely failed — fail loudly instead of
        # returning a hardcoded "created" dict that Neo4j never confirmed.
        raise HTTPException(status_code=500, detail=f"Failed to create person {person_id}")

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
        result = tx.run(
            "MATCH (a:Person {id: $pid}), (b:Person {id: $cid}) "
            "MERGE (a)-[:PARENT_OF]->(b) "
            "RETURN a.id AS parent, b.id AS child",
            pid=parent_id, cid=child_id,
        )
        return result.single()

    def _create_spouse(tx):
        result = tx.run(
            "MATCH (a:Person {id: $a}), (b:Person {id: $b}) "
            "MERGE (a)-[:MARRIED_TO]-(b) "
            "RETURN a.id AS spouseA, b.id AS spouseB",
            a=spouse_a, b=spouse_b,
        )
        return result.single()

    with driver.session(database=NEO4J_DATABASE) as session:
        if parent_id and child_id:
            record = session.execute_write(_create_parent)
            if record is None:
                # The MATCH found no such parent and/or child, meaning at
                # least one Person node doesn't exist yet. The earlier
                # code returned {"status": "created", ...} unconditionally
                # here too — a second copy of the same "assume success"
                # bug, just triggered by a failed MATCH instead of a lazy
                # write. Surface it instead of hiding it.
                raise HTTPException(
                    status_code=404,
                    detail=(
                        f"Cannot link parent {parent_id} -> child {child_id}: "
                        "one or both Person nodes do not exist in the graph."
                    ),
                )
            return {"status": "created", "type": "PARENT_OF", "from": parent_id, "to": child_id}

        if spouse_a and spouse_b:
            record = session.execute_write(_create_spouse)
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
    branch = kinship.get_family_branch(person_id, max_depth=max_depth)
    if branch is None:
        raise HTTPException(status_code=404, detail=f"Person {person_id} not found in graph")
    return branch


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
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
                p.position_y        = $position_y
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
    """Returns {endpoint, clan_id, clan_name, nodes, edges} exactly per
    contracts/graph-tree-response.json."""
    tree = kinship.get_family_tree_graph(person_id, max_depth=max_depth)
    if tree is None:
        raise HTTPException(status_code=404, detail=f"Person {person_id} not found in graph")
    return tree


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
from db import get_driver, NEO4J_DATABASE


def _node_to_dict(node):
    """Neo4j Node objects aren't JSON-serializable on their own — convert
    to a plain dict (this becomes the 'root' / each ancestor / descendant
    / spouse entry in the /api/graph/tree response)."""
    if node is None:
        return None
    return dict(node)


def get_family_branch(root_person_id: str, max_depth: int = 4):
    """Builds the tree branch rooted at root_person_id — all descendants,
    ancestors, and spouses within max_depth hops. This is the raw data
    consumed by /api/graph/tree.

    NOTE: max_depth is inlined directly into the query text below because
    Neo4j's Cypher does not allow query parameters inside variable-length
    path patterns (e.g. *1..$maxDepth is invalid syntax — the bound must
    be a literal written into the query). max_depth is always an internal
    int (never raw user text), so this is safe from injection. Do NOT
    apply this same inlining pattern to a string parameter.

    Uses *1..max_depth (not *0..max_depth) for ancestors/descendants so
    the root itself isn't duplicated into those lists — it's already
    returned separately as 'root'.
    """
    driver = get_driver()
    max_depth = int(max_depth)  # guard: force int, defends against misuse

    query = f"""
    MATCH (root:Person {{id: $rootId}})
    OPTIONAL MATCH (root)-[:PARENT_OF*1..{max_depth}]->(descendant:Person)
    OPTIONAL MATCH (root)<-[:PARENT_OF*1..{max_depth}]-(ancestor:Person)
    OPTIONAL MATCH (root)-[:MARRIED_TO]-(spouse:Person)
    RETURN root,
           collect(DISTINCT descendant) AS descendants,
           collect(DISTINCT ancestor)   AS ancestors,
           collect(DISTINCT spouse)     AS spouses
    """

    def _read(tx):
        result = tx.run(query, rootId=root_person_id)
        return result.single()

    with driver.session(database=NEO4J_DATABASE) as session:
        record = session.execute_read(_read)

    # MATCH (root:Person {id: $rootId}) with no match returns no rows at
    # all, so record itself is None when the person doesn't exist.
    if record is None or record["root"] is None:
        return None

    return {
        "root": _node_to_dict(record["root"]),
        "ancestors": [_node_to_dict(n) for n in record["ancestors"] if n is not None],
        "descendants": [_node_to_dict(n) for n in record["descendants"] if n is not None],
        "spouses": [_node_to_dict(n) for n in record["spouses"] if n is not None],
    }


def get_kinship_path(person_a: str, person_b: str, max_depth: int = 8):
    """Shortest path (in hops) between two people through PARENT_OF or
    MARRIED_TO edges, used by /api/graph/kinship. Same *N..N inlining
    rule as get_family_branch applies here."""
    driver = get_driver()
    max_depth = int(max_depth)

    query = f"""
    MATCH (a:Person {{id: $personA}}), (b:Person {{id: $personB}})
    MATCH path = shortestPath((a)-[:PARENT_OF|MARRIED_TO*0..{max_depth}]-(b))
    RETURN length(path) AS pathLength
    """

    def _read(tx):
        result = tx.run(query, personA=person_a, personB=person_b)
        return result.single()

    with driver.session(database=NEO4J_DATABASE) as session:
        record = session.execute_read(_read)

    if record is None or record["pathLength"] is None:
        return None

    path_length = record["pathLength"]
    return {"pathLength": path_length, "label": _label_for_path_length(path_length)}


def _label_for_path_length(path_length: int) -> str:
    if path_length == 0:
        return "self"
    if path_length == 1:
        return "parent/child (1 gen)"
    return f"ancestor/descendant ({path_length} gen)"
from db import get_driver, NEO4J_DATABASE

FAMILY_MEMBER_TYPE = "familyMember"

# Every field the contract's node.data object requires, with a default
# used whenever a Person node wasn't seeded with that property (e.g.
# older test data created before this schema existed).
PERSON_DATA_DEFAULTS = {
    "role": "MEMBER",
    "relation_to_head": "EXTENDED",
    "generation": 1,
    "gender": None,
    "birth_date": None,
    "is_living": True,
    "avatar_url": None,
    "nuclear_household": None,
}

GEN_Y_BASE = 50
GEN_Y_STEP = 200
X_BASE = 200
X_STEP = 220


def _slug(full_name):
    """First-name-lowercase slug used to build readable edge ids, e.g.
    'Arthur Vance' -> 'arthur' (mirrors e_arthur_eleanor_spouse style)."""
    if not full_name:
        return "unknown"
    return full_name.strip().split()[0].lower()


def _unique_edge_id(source_slug, target_slug, rel_word, source_id, target_id, used_ids):
    """Readable id by default (e.g. e_arthur_eleanor_spouse). If two edges
    would produce the same slug -- e.g. test fixtures named 'Test Grandpa'
    / 'Test Father' / 'Test Child' all slug to 'test' -- disambiguate with
    a short fragment of the actual node ids so every edge id stays
    unique, since React Flow keys edges by id."""
    base = f"e_{source_slug}_{target_slug}_{rel_word}"
    if base not in used_ids:
        used_ids.add(base)
        return base
    disambiguated = f"{base}_{source_id[:4]}{target_id[:4]}"
    used_ids.add(disambiguated)
    return disambiguated


def _build_nodes(person_nodes):
    """Turns raw Neo4j Person nodes into contract-shaped React Flow node
    dicts, auto-laying out anyone without a stored position_x/position_y."""
    prepared = []
    for n in person_nodes:
        props = dict(n)
        data = {"full_name": props.get("full_name") or props.get("name") or "Unknown"}
        for key, default in PERSON_DATA_DEFAULTS.items():
            data[key] = props.get(key, default)
        prepared.append({
            "id": props["id"],
            "data": data,
            "generation": data["generation"],
            "pos_x": props.get("position_x"),
            "pos_y": props.get("position_y"),
            "clan_id": props.get("clan_id"),
            "clan_name": props.get("clan_name"),
        })

    by_generation = {}
    for p in prepared:
        by_generation.setdefault(p["generation"], []).append(p)

    for generation, siblings in by_generation.items():
        next_x = X_BASE
        for p in siblings:
            if p["pos_x"] is None or p["pos_y"] is None:
                p["pos_x"] = next_x
                p["pos_y"] = GEN_Y_BASE + (generation - 1) * GEN_Y_STEP
            next_x += X_STEP

    nodes = []
    name_by_id = {}
    clan_id = clan_name = None
    for p in prepared:
        name_by_id[p["id"]] = p["data"]["full_name"]
        clan_id = clan_id or p["clan_id"]
        clan_name = clan_name or p["clan_name"]
        nodes.append({
            "id": p["id"],
            "type": FAMILY_MEMBER_TYPE,
            "data": p["data"],
            "position": {"x": p["pos_x"], "y": p["pos_y"]},
        })

    return nodes, name_by_id, clan_id, clan_name


def get_family_tree_graph(root_person_id: str, max_depth: int = 4):
    """Builds the {endpoint, clan_id, clan_name, nodes, edges} payload for
    /api/graph/tree, matching contracts/graph-tree-response.json exactly.

    NOTE: max_depth is inlined directly into the query text (not bound as
    a parameter) because Neo4j's Cypher does not allow a parameter inside
    a variable-length path pattern (*1..$maxDepth is invalid syntax).
    max_depth is always an internal int, never raw user text, so this is
    safe. Do NOT apply this same inlining to a string parameter.
    """
    driver = get_driver()
    max_depth = int(max_depth)

    branch_query = f"""
    MATCH (root:Person {{id: $rootId}})
    OPTIONAL MATCH (root)-[:PARENT_OF*1..{max_depth}]->(descendant:Person)
    OPTIONAL MATCH (root)<-[:PARENT_OF*1..{max_depth}]-(ancestor:Person)
    OPTIONAL MATCH (root)-[:MARRIED_TO]-(spouse:Person)
    RETURN root,
           collect(DISTINCT descendant) AS descendants,
           collect(DISTINCT ancestor)   AS ancestors,
           collect(DISTINCT spouse)     AS spouses
    """

    def _read_branch(tx):
        result = tx.run(branch_query, rootId=root_person_id)
        return result.single()

    with driver.session(database=NEO4J_DATABASE) as session:
        record = session.execute_read(_read_branch)

    # MATCH (root:Person {id: $rootId}) with no match returns no rows,
    # so record itself is None when the person doesn't exist.
    if record is None or record["root"] is None:
        return None

    raw_nodes = (
        [record["root"]]
        + [n for n in record["descendants"] if n is not None]
        + [n for n in record["ancestors"] if n is not None]
        + [n for n in record["spouses"] if n is not None]
    )

    seen = set()
    unique_person_nodes = []
    for n in raw_nodes:
        pid = n["id"]
        if pid not in seen:
            seen.add(pid)
            unique_person_nodes.append(n)

    ids = [n["id"] for n in unique_person_nodes]

    # Directed match returns each relationship exactly once, in whichever
    # direction it was originally MERGEd in (parent->child, or
    # spouse_a->spouse_b) -- no duplicate edges to de-dupe afterward.
    edges_query = """
    MATCH (a:Person)-[r:PARENT_OF|MARRIED_TO]->(b:Person)
    WHERE a.id IN $ids AND b.id IN $ids
    RETURN a.id AS source, b.id AS target, type(r) AS relType
    """

    def _read_edges(tx):
        result = tx.run(edges_query, ids=ids)
        return list(result)

    with driver.session(database=NEO4J_DATABASE) as session:
        edge_rows = session.execute_read(_read_edges)

    nodes, name_by_id, clan_id, clan_name = _build_nodes(unique_person_nodes)

    edges = []
    used_edge_ids = set()
    for row in edge_rows:
        rel_type = row["relType"]
        rel_word = "child" if rel_type == "PARENT_OF" else "spouse"
        source_slug = _slug(name_by_id.get(row["source"]))
        target_slug = _slug(name_by_id.get(row["target"]))
        edge_id = _unique_edge_id(
            source_slug, target_slug, rel_word, row["source"], row["target"], used_edge_ids
        )
        edge = {
            "id": edge_id,
            "source": row["source"],
            "target": row["target"],
            "label": rel_type,
            "type": "smoothstep",
        }
        if rel_type == "MARRIED_TO":
            edge["animated"] = False
        edges.append(edge)

    return {
        "endpoint": "GET /api/graph/tree",
        "clan_id": clan_id,
        "clan_name": clan_name,
        "nodes": nodes,
        "edges": edges,
    }


def get_kinship_path(person_a: str, person_b: str, max_depth: int = 8):
    """Shortest path (in hops) between two people through PARENT_OF or
    MARRIED_TO edges, used by /api/graph/kinship. Unaffected by the tree
    contract change above."""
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
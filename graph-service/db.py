"""
Neo4j connection handler — FamilyVault Graph Service
Owner: Riya | Sprint 1

Single shared driver instance. Riya's Sprint 2 endpoints (shortestPath,
/api/graph/tree) should import `get_driver()` from this file rather than
opening their own connections.
"""

import os
from neo4j import GraphDatabase
from dotenv import load_dotenv

load_dotenv()

NEO4J_URI = os.getenv("NEO4J_URI")
NEO4J_USERNAME = os.getenv("NEO4J_USERNAME")
NEO4J_PASSWORD = os.getenv("NEO4J_PASSWORD")
NEO4J_DATABASE = os.getenv("NEO4J_DATABASE", "neo4j")

_driver = None


def get_driver():
    global _driver
    if _driver is None:
        if not all([NEO4J_URI, NEO4J_USERNAME, NEO4J_PASSWORD]):
            raise RuntimeError(
                "Missing Neo4j credentials. Check graph-service/.env "
                "(copy from .env.example and fill in real AuraDB values)."
            )
        _driver = GraphDatabase.driver(
            NEO4J_URI, auth=(NEO4J_USERNAME, NEO4J_PASSWORD)
        )
    return _driver


def run_schema_init():
    """Applies init_schema.cypher constraints. Safe to run multiple times
    (uses IF NOT EXISTS), so this can run on every service startup."""
    schema_path = os.path.join(os.path.dirname(__file__), "init_schema.cypher")
    with open(schema_path, "r") as f:
        lines = [l for l in f.read().splitlines() if not l.strip().startswith("//")]
        clean_text = "\n".join(lines)
        statements = [s.strip() for s in clean_text.split(";") if s.strip()]

    driver = get_driver()
    with driver.session(database=NEO4J_DATABASE) as session:
        for statement in statements:
            session.run(statement)


def close_driver():
    global _driver
    if _driver is not None:
        _driver.close()
        _driver = None
"""
FamilyVault Graph Service — FastAPI entrypoint
Owner: Riya | Sprint 1 (scaffolded by Runeet)

Sprint 2: Riya adds /api/graph/tree and shortestPath kinship endpoints here.
"""

from fastapi import FastAPI
from contextlib import asynccontextmanager
from db import run_schema_init, close_driver, get_driver

PORT = 8001


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: apply schema constraints
    run_schema_init()
    yield
    # Shutdown: close the Neo4j driver cleanly
    close_driver()


app = FastAPI(title="FamilyVault Graph Service", lifespan=lifespan)


@app.get("/health")
def health_check():
    """Confirms the service is up and can reach Neo4j."""
    driver = get_driver()
    driver.verify_connectivity()
    return {"status": "ok", "service": "graph-service"}


# Sprint 2 (Riya):
# @app.get("/api/graph/tree")
# def get_family_tree(...): ...
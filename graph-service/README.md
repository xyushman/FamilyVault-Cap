# Graph Service

**Owner:** Riya  
**Stack:** Neo4j AuraDB, Cypher, FastAPI / Python  

## Responsibilities
- Provision Neo4j AuraDB instance.
- Maintain Cypher schema and constraints for `(:Person)`.
- **UUID Invariant**: Ensure all `Person.id` values strictly match PostgreSQL `users.id` (UUID format) from [contracts/schema.sql](../contracts/schema.sql).
- Implement cultural kinship resolution (Chacha, Mama, Bua, Gotra) and biological paradox validation.
- Publish and maintain [contracts/graph-tree-response.json](../contracts/graph-tree-response.json) to unblock frontend tree canvas development.

## Getting Started
Refer to [docs/COLLABORATION_PROTOCOL.md](../docs/COLLABORATION_PROTOCOL.md) for branch naming (`feature/riya-*`) and PR conventions.

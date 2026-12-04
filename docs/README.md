# Documentation

Agents and humans start at the repo-root [`AGENTS.md`](../AGENTS.md). This is the map of `docs/`.

| Doc | For |
|-----|-----|
| [../specs/](../specs/) | **what the system does now** - capability specs (empty until the first capability) |
| [PRODUCT.md](PRODUCT.md) | what this is and where it is going |
| [personas.md](personas.md) | who it is for - every spec names one |
| [ARCHITECTURE.md](ARCHITECTURE.md) | how it is built: components, boundaries, deploy |
| [PRINCIPLES.md](PRINCIPLES.md) | engineering principles (top of the hierarchy) |
| [decision-records/](decision-records/) | ADR / BDR - the *why*; index: [adr/README.md](decision-records/adr/README.md) |
| [backlog.md](backlog.md), [backlog-archive.md](backlog-archive.md) | work the repo still owes itself; closed rows |
| [runbooks/](runbooks/) | operational procedures and postmortems |
| [discovery/](discovery/) | raw material per topic, with provenance (never normative) |
| [ideas/](ideas/) | ideas before they earn a spec or a record |
| [standards/](standards/README.md) | knowledge base: Repository Standards and Domain-Driven Hexagon, vendored, digested, turned into rules |
| [conventions.md](conventions.md) | the standard's conventions block, kept verbatim for diffing (the living copy is `AGENTS.md`) |
| [adoption-intake.md](adoption-intake.md), [adoption-assessment.md](adoption-assessment.md), [adoption-provenance.md](adoption-provenance.md) | what the adoption measured, asked and found, and who answered what |
| [facts.example.json](facts.example.json) | the shape of `facts.json` (R4) |

The binding rules load from [`../.claude/rules/`](../.claude/rules/), outside `docs/`.

---
name: pitch
description: Generate 3 fresh, creative feature pitches for VibeScraper with rationale, buildability, and risks. Use when the user asks for ideas, says "let's be creative", wants to explore new mechanics, or when you sense a creative block.
---

# /pitch — three fresh ideas

When invoked, you propose **exactly three** feature ideas and nothing else. Each fits VibeScraper's soul (vertical building, flow management, slow burn) but pushes beyond the 1994 original.

## Format for each pitch

- **One-line hook** — the elevator pitch
- **Why it fits** — how it deepens SimTower, not what new game it becomes
- **Surface area** — which parts of the codebase it touches (rooms/sim/UI/backend)
- **Buildability** — S / M / L rough effort
- **Risks** — what might not land, or become tedious

## Rules

- Don't repeat ideas already listed in CLAUDE.md's "Creative Extensions" section.
- Prefer ideas that work with our existing tech (Vue + Pixi + Fastify + Postgres) without adding heavyweight new deps.
- Avoid generic genre tropes ("skill trees", "loot boxes") unless reinvented meaningfully.
- Favor **emergent** mechanics over scripted ones — things that produce surprising runs.

## After pitching

Ask the user: which (if any) resonate? If they pick one, update CLAUDE.md's roadmap to mark it as planned.

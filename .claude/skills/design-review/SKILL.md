---
name: design-review
description: Review recent UI/Pixi visual work against the project's style guide and flag deviations. Use after a visual change has landed, before marking it done, or when the user asks "does this look good".
---

# /design-review — visual consistency check

Audits recent visual work against `CLAUDE.md`'s **Visual Style Guide** section.

## Checklist

Go through each and note pass/fail with specific file:line references.

### Palette
- Only colors from the defined palette (or declared derivatives) used?
- Gold accent `#f5c451` reserved for highlights — not for structural surfaces?
- Text color is `#f5f5f0` or explicit legibility variant?

### Typography
- Tabular-nums used for any stat display?
- Display type used only for the logo / marquee elements?

### Motion
- Transitions use the easing `cubic-bezier(0.22, 1, 0.36, 1)`?
- Durations in the 400–600ms band for menu transitions?
- Animations don't block interaction or distract from build actions?

### Atmosphere
- Rendering uses `antialias: true`, `autoDensity: true`, `resolution: devicePixelRatio`?
- Film grain / vignette applied where intended, absent where not?

### Fidelity philosophy
- Does the work feel "2026 modern with SimTower charm", or does it slip into either **literal 1994 nostalgia** (too pixelated/flat) or **generic modern SaaS** (soulless)?

## Output format

```
DESIGN REVIEW — <summary of what was reviewed>
PASS: <bullets of what's good>
FLAG: <bullets of what's off, with file:line>
SUGGEST: <concrete fixes if any, as short diffs or descriptions>
```

## Also

- If screenshots exist from the latest change, refer to them.
- If no screenshots exist and dev server is running, invoke /screenshot first.

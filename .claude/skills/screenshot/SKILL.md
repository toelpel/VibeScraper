---
name: screenshot
description: Take a screenshot of the running dev server via Playwright and save it to f:/tmp or the project's screenshots folder. Use when you need to visually verify a UI change, compare before/after on a visual iteration, or document a state for the user.
---

# /screenshot — capture a visual

Uses the Playwright install we already have. The helper script lives at `scripts/screenshot.mjs`.

## When to use

- Just finished a visual change and want to verify it looks right
- User asks "what does it look like" and dev server is running
- Iterating on the start screen, the tower canvas, or the HUD

## Preconditions

- Dev server running on `http://localhost:5173` (start with `pnpm dev` if not)
- Playwright + Chromium installed (done in project setup)

## Invocation

```bash
node scripts/screenshot.mjs [--url <url>] [--out <path>] [--viewport 1440x900] [--wait 1500]
```

Defaults: `--url http://localhost:5173`, `--out f:/tmp/vibescraper-<timestamp>.png`, `--viewport 1600x900`, `--wait 1200ms` (to let animations settle).

## After capturing

1. Read the image via the Read tool to see the result yourself.
2. Self-critique: is the layout right? Typography readable? Colors match the style guide? Animations frozen at an awkward frame?
3. If something's off, iterate: adjust code, re-capture, compare.
4. For user-facing summaries, mention the screenshot path so they can open it.

## Don't

- Don't spam screenshots — one per meaningful iteration.
- Don't commit screenshots to git (they're in .gitignore via `f:/tmp` and `screenshots/`).

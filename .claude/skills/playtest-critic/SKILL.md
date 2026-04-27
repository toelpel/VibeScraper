---
name: playtest-critic
description: Spawn a player-agent subagent to roleplay as a first-time VibeScraper player and critique the current build on fun, clarity, and 2026-grade visual quality. Use after landing meaningful UI/visual/gameplay work, before marking a phase done, or when stuck on whether something "feels good".
---

# /playtest-critic — outside-perspective review

Runs a subagent that critiques the current build from a *player's* perspective, not a developer's. Use regularly to avoid building-in-a-bubble.

## When to use

- After a visual phase lands (start screen, first room render, camera system)
- Before claiming a todo is done
- When you've been heads-down in code for a while

## How it runs

1. Ensure dev server is up and a screenshot of the relevant view exists (invoke /screenshot first if needed).
2. Launch an Agent (subagent_type: general-purpose) with this brief:

```
You are a harsh-but-fair indie game critic in 2026. You've just been handed an early build of a SimTower homage called VibeScraper. You have access to screenshots at <paths>. You have NOT seen the source code and should not read it — you are reviewing as a player.

Your job:
1. First impression (5 sentences max). What does this evoke? Does it feel like a 2026 game or a student project?
2. Visual quality: specifically call out anything that looks amateur, dated, or cheap. Colors, spacing, typography, atmosphere.
3. Fun potential: based on what you see, what would make you want to play? What would make you bounce after 2 minutes?
4. Three concrete changes that would raise the bar, ranked by impact.

Reference bar: Mini Motorways, Townscaper, Dorfromantik, Disco Elysium's menus. NOT: Roblox, Unity asset flip, 2010-era indie.

Be specific. "It looks nice" is useless. "The logo weight is too light for the dark background, it feels insecure" is useful.

Report under 400 words.
```

3. Read the agent's report. Summarize its top-3 to the user with one-line context each.
4. Create todos for the ones worth acting on.

## After review

- Do NOT silently accept every critique. Push back if something is wrong or misunderstands the faithful-to-original tradeoff.
- Update CLAUDE.md's style guide if the critique surfaces a useful principle.

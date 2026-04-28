# Maskottchen-Pendant „CoBi"

**Status:** Shipped (2026-04-28)
**Umfang:** S — neue HUD-Komponente.

## Shipped summary
- Charakter heisst **Mira** — Architekt:in mit gelbem Helm + Klemmbrett, pure SVG.
- `apps/web/src/components/MascotPanel.vue` — anchored bottom-right, ~86×96 px, klick öffnet HelpModal.
- 5 Animation-States: `idle` (atmen + blinzeln), `cheer` (Sprung bei Konfetti), `panic` (zappeln + Helm-Wackeln bei Brand), `wink` (zwinkern bei Cash > $5M), `yawn` (gähnen nach 60 s Idle).
- Sprechblase über Maskottchen mit kurzem Text ("Stark!", "★ 4!", "Brand! Ruhe bewahren.").
- `ui.visualOptions.mascot` Toggle in `VisualOptionsHud.vue` (default an).

## Goal
Ein kleines animiertes Maskottchen unten rechts auf dem Spielbildschirm — pure Charme-Schicht. Reagiert auf Events: bei Brand „verbrennt sich die Pfoten", bei Stern-Up „springt vor Freude", bei zu viel Cash „zwinkert", bei lange-Idle „gähnt".

## Why
Das Original-SimTower hatte „COBI" (Cookie-Bot in einigen Lokalisierungen) als ständigen UI-Begleiter unten rechts. Der hat *nichts* simuliert, aber war Teil der Identität des Spiels. Pure Nostalgie + sehr billig zu bauen + bricht die ernste „Architekt:in-Sim" mit etwas Verspieltem auf. Konsistent mit unserer „faithful-but-modern"-Linie.

## Scope
- Neue Component `MascotPanel.vue`, fixed bottom-right, ~80×80 px.
- Maskottchen als CSS-/SVG-animiertes Charakter-Sprite (kein 3D-Asset).
- Stil: stylized Cartoon-Bauarbeiter:in mit gelbem Helm und Schraubenschlüssel — passend zum Tower-Theme. (Charakter-Name: „Mira" oder „Nori".)
- Reaktive Animations-States:
  - `idle` (default, langsames Atmen + Blinzeln alle 4 s)
  - `cheer` (Sprung-Animation 1 s) — ausgelöst bei Stern-Up und Quest-Complete.
  - `panic` (zappelt) — ausgelöst bei Brand-Event (Sound + Helm-Wackeln).
  - `wink` (kurzer Augenzwinker) — ausgelöst alle ~3 Min wenn Cash > $5M.
  - `yawn` (Gähnen-Animation 2 s) — wenn 60 s lang kein Input/Event.
- Sprechblase-Slot: optional kurzer Tooltip-Text bei Events („Stern 4! 🎉").
- Maskottchen ist klick-bar → öffnet HelpModal (war früher der „COBI-Help").
- VisualOptions.mascot Toggle (default an, wer's nicht mag schaltet's aus).

## Technical approach
- Reines Vue + CSS-Animations + ein paar SVG-Pfade. Kein Pixi, kein Three.
- State-Machine: kleine Pinia-Action `mascot.setState(state, durationMs)`.
- Event-Hooks:
  - In `effects.ts`: bei `confetti` → `mascot.cheer()`.
  - In `events.ts` Handler: bei Fire-Event-Start → `mascot.panic()`.
  - Game-Loop-Watcher: idle-timer in `mascot.ts`-Store.
- SVG: 1 Hauptpfad (Körper) + 4 Mini-Pfade pro State (Pose-Variants). CSS-Keyframes für Sprung/Wackel/Gähn.

## Acceptance
- Maskottchen erscheint unten rechts und atmet sichtbar.
- Stern-Aufstieg löst sichtbare Cheer-Animation aus.
- Brand-Event triggert Panic-Wackeln.
- Sprechblase erscheint kurz bei Events, mit lesbarem Text.
- Klick öffnet Tutorial/Help.
- Toggle in VisualOptionsHud entfernt das Maskottchen vollständig.

## Open questions
- Charakter-Design: Bauarbeiter, Architekt mit Brille, oder Tower selbst als animierter Charakter? Vorschlag: Architekt:in mit Helm, Klemmbrett — passt zum „Tower-Manager"-Spielergefühl.
- Eigene Stimme (TTS-Geräusch beim Sprechen)? Vorschlag: nein — nur leiser SFX-Bleep als „spricht"-Indikator, nicht ablenken.

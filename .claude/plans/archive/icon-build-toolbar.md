# Icon-only Build-Toolbar

**Status:** **Shipped** (2026-04). `BuildMenu.vue` rendert ein CSS-Grid aus Icon-Tiles pro Kategorie mit Emoji-`ICON`-Map, Cost-Label, Synergy-`⚡`-Badge und Tech-Lock-`⚛`-Overlay. Tooltip + Active-State + Hover-Panel-Logik aus alter Liste übernommen.
**Umfang:** M — visuelles Redesign von BuildMenu, neue Icon-Library.

## Goal
Ersatz der textlastigen Bau-Liste durch eine Icon-Grid-Toolbar mit Symbolen pro Raum. Hover oder Long-Press zeigt den vorhandenen Synergy-Tooltip mit Name, Kosten, Beschreibung. Drastisch schneller scanbar, näher am Original-SimTower-Bau-Look.

## Why
Das aktuelle BuildMenu ist eine vertikale Liste mit Label + Kosten + Synergy-Badge — funktional, aber textlastig und beansprucht eine breite Sidebar. Das Original-SimTower hat eine horizontale Icon-Toolbar; jeder Raum war an seinem Symbol erkennbar. Sobald wir 25+ Räume haben (bereits jetzt der Fall), wird Liste-mit-Text zu lang. Icons + Hover-Tooltip ist schneller, schöner und macht der Visual-Polish-Linie aus Phase 2.6/2.7 ein Kompliment.

## Scope
- Neue Sub-Component `BuildItemIcon.vue`: zeichnet ein 36×36 Icon-Quadrat mit Hintergrund-Tint nach Kategorie und einem zentralen Emoji oder SVG-Glyphen-Symbol.
- Icon-Map pro RoomKind (Emoji-First, weil sofort lesbar):
  - lobby 🏛 · office 💼 · condo 🏠 · hotel 🏨 · restaurant 🍽 · cafe ☕ · shop 🛍 · cinema 🎬 · party-hall 🎉 · housekeeping 🧺 · security 🛡 · gym 🏋 · library 📚 · clinic 🏥 · rooftop-garden 🌿 · coworking 💻 · data-center 🖥 · ev-charger ⚡ · warehouse 📦 · stairs 🪜 · elevator-shaft 🛗 · metro 🚇 · cathedral ⛪
- Layout-Wechsel im `BuildMenu.vue`: 4-Spalten-CSS-Grid statt Liste.
- Cost-Anzeige als kleines Mini-Label *unter* dem Icon (oder gänzlich nur im Tooltip).
- Synergy-Badge als kleines `⚡`-Punkt in der Icon-Ecke.
- Locked-Status: Icon desaturiert + ⚛-Overlay (vorhandener Style).
- Active-State: Icon-Hintergrund glüht gold (vorhandener Style übernehmen).
- Tooltip bleibt unverändert — wird nur über Hover sichtbar, mit gleichem Synergy-Detail-Inhalt.
- Kategorien-Header bleibt erhalten als Section-Title über jedem Grid.
- Kollabier-Button bleibt; im Kollaps-Mode rail-Icon weiterhin `▤`.

## Technical approach
- `BuildMenu.vue` umbauen: Liste → CSS-Grid `grid-template-columns: repeat(4, 1fr); gap: 6px;` pro Kategorie-Section.
- Icon-Source: zunächst Emoji als `font-size: 22px` — schnell, charmant, kein SVG-Asset-Pipeline-Aufwand. Wenn später Vector-Icons gewollt: einfacher Swap.
- Hover-Logik bleibt identisch (`onItemEnter` / `onItemLeave`); Tooltip-Anchor weiterhin links der Toolbar.
- Touch-Geräte: long-press-detect könnte später nachgereicht werden — out-of-scope hier.
- Accessibility: jeder Button bekommt `aria-label="${room.label} — ${cost}"`.

## Acceptance
- Bau-Toolbar zeigt jeden Raum als Icon-Tile mit Kategorie-Sections.
- Hover öffnet den bestehenden Synergy-Tooltip unverändert.
- Klick + Active-State funktioniert wie bisher.
- Locked / Tech-Lock / Affordable-Logik visuell weiterhin lesbar.
- Toolbar ist deutlich schmaler als heute (Ziel: 200 px Breite bei 4 Spalten).

## Open questions
- Cost-Label unter Icon ja/nein? Vorschlag: ja, aber sehr klein (10 px) — sonst weiß man nicht, was man sich nicht leisten kann.
- Sollte die Toolbar an den unteren Rand wandern (näher am Original)? Vorschlag: nein, Vue-App nutzt rechten Rand bewusst, Bottom hat Audio + News-Ticker.
- Icon-Set später durch SVGs ersetzbar? Ja — Architektur-Hook bleibt: `BuildItemIcon` als Slot.

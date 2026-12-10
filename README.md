# Starwheel

**A 3D orrery-alignment puzzle.** An astronomer's observatory on a mountain peak at night. Turn the brass rings of the great orrery so the sun-lamp's light reaches every collector crystal on the dome before the night ends — while the gears drag the rings together and the deadlines close in.

Turn one ring per turn. The sun-lamp's light travels outward along the rings: a beam passes through a star-lens, stops at an empty cell, and lights the collector crystal it reaches on the dome. A lit collector stays lit — its crystal joins the constellation on the dome and the great lens above the lamp brightens. A turn that lights nothing still moves the rings — exploration is never wasted, but the night is short.

**Play it:** https://namdev-muse.github.io/starwheel/

![Menu](docs/screenshots/menu-1280x720.png)
![Active play](docs/screenshots/gameplay-1280x720.png)
![Mid-night — Vega and Deneb are lit](docs/screenshots/gameplay-mid-1280x720.png)
![Night complete](docs/screenshots/complete-1280x720.png)
![Night 3 — the first gear](docs/screenshots/tower3-1280x720.png)

## How to play

- **One ring per turn.** Click a ring — or its brass dial buttons, or press its number key (Shift+number turns it the other way) — and the ring steps one spoke. The sun-lamp's light travels outward along the rings: a beam passes through a star-lens, stops at an empty cell, and lights the collector crystal it reaches on the dome. **Space** waits a turn.
- **Light every collector** — each crystal asks for light by its deadline — inside the turn budget. A lit collector stays lit: its crystal joins the constellation on the dome and the great lens above the lamp brightens.
- **Gears drag rings together.** Some rings are geared to another: a geared ring cannot be turned directly — turn its driver and the follower rides along by the ratio on the board. Rocking a driver back and forth walks the light around the dome.
- **Shadow moons & prisms.** Later nights bring shadow moons that swallow beams and prisms that bend a beam onto the next spoke — the only way past a moon is to bend around it.
- **Comets.** A comet pass lights one collector for free at its turn — and on some nights that star stands behind a shadow moon no beam can reach, so only the comet lights it. The COMET board names the pass (turn + star); planning the other stars around it is the decision.
- Denied turns cost nothing and always name the reason (geared ring, no such turn). There is **no suggested ring**: reading the orrery is the skill.
- Score: 1000 for clearing, 300 per collector, 50 per turn spare. Best score and rank (S within 1 turn of par · A within 4 · B any other clear) are saved per night; clearing unlocks the next. Restart is instant with a fresh sky.

## Nights (M2 — 12 nights)

| Night | Name | Collectors | Par | Notes |
|---|---|---|---|---|
| 1 | First Light | 5 | 5 | The tutorial: one new star per turn, then two at once |
| 2 | Two Voices | 5 | 5 | Two constellations, staggered deadlines |
| 3 | The First Gear | 6 | 6 | The Star Ring is geared to the Sun Ring — the zigzag is the lesson |
| 4 | The Long Arc | 6 | 7 | Six stars, one long arc across the dome |
| 5 | Seven Lanterns | 7 | 8 | Seven lanterns, each due in its turn |
| 6 | The Shadow Moon | 6 | 9 | A shadow moon swallows the direct beam — bend around it with the prism |
| 7 | Counterweight | 7 | 10 | The Star Ring turns against the Sun Ring (−1) |
| 8 | The Comet's Gift | 7 | 11 | Gienah stands behind a moon no beam can reach — only the turn-5 comet lights it |
| 9 | Twin Gears | 8 | 12 | The Moon Ring is geared to the Star Ring (−1) |
| 10 | Eclipse Road | 8 | 13 | A shadow moon guards the road; sparse lenses, no slack |
| 11 | The Double Turn | 8 | 14 | The Star Ring turns twice per Sun Ring step (+2) |
| 12 | The Grand Orrery | 8 | 15 | Gear + three moons + prism + comet — the whole orrery, one night |

Pars are solver-certified (exact BFS over ring offsets × lit-mask) and strictly increasing from Night 3 on. Budgets are par + 3. Random acting wins 0/500 on every night (asserted in `tests/bot.js`).

## Depth systems (seeded at M1, planted at M2, live at M4)

- **Gear linkage** — some rings are geared together; rotating one drags a linked ring by a fixed ratio. Live in Nights 3, 7, 9, 11, 12 with distinct profiles (+1, −1, Star-drives-Moon −1, +2, +1); the linkage-blind solver finds no solution on any of them.
- **Light & shadow** — beams travel along ring paths; shadow moons block beams; prisms refract a beam onto another ring. Moons live in Nights 6, 8, 10, 12 and prisms in 6, 10, 11, 12; the shadow-blind solver's plan dies at the moon on every moon night. On Nights 8 and 12 a moon sits on the last ring at the comet star's spoke, where no prism can bend around it.
- **Celestial windows & deadlines** — collectors request light by a deadline; a comet pass opens a bonus window. Deadlines live in every night; comets fire in Nights 8 and 12 (turn 5). At M4 the comet is load-bearing: its star stands on a moon-blocked spoke no beam can reach (proven by exhaustive search over all 512 offset states), so a solver that ignores comets finds no solution on either night — the comet decides the order.

## Tech

- Three.js 0.160.0 via pinned jsdelivr import map, no build step, static files on GitHub Pages.
- Pure deterministic sim in `physics.js` (no DOM, no Three.js, no `Math.random`); an exact solver certifies every par.
- Web Audio star chimes per ring (additive synthesis) plus generative music that gains a voice per lit collector.
- Desktop-first 1920×1080, mouse + keyboard, discrete taps only — no holds.

## Development

```bash
npm test            # smoke + bot harness (anti-slop gates)
npm run render-check # headless browser: menu, real-click playthrough, denials, a11y
npm run tail-check   # deep links, a11y toggles, portrait, HUD overflow
npm run screenshots  # size sweep + docs/screenshots copies
npm run sweep-remainder # the 2560x1080 / 1080x2340 / gameover shots (needs a non-swiftshader browser)
npm run serve        # serve locally on :8962
```

Deep links for playtesting (not in the player UI): `?tower=N` starts that night if unlocked; `?unlock=1` unlocks all nights.

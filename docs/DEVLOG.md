# Starwheel — Devlog

## v0.3.0 — M3: feel & juice (2026-12-10)

Every event now fires a full feedback bundle within a beat, and the render check audits it by count instead of trusting the code path: rotate, lit, miss, denied, comet, prism, wait, restart, win, lose each increment a counter the harness asserts in the right scenario. The turn answers on the ring itself now — the turned ring's lenses flare for a beat (followers it drags flare with it) — and a miss puffs silver on the ring's near arc, so no turn is ever silent in the world. A beam bending through a prism finally pings (the sound existed since M1 and was never wired). Waiting has its own soft low tick instead of a generic click; restarting sweeps upward; winning bursts gold at the lamp; losing dims the sun-lamp until a fresh night restores it.

**The comet is in the sky at last.** When a comet fires, a teal streak with a tapered tail sweeps across the dome from upper left to upper right, the sky flashes teal, and the pop names the star it lights — the free light never looks like a bug, and a turn can now light stars *and* catch a comet (the old code made the two mutually exclusive).

**Fixed, from the M2 live playtest:** the bare brass arc turns its ring — a wide invisible hit band now sits over each ring, so a tap anywhere on the arc rotates it (the thin torus alone was a few pixels wide and read as dead). The deadline warning clears the moment its collector lights (it used to lag a turn, cleared only by its 4s timer). "Turn It Again" leaves no stale warning at turn 0 — the replay path is clean, locked by a regression test (a headless repro of the exact M2 scenario did not reproduce it, so the fix is the tracked-warning clearing plus the regression). The ring name plates are bigger, brighter and leaned back toward the camera — SUN / STAR / MOON now read at play distance instead of clipping at the viewport's bottom edge. HUD collector pips pop when their star lights.

**The gates held:** smoke 257/257, bot all gates (decision clears all 12 at par; random 0/500 everywhere), render check green with the new M3 assertions — the bare-arc tap, the Bellatrix warning clearing on the light, the prism ping on Night 6, the visible comet streak on Night 8, the lamp dimming on a loss.

## v0.2.0 — M2: twelve nights (2026-12-10)

The orrery now holds twelve nights, pars 5, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15 — strictly increasing from Night 3 on, each solver-certified, each with its own identity (layout, rings, gears, par). The late nights are a different game from the early ones: sparse lenses and tight deadlines mean every turn is a positioning decision, and the last three nights combine the systems the first three only hinted at.

**The new nights:** Night 4 The Long Arc (par 7, six stars, two double-lights); Night 5 Seven Lanterns (par 8, seven collectors, the last due on the final turn); Night 6 The Shadow Moon (par 9 — the first moon and the first prism: the direct beam to Alnair dies at the moon, only the prism's bend reaches it); Night 7 Counterweight (par 10 — the Star Ring turns against the Sun Ring, −1); Night 8 The Comet's Gift (par 11 — a comet at turn 5 lights Gienah for free); Night 9 Twin Gears (par 12 — the Moon Ring is geared to the Star Ring, −1); Night 10 Eclipse Road (par 13 — a moon guards the road, sparse lenses, no slack); Night 11 The Double Turn (par 14 — the Star Ring turns twice per Sun Ring step, +2, so it can only sit on even spokes); Night 12 The Grand Orrery (par 15 — gear + two moons + prism + comet, eight stars, no slack anywhere).

**The systems, planted:** gear linkage is load-bearing on Nights 3, 7, 9, 11, 12 (the linkage-blind solver finds nothing on any of them); shadow moons are load-bearing on Nights 6, 10, 12 (the shadow-blind solver's plan dies at the moon); comets are seeds on Nights 8 and 12 — they fire in real play and light their star when the player waits for them, a real alternative to rotating for it, not yet the deciding factor (M4 owns that). The bot harness proves it all: decision bot clears all 12 at par; random acting wins 0/500 on every night; no-input, rotate-first and rotate-outermost lose everywhere. Smoke is 257 checks.

**Fixed:** the stale deadline warning after Restart (M1 live finding) — a "one turn left" warning could fire on a fresh night's first paint; warnings now require turn ≥ 1, and the fresh-night paint is suppressed. The render check covers the regression (restart Night 3, no toast at turn 0) plus a Night 6 shadow playthrough at par 9, the Night 8 comet firing live, and the Night 12 grand orrery clearing at par 15.

**Solver speed:** the BFS now uses parent pointers instead of copying the whole path per state, and an index-based queue head instead of `shift()` — the bot harness runs in under a second, and the comet levels solve in ~400ms instead of crawling. Same results, same order.

**What the search taught:** two-link levels collapse — with two followers on one driver the orrery has a single rotatable ring and only 8 reachable offset states, so pars cap near 8 and most geometries are unsolvable. The late ladder uses one link per night instead. And a comet is only load-bearing by construction when its star sits on a spoke no beam can reach (a moon-blocked spoke); with free rings every spoke is reachable, so the M2 comets are honest seeds and M4 will tighten them.

## v0.1.0 — M1: the orrery turns (2026-12-10)

The first night is lit. An astronomer's observatory on a mountain peak: three concentric brass rings around a central sun-lamp, star-lens crystals riding the rings, collector crystals on the dome rim, layered mountain ridges and a starfield sky behind, the copper dome and a telescope silhouette holding the back of the terrace.

**The verb:** turn one ring one step per turn. The lamp's light travels outward along the rings — a beam passes through a star-lens, stops at an empty cell — and lights the collector it reaches. Three hand-crafted nights with solver-certified pars (5, 5, 6; budgets par + 3):

- **Night 1 — First Light:** three rings, five collectors, staggered deadlines. One new star per turn, then Rigel and Polaris together on the last turn.
- **Night 2 — Two Voices:** the same orrery, a second constellation — the sequencing lesson, with a positioning turn in the middle.
- **Night 3 — The First Gear:** the Star Ring is geared to the Sun Ring (+1). The solver's zigzag — rocking the driver back and forth to walk the light around the dome — is the lesson, and the linkage-blind solver finds no solution at all.

**The gates held:** random acting wins 0/500 on every night (5 seed bases × 100 seeds, the bot.js scheme); the decision bot clears all three at par; no-input, rotate-first and rotate-outermost bots all lose; the linkage-blind bot fails Night 3. The smoke suite (110 checks) covers beam tracing, gear drag, shadow moons, prisms and comets on synthetic levels, named denials, wait-as-a-turn, late loss, budget exhaustion, win-beats-late-beats-budget, ranks, and determinism.

**The feel:** persistent teal beams show where the light IS after every turn; a newly lit collector bursts, pops "✦ Vega lit! +300", and its crystal glows on the dome while the great lens above the lamp brightens — progression in the world, not just the HUD. Each ring chimes in its own register; the gear drag has a brass clunk under the chime; the generative music gains a voice per lit collector. A turn that lights nothing says so softly — turning is exploration, and exploration must not sting. Denied turns name their reason and cost nothing.

**The depth seeds:** gear linkage, light & shadow (moons, prisms), and celestial windows (deadlines, comets) are defined and unit-tested in `physics.js` and locked in the UI as "?" slots — Night 3 plants the first gear; M2 plants the rest.

**What the sketch gave up:** the sketch said "one ring, one collector" for Night 1. That is mathematically incompatible with the anti-slop gate — a random-act bot finds a single correct rotation with P ~30–60%, so it can never measure 0/500. The nights keep the sketch's identities but use a real orrery: three rings, five to six collectors, tight staggered deadlines. The gate outranks the sketch.

# Starwheel — Devlog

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

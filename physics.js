// Starwheel v0.4.0 — pure simulation core (no DOM, no Three.js, no Canvas).
//
// A 3D orrery-alignment puzzle: an astronomer's observatory on a
// mountain peak at night. The ONE mechanic: rotate a ring — one
// discrete tap per turn, rotate ONE ring one step left or right.
// Concentric brass rings carry star-lenses around a central
// sun-lamp; starlight from the lamp travels outward along the
// rings and must reach every collector crystal on the observatory
// dome before the night ends (turn budget). Win by lighting every
// collector inside the budget.
//
// Beam rules (deterministic, pure):
//   - The sun-lamp shines along all eight spokes at once. A beam
//     starts at the centre on spoke a and walks outward ring by
//     ring. At each ring it reads the cell at its current spoke:
//     a LENS lets it pass straight on; a PRISM refracts it one
//     spoke clockwise (+1) or counter-clockwise (-1) and it
//     continues from the next ring at the new spoke; an empty
//     cell stops it dead.
//   - A SHADOW MOON sits just outside one ring on one spoke: a
//     beam crossing that gap on that spoke is swallowed. A prism
//     on an inner ring can bend a beam around a moon — the only
//     way past it.
//   - A beam that survives every ring reaches the dome at its
//     final spoke and lights the collector standing there (if
//     any). A lit collector stays lit — its crystal joins the
//     constellation map.
//   - Collectors are evaluated after EVERY action (rotate or
//     wait): the light is continuous, the night is turn-based.
//
// Turn rules:
//   - One action per turn: rotate one ring one step, or wait.
//     Waiting burns a turn and changes nothing — except that a
//     comet scheduled for that turn still arrives.
//   - GEAR LINKAGE (live from Level 3): some rings are geared
//     together. Rotating a driver ring drags each linked follower
//     by its ratio (+1 same way, -1 counter, +2 double). A
//     follower ring cannot be rotated directly — the attempt is
//     denied as 'linked' and names its driver.
//   - Named denials cost no turn: rotating a follower ring
//     ('linked'), rotating an unknown ring or acting after the
//     run ends ('none').
//   - CELESTIAL WINDOWS (defined + unit-tested at M1; first
//     planted in M2 levels: a comet scheduled for turn t lights
//     its collector at the end of that turn, whether or not the
//     player acted for it. Waiting for a comet is a real decision:
//     the light is free, the turn is not.
//   - Turn resolution, in order: WIN (all collectors lit) beats
//     LATE (a deadline passed unlit) beats BUDGET (turns
//     exhausted). A collector must be lit by an action completed
//     on or before its deadline turn.
//   - Score: 1000 for clearing + 300 per collector + 50 per turn
//     spare (budget - turn). Ranks: S within 1 turn of par, A
//     within 4, B any other clear.
//
// Deterministic: levels are hand-built from fixed numbers; the sim
// and the solver give identical results for identical inputs. No
// DOM, no Canvas, no Math.random in the sim.
//
// Level design note (M1, recorded 2026-12-10): the sketch said L1
// is "one ring, one collector". That is mathematically incompatible
// with the anti-slop gate (a random-act bot finds a single correct
// rotation with P ~ 30-60%, so it can never measure 0/500). The M1
// levels therefore keep the sketch's identities — L1 the tutorial
// chain, L2 two voices, L3 the first gear — but with a real
// orrery: three rings, several collectors per level, ordering
// chains through staggered tight deadlines, so blind rotating
// fails and reading the orrery is the skill. The gate outranks
// the sketch (Carillon M1 lesson, Harborlight M1 lesson).

export const VERSION = '0.4.0';

export const SLOTS = 8; // spokes around the orrery, 0..7 (0 = north)

// ------------------------------------------------------------------ levels
// rings: [{ id, name, lenses: [relative slots], prisms: { slot: +1|-1 },
//            link: null | { driver: <ring id>, ratio: 1|-1|2 } }]
//   lenses are relative slots carrying a star-lens; prisms are relative
//   slots carrying a prism that refracts the beam one spoke in the
//   given direction. A follower ring (link set) is driven by its
//   driver and cannot be rotated directly.
// collectors: [{ id, name, spoke, deadline }] — spoke 0..7 on the dome.
// moons: [{ ring: <ring index>, spoke }] — a shadow moon just outside
//   that ring on that spoke; beams crossing the gap there are stopped.
// comets: [{ turn, collector }] — at the end of that turn the comet
//   lights the named collector. (M4: the comet is load-bearing on
//   N8 and N12 — its collector stands on a moon-blocked spoke no
//   beam can ever reach, so a solver that ignores comets finds no
//   solution at all. The comet decides the order: its star is lit
//   for free at its turn, and the other deadlines are budgeted
//   around it.)
// budget = par + 3. par is solver-certified (see solve()).

export const LEVELS = [
  {
    id: 1,
    name: 'First Light',
    hint: 'Turn a ring and watch the light move — the lamp shines where the lenses line up.',
    rings: [
      { id: 'r0', name: 'Sun Ring', lenses: [0, 1, 2, 3], prisms: {}, link: null },
      { id: 'r1', name: 'Star Ring', lenses: [0, 2, 4, 6], prisms: {}, link: null },
      { id: 'r2', name: 'Moon Ring', lenses: [0, 3, 6], prisms: {}, link: null },
    ],
    // Solver path (par 5): r2- (Vega), r2+ (Deneb), r1+ (Altair),
    // r0- (a positioning turn — no new star), r2+ (Rigel AND
    // Polaris together, the far spokes lining up at once). The
    // one-star-per-turn route (r2+ on turn 4, r0- on turn 5)
    // also clears in par. The deadlines force the order: Vega is
    // due first, Altair's window closes on turn 4 — the
    // double-light shortcut (two rings to [0,0,2], then two more
    // to [0,1,3]) reaches Altair a turn too late, and the fifth
    // star (Polaris, on the far spoke) is what keeps blind
    // rotating from flailing into a win. Five collectors, not
    // four: the sketch's "one ring, one collector" cannot pass
    // the anti-slop gate (see header).
    collectors: [
      { id: 'a', name: 'Vega', spoke: 2, deadline: 2 },
      { id: 'b', name: 'Deneb', spoke: 0, deadline: 3 },
      { id: 'c', name: 'Altair', spoke: 3, deadline: 4 },
      { id: 'd', name: 'Rigel', spoke: 1, deadline: 5 },
      { id: 'e', name: 'Polaris', spoke: 7, deadline: 6 },
    ],
    moons: [],
    comets: [],
    budget: 8, par: 5,
  },
  {
    id: 2,
    name: 'Two Voices',
    hint: 'Two constellations, one orrery — the northern voice is due first, then the southern.',
    rings: [
      { id: 'r0', name: 'Sun Ring', lenses: [0, 2, 4, 6], prisms: {}, link: null },
      { id: 'r1', name: 'Star Ring', lenses: [0, 1, 2, 3], prisms: {}, link: null },
      { id: 'r2', name: 'Moon Ring', lenses: [0, 3, 6], prisms: {}, link: null },
    ],
    // Solver path (par 5): r2- (Sirius), r2+ (Capella), r0+
    // (Betelgeuse), r1- (a positioning turn), r2+ (Aldebaran AND
    // Polaris together). The one-star-per-turn route (r2+ on turn
    // 4, r1- on turn 5) also clears in par. The north voice
    // (Sirius, Capella) is due before the south voice
    // (Betelgeuse, Aldebaran, Polaris).
    collectors: [
      { id: 'a', name: 'Sirius', spoke: 2, deadline: 2 },
      { id: 'b', name: 'Capella', spoke: 0, deadline: 3 },
      { id: 'c', name: 'Betelgeuse', spoke: 3, deadline: 4 },
      { id: 'd', name: 'Aldebaran', spoke: 1, deadline: 5 },
      { id: 'e', name: 'Polaris', spoke: 7, deadline: 6 },
    ],
    moons: [],
    comets: [],
    budget: 8, par: 5,
  },
  {
    id: 3,
    name: 'The First Gear',
    hint: 'The Star Ring is geared to the Sun Ring — turn one and the other follows. Read the linkage before you turn.',
    rings: [
      { id: 'r0', name: 'Sun Ring', lenses: [0, 1, 2, 3], prisms: {}, link: null },
      { id: 'r1', name: 'Star Ring', lenses: [0, 2, 4, 6], prisms: {}, link: { driver: 'r0', ratio: 1 } },
      { id: 'r2', name: 'Moon Ring', lenses: [0, 3, 6], prisms: {}, link: null },
    ],
    // Solver path (par 6): r0+ (Arcturus), r0- (Spica), r2-
    // (Antares), r0- (Fomalhaut), r2- (Procyon), r0- (Castor) —
    // one new star per turn. The zigzag is the lesson: the Sun
    // Ring drags the Star Ring with it, so rocking the pair back
    // and forth walks the light around the dome. The gear drag is
    // load-bearing — a linkage-blind solver (rings turning
    // independently) finds NO solution inside the deadlines: one
    // turn moves two rings, and the night needs every one of them. Deadlines
    // sit one turn past each star's light turn: the sequence is
    // exact, with no slack to wander in.
    collectors: [
      { id: 'a', name: 'Arcturus', spoke: 3, deadline: 1 },
      { id: 'b', name: 'Spica', spoke: 0, deadline: 2 },
      { id: 'c', name: 'Antares', spoke: 2, deadline: 3 },
      { id: 'd', name: 'Fomalhaut', spoke: 7, deadline: 4 },
      { id: 'e', name: 'Procyon', spoke: 1, deadline: 5 },
      { id: 'f', name: 'Castor', spoke: 6, deadline: 6 },
    ],
    moons: [],
    comets: [],
    budget: 9, par: 6,
  },
  {
    id: 4,
    name: 'The Long Arc',
    hint: 'Six stars, one long arc — the light must walk the whole dome before the night ends.',
    rings: [
      { id: 'r0', name: 'Sun Ring', lenses: [1, 2, 6, 7], prisms: {}, link: null },
      { id: 'r1', name: 'Star Ring', lenses: [1, 2, 4, 6], prisms: {}, link: null },
      { id: 'r2', name: 'Moon Ring', lenses: [1, 5, 6], prisms: {}, link: null },
    ],
    // Solver path (par 7): r0- (Thuban AND Altair together),
    // r1+ (Lesath), r0+ (positioning), r0+ (positioning), r2+
    // (Saiph), r1+ (positioning), r2+ (Alnair AND Alpheratz
    // together). The long arc: the light walks the whole dome,
    // and the two double-lights are the reward for reading the
    // far spokes. Deadlines sit one turn past each star's light
    // turn — the order is forced, the route is not.
    collectors: [
      { id: 'a', name: 'Altair', spoke: 6, deadline: 2 },
      { id: 'b', name: 'Alnair', spoke: 0, deadline: 8 },
      { id: 'c', name: 'Lesath', spoke: 5, deadline: 3 },
      { id: 'd', name: 'Saiph', spoke: 2, deadline: 6 },
      { id: 'e', name: 'Alpheratz', spoke: 3, deadline: 8 },
      { id: 'f', name: 'Thuban', spoke: 1, deadline: 2 },
    ],
    moons: [],
    comets: [],
    budget: 10, par: 7,
  },
  {
    id: 5,
    name: 'Seven Lanterns',
    hint: 'Seven lanterns on the dome, each due in its turn — read the order, then walk it.',
    rings: [
      { id: 'r0', name: 'Sun Ring', lenses: [2, 4, 6, 7], prisms: {}, link: null },
      { id: 'r1', name: 'Star Ring', lenses: [1, 3, 4, 6], prisms: {}, link: null },
      { id: 'r2', name: 'Moon Ring', lenses: [2, 3, 4, 6], prisms: {}, link: null },
    ],
    // Solver path (par 8): r0+ (Canopus), r0+ (Zosma AND
    // Suhail together), r1- (positioning), r2- (positioning),
    // r2- (Fomalhaut), r0+ (Atria), r1- (Dubhe), r2- (Alioth).
    // Seven lanterns, one per turn at best — the middle of the
    // night is two quiet positioning turns, and the last star
    // (Alioth, far spoke 7) is due on the final turn.
    collectors: [
      { id: 'a', name: 'Canopus', spoke: 3, deadline: 2 },
      { id: 'b', name: 'Dubhe', spoke: 1, deadline: 8 },
      { id: 'c', name: 'Alioth', spoke: 7, deadline: 9 },
      { id: 'd', name: 'Atria', spoke: 2, deadline: 7 },
      { id: 'e', name: 'Suhail', spoke: 6, deadline: 3 },
      { id: 'f', name: 'Zosma', spoke: 4, deadline: 3 },
      { id: 'g', name: 'Fomalhaut', spoke: 0, deadline: 6 },
    ],
    moons: [],
    comets: [],
    budget: 11, par: 8,
  },
  {
    id: 6,
    name: 'The Shadow Moon',
    hint: 'A shadow moon swallows the direct beam — bend the light around it with the prism.',
    rings: [
      { id: 'r0', name: 'Sun Ring', lenses: [2, 6, 7], prisms: {}, link: null },
      { id: 'r1', name: 'Star Ring', lenses: [0, 1, 5], prisms: {}, link: null },
      { id: 'r2', name: 'Moon Ring', lenses: [1, 4, 7], prisms: { 0: 1 }, link: null },
    ],
    // Solver path (par 9): r0- (Deneb), r0- (positioning),
    // r2+ (Caph), r0- (positioning), r1- (positioning), r2-
    // (Kochab), r1- (positioning), r2- (Arcturus AND Alnair
    // together), r0- (Mirzam). The shadow moon sits just outside
    // the Star Ring on spoke 0 and swallows the direct beam to
    // Alnair — the only way past it is the prism on the Moon
    // Ring (slot 0, +1), which bends the spoke-7 beam onto spoke
    // 0 at the last ring. The shadow-blind solver plans straight
    // through the moon and its replay dies there: the moon is
    // load-bearing. First moon + first prism of the sprint.
    collectors: [
      { id: 'a', name: 'Caph', spoke: 5, deadline: 4 },
      { id: 'b', name: 'Alnair', spoke: 0, deadline: 9 },
      { id: 'c', name: 'Deneb', spoke: 1, deadline: 2 },
      { id: 'd', name: 'Kochab', spoke: 4, deadline: 7 },
      { id: 'e', name: 'Arcturus', spoke: 3, deadline: 9 },
      { id: 'f', name: 'Mirzam', spoke: 6, deadline: 10 },
    ],
    moons: [{ ring: 1, spoke: 0 }],
    comets: [],
    budget: 12, par: 9,
  },
  {
    id: 7,
    name: 'Counterweight',
    hint: 'The Star Ring turns against the Sun Ring — every turn moves two rings in opposite directions.',
    rings: [
      { id: 'r0', name: 'Sun Ring', lenses: [0, 3, 4, 5], prisms: {}, link: null },
      { id: 'r1', name: 'Star Ring', lenses: [3, 6, 7], prisms: {}, link: { driver: 'r0', ratio: -1 } },
      { id: 'r2', name: 'Moon Ring', lenses: [1, 5, 6, 7], prisms: {}, link: null },
    ],
    // Solver path (par 10): r0+ (Saiph), r0+ (positioning),
    // r0+ (positioning), r2+ (Hadar), r2+ (Regulus), r0+
    // (Bellatrix), r0+ (Kochab), r2+ (Shaula), r0+ (positioning),
    // r0+ (Mirfak). The counterweight: the Star Ring is geared
    // to the Sun Ring at ratio -1, so every Sun Ring turn drags
    // the Star Ring backwards — the pair walks the light in
    // opposite directions, and the linkage-blind solver (rings
    // turning independently) finds NO solution inside the
    // deadlines: the drag is load-bearing, as in Night 3.
    collectors: [
      { id: 'a', name: 'Hadar', spoke: 0, deadline: 4 },
      { id: 'b', name: 'Shaula', spoke: 2, deadline: 8 },
      { id: 'c', name: 'Saiph', spoke: 5, deadline: 1 },
      { id: 'd', name: 'Bellatrix', spoke: 7, deadline: 6 },
      { id: 'e', name: 'Mirfak', spoke: 4, deadline: 10 },
      { id: 'f', name: 'Kochab', spoke: 1, deadline: 7 },
      { id: 'g', name: 'Regulus', spoke: 3, deadline: 5 },
    ],
    moons: [],
    comets: [],
    budget: 13, par: 10,
  },
  {
    id: 8,
    name: "The Comet's Gift",
    hint: 'Gienah stands behind a shadow moon — no beam can ever reach it. Only the comet at turn 5 lights it for free. Plan the other stars around that gift.',
    rings: [
      { id: 'r0', name: 'Sun Ring', lenses: [1, 6, 7], prisms: {}, link: null },
      { id: 'r1', name: 'Star Ring', lenses: [1, 5], prisms: {}, link: null },
      { id: 'r2', name: 'Moon Ring', lenses: [4, 5, 7], prisms: {}, link: null },
    ],
    // Solver path (par 11): r0- (Dubhe), r0+ (positioning),
    // r2+ (positioning), r2+ (Schedar), r1+ (Achernar AND
    // Gienah — the comet lights Gienah at turn 5), r0+
    // (positioning), r2+ (Pollux), r0+ (positioning), r1+
    // (positioning), r2+ (Zosma), r1+ (Alioth). The comet's gift,
    // LOAD-BEARING at M4: a shadow moon sits just outside the
    // Moon Ring on spoke 7, and no beam can ever reach Gienah
    // past it — proven by exhaustive search over all 512 offset
    // states. The only road to that star is the comet at turn 5,
    // which lights it for free. A solver that ignores comets
    // finds NO solution here: the comet decides the order, and
    // the other deadlines are budgeted around it. (M2 seed, M4
    // load-bearing.)
    collectors: [
      { id: 'a', name: 'Schedar', spoke: 1, deadline: 5 },
      { id: 'b', name: 'Dubhe', spoke: 5, deadline: 2 },
      { id: 'c', name: 'Zosma', spoke: 3, deadline: 11 },
      { id: 'd', name: 'Gienah', spoke: 7, deadline: 9 },
      { id: 'e', name: 'Pollux', spoke: 2, deadline: 8 },
      { id: 'f', name: 'Achernar', spoke: 6, deadline: 6 },
      { id: 'g', name: 'Alioth', spoke: 0, deadline: 12 },
    ],
    moons: [{ ring: 2, spoke: 7 }],
    comets: [{ turn: 5, collector: 'd' }],
    budget: 14, par: 11,
  },
  {
    id: 9,
    name: 'Twin Gears',
    hint: 'The Moon Ring hangs off the Star Ring and turns against it — two rings, one driver, every turn a negotiation.',
    rings: [
      { id: 'r0', name: 'Sun Ring', lenses: [1, 3, 6], prisms: {}, link: null },
      { id: 'r1', name: 'Star Ring', lenses: [0, 6, 7], prisms: {}, link: null },
      { id: 'r2', name: 'Moon Ring', lenses: [2, 3, 6], prisms: {}, link: { driver: 'r1', ratio: -1 } },
    ],
    // Solver path (par 12): r1+ (Pollux), r1- (Capella), r0+
    // (positioning), r1- (Schedar), r0+ (positioning), r1-
    // (Tureis), r0- (Antares), r1- (positioning), r1- (Altair),
    // r0+ (positioning), r1- (Aldebaran), r1- (Castor). The twin
    // gears: the Moon Ring is geared to the Star Ring at ratio -1,
    // so turning the Star Ring drags the Moon Ring backwards — the
    // driver does the walking and the follower answers in reverse.
    // The linkage-blind solver (rings turning independently) finds
    // NO solution inside the deadlines: the drag is load-bearing,
    // as in Nights 3 and 7.
    collectors: [
      { id: 'a', name: 'Schedar', spoke: 7, deadline: 4 },
      { id: 'b', name: 'Aldebaran', spoke: 3, deadline: 11 },
      { id: 'c', name: 'Castor', spoke: 0, deadline: 12 },
      { id: 'd', name: 'Pollux', spoke: 1, deadline: 1 },
      { id: 'e', name: 'Antares', spoke: 4, deadline: 7 },
      { id: 'f', name: 'Tureis', spoke: 5, deadline: 6 },
      { id: 'g', name: 'Altair', spoke: 2, deadline: 9 },
      { id: 'h', name: 'Capella', spoke: 6, deadline: 2 },
    ],
    moons: [],
    comets: [],
    budget: 15, par: 12,
  },
  {
    id: 10,
    name: 'Eclipse Road',
    hint: 'A shadow moon guards the road — every beam must bend around it, and the deadlines do not wait.',
    rings: [
      { id: 'r0', name: 'Sun Ring', lenses: [1, 5], prisms: {}, link: null },
      { id: 'r1', name: 'Star Ring', lenses: [1, 3], prisms: {}, link: null },
      { id: 'r2', name: 'Moon Ring', lenses: [1, 4, 7], prisms: { 0: 1 }, link: null },
    ],
    // Solver path (par 13): r2+ (Ankaa), r2- (Bellatrix), r0-
    // (positioning), r1+ (Capella), r0- (positioning), r1+
    // (positioning), r2- (Furud), r1+ (positioning), r1+ (Saiph),
    // r2- (Alioth), r0+ (positioning), r0+ (Spica), r2- (Rigel).
    // The eclipse road: a shadow moon sits just outside the Star
    // Ring on spoke 0 and swallows the direct beam to Saiph — the
    // only way past it is the prism on the Moon Ring (slot 0, +1),
    // which bends the spoke-7 beam onto spoke 0 at the last ring.
    // The shadow-blind solver plans straight through the moon and
    // its replay dies there: the moon is load-bearing, as in
    // Night 6. Sparse lenses make the road long: eight stars,
    // thirteen turns, no slack anywhere.
    collectors: [
      { id: 'a', name: 'Furud', spoke: 3, deadline: 7 },
      { id: 'b', name: 'Bellatrix', spoke: 1, deadline: 2 },
      { id: 'c', name: 'Capella', spoke: 4, deadline: 4 },
      { id: 'd', name: 'Ankaa', spoke: 2, deadline: 1 },
      { id: 'e', name: 'Alioth', spoke: 7, deadline: 10 },
      { id: 'f', name: 'Saiph', spoke: 0, deadline: 9 },
      { id: 'g', name: 'Spica', spoke: 5, deadline: 12 },
      { id: 'h', name: 'Rigel', spoke: 6, deadline: 13 },
    ],
    moons: [{ ring: 1, spoke: 0 }],
    comets: [],
    budget: 16, par: 13,
  },
  {
    id: 11,
    name: 'The Double Turn',
    hint: 'The Star Ring turns twice for every Sun Ring step — the gearing is a lever, and levers cut both ways.',
    rings: [
      { id: 'r0', name: 'Sun Ring', lenses: [4, 5, 7], prisms: { 1: 1 }, link: null },
      { id: 'r1', name: 'Star Ring', lenses: [0, 5, 6], prisms: {}, link: { driver: 'r0', ratio: 2 } },
      { id: 'r2', name: 'Moon Ring', lenses: [4, 5], prisms: {}, link: null },
    ],
    // Solver path (par 14): r2+ (Alsephina), r0- (Mintaka),
    // r2- (Tureis), r2- (Alnair), r0- (positioning), r0-
    // (positioning), r2- (Capella), r2- (positioning), r2-
    // (positioning), r2- (Betelgeuse), r0- (Mirfak), r0-
    // (positioning), r0- (positioning), r2+ (Atria). The double
    // turn: the Star Ring is geared to the Sun Ring at ratio +2,
    // so every Sun Ring step swings the Star Ring two steps — a
    // lever that cuts both ways, and the Star Ring can only ever
    // sit on even spokes. The linkage-blind solver (rings turning
    // independently) finds NO solution inside the deadlines: the
    // drag is load-bearing. A lone prism on the Sun Ring bends the
    // odd spoke the gearing cannot reach.
    collectors: [
      { id: 'a', name: 'Alsephina', spoke: 5, deadline: 1 },
      { id: 'b', name: 'Alnair', spoke: 3, deadline: 4 },
      { id: 'c', name: 'Betelgeuse', spoke: 7, deadline: 10 },
      { id: 'd', name: 'Mintaka', spoke: 6, deadline: 2 },
      { id: 'e', name: 'Mirfak', spoke: 0, deadline: 11 },
      { id: 'f', name: 'Atria', spoke: 1, deadline: 14 },
      { id: 'g', name: 'Capella', spoke: 2, deadline: 7 },
      { id: 'h', name: 'Tureis', spoke: 4, deadline: 3 },
    ],
    moons: [],
    comets: [],
    budget: 17, par: 14,
  },
  {
    id: 12,
    name: 'The Grand Orrery',
    hint: 'Every star on the dome — the gear engaged, moons on the road, and Miaplacidus behind a moon no beam can reach. Only the comet at turn 5 lights it.',
    rings: [
      { id: 'r0', name: 'Sun Ring', lenses: [0, 6, 7], prisms: {}, link: null },
      { id: 'r1', name: 'Star Ring', lenses: [0, 1, 3, 4], prisms: {}, link: { driver: 'r0', ratio: 1 } },
      { id: 'r2', name: 'Moon Ring', lenses: [1, 2, 6], prisms: { 5: 1 }, link: null },
    ],
    // Solver path (par 15): r0+ (Lesath), r0+ (Bellatrix),
    // r2- (positioning), r2- (positioning), r2- (Schedar AND
    // Miaplacidus — the comet lights Miaplacidus at turn 5),
    // r0+ (positioning), r0+ (positioning), r2+ (Shaula), r0+
    // (positioning), r2+ (Sirius), r0+ (positioning), r2+
    // (Aludra), r0+ (positioning), r2+ (positioning), r2+
    // (Merak, through the prism around the spoke-0 moon). The
    // grand orrery: the Star Ring is geared to the Sun Ring (+1), two
    // shadow moons guard spokes 0 and 3, and the prism on the Moon
    // Ring bends the beam around them — Merak on spoke 0 can only
    // be lit through the prism. A third moon sits just outside the
    // Moon Ring on spoke 7, and no beam can ever reach
    // Miaplacidus past it: the comet at turn 5 is its only road.
    // A comet-blind solver finds NO solution here — the comet is
    // LOAD-BEARING at M4 (M2 seed). The linkage-blind solver
    // finds NO solution inside the deadlines, and the
    // shadow-blind plan dies at the moons.
    collectors: [
      { id: 'a', name: 'Schedar', spoke: 3, deadline: 5 },
      { id: 'b', name: 'Merak', spoke: 0, deadline: 15 },
      { id: 'c', name: 'Sirius', spoke: 5, deadline: 10 },
      { id: 'd', name: 'Shaula', spoke: 4, deadline: 8 },
      { id: 'e', name: 'Bellatrix', spoke: 2, deadline: 2 },
      { id: 'f', name: 'Miaplacidus', spoke: 7, deadline: 14 },
      { id: 'g', name: 'Aludra', spoke: 6, deadline: 12 },
      { id: 'h', name: 'Lesath', spoke: 1, deadline: 1 },
    ],
    moons: [{ ring: 1, spoke: 0 }, { ring: 1, spoke: 3 }, { ring: 2, spoke: 7 }],
    comets: [{ turn: 5, collector: 'f' }],
    budget: 18, par: 15,
  },
];

export function levelById(id) {
  return LEVELS.find((l) => l.id === id) || null;
}

// ------------------------------------------------------------------ rings
export function ringIndex(level, ringId) {
  return level.rings.findIndex((r) => r.id === ringId);
}

export function ringById(level, ringId) {
  return level.rings.find((r) => r.id === ringId) || null;
}

// Rings that can be rotated directly: every ring that is not a
// follower of another ring. A driver ring is itself rotatable.
export function rotatableRings(level) {
  return level.rings.filter((r) => !r.link).map((r) => r.id);
}

// Followers of a ring, transitively, with their compounded ratio:
// rotating `ringId` by `dir` moves follower f by ratio * dir.
export function linkedFollowers(level, ringId) {
  const out = [];
  const walk = (driverId, mult) => {
    for (const r of level.rings) {
      if (r.link && r.link.driver === driverId) {
        const ratio = mult * r.link.ratio;
        out.push({ id: r.id, ratio });
        walk(r.id, ratio);
      }
    }
  };
  walk(ringId, 1);
  return out;
}

// Pure rotation: returns the new offsets after rotating `ringId`
// one step in `dir` (+1 clockwise, -1 counter-clockwise), with
// linkage applied — or null when the ring cannot be rotated
// directly (it is a follower) or does not exist.
export function applyRotation(level, offsets, ringId, dir) {
  const ring = ringById(level, ringId);
  if (!ring || (dir !== 1 && dir !== -1)) return null;
  if (ring.link) return null; // a follower is driven, never turned directly
  const next = offsets.slice();
  const idx = ringIndex(level, ringId);
  next[idx] = mod(next[idx] + dir, SLOTS);
  for (const f of linkedFollowers(level, ringId)) {
    const fi = ringIndex(level, f.id);
    next[fi] = mod(next[fi] + f.ratio * dir, SLOTS);
  }
  return next;
}

export function mod(n, m) {
  return ((n % m) + m) % m;
}

// ------------------------------------------------------------------ beams
// traceBeams walks the sun-lamp's light outward along every spoke
// and returns which collectors it lights, plus the path of each
// open beam (for the animation): the cells it crossed, ring by
// ring, and the dome spoke where it arrives.
//
//   offsets: current rotation of each ring (index-aligned).
//   opts: { ignoreMoons } — the shadow-blind bot's switch.
//
// A beam starts at the centre on spoke a. At ring i it reads the
// cell at its current spoke: a lens passes it straight, a prism
// refracts it one spoke in the prism's direction, an empty cell
// stops it. After passing ring i, a shadow moon on that spoke
// swallows it. A beam that survives every ring reaches the dome.
export function traceBeams(level, offsets, opts = {}) {
  const ignoreMoons = !!opts.ignoreMoons;
  const lit = [];
  const beams = [];
  for (let start = 0; start < SLOTS; start++) {
    let spoke = start;
    const cells = [];
    let blocked = false;
    for (let i = 0; i < level.rings.length; i++) {
      const ring = level.rings[i];
      const rel = mod(spoke - offsets[i], SLOTS);
      if (ring.lenses.includes(rel)) {
        cells.push({ ring: i, spoke });
      } else if (ring.prisms && Object.prototype.hasOwnProperty.call(ring.prisms, rel)) {
        cells.push({ ring: i, spoke, prism: ring.prisms[rel] });
        spoke = mod(spoke + ring.prisms[rel], SLOTS);
      } else {
        blocked = true;
        break;
      }
      if (!ignoreMoons) {
        const moon = level.moons.find((m) => m.ring === i && m.spoke === spoke);
        if (moon) { blocked = true; break; }
      }
    }
    if (blocked) continue;
    const collector = level.collectors.find((c) => c.spoke === spoke);
    beams.push({ startSpoke: start, endSpoke: spoke, cells, collector: collector ? collector.id : null });
    if (collector && !lit.includes(collector.id)) lit.push(collector.id);
  }
  return { lit, beams };
}

// The spokes with an open path to the dome at these offsets.
export function openSpokes(level, offsets, opts = {}) {
  return new Set(traceBeams(level, offsets, opts).beams.map((b) => b.endSpoke));
}

export function countMoons(level) {
  return level.moons.length;
}

export function countPrisms(level) {
  let n = 0;
  for (const r of level.rings) n += Object.keys(r.prisms || {}).length;
  return n;
}

export function countLinks(level) {
  return level.rings.filter((r) => r.link).length;
}

// ------------------------------------------------------------------ runs
export function createRun(level) {
  const run = {
    level,
    offsets: level.rings.map(() => 0),
    turn: 0,
    phase: 'playing', // 'playing' | 'won' | 'lost'
    failReason: null, // 'late' | 'budget'
    score: 0,
    scoreParts: { clear: 0, collectors: 0, spare: 0 },
    lit: new Set(), // collector ids lit
    cometsFired: new Set(), // comet indexes fired this night
    deniedReason: null,
    lastEvent: null,
  };
  return run;
}

export function startRun(levelId) {
  const level = levelById(levelId);
  if (!level) return null;
  return createRun(level);
}

export function collectorsDone(run) {
  return run.lit.size;
}

export function ringByIdRun(run, id) {
  return ringById(run.level, id);
}

// Fire any comet scheduled for this turn (after the action's beams
// have been evaluated). A comet lights its collector whether or
// not the player acted for it — the light is free, the turn is not.
function fireComets(run) {
  const fired = [];
  run.level.comets.forEach((comet, i) => {
    if (comet.turn === run.turn && !run.cometsFired.has(i)) {
      run.cometsFired.add(i);
      if (!run.lit.has(comet.collector)) {
        run.lit.add(comet.collector);
        fired.push(comet.collector);
      }
    }
  });
  return fired;
}

function resolveTurn(run) {
  if (run.lit.size === run.level.collectors.length) {
    run.phase = 'won';
    const spare = run.level.budget - run.turn;
    run.scoreParts = {
      clear: 1000,
      collectors: 300 * run.level.collectors.length,
      spare: 50 * spare,
    };
    run.score = run.scoreParts.clear + run.scoreParts.collectors + run.scoreParts.spare;
    return;
  }
  // Late beats budget: a deadline passed unlit ends the night
  // even on the turn the budget would also run out.
  for (const c of run.level.collectors) {
    if (!run.lit.has(c.id) && run.turn > c.deadline) {
      run.phase = 'lost';
      run.failReason = 'late';
      run.scoreParts = { clear: 0, collectors: 300 * run.lit.size, spare: 0 };
      run.score = run.scoreParts.collectors;
      return;
    }
  }
  if (run.turn >= run.level.budget) {
    run.phase = 'lost';
    run.failReason = 'budget';
    run.scoreParts = { clear: 0, collectors: 300 * run.lit.size, spare: 0 };
    run.score = run.scoreParts.collectors;
  }
}

// Evaluate the beams at the current offsets and light whatever
// collectors they reach. Returns the newly lit collector ids.
function evalBeams(run) {
  const { lit } = traceBeams(run.level, run.offsets);
  const newly = [];
  for (const id of lit) {
    if (!run.lit.has(id)) {
      run.lit.add(id);
      newly.push(id);
    }
  }
  return newly;
}

// act(run, action) — the ONE public input. Returns true when the
// action was taken (a turn spent); false + run.deniedReason when
// it was refused and no turn was spent (cheap failure, named).
// Actions: { type: 'rotate', ring: <ring id>, dir: +1|-1 } |
// { type: 'wait' }.
export function act(run, action) {
  if (!run || run.phase !== 'playing') {
    if (run) run.deniedReason = 'none';
    return false;
  }
  if (!action || typeof action !== 'object') {
    run.deniedReason = 'none';
    return false;
  }
  if (action.type === 'wait') {
    // Waiting burns a turn and moves no ring, so the light is not
    // re-read — only a comet scheduled for this turn still arrives.
    // (The lamp shines continuously, but a collector counts as lit
    // when a turn of the rings aims the light at it; standing
    // still aims nothing new.)
    run.deniedReason = null;
    run.turn += 1;
    const comets = fireComets(run);
    run.lastEvent = { type: 'wait', newly: [], comets, turn: run.turn };
    resolveTurn(run);
    return true;
  }
  if (action.type === 'rotate') {
    const ring = ringById(run.level, action.ring);
    if (!ring || (action.dir !== 1 && action.dir !== -1)) {
      run.deniedReason = 'none';
      return false;
    }
    if (ring.link) {
      run.deniedReason = 'linked';
      return false;
    }
    run.deniedReason = null;
    const next = applyRotation(run.level, run.offsets, action.ring, action.dir);
    run.offsets = next;
    const before = run.lit.size;
    const newly = evalBeams(run);
    run.turn += 1;
    // The comet is read after the turn counter moves, so a comet
    // scheduled for this turn arrives whether the player turned a
    // ring or waited for it.
    const comets = fireComets(run);
    const beams = traceBeams(run.level, run.offsets).beams;
    run.lastEvent = {
      type: 'rotate',
      ring: action.ring,
      dir: action.dir,
      offsets: run.offsets.slice(),
      newly,
      comets,
      beams,
      litCount: run.lit.size,
      litBefore: before,
      turn: run.turn,
    };
    resolveTurn(run);
    return true;
  }
  run.deniedReason = 'none';
  return false;
}

// ------------------------------------------------------------------ ranks
export function rankFor(run) {
  if (!run || run.phase !== 'won') return null;
  const over = run.turn - run.level.par;
  if (over <= 1) return 'S';
  if (over <= 4) return 'A';
  return 'B';
}

// ------------------------------------------------------------------ solver
// Exact BFS over (offsets x lit-mask). The turn is the BFS depth,
// so the first win found is the par. A rotation that lights
// nothing new is still a real state change (it moves the rings),
// so unlike Carillon no "useful" filter applies — the state space
// is small (8^rings x 2^collectors) and BFS explores it whole.
// Deadline and budget prune dead branches (late beats budget,
// as in resolveTurn).
// opts: { ignoreLinks, ignoreMoons, ignoreComets } for the
// linkage-blind, shadow-blind and comet-blind bots. With
// ignoreLinks every ring is rotatable directly and no follower is
// dragged; with ignoreMoons the moons do not block; with
// ignoreComets no comet ever lights a collector (and waits are
// never considered, since a wait only ever serves a comet). Wait
// actions are only ever useful when the level has comets (waiting
// for one to arrive), so the solver considers them only then —
// and the visited key gains the turn, because a comet's firing
// is a function of the turn.
function bfsSolve(level, startOffsets, startLit, baseTurn, opts = {}) {
  const collectors = level.collectors;
  const allLit = (1 << collectors.length) - 1;
  const cIndex = new Map(collectors.map((c, i) => [c.id, i]));
  const hasComets = level.comets.length > 0;
  // A comet-blind solver plans as if no comet ever arrives: no
  // comet lights a collector, no wait is worth taking, and the
  // turn drops out of the visited key (nothing turn-dependent
  // remains). On a comet-load-bearing night it finds no solution.
  const useComets = hasComets && !opts.ignoreComets;
  const keyOf = (offsets, lit, turn) =>
    offsets.join(',') + '|' + lit + (useComets ? '|' + turn : '');
  const startKey = keyOf(startOffsets, startLit, baseTurn);
  // Parent-pointer queue: each entry holds its depth (path length)
  // and the queue index of its parent plus the action that got
  // here, so the path is rebuilt only once at the win — copying
  // the whole path per state made comet levels (turn in the key,
  // ~10^5 states) crawl. Same BFS order, same results.
  const queue = [{ offsets: startOffsets.slice(), lit: startLit, depth: 0, prev: -1, action: null }];
  const seen = new Set([startKey]);
  // Index-based queue head: Array.shift() is O(n) per pop and the
  // comet levels explore ~10^5 states, so a head index keeps the
  // solver fast (same BFS order, same results).
  let head = 0;
  while (head < queue.length) {
    const stateIndex = head;
    const state = queue[head++];
    const turn = baseTurn + state.depth;
    if (state.lit === allLit) {
      const path = [];
      let idx = stateIndex;
      while (queue[idx].action) {
        path.push(queue[idx].action);
        idx = queue[idx].prev;
      }
      path.reverse();
      return { turns: turn, path };
    }
    if (turn >= level.budget) continue;
    const rotatable = opts.ignoreLinks
      ? level.rings.map((r) => r.id)
      : rotatableRings(level);
    const actions = [];
    for (const ringId of rotatable) {
      actions.push({ type: 'rotate', ring: ringId, dir: 1 });
      actions.push({ type: 'rotate', ring: ringId, dir: -1 });
    }
    if (useComets) actions.push({ type: 'wait' });
    for (const action of actions) {
      let nextOffsets = state.offsets;
      if (action.type === 'rotate') {
        if (opts.ignoreLinks) {
          const idx = ringIndex(level, action.ring);
          nextOffsets = state.offsets.slice();
          nextOffsets[idx] = mod(nextOffsets[idx] + action.dir, SLOTS);
        } else {
          nextOffsets = applyRotation(level, state.offsets, action.ring, action.dir);
          if (!nextOffsets) continue;
        }
      }
      const newTurn = turn + 1;
      // Lit set after this action. A rotation re-reads the beams
      // at the new offsets; a wait moves no ring, so it lights
      // nothing new — only a comet scheduled for the new turn can
      // light a collector on a wait.
      let newLit = state.lit;
      if (action.type === 'rotate') {
        const { lit } = traceBeams(level, nextOffsets, { ignoreMoons: !!opts.ignoreMoons });
        for (const id of lit) newLit |= (1 << cIndex.get(id));
      }
      if (useComets) {
        for (const comet of level.comets) {
          if (comet.turn === newTurn) newLit |= (1 << cIndex.get(comet.collector));
        }
      }
      // Late check: any collector still unlit past deadline.
      let late = false;
      for (let ci = 0; ci < collectors.length; ci++) {
        if (!(newLit & (1 << ci)) && newTurn > collectors[ci].deadline) { late = true; break; }
      }
      if (late) continue;
      const key = keyOf(nextOffsets, newLit, newTurn);
      if (seen.has(key)) continue;
      seen.add(key);
      queue.push({
        offsets: nextOffsets,
        lit: newLit,
        depth: state.depth + 1,
        prev: stateIndex,
        action,
      });
    }
  }
  return null;
}

export function solve(level, opts = {}) {
  const startOffsets = level.rings.map(() => 0);
  // A level whose collectors are already lit at the start (no
  // rotation needed) has par 0 — the design must not do this.
  return bfsSolve(level, startOffsets, 0, 0, opts);
}

export function solveFromRun(run, opts = {}) {
  if (!run || run.phase !== 'playing') return null;
  const level = run.level;
  let startLit = 0;
  level.collectors.forEach((c, i) => {
    if (run.lit.has(c.id)) startLit |= (1 << i);
  });
  return bfsSolve(level, run.offsets, startLit, run.turn, opts);
}

// ------------------------------------------------------------------ rng
// mulberry32 — deterministic seeded RNG for the bot harness (the
// sim itself never rolls dice).
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

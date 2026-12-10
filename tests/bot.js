// Starwheel v0.4.0 — bot harness (anti-slop gates).
// Run: node tests/bot.js
//
// Gates (M4 — 12 nights, pars 5,5,6,7,8,9,10,11,12,13,14,15):
//  - Decision bot (exact BFS search, replayed through act())
//    clears every level within budget, in exactly par turns.
//  - No-input bot (wait every turn) loses every level.
//  - Greedy bots lose every level: rotate-first (always the Sun
//    Ring, clockwise) spins the inner ring and never lines up
//    the outer rings; rotate-outermost (always the Moon Ring,
//    clockwise) lights the two easy spokes and then spins past
//    the rest while the deadlines pass.
//  - Random-act bot (uniform random ring / direction / wait, 100
//    seeds per level, plus 4 extra seed bases for margin) wins 0
//    on every level: the orrery holds three rings, only a few
//    alignments light a given star, the ordering rule forces a
//    sequence, and the deadlines are tight — blind turning cannot
//    flail into a win.
//  - Linkage-blind bot (the solver with gear linkage disabled)
//    finds NO solution for Level 3, where the Sun Ring drags the
//    Star Ring with it and the tight deadlines need every dragged
//    turn, and still clears the unlinked levels (1, 2) at par.
//  - Shadow-blind bot (the solver with moons disabled) still
//    clears every M1 level at par — no M1 level has a moon, so
//    ignoring them changes nothing. M4 moon levels must fail it.
import { LEVELS, startRun, act, solve, mulberry32, applyRotation, traceBeams, rotatableRings } from '../physics.js';

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log('  PASS ' + name);
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

// Rotate-first: always the first rotatable ring, clockwise — the
// "spin the big ring" one-strategy bot.
function playRotateFirst(run) {
  const rings = run.level.rings.filter((r) => !r.link).map((r) => r.id);
  while (run.phase === 'playing') {
    let acted = false;
    for (const ring of rings) {
      if (act(run, { type: 'rotate', ring, dir: 1 })) { acted = true; break; }
    }
    if (!acted) act(run, { type: 'wait' });
  }
  return run;
}

// Rotate-outermost: always the outermost ring, clockwise — the
// "spin the edge" one-strategy bot. It lights the two easy spokes
// and then spins past the rest.
function playRotateOutermost(run) {
  const rings = run.level.rings.filter((r) => !r.link).map((r) => r.id);
  const outer = rings[rings.length - 1];
  while (run.phase === 'playing') {
    if (!act(run, { type: 'rotate', ring: outer, dir: 1 })) act(run, { type: 'wait' });
  }
  return run;
}

// Random-act bot, Sunroot model: each turn, up to 30 tries to
// pick a successful action — rotate a random ring in a random
// direction (0.8) or wait (0.2); a denial is retried, a wait
// always succeeds. If no action succeeds, wait.
function playRandom(run, rng) {
  const rings = run.level.rings.filter((r) => !r.link).map((r) => r.id);
  while (run.phase === 'playing') {
    let acted = false;
    for (let tries = 0; tries < 30 && !acted; tries++) {
      if (rng() < 0.8) {
        const ring = rings[Math.floor(rng() * rings.length)];
        const dir = rng() < 0.5 ? 1 : -1;
        acted = act(run, { type: 'rotate', ring, dir });
      } else {
        acted = act(run, { type: 'wait' });
      }
    }
    if (!acted) act(run, { type: 'wait' });
  }
  return run;
}

// Rotate-nearest: light the unlit collector with the nearest
// deadline if any single rotation does it, else spin the Sun Ring
// clockwise. A greedy "chase the deadline" one-strategy bot.
function playRotateNearest(run) {
  while (run.phase === 'playing') {
    const level = run.level;
    const unlit = level.collectors.filter((c) => !run.lit.has(c.id));
    const nearest = unlit.slice().sort((a, b) => a.deadline - b.deadline)[0];
    let picked = null;
    if (nearest) {
      for (const ring of rotatableRings(level)) {
        for (const dir of [1, -1]) {
          const next = applyRotation(level, run.offsets, ring, dir);
          if (traceBeams(level, next).lit.includes(nearest.id)) { picked = { ring, dir }; break; }
        }
        if (picked) break;
      }
    }
    if (!picked) {
      const rings = rotatableRings(level);
      picked = { ring: rings[0], dir: 1 };
    }
    if (!act(run, { type: 'rotate', ring: picked.ring, dir: picked.dir })) act(run, { type: 'wait' });
  }
  return run;
}

// Rotate-biggest: always spin the ring with the most lenses,
// clockwise — the "spin the fattest ring" one-strategy bot.
function playRotateBiggest(run) {
  const rings = run.level.rings.filter((r) => !r.link);
  const biggest = rings.slice().sort((a, b) => b.lenses.length - a.lenses.length)[0];
  while (run.phase === 'playing') {
    if (!act(run, { type: 'rotate', ring: biggest.id, dir: 1 })) act(run, { type: 'wait' });
  }
  return run;
}

for (const level of LEVELS) {
  const sol = solve(level);
  check(`L${level.id} ${level.name}: solver finds a solution`, sol !== null);
  if (sol) {
    const run = startRun(level.id);
    for (const a of sol.path) act(run, a);
    check(`L${level.id}: decision bot clears within budget`, run.phase === 'won' && run.turn <= level.budget,
      `phase=${run.phase} turn=${run.turn}/${level.budget}`);
    check(`L${level.id}: decision bot turns == par (${level.par})`, sol.turns === level.par, `solver=${sol.turns}`);
  }

  const idle = startRun(level.id);
  while (idle.phase === 'playing') act(idle, { type: 'wait' });
  check(`L${level.id}: no-input bot loses`, idle.phase === 'lost', `phase=${idle.phase} fail=${idle.failReason}`);

  const first = playRotateFirst(startRun(level.id));
  check(`L${level.id}: rotate-first bot loses`, first.phase === 'lost',
    `phase=${first.phase} fail=${first.failReason} turn=${first.turn}`);
  const outer = playRotateOutermost(startRun(level.id));
  check(`L${level.id}: rotate-outermost bot loses`, outer.phase === 'lost',
    `phase=${outer.phase} fail=${outer.failReason} turn=${outer.turn}`);

  // Random-act bot: 100 seeds on the documented base, plus 4
  // extra bases for margin — blind turning must fail everywhere.
  const BASES = [2000, 7000, 12000, 17000, 22000];
  let totalWins = 0;
  for (const base of BASES) {
    let wins = 0;
    for (let s = 0; s < 100; s++) {
      const rng = mulberry32(base + level.id * 317 + s);
      const run = playRandom(startRun(level.id), rng);
      if (run.phase === 'won') wins++;
    }
    console.log(`  L${level.id}: random-act bot won ${wins}/100 (seed base ${base})`);
    totalWins += wins;
  }
  check(`L${level.id}: random-act bot wins 0/500 across 5 seed bases`, totalWins === 0, `wins=${totalWins}`);

  // Linkage-blind: the solver with gear linkage disabled. The
  // geared levels (3, 7, 9, 11, 12) are built so the drag is
  // load-bearing — the blind solver finds no solution at all
  // inside their tight deadlines. The unlinked levels still clear
  // at par.
  const LINKED_LEVELS = new Set([3, 7, 9, 11, 12]);
  const blind = solve(level, { ignoreLinks: true });
  if (LINKED_LEVELS.has(level.id)) {
    check(`L${level.id}: linkage-blind bot fails (the gear drag is load-bearing)`,
      blind === null, blind ? `linkage-blind=${blind.turns}` : 'no linkage-blind solution');
  } else {
    check(`L${level.id}: linkage-blind bot clears the unlinked level`,
      blind !== null && blind.turns === level.par, blind ? `linkage-blind=${blind.turns}` : 'null');
  }

  // Shadow-blind: the solver with moons disabled. On a moon level
  // the blind plan goes straight through the moon — replaying it
  // through the real sim must lose (the moon is load-bearing, as
  // the M4 depth gate will require). On a moonless level the blind
  // solver still clears at par.
  const MOON_LEVELS = new Set([6, 10, 12]);
  const sBlind = solve(level, { ignoreMoons: true });
  if (MOON_LEVELS.has(level.id)) {
    check(`L${level.id}: shadow-blind bot fails (its plan dies at the moon)`, (() => {
      if (!sBlind) return false;
      const r = startRun(level.id);
      for (const a of sBlind.path) act(r, a);
      while (r.phase === 'playing') act(r, { type: 'wait' });
      return r.phase === 'lost';
    })(), sBlind ? `shadow-blind=${sBlind.turns}` : 'no shadow-blind solution');
  } else {
    check(`L${level.id}: shadow-blind bot clears the moonless level`,
      sBlind !== null && sBlind.turns === level.par, sBlind ? `shadow-blind=${sBlind.turns}` : 'null');
  }

  // Comet-blind: the solver with comets disabled. On the
  // comet-load-bearing nights (8, 12) the comet is the only road
  // to its star — the blind solver finds NO solution at all. On
  // every other level the blind solver still clears at par.
  const COMET_LEVELS = new Set([8, 12]);
  const cBlind = solve(level, { ignoreComets: true });
  if (COMET_LEVELS.has(level.id)) {
    check(`L${level.id}: comet-blind bot fails (the comet is the only road to its star)`,
      cBlind === null, cBlind ? `comet-blind=${cBlind.turns}` : 'no comet-blind solution');
  } else {
    check(`L${level.id}: comet-blind bot clears the comet-less level`,
      cBlind !== null && cBlind.turns === level.par, cBlind ? `comet-blind=${cBlind.turns}` : 'null');
  }
}

// One-strategy bots, M4: rotate-nearest (always light the
// nearest-deadline star, else spin the Sun Ring) and
// rotate-biggest (always spin the ring with the most lenses).
// The greedy nearest-deadline heuristic clears the tutorial
// nights and the counterweight, where the puzzle is a straight
// sequence — and fails every depth night (4, 5, 6, 8, 9, 10, 11,
// 12), where the systems interact. Rotate-biggest fails
// everywhere: spinning the fattest ring never lines up the rest.
for (const level of LEVELS) {
  const nearest = playRotateNearest(startRun(level.id));
  const DEPTH_LEVELS = new Set([4, 5, 6, 8, 9, 10, 11, 12]);
  if (DEPTH_LEVELS.has(level.id)) {
    check(`L${level.id}: rotate-nearest bot fails the depth night`, nearest.phase === 'lost',
      `phase=${nearest.phase} lit=${nearest.lit.size}/${level.collectors.length} turn=${nearest.turn}`);
  } else {
    console.log(`  L${level.id}: rotate-nearest bot ${nearest.phase} (turn ${nearest.turn}, lit ${nearest.lit.size}/${level.collectors.length}) — early night, no gate`);
  }
  const biggest = playRotateBiggest(startRun(level.id));
  check(`L${level.id}: rotate-biggest bot loses`, biggest.phase === 'lost',
    `phase=${biggest.phase} fail=${biggest.failReason} turn=${biggest.turn}`);
}

if (failed > 0) { console.error(`bot: ${failed} failure(s)`); process.exit(1); }
console.log('bot: all gates pass');

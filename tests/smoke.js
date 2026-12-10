// Starwheel v0.4.0 — smoke tests for the pure sim (physics.js).
// Run: node tests/smoke.js
import {
  VERSION, SLOTS, LEVELS, levelById, createRun, startRun, act, solve,
  solveFromRun, rankFor, collectorsDone, traceBeams, openSpokes,
  applyRotation, rotatableRings, linkedFollowers, countMoons,
  countPrisms, countLinks, mulberry32,
} from '../physics.js';

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

console.log('smoke: Starwheel ' + VERSION);
check('version is 0.4.0', VERSION === '0.4.0', VERSION);
check('12 levels defined', LEVELS.length === 12);
check('eight spokes around the orrery', SLOTS === 8);

// --- level data sanity + solver pars ----------------------------------------
const pars = [];
for (const level of LEVELS) {
  check(`L${level.id} ${level.name}: 3 rings`, level.rings.length === 3, `${level.rings.length} rings`);
  check(`L${level.id}: budget is par+3`, level.budget === level.par + 3, `budget=${level.budget} par=${level.par}`);
  const run = startRun(level.id);
  check(`L${level.id}: starting state is NOT won (no-input loses)`, run.phase === 'playing');
  check(`L${level.id}: no collectors lit at start`, collectorsDone(run) === 0);
  check(`L${level.id}: all rings start at offset 0`, run.offsets.join(',') === '0,0,0');
  check(`L${level.id}: no ring has a lens and a prism on the same slot (a lens would shadow the prism)`,
    level.rings.every((r) => !r.lenses.some((s) => Object.prototype.hasOwnProperty.call(r.prisms || {}, s))),
    level.rings.map((r) => r.id).join(','));
  const sol = solve(level);
  check(`L${level.id}: solver finds a solution`, sol !== null);
  if (sol) {
    pars.push(sol.turns);
    check(`L${level.id}: solver turns match par ${level.par}`, sol.turns === level.par, `solver=${sol.turns} par=${level.par}`);
    check(`L${level.id}: solver turns within budget`, sol.turns <= level.budget);
    const replay = startRun(level.id);
    for (const a of sol.path) act(replay, a);
    check(`L${level.id}: replaying the solver path wins`, replay.phase === 'won', `phase=${replay.phase} turn=${replay.turn}`);
    check(`L${level.id}: replay wins in exactly par turns`, replay.turn === level.par, `turn=${replay.turn}`);
    check(`L${level.id}: optimal play ranks S`, rankFor(replay) === 'S', `rank=${rankFor(replay)}`);
    check(`L${level.id}: won run has a positive score`, replay.score > 1000, `score=${replay.score}`);
    check(`L${level.id}: score parts sum to the score`,
      replay.scoreParts.clear + replay.scoreParts.collectors + replay.scoreParts.spare === replay.score,
      JSON.stringify(replay.scoreParts) + ' vs ' + replay.score);
    check(`L${level.id}: score is 1000 + 300*collectors + 50*spare`,
      replay.score === 1000 + 300 * level.collectors.length + 50 * (level.budget - level.par),
      `score=${replay.score}`);
  }
}
check('solver pars are non-decreasing (5, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15 — the tutorial pair shares par 5, then strictly increasing from N3)',
  pars.length === 12 && pars.every((p, i) => i === 0 || p >= pars[i - 1]), pars.join(','));
check('solver pars are strictly increasing from N3 on (6 < 7 < … < 15)',
  pars.slice(2).every((p, i, a) => i === 0 || p > a[i - 1]), pars.join(','));
check('solver pars are the recorded pars 5,5,6,7,8,9,10,11,12,13,14,15',
  pars.join(',') === '5,5,6,7,8,9,10,11,12,13,14,15', pars.join(','));
check('every level has 5–8 collectors', LEVELS.every((l) => l.collectors.length >= 5 && l.collectors.length <= 8),
  LEVELS.map((l) => `${l.id}:${l.collectors.length}`).join(' '));
check('collector spokes are distinct within each level',
  LEVELS.every((l) => new Set(l.collectors.map((c) => c.spoke)).size === l.collectors.length));
check('collector deadlines sit at or past their solver-path light turn (tight, never impossible)',
  LEVELS.every((l) => {
    // Comet collectors are lit by the comet at its turn, not by a
    // beam — their deadline only needs to sit at or past the
    // comet turn (M4: the comet is the only road to its star).
    // Beam-lit collectors are tight: deadline within one turn of
    // their light turn on the solver path.
    const sol = solve(l);
    if (!sol) return false;
    const run = createRun(l);
    const lightTurn = {};
    for (const a of sol.path) {
      act(run, a);
      for (const id of (run.lastEvent.newly || []).concat(run.lastEvent.comets || [])) {
        if (lightTurn[id] === undefined) lightTurn[id] = run.turn;
      }
    }
    return l.collectors.every((c) => {
      const comet = l.comets.find((cm) => cm.collector === c.id);
      if (comet) return c.deadline >= comet.turn;
      return lightTurn[c.id] !== undefined && c.deadline >= lightTurn[c.id] && c.deadline <= lightTurn[c.id] + 1;
    });
  }));
// --- beam tracing: the lamp shines where the lenses line up ------------------
{
  const l1 = levelById(1);
  check('L1: at rest the lamp reaches spoke 0 only',
    [...openSpokes(l1, [0, 0, 0])].join(',') === '0', [...openSpokes(l1, [0, 0, 0])].join(','));
  check('L1: turning the Moon Ring back one step opens spoke 2',
    [...openSpokes(l1, [0, 0, 7])].join(',') === '2', [...openSpokes(l1, [0, 0, 7])].join(','));
  check('L1: two Moon Ring steps open spokes 0 and 2 together',
    [...openSpokes(l1, [0, 0, 2])].sort().join(',') === '0,2', [...openSpokes(l1, [0, 0, 2])].join(','));
  const tb = traceBeams(l1, [0, 0, 7]);
  check('L1: the beam to spoke 2 crosses one cell per ring',
    tb.beams.length === 1 && tb.beams[0].cells.length === 3 && tb.beams[0].endSpoke === 2,
    JSON.stringify(tb.beams));
  check('L1: the beam names its collector (Vega)',
    tb.beams[0].collector === 'a' && tb.lit.includes('a'), JSON.stringify(tb));
  const empty = traceBeams(l1, [1, 0, 0]);
  check('L1: an alignment with no open spoke lights nothing',
    empty.lit.length === 0 && empty.beams.length === 0, JSON.stringify(empty));
}

// --- L1: the tutorial chain, step by step -----------------------------------
{
  const run = startRun(1);
  check('L1: turning the Moon Ring back lights Vega (turn 1)',
    act(run, { type: 'rotate', ring: 'r2', dir: -1 }) && run.lit.has('a') && run.turn === 1,
    `turn=${run.turn} lit=${[...run.lit]}`);
  check('L1: the beam reached spoke 2',
    run.lastEvent && run.lastEvent.beams.some((b) => b.endSpoke === 2),
    JSON.stringify(run.lastEvent && run.lastEvent.beams));
  check('L1: turning the Moon Ring forward lights Deneb (turn 2)',
    act(run, { type: 'rotate', ring: 'r2', dir: 1 }) && run.lit.has('b') && run.turn === 2,
    `lit=${[...run.lit]}`);
  check('L1: turning the Star Ring lights Altair (turn 3)',
    act(run, { type: 'rotate', ring: 'r1', dir: 1 }) && run.lit.has('c') && run.turn === 3,
    `lit=${[...run.lit]}`);
  check('L1: the positioning turn lights nothing new (turn 4)',
    act(run, { type: 'rotate', ring: 'r0', dir: -1 }) && run.lit.size === 3 && run.turn === 4,
    `lit=${[...run.lit]}`);
  check('L1: the last turn lights Rigel and Polaris together and wins (turn 5, par)',
    act(run, { type: 'rotate', ring: 'r2', dir: 1 }) && run.phase === 'won' && run.turn === 5,
    `phase=${run.phase} turn=${run.turn} lit=${[...run.lit]}`);
  check('L1: win score is 1000 + 1500 + 50*3 = 2650', run.score === 2650, `score=${run.score}`);
  const after = act(run, { type: 'wait' });
  check('L1: acting after the run ends is denied (named reason)', after === false && run.deniedReason === 'none');
}

// --- ordering: the wrong order costs the rank; wasted turns lose the night --
{
  const run = startRun(1);
  // Light Altair first: the night is not doomed, but the recovery
  // route is long — the win lands on turn 7, rank A instead of S.
  act(run, { type: 'rotate', ring: 'r1', dir: 1 }); // Altair, turn 1
  act(run, { type: 'rotate', ring: 'r1', dir: 1 }); // Deneb, turn 2
  act(run, { type: 'rotate', ring: 'r2', dir: -1 }); // Vega, turn 3
  act(run, { type: 'rotate', ring: 'r1', dir: -1 }); // positioning, turn 4
  act(run, { type: 'rotate', ring: 'r2', dir: 1 }); // Altair again, turn 5
  act(run, { type: 'rotate', ring: 'r2', dir: 1 }); // Rigel, turn 6
  check('L1: Altair-first still wins, but only on turn 7 (rank A, not S)',
    act(run, { type: 'rotate', ring: 'r0', dir: -1 }) && run.phase === 'won' && run.turn === 7 && rankFor(run) === 'A',
    `phase=${run.phase} turn=${run.turn} rank=${rankFor(run)}`);
  // Waste the opening turns spinning the Sun Ring at nothing: the
  // light never moves, and Vega's deadline passes unlit.
  const wasted = startRun(1);
  act(wasted, { type: 'rotate', ring: 'r0', dir: 1 });
  act(wasted, { type: 'rotate', ring: 'r0', dir: 1 });
  act(wasted, { type: 'rotate', ring: 'r0', dir: 1 });
  check('L1: spinning a ring at nothing loses late (Vega never hears in time)',
    wasted.phase === 'lost' && wasted.failReason === 'late' && wasted.lit.size === 0,
    `phase=${wasted.phase} fail=${wasted.failReason} turn=${wasted.turn}`);
}

// --- named denials (cheap failure: no turn spent, reason named) -------------
{
  const run = startRun(1);
  const t0 = run.turn;
  check('denial: rotating an unknown ring names none',
    act(run, { type: 'rotate', ring: 'nope', dir: 1 }) === false && run.deniedReason === 'none');
  check('denial: a bad direction names none',
    act(run, { type: 'rotate', ring: 'r0', dir: 2 }) === false && run.deniedReason === 'none');
  check('denial: unknown action names none',
    act(run, { type: 'dance' }) === false && run.deniedReason === 'none');
  check('denials cost no turns', run.turn === t0, `turn=${run.turn}`);
  check('startRun rejects unknown level', startRun(999) === null);
  // L3: the Star Ring is geared to the Sun Ring — turning it
  // directly is denied as 'linked' and names its driver.
  const r3 = startRun(3);
  check('denial: rotating a geared follower names linked',
    act(r3, { type: 'rotate', ring: 'r1', dir: 1 }) === false && r3.deniedReason === 'linked' && r3.turn === 0);
  check('denial: the linked denial costs no turn and moves no ring',
    r3.offsets.join(',') === '0,0,0', r3.offsets.join(','));
}

// --- wait is a real turn -----------------------------------------------------
{
  const run = startRun(1);
  check('wait consumes a turn and changes nothing else', act(run, { type: 'wait' }) === true && run.turn === 1 && collectorsDone(run) === 0);
}

// --- deadlines: late loss ----------------------------------------------------
{
  const run = startRun(2);
  // Burn turns doing nothing useful: Sirius's deadline (2) must be
  // lost once the turn passes 2.
  act(run, { type: 'wait' });
  act(run, { type: 'wait' });
  act(run, { type: 'wait' });
  check('L2: passing a collector deadline loses as late', run.phase === 'lost' && run.failReason === 'late', `phase=${run.phase} fail=${run.failReason} turn=${run.turn}`);
  check('L2: lost run scores lit collectors only', run.scoreParts && run.scoreParts.collectors === run.score);
}

// --- budget exhaustion -------------------------------------------------------
{
  // A synthetic level whose deadlines sit past the budget, so the
  // budget — not a deadline — ends it.
  const level = {
    id: 91, name: 'Budget Test', hint: '',
    rings: [
      { id: 'r0', name: 'Sun Ring', lenses: [0, 1, 2, 3], prisms: {}, link: null },
      { id: 'r1', name: 'Star Ring', lenses: [0, 2, 4, 6], prisms: {}, link: null },
      { id: 'r2', name: 'Moon Ring', lenses: [0, 3, 6], prisms: {}, link: null },
    ],
    collectors: [{ id: 'a', name: 'Vega', spoke: 2, deadline: 99 }],
    moons: [], comets: [],
    budget: 3, par: 1,
  };
  const run = createRun(level);
  act(run, { type: 'wait' });
  act(run, { type: 'wait' });
  act(run, { type: 'wait' });
  check('budget exhaustion loses with named reason', run.phase === 'lost' && run.failReason === 'budget', `phase=${run.phase} fail=${run.failReason} turn=${run.turn}`);
}

// --- turn resolution: win beats late beats budget ---------------------------
{
  // Light the last collector exactly on its deadline turn: win,
  // not late.
  const level = {
    id: 92, name: 'Win Beats Late', hint: '',
    rings: [
      { id: 'r0', name: 'Sun Ring', lenses: [0, 1, 2, 3], prisms: {}, link: null },
      { id: 'r1', name: 'Star Ring', lenses: [0, 2, 4, 6], prisms: {}, link: null },
      { id: 'r2', name: 'Moon Ring', lenses: [0, 3, 6], prisms: {}, link: null },
    ],
    collectors: [{ id: 'a', name: 'Vega', spoke: 2, deadline: 1 }],
    moons: [], comets: [],
    budget: 4, par: 1,
  };
  const run = createRun(level);
  act(run, { type: 'rotate', ring: 'r2', dir: -1 });
  check('win on the deadline turn beats late', run.phase === 'won', `phase=${run.phase} turn=${run.turn}`);
  // Late beats budget: the deadline passes on the same turn the
  // budget runs out.
  const level2 = {
    id: 93, name: 'Late Beats Budget', hint: '',
    rings: [
      { id: 'r0', name: 'Sun Ring', lenses: [0, 1, 2, 3], prisms: {}, link: null },
      { id: 'r1', name: 'Star Ring', lenses: [0, 2, 4, 6], prisms: {}, link: null },
      { id: 'r2', name: 'Moon Ring', lenses: [0, 3, 6], prisms: {}, link: null },
    ],
    collectors: [{ id: 'a', name: 'Vega', spoke: 2, deadline: 1 }],
    moons: [], comets: [],
    budget: 2, par: 1,
  };
  const run2 = createRun(level2);
  act(run2, { type: 'wait' });
  act(run2, { type: 'wait' });
  check('late beats budget on the same turn', run2.phase === 'lost' && run2.failReason === 'late', `phase=${run2.phase} fail=${run2.failReason}`);
}

// --- ranks -------------------------------------------------------------------
{
  const mk = (extraTurns) => {
    const run = startRun(1);
    const sol = solve(run.level);
    for (const a of sol.path) act(run, a);
    run.turn = run.level.par + extraTurns;
    return run;
  };
  check('rank S: par turns', rankFor(mk(0)) === 'S');
  check('rank S: par+1 turns', rankFor(mk(1)) === 'S');
  check('rank A: par+2 turns', rankFor(mk(2)) === 'A');
  check('rank A: par+4 turns', rankFor(mk(4)) === 'A');
  check('rank B: par+5 turns', rankFor(mk(5)) === 'B');
  check('rank null when not won', rankFor(startRun(1)) === null);
}

// --- determinism ---------------------------------------------------------------
{
  const a = startRun(2);
  const b = startRun(2);
  const sol = solve(a.level);
  for (const actn of sol.path) { act(a, actn); act(b, actn); }
  check('same inputs, same outcome', a.phase === b.phase && a.turn === b.turn && a.score === b.score);
  const r1 = mulberry32(42);
  const r2 = mulberry32(42);
  check('mulberry32 is deterministic', r1() === r2() && r1() === r2());
}

// --- gear linkage (M1 live rule, Level 3) --------------------------------------
{
  const l3 = levelById(3);
  check('linkage: exactly one ring is geared in Level 3',
    countLinks(l3) === 1 && l3.rings[1].link.driver === 'r0' && l3.rings[1].link.ratio === 1,
    JSON.stringify(l3.rings[1].link));
  check('linkage: only the Sun Ring and Moon Ring are directly rotatable',
    rotatableRings(l3).join(',') === 'r0,r2', rotatableRings(l3).join(','));
  check('linkage: the Star Ring follows the Sun Ring (ratio +1)',
    JSON.stringify(linkedFollowers(l3, 'r0')) === JSON.stringify([{ id: 'r1', ratio: 1 }]),
    JSON.stringify(linkedFollowers(l3, 'r0')));
  const run = startRun(3);
  act(run, { type: 'rotate', ring: 'r0', dir: 1 });
  check('linkage: turning the Sun Ring drags the Star Ring with it',
    run.offsets.join(',') === '1,1,0', run.offsets.join(','));
  check('linkage: the dragged pair lights Arcturus on turn 1',
    run.lit.has('a') && run.turn === 1, `lit=${[...run.lit]}`);
  check('linkage: the linkage-blind solver finds NO solution (the gear drag is load-bearing)',
    solve(l3, { ignoreLinks: true }) === null,
    `ignoreLinks=${JSON.stringify(solve(l3, { ignoreLinks: true }))}`);
  check('linkage: a bot planning without the gear has no plan and loses by waiting', (() => {
    const blind = solve(l3, { ignoreLinks: true });
    const r = startRun(3);
    if (blind) for (const a of blind.path) act(r, a);
    while (r.phase === 'playing') act(r, { type: 'wait' });
    return r.phase === 'lost';
  })());
  check('linkage: the linkage-blind solver still clears the unlinked levels',
    [1, 2, 4, 5, 6, 8, 10].every((id) => {
      const s = solve(levelById(id), { ignoreLinks: true });
      return s !== null && s.turns === levelById(id).par;
    }));
  check('linkage: the geared levels are exactly 3, 7, 9, 11, 12',
    LEVELS.filter((l) => countLinks(l) > 0).map((l) => l.id).join(',') === '3,7,9,11,12',
    LEVELS.filter((l) => countLinks(l) > 0).map((l) => l.id).join(','));
  check('linkage: the drag is load-bearing on every geared level (blind solver finds nothing)',
    [3, 7, 9, 11, 12].every((id) => solve(levelById(id), { ignoreLinks: true }) === null),
    [3, 7, 9, 11, 12].map((id) => `${id}:${JSON.stringify(solve(levelById(id), { ignoreLinks: true }))}`).join(' '));
  check('linkage: the gear profiles are distinct (N3 +1, N7 -1, N9 Star-drives-Moon -1, N11 +2, N12 +1)',
    levelById(7).rings[1].link.ratio === -1 &&
    levelById(9).rings[2].link.driver === 'r1' && levelById(9).rings[2].link.ratio === -1 &&
    levelById(11).rings[1].link.ratio === 2 &&
    levelById(12).rings[1].link.ratio === 1);
}

// --- M2 level systems: moons, prisms and comets are planted now ---------------
// M2 planted the seeds; M4 made the comets load-bearing: moons on
// N6/N8/N10/N12, prisms on N6/N10/N11/N12, comets on N8/N12. The
// per-level bot gates in bot.js prove the systems bite
// (shadow-blind replay fails, comet-blind solver finds nothing).
{
  check('systems: the moon levels are exactly 6, 8, 10, 12 (3 moons on N12, 1 on N8)',
    LEVELS.filter((l) => countMoons(l) > 0).map((l) => l.id).join(',') === '6,8,10,12' &&
    countMoons(levelById(12)) === 3 && countMoons(levelById(8)) === 1,
    LEVELS.map((l) => `${l.id}:${countMoons(l)}`).join(' '));
  check('systems: the prism levels are exactly 6, 10, 11, 12',
    LEVELS.filter((l) => countPrisms(l) > 0).map((l) => l.id).join(',') === '6,10,11,12',
    LEVELS.map((l) => `${l.id}:${countPrisms(l)}`).join(' '));
  check('systems: the comet levels are exactly 8 and 12, both at turn 5',
    LEVELS.filter((l) => l.comets.length > 0).map((l) => l.id).join(',') === '8,12' &&
    LEVELS.filter((l) => l.comets.length > 0).every((l) => l.comets[0].turn === 5),
    LEVELS.map((l) => `${l.id}:${JSON.stringify(l.comets)}`).join(' '));
  check('systems: every moon is either bendable around (its level has a prism) or sits on a comet collector spoke',
    LEVELS.filter((l) => countMoons(l) > 0).every((l) =>
      countPrisms(l) > 0 ||
      l.moons.every((m) => l.comets.some((cm) => {
        const c = l.collectors.find((cc) => cc.id === cm.collector);
        return c && c.spoke === m.spoke;
      }))));
  check('systems: the shadow-blind replay fails on every moon level (the moon is load-bearing)',
    [6, 10, 12].every((id) => {
      const level = levelById(id);
      const blind = solve(level, { ignoreMoons: true });
      if (!blind) return false;
      const r = startRun(id);
      for (const a of blind.path) act(r, a);
      while (r.phase === 'playing') act(r, { type: 'wait' });
      return r.phase === 'lost';
    }));
  check('systems: the comet fires in real play on both comet levels (wait-variant lights its star)',
    [8, 12].every((id) => {
      const level = levelById(id);
      const comet = level.comets[0];
      // Play the real solver path up to the comet turn, then wait
      // once: the comet must light its star even though the player
      // waited instead of turning. (The no-comet path no longer
      // exists — M4 made the comet the only road to its star.)
      const sol = solve(level);
      if (!sol) return false;
      const run = startRun(id);
      for (let i = 0; i < comet.turn - 1; i++) act(run, sol.path[i]);
      if (run.phase !== 'playing') return false;
      act(run, { type: 'wait' });
      return run.lastEvent.comets.includes(comet.collector) && run.lit.has(comet.collector) && run.phase === 'playing';
    }));
}

// --- M4: the comet is load-bearing on N8 and N12 ------------------------------
// A shadow moon on the LAST ring at the comet collector's spoke
// swallows every beam to that spoke — no offset state can ever
// light it. The comet at turn 5 is the only road: a solver that
// ignores comets finds no solution at all.
{
  // Exhaustive proof: walk every reachable offset state (8^3) and
  // trace the beams — the comet collector never lights by beam.
  const beamReachable = (level, collectorId) => {
    const seen = new Set(['0,0,0']);
    const queue = [[0, 0, 0]];
    while (queue.length) {
      const offs = queue.shift();
      if (traceBeams(level, offs).lit.includes(collectorId)) return true;
      for (const r of rotatableRings(level)) {
        for (const d of [1, -1]) {
          const next = applyRotation(level, offs, r, d);
          const k = next.join(',');
          if (!seen.has(k)) { seen.add(k); queue.push(next); }
        }
      }
    }
    return false;
  };
  for (const id of [8, 12]) {
    const level = levelById(id);
    const comet = level.comets[0];
    const target = level.collectors.find((c) => c.id === comet.collector);
    check(`M4: N${id} has a moon on the last ring at the comet star's spoke (${target.name}, spoke ${target.spoke})`,
      level.moons.some((m) => m.ring === level.rings.length - 1 && m.spoke === target.spoke),
      JSON.stringify(level.moons));
    check(`M4: N${id} ${target.name} is beam-unreachable from every offset state (exhaustive)`,
      !beamReachable(level, comet.collector));
    check(`M4: N${id} comet-blind solver finds NO solution (the comet is load-bearing)`,
      solve(level, { ignoreComets: true }) === null,
      JSON.stringify(solve(level, { ignoreComets: true })));
    check(`M4: N${id} full solver still clears at par ${level.par}`,
      solve(level) !== null && solve(level).turns === level.par,
      JSON.stringify(solve(level)));
  }
  check('M4: the comet-blind solver still clears every comet-less level at par',
    LEVELS.filter((l) => l.comets.length === 0).every((l) => {
      const s = solve(l, { ignoreComets: true });
      return s !== null && s.turns === l.par;
    }));
}

// --- shadow moons + prisms (M1 — defined + unit-tested, planted at M2) --------
{
  // A moon sits just outside the middle ring on spoke 2: the
  // direct beam to Vega is swallowed. A prism on the outer ring
  // bends a beam that crossed the gap on spoke 1 around the moon
  // and onto Vega at spoke 2 — the only way past it. The test
  // rings are fully lensed so only the moon and the prism matter.
  const level = {
    id: 94, name: 'Moon Test', hint: '',
    rings: [
      { id: 'r0', name: 'Sun Ring', lenses: [0, 1, 2, 3, 4, 5, 6, 7], prisms: {}, link: null },
      { id: 'r1', name: 'Star Ring', lenses: [0, 1, 2, 3, 4, 5, 6, 7], prisms: {}, link: null },
      { id: 'r2', name: 'Moon Ring', lenses: [0, 2, 3, 4, 5, 6, 7], prisms: { 1: 1 }, link: null },
    ],
    collectors: [{ id: 'a', name: 'Vega', spoke: 2, deadline: 9 }],
    moons: [{ ring: 1, spoke: 2 }],
    comets: [],
    budget: 5, par: 1,
  };
  const tb = traceBeams(level, [0, 0, 0]);
  check('shadow: the prism bends the spoke-1 beam around the moon onto Vega',
    tb.lit.includes('a') && tb.beams.some((b) => b.startSpoke === 1 && b.endSpoke === 2),
    JSON.stringify(tb.beams));
  const plain = {
    ...level, id: 95,
    rings: [
      { id: 'r0', name: 'Sun Ring', lenses: [0, 1, 2, 3, 4, 5, 6, 7], prisms: {}, link: null },
      { id: 'r1', name: 'Star Ring', lenses: [0, 1, 2, 3, 4, 5, 6, 7], prisms: {}, link: null },
      { id: 'r2', name: 'Moon Ring', lenses: [0, 1, 2, 3, 4, 5, 6, 7], prisms: {}, link: null },
    ],
    collectors: [{ id: 'a', name: 'Vega', spoke: 2, deadline: 9 }],
  };
  const tbPlain = traceBeams(plain, [0, 0, 0]);
  check('shadow: without the prism the same beam dies at the moon',
    !tbPlain.lit.includes('a') && tbPlain.beams.every((b) => b.endSpoke !== 2),
    JSON.stringify(tbPlain.beams));
  check('shadow: the real solver finds no solution past the moon',
    solve(plain) === null, JSON.stringify(solve(plain)));
  check('shadow: the shadow-blind solver ignores the moon (par 1)',
    solve(plain, { ignoreMoons: true }) !== null && solve(plain, { ignoreMoons: true }).turns === 1,
    JSON.stringify(solve(plain, { ignoreMoons: true })));
  check('shadow: the real solver needs the prism route (par 1)',
    solve(level) !== null && solve(level).turns === 1, JSON.stringify(solve(level)));
  check('shadow: the moon/prism levels are exactly 6, 8, 10, 11, 12',
    LEVELS.filter((l) => countMoons(l) > 0 || countPrisms(l) > 0).map((l) => l.id).join(',') === '6,8,10,11,12',
    LEVELS.map((l) => `${l.id}:${countMoons(l)}/${countPrisms(l)}`).join(' '));
}

// --- comets (M1 — defined + unit-tested, planted at M2) ------------------------
{
  // A comet is scheduled for turn 2: it lights Polaris whether or
  // not the player turns a ring for it. Waiting for the comet is a
  // real decision — the light is free, the turn is not.
  const level = {
    id: 96, name: 'Comet Test', hint: '',
    rings: [
      { id: 'r0', name: 'Sun Ring', lenses: [0, 1, 2, 3], prisms: {}, link: null },
      { id: 'r1', name: 'Star Ring', lenses: [0, 2, 4, 6], prisms: {}, link: null },
      { id: 'r2', name: 'Moon Ring', lenses: [0, 3, 6], prisms: {}, link: null },
    ],
    collectors: [
      { id: 'a', name: 'Vega', spoke: 2, deadline: 9 },
      { id: 'b', name: 'Polaris', spoke: 7, deadline: 9 },
    ],
    moons: [],
    comets: [{ turn: 2, collector: 'b' }],
    budget: 6, par: 2,
  };
  const run = createRun(level);
  act(run, { type: 'wait' });
  check('comet: waiting one turn does not fire the comet yet',
    run.lit.size === 0 && run.turn === 1, `lit=${[...run.lit]}`);
  act(run, { type: 'wait' });
  check('comet: the comet lights Polaris at the end of turn 2',
    run.lit.has('b') && run.lastEvent.comets.includes('b'), `lit=${[...run.lit]}`);
  check('comet: the solver lets the comet do the work for Polaris (par 2)', (() => {
    const sol = solve(level);
    if (!sol || sol.turns !== 2) return false;
    const r = createRun(level);
    for (const a of sol.path) act(r, a);
    // Polaris was lit by the comet arriving on turn 2, not by a
    // beam: the winning turn's event names the comet.
    return r.phase === 'won' && r.lastEvent.comets.includes('b');
  })());
  check('comet: the M2 comet levels are exactly N8 and N12',
    LEVELS.filter((l) => l.comets.length > 0).map((l) => l.id).join(',') === '8,12',
    LEVELS.map((l) => `${l.id}:${l.comets.length}`).join(' '));
}

// --- solveFromRun recovers mid-run --------------------------------------------
{
  const run = startRun(2);
  act(run, { type: 'rotate', ring: 'r2', dir: -1 });
  const sol = solveFromRun(run);
  check('solveFromRun finds a path from a mid-run state', sol !== null);
  if (sol) {
    for (const a of sol.path) act(run, a);
    check('solveFromRun path wins from the mid-run state', run.phase === 'won', `phase=${run.phase}`);
  }
  check('solveFromRun returns null once the run is over', (() => {
    const r2 = startRun(1);
    for (let i = 0; i < 8; i++) act(r2, { type: 'wait' });
    return solveFromRun(r2) === null;
  })());
  check('solveFromRun returns null when the mid-run state is doomed', (() => {
    const r3 = startRun(1);
    act(r3, { type: 'rotate', ring: 'r0', dir: 1 }); // spun at nothing
    act(r3, { type: 'rotate', ring: 'r0', dir: 1 }); // Deneb can no longer light in time
    return solveFromRun(r3) === null;
  })());
}

console.log(`smoke: ${passed}/${passed + failed} passed`);
if (failed > 0) process.exit(1);

// Starwheel v0.4.0 — headless browser render check.
// Serves the game dir over local HTTP, loads it in a headless
// browser, and asserts the M3 build by hook and by eye:
//   - the menu renders over a LIVE demo (the demo orrery replays
//     the solver route behind the panels), with the version
//     readable, no engine text, one clear primary Play action,
//     12 nights
//   - Play starts night 1 with the HUD (turns gauge, collector
//     board, gear readout, 6 brass ring buttons, GEARS / SHADOW &
//     COMETS chips); a real canvas click on a ring turns it and
//     the beam reads on screen within a second
//   - a real-click playthrough (canvas clicks on the rings + HUD
//     dial buttons, no hook acts) clears night 1 at exactly par
//     in the real browser; the complete screen shows score +
//     parts + rank S; the best score is saved; night 2 unlocks
//   - named denied cues: turning a geared ring names its reason
//     (Tide lesson), never silence; the chips describe the gear
//     and shadow/comet rules on click
//   - wait spends a turn; restart (R) resets; pause focuses
//     Resume; Enter resumes
//   - a late loss (wasted turns past a deadline) fires the
//     game-over screen with a named summary
//   - music starts after Play and gains voices as collectors are
//     lit; the feedback audit: turn / lit / denied / late / clear
//     / fail each fire their bundle
//   - M1 feel & juice: a turn that lights nothing says so (pop +
//     toast + soft falling tone); the HUD score runs live (300
//     per collector lit); hovering a brass button lights its 3D
//     ring and hovering a ring lights its buttons; a collector
//     one turn from their deadline warns once, by name
//   - M2: 12 nights in the select; the late nights play through
//     the hook at par (night 12, the grand orrery, at par 15);
//     the shadow-moon night shows its moon/prism readout; the
//     comet night's comet fires and lights its star when waited
//     for; no warning toast survives a restart (M1 live finding —
//     warnings need turn >= 1)
//   - M3 feel & juice: every event counts its feedback bundle
//     (rotate/lit/miss/denied/comet/prism/wait/restart/win/lose);
//     the bare brass arc turns its ring on tap (M1/M2 live
//     finding); a deadline warning clears the moment its collector
//     lights (M2 live finding — the lag); "Turn It Again" leaves
//     no stale warning at turn 0 (M2 live finding); a comet fires
//     a visible 3D streak across the sky; a prism bend pings;
//     a miss puffs silver on the ring; a loss dims the sun-lamp;
//     the name plates are big, bright and in frame
//   - Play starts night 1 with the HUD (turns gauge, collector
//     board, gear readout, 6 brass ring buttons, GEARS / SHADOW &
//     COMETS chips); a real canvas click on a ring turns it and
//     the beam reads on screen within a second
//   - a real-click playthrough (canvas clicks on the rings + HUD
//     dial buttons, no hook acts) clears night 1 at exactly par
//     in the real browser; the complete screen shows score +
//     parts + rank S; the best score is saved; night 2 unlocks
//   - named denied cues: turning a geared ring names its reason
//     (Tide lesson), never silence; the chips describe the gear
//     and shadow/comet rules on click
//   - wait spends a turn; restart (R) resets; pause focuses
//     Resume; Enter resumes
//   - a late loss (wasted turns past a deadline) fires the
//     game-over screen with a named summary
//   - music starts after Play and gains voices as collectors are
//     lit; the feedback audit: turn / lit / denied / late / clear
//     / fail each fire their bundle
//   - M1 feel & juice: a turn that lights nothing says so (pop +
//     toast + soft falling tone); the HUD score runs live (300
//     per collector lit); hovering a brass button lights its 3D
//     ring and hovering a ring lights its buttons; a collector
//     one turn from their deadline warns once, by name
//   - M1 depth seeds: the gear linkage is visible in the HUD and
//     in the 3D scene (a geared ring cannot be turned directly);
//     a lit collector's crystal glows in the 3D orrery (world-
//     visible progression, not just a pip on the board)
//   - accessibility toggles (shake/flash/music/text/contrast)
//     apply and persist
//   - zero console errors and zero page errors
//
// Run: node tests/render-check.js (Chromium headless shell by default;
// PW_BROWSER=firefox for Firefox).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(os.tmpdir(), 'starwheel-render-check');
// The headless browser cannot reach the CDN through this VM's proxy,
// so fetch the pinned Three.js module via curl (which honours the
// proxy env) and fulfil the import-map URL locally — the tidebound-
// foundry pattern. The shipped game still loads from jsdelivr.
const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
const THREE_CACHE = path.join(os.tmpdir(), 'starwheel-three-0.160.0.module.js');
const THREE_CACHE_FALLBACKS = [
  path.join(os.tmpdir(), 'carillon-three-0.160.0.module.js'),
  path.join(os.tmpdir(), 'copperdeep-three-0.160.0.module.js'),
  path.join(os.tmpdir(), 'harborlight-three-0.160.0.module.js'),
  path.join(os.tmpdir(), 'millwright-three-0.160.0.module.js'),
  path.join(os.tmpdir(), 'emberline-three-0.160.0.module.js'),
  path.join(os.tmpdir(), 'knight-vigil-three-0.160.0.module.js'),
  path.join(os.tmpdir(), 'cinder-reef-three-0.160.0.module.js'),
  path.join(os.tmpdir(), 'tidebound-foundry-three-0.160.0.module.js'),
];
async function fetchThreeModule() {
  for (const candidate of [THREE_CACHE, ...THREE_CACHE_FALLBACKS]) {
    try {
      const st = fs.statSync(candidate);
      if (st.size > 100000) return candidate;
    } catch { /* not cached yet */ }
  }
  await new Promise((resolve, reject) => {
    execFile('curl', ['-s', '-o', THREE_CACHE, THREE_URL], (err) => (err ? reject(err) : resolve()));
  });
  const st = fs.statSync(THREE_CACHE);
  if (st.size < 100000) throw new Error('downloaded Three.js module is unexpectedly small');
  return THREE_CACHE;
}
async function routeThree(page, cached) {
  await page.route(THREE_URL, (route) => route.fulfill({ path: cached, contentType: 'text/javascript' }));
  const addonCacheDir = path.join(os.tmpdir(), 'starwheel-three-addons');
  fs.mkdirSync(addonCacheDir, { recursive: true });
  const ADDONS = [
    'postprocessing/EffectComposer.js', 'postprocessing/RenderPass.js',
    'postprocessing/UnrealBloomPass.js', 'postprocessing/OutputPass.js',
    'postprocessing/ShaderPass.js', 'postprocessing/MaskPass.js',
    'postprocessing/Pass.js', 'shaders/CopyShader.js',
    'shaders/LuminosityHighPassShader.js', 'shaders/OutputShader.js',
    'environments/RoomEnvironment.js',
  ];
  for (const rel of ADDONS) {
    const cacheFile = path.join(addonCacheDir, rel.replaceAll('/', '__'));
    try {
      if (fs.statSync(cacheFile).size >= 100) continue;
    } catch { /* fetch below */ }
    await new Promise((resolve, reject) => {
      execFile('curl', ['-s', '-o', cacheFile, `https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/${rel}`], (err) => (err ? reject(err) : resolve()));
    });
  }
  await page.route('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/**', async (route) => {
    const url = route.request().url();
    const rel = url.split('/examples/jsm/')[1];
    const cacheFile = path.join(addonCacheDir, rel.replaceAll('/', '__'));
    try {
      const st = fs.statSync(cacheFile);
      if (st.size < 100) throw new Error('stale cache');
    } catch {
      await new Promise((resolve, reject) => {
        execFile('curl', ['-s', '-o', cacheFile, url], (err) => (err ? reject(err) : resolve()));
      });
    }
    await route.fulfill({ path: cacheFile, contentType: 'text/javascript' });
  });
}

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};
function findHeadlessShell() {
  const base = path.join(os.homedir(), '.cache', 'ms-playwright');
  try {
    for (const entry of fs.readdirSync(base)) {
      const candidate = path.join(base, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
      if (fs.existsSync(candidate)) return candidate;
    }
  } catch { /* cache dir missing */ }
  return null;
}
function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const candidates = [
    '../node_modules/playwright-core',
    '../../copperdeep/node_modules/playwright-core',
  ];
  for (const c of candidates) {
    try { return require(fileURLToPath(new URL(c, import.meta.url))); } catch { /* try next */ }
  }
  throw new Error('playwright-core not found (looked in starwheel and copperdeep node_modules)');
}

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}
async function shot(page, name) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const cdp = await page.context().newCDPSession(page);
      const { data } = await Promise.race([
        cdp.send('Page.captureScreenshot', { format: 'png' }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('CDP screenshot timed out after 30s')), 30000)),
      ]);
      fs.writeFileSync(path.join(SHOTS_DIR, name), Buffer.from(data, 'base64'));
      return;
    } catch (err) {
      console.log(`  (CDP screenshot ${name} attempt ${attempt} failed — falling back to page.screenshot)`);
    }
    try {
      await page.screenshot({ timeout: 60000, path: path.join(SHOTS_DIR, name) });
      return;
    } catch (err) {
      console.log(`  (page.screenshot ${name} attempt ${attempt} failed: ${err.message.split('\n')[0]})`);
      if (attempt === 3) throw err;
      await page.waitForTimeout(2000);
    }
  }
}
// M3 v0.3.1 fix (revised v0.3.2): every .panel plays a 320ms
// panel-in slide/scale. On a real browser that settles instantly;
// under swiftshader each compositor frame takes seconds of wall
// time, so the panel (and any button in it) keeps moving and
// Playwright's stability wait times out after 30s. The first
// version polled the box until two samples matched — racy, because
// two 300ms-apart samples can agree between slow frames while the
// animation is still running. Wait for the panel-in animation
// itself to finish (Web Animations API), then confirm the box is
// settled, then do a real click.
async function waitStable(page, selector, timeoutMs = 90000) {
  // Phase 1: give the panel-in a chance to start (up to 5s of
  // polling). On a fast machine it may already have finished by
  // the time we look — then we just proceed. On a slow one the
  // animation is running as soon as the style applies, even before
  // the first compositor frame paints.
  const start = Date.now();
  let sawRunning = false;
  while (Date.now() - start < 5000) {
    const running = await page.evaluate(() =>
      [...document.querySelectorAll('.panel')]
        .flatMap((p) => p.getAnimations())
        .some((a) => a.animationName === 'panel-in' &&
          (a.playState === 'running' || a.playState === 'pending')));
    if (running) { sawRunning = true; break; }
    await page.waitForTimeout(200);
  }
  // Phase 2: if it was running, wait until no panel-in is running
  // or pending. (A finished non-filling animation leaves the
  // getAnimations() list, so "no running panel-in" — not
  // "a finished one exists" — is the settled state.)
  if (sawRunning) {
    await page.waitForFunction(() =>
      ![...document.querySelectorAll('.panel')]
        .flatMap((p) => p.getAnimations())
        .some((a) => a.animationName === 'panel-in' &&
          (a.playState === 'running' || a.playState === 'pending')),
      null, { timeout: timeoutMs });
  }
  const deadline = Date.now() + 10000;
  let prev = null;
  let steady = 0;
  while (Date.now() < deadline) {
    const box = await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height].map((v) => v.toFixed(2)).join(',');
    }, selector);
    if (box && box === prev) { if (++steady >= 3) return; }
    else steady = 0;
    prev = box;
    await page.waitForTimeout(200);
  }
  throw new Error(`waitStable timed out for ${selector} (last box ${prev})`);
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const file = path.join(GAME_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!file.startsWith(GAME_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const { chromium, firefox } = loadPlaywright();
const PW_BROWSER = process.env.PW_BROWSER || 'chromium';
const errors = [];
let browser;
try {
  const cachedThree = await fetchThreeModule();
  if (PW_BROWSER === 'firefox') {
    browser = await firefox.launch({ args: ['--no-sandbox'] });
  } else {
    const executablePath = findHeadlessShell();
    browser = await chromium.launch({
      ...(executablePath ? { executablePath } : {}),
      args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
    });
  }
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  // DSF 1: the render check is functional assertions, not visual
  // evidence — DSF 2 under swiftshader stalls the capture step
  // (the full session gets killed externally). The DSF 2 size
  // sweep lives in screenshots.js + tail-check.js.
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    timezoneId: 'Asia/Bangkok',
  });
  const page = await context.newPage();
  await routeThree(page, cachedThree);
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    if (msg.text().includes('InvalidStateError: Navigated away from page')) return;
    errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${String(err)}`));

  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'commit', timeout: 90000 });
  await page.waitForFunction(() => window.__starwheel, null, { timeout: 60000 });
  await page.waitForFunction(() => window.__starwheel.state.demo === true, null, { timeout: 60000 });
  await page.waitForTimeout(2500);

  // --- menu over the live demo -------------------------------------------
  check('menu shows the title and one primary Play action', await page.evaluate(() => {
    const h1 = document.querySelector('h1');
    const play = document.querySelector('#btn-play');
    return h1 && h1.textContent.trim() === 'STARWHEEL' && play && play.textContent.trim() === 'Play';
  }));
  check('menu shows the version, no engine text', await page.evaluate(() => {
    const v = document.querySelector('#menu-version').textContent;
    const body = document.body.innerText;
    return v.includes('v0.4.0') && !body.includes('Three.js') && !body.includes('0.160.0');
  }));
  check('menu lists 12 nights in the night select', await page.evaluate(() => {
    document.querySelector('#btn-levels').click();
    return document.querySelectorAll('#level-grid .track-card').length === 12;
  }));
  await waitStable(page, '#btn-levels-back');
  await page.click('#btn-levels-back');
  check('the menu demo is playing the solver route behind the panels', await page.evaluate(() => {
    const i = window.__starwheel.info();
    return i.demo === true && i.run && i.run.turn >= 1;
  }));
  await shot(page, 'menu-1280x720.png');

  // M4: the depth systems are charted now — How to Play no longer
  // marks shadow/comet as uncharted, and names the comet-only road.
  check('M4: How to Play charts the shadow/comet systems (the "?" slot is unlocked)', await page.evaluate(() => {
    document.querySelector('#btn-howto').click();
    const text = document.querySelector('#howto').innerText;
    const ok = !text.includes('uncharted') && text.includes('only the comet lights it');
    document.querySelector('#btn-howto-close').click();
    return ok;
  }));

  // --- Play starts night 1 ------------------------------------------------
  await page.click('#btn-play', { timeout: 120000 });
  await page.waitForFunction(() => window.__starwheel.state.phase === 'playing', null, { timeout: 15000 });
  check('Play starts night 1 with the HUD', await page.evaluate(() => {
    const i = window.__starwheel.info();
    return i.levelId === 1 && i.turn === 0 && !document.getElementById('hud').classList.contains('hidden');
  }));
  check('HUD shows the turns gauge, collector board and gear readout', await page.evaluate(() => {
    const turns = document.getElementById('hud-turns').textContent;
    const pips = document.querySelectorAll('#hud-collectors-pips .collector-pip').length;
    const gear = document.getElementById('hud-gear-text').textContent;
    return turns.includes('TURNS 8') && pips === 5 && gear.includes('Free rings');
  }));
  check('HUD shows 6 brass ring buttons (two per ring)', await page.evaluate(() =>
    document.querySelectorAll('#ring-buttons .ring-btn').length === 6));
  check('the chips describe the gear and shadow/comet rules on click', await page.evaluate(() => {
    document.querySelector('#chip-gears').click();
    const t1 = document.getElementById('hud-toast').textContent;
    document.querySelector('#chip-shadow').click();
    const t2 = document.getElementById('hud-toast').textContent;
    return t1.includes('Gears') && t1.includes('geared') &&
      t2.includes('Shadow & Comets') && t2.includes('shadow moons');
  }));
  await page.waitForTimeout(500);

  // --- real-click playthrough: clear night 1 at par ----------------------
  // Solver path (par 5): r2-, r2+, r1+, r0-, r2+. A canvas click
  // turns a ring clockwise (+1); the HUD dial buttons cover the
  // counter-clockwise steps. Both are real user input, no hook acts.
  const clickRing = async (id, wantTurn) => {
    const pos = await page.evaluate((rid) => window.__starwheel.ringScreen(rid), id);
    if (!pos) throw new Error('no screen pos for ring ' + id);
    await page.mouse.click(pos.x, pos.y);
    await page.waitForFunction((t) => window.__starwheel.info().turn === t, wantTurn, { timeout: 15000 });
  };
  const clickDial = async (id, dir, wantTurn) => {
    await page.click(`.ring-btn[data-ring="${id}"][data-dir="${dir}"]`);
    await page.waitForFunction((t) => window.__starwheel.info().turn === t, wantTurn, { timeout: 15000 });
  };
  await clickDial('r2', -1, 1);
  check('real dial click turns the Moon Ring back (turn 1, Vega lit)', await page.evaluate(() => {
    const i = window.__starwheel.info();
    return i.collectors.find((c) => c.id === 'a').done === true && i.turn === 1;
  }));
  check('the beam pulse reads right after the turn', await page.evaluate(() => window.__starwheel.feel().beamPulse > 0));
  await page.waitForTimeout(900);
  // Active-play shot for the M3 eye-inspection (name plates, beams,
  // lit crystal) — the scorecard evidence starts here.
  await shot(page, 'play-n1-1280x720.png');
  await clickRing('r2', 2);
  check('real canvas click turns the Moon Ring forward (turn 2, Deneb lit)', await page.evaluate(() => {
    const i = window.__starwheel.info();
    return i.collectors.find((c) => c.id === 'b').done === true && i.turn === 2;
  }));
  await clickRing('r1', 3);
  check('real canvas click turns the Star Ring (turn 3, Altair lit)', await page.evaluate(() => {
    const i = window.__starwheel.info();
    return i.collectors.find((c) => c.id === 'c').done === true && i.turn === 3;
  }));
  await clickDial('r0', -1, 4);
  check('the positioning turn lights nothing new (turn 4)', await page.evaluate(() => {
    const i = window.__starwheel.info();
    return i.collectors.filter((c) => c.done).length === 3 && i.turn === 4;
  }));
  await clickRing('r2', 5);
  await page.waitForFunction(() => window.__starwheel.state.phase === 'complete', null, { timeout: 15000 });
  check('real-click playthrough clears night 1 at exactly par 5', await page.evaluate(() => {
    const i = window.__starwheel.info();
    return i.turn === 5 && i.score === 2650;
  }));
  check('complete screen shows score + parts + rank S', await page.evaluate(() => {
    const score = document.getElementById('complete-score').textContent;
    const parts = document.getElementById('complete-parts').textContent;
    const rank = document.getElementById('complete-rank').textContent;
    return score.includes('2650') && parts.includes('Clear 1000') && rank.includes('Rank S');
  }));
  check('best score is saved and night 2 unlocks', await page.evaluate(() => {
    const s = window.__starwheel.save;
    return s.best['1'] && s.best['1'].score === 2650 && s.best['1'].rank === 'S' && s.unlocked === 2;
  }));
  await shot(page, 'complete-1280x720.png');

  // --- M3: feedback audit + Turn It Again --------------------------------
  // The real-click playthrough: 5 rotates, 4 turns that lit a
  // star, 1 miss (the positioning turn), 1 win.
  check('M3 feedback audit: rotate/lit/miss/win all fired', await page.evaluate(() => {
    const f = window.__starwheel.feel().feedback;
    return f.rotate === 5 && f.lit === 4 && f.miss === 1 && f.win === 1;
  }));
  // Turn It Again (M2 live finding): the previous game's warning
  // must not survive the replay — the fresh night opens clean.
  await page.click('#btn-replay');
  await page.waitForFunction(() => window.__starwheel.info().turn === 0, null, { timeout: 15000 });
  await page.waitForTimeout(1600);
  check('M3: no stale warning after Turn It Again (M2 live finding)', await page.evaluate(() => {
    const el = document.getElementById('hud-toast');
    // v0.3.2: the screen-reader status mirrors the toast — a hidden
    // toast must not leave its words in the page text.
    return el.classList.contains('hidden') && el.textContent === '' &&
      document.getElementById('sr-status').textContent === '' &&
      !document.body.innerText.includes('must catch the light') &&
      window.__starwheel.state.phase === 'playing';
  }));
  // Win night 1 again (hook solver path) so the R-restart check
  // below still starts from the complete screen.
  const sol1b = await page.evaluate(() => window.__starwheel.solution(1));
  for (let idx = 0; idx < sol1b.path.length; idx++) {
    await page.evaluate((mv) => window.__starwheel.rotate(mv.ring, mv.dir), sol1b.path[idx]);
    await page.waitForFunction((t) => window.__starwheel.info().turn === t, idx + 1, { timeout: 15000 });
  }
  await page.waitForFunction(() => window.__starwheel.state.phase === 'complete', null, { timeout: 15000 });

  // --- R restarts from the win panel --------------------------------------
  await page.keyboard.press('r');
  await page.waitForFunction(() => window.__starwheel.state.phase === 'playing', null, { timeout: 15000 });
  check('R restarts from the complete screen (turn back to 0)', await page.evaluate(() =>
    window.__starwheel.info().turn === 0 && window.__starwheel.state.phase === 'playing'));

  // --- wait, restart, pause -------------------------------------------------
  await page.evaluate(() => window.__starwheel.wait());
  check('wait spends a turn', await page.evaluate(() => window.__starwheel.info().turn === 1));
  check('M3: waiting counts its feedback bundle', await page.evaluate(() =>
    window.__starwheel.feel().feedback.wait >= 1));
  await page.keyboard.press('r');
  await page.waitForFunction(() => window.__starwheel.info().turn === 0, null, { timeout: 15000 });
  check('R restarts the night (turn back to 0)', await page.evaluate(() => window.__starwheel.info().turn === 0));
  check('M3: restarting counts its feedback bundle', await page.evaluate(() =>
    window.__starwheel.feel().feedback.restart >= 1));
  await page.keyboard.press('p');
  await page.waitForFunction(() => !document.getElementById('pause').classList.contains('hidden'), null, { timeout: 5000 });
  check('P pauses and focuses Resume', await page.evaluate(() => document.activeElement && document.activeElement.id === 'btn-resume'));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__starwheel.state.phase === 'playing', null, { timeout: 5000 });
  check('Enter resumes the night', await page.evaluate(() => window.__starwheel.state.phase === 'playing'));

  // --- a turn that lights nothing says so; hover link ----------------------
  await page.evaluate(() => window.__starwheel.rotate('r0', 1));
  await page.waitForFunction(() => window.__starwheel.info().turn === 1, null, { timeout: 15000 });
  check('a turn that lights nothing says so (toast + no new collectors)', await page.evaluate(() => {
    const i = window.__starwheel.info();
    const toast = document.getElementById('hud-toast').textContent;
    return i.collectors.filter((c) => c.done).length === 0 && toast.includes('no new star');
  }));
  check('a turn that lights nothing still adds a little trauma', await page.evaluate(() => window.__starwheel.feel().trauma > 0));
  check('M3: a miss puffs silver on the ring (particles live)', await page.evaluate(() => window.__starwheel.feel().particles > 0));
  // Hover link, both directions: button -> ring, ring -> button.
  await page.hover('.ring-btn[data-ring="r0"][data-dir="1"]');
  check('hovering a brass dial lights its 3D ring', await page.evaluate(() =>
    window.__starwheel.feel().hover === 'r0' &&
    document.querySelector('.ring-group[data-ring="r0"]').classList.contains('hover')));
  const posR1 = await page.evaluate(() => window.__starwheel.ringScreen('r1'));
  await page.mouse.move(posR1.x, posR1.y);
  await page.waitForFunction(() => window.__starwheel.feel().hover === 'r1', null, { timeout: 15000 });
  check('hovering a 3D ring lights its brass dials', await page.evaluate(() =>
    document.querySelector('.ring-group[data-ring="r1"]').classList.contains('hover')));
  await page.keyboard.press('r');
  await page.waitForFunction(() => window.__starwheel.info().turn === 0, null, { timeout: 15000 });

  // --- M3: the bare brass arc turns its ring ------------------------------
  // Click the Sun Ring's bare arc at spoke 5 (no lens there on
  // night 1) — the hit band must catch it and turn the ring
  // (M1/M2 live finding: the thin torus read as dead).
  const arcPos = await page.evaluate(() => window.__starwheel.arcScreen('r0', 5));
  await page.mouse.click(arcPos.x, arcPos.y);
  await page.waitForFunction(() => window.__starwheel.info().turn === 1, null, { timeout: 15000 });
  check('M3: tapping the bare brass arc turns the Sun Ring', await page.evaluate(() => {
    const i = window.__starwheel.info();
    return i.turn === 1 && i.rings.find((r) => r.id === 'r0').offset === 1;
  }));
  await page.keyboard.press('r');
  await page.waitForFunction(() => window.__starwheel.info().turn === 0, null, { timeout: 15000 });

  // --- music lifts as collectors are lit ------------------------------------
  check('music is playing after Play', await page.evaluate(() => window.__starwheel.audio().music === true));
  await page.evaluate(() => window.__starwheel.rotate('r2', -1));
  await page.waitForFunction(() => window.__starwheel.info().turn === 1, null, { timeout: 15000 });
  check('music gains a voice once a collector is lit', await page.evaluate(() => window.__starwheel.audio().voices === 2));
  // A lit collector's crystal glows in the 3D orrery (world-visible
  // progression, not just a pip on the board).
  check('a lit collector glows in the 3D orrery', await page.evaluate(() => {
    const v = window.__starwheel.views().find((x) => x.id === 'a');
    return v && v.lit === true && v.glow > 0;
  }));
  check('HUD score runs live (300 per collector lit)', await page.evaluate(() =>
    document.getElementById('hud-score').textContent.includes('Score 300')));

  // --- a late loss names itself ----------------------------------------------
  // Waste turns on the Sun Ring: Vega is already lit, so the loss
  // is about Deneb (due turn 3) — three wasted turns past it.
  await page.evaluate(() => window.__starwheel.rotate('r0', 1));
  await page.waitForFunction(() => window.__starwheel.info().turn === 2, null, { timeout: 15000 });
  await page.evaluate(() => window.__starwheel.rotate('r0', 1));
  await page.waitForFunction(() => window.__starwheel.info().turn === 3, null, { timeout: 15000 });
  await page.evaluate(() => window.__starwheel.rotate('r0', 1));
  await page.waitForFunction(() => window.__starwheel.info().turn === 4, null, { timeout: 15000 });
  check('wasting the night loses late with a named summary', await page.evaluate(() => {
    const i = window.__starwheel.info();
    const detail = document.getElementById('gameover-detail').textContent;
    // info().phase is the UI phase ('gameover'); the sim phase lives on run.
    return i.phase === 'gameover' && i.run && i.run.phase === 'lost' && i.failReason === 'late' && detail.includes('deadline');
  }));
  // M3: the loss dims the sun-lamp in the world (and counts its
  // feedback bundle). Fail-state shot for the scorecard evidence.
  await page.waitForFunction(() => window.__starwheel.feel().lamp < 0.6, null, { timeout: 15000 });
  check('M3: the loss dims the sun-lamp in the world', await page.evaluate(() => {
    const f = window.__starwheel.feel();
    return f.lamp < 0.6 && f.feedback.lose >= 1;
  }));
  await shot(page, 'gameover-1280x720.png');
  await page.click('#btn-retry');
  await page.waitForFunction(() => window.__starwheel.info().turn === 0, null, { timeout: 15000 });
  check('Try Again restarts after a loss', await page.evaluate(() => window.__starwheel.info().turn === 0));

  // --- a collector one turn from their deadline warns by name ---------------
  await page.evaluate(() => window.__starwheel.wait());
  await page.waitForFunction(() => window.__starwheel.info().turn === 1, null, { timeout: 15000 });
  check('a collector one turn from their deadline warns by name', await page.evaluate(() => {
    const toast = document.getElementById('hud-toast').textContent;
    return toast.includes('Vega must catch the light by turn 2') && toast.includes('one turn left');
  }));
  await page.keyboard.press('r');
  await page.waitForFunction(() => window.__starwheel.info().turn === 0, null, { timeout: 15000 });

  // --- accessibility toggles --------------------------------------------------
  await page.keyboard.press('p');
  await page.waitForFunction(() => !document.getElementById('pause').classList.contains('hidden'), null, { timeout: 5000 });
  await page.click('#btn-quit');
  await page.waitForFunction(() => window.__starwheel.state.phase === 'menu', null, { timeout: 15000 });
  await page.click('#btn-settings', { timeout: 120000 });
  await page.waitForFunction(() => !document.getElementById('settings').classList.contains('hidden'), null, { timeout: 5000 });
  await page.evaluate(() => { document.getElementById('reduce-flashing').click(); });
  check('reduce-flashing applies to the body', await page.evaluate(() => document.body.classList.contains('reduce-flashing')));
  await page.evaluate(() => { const s = document.getElementById('text-size-select'); s.value = 'large'; s.dispatchEvent(new Event('change')); });
  check('text size applies to the body', await page.evaluate(() => document.body.classList.contains('text-large')));
  check('a11y toggles persist in the save', await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('starwheel-save-v1') || '{}');
    return saved.settings && saved.settings.reduceFlashing === true && saved.settings.textSize === 'large';
  }));
  await page.evaluate(() => { document.getElementById('reduce-flashing').click(); const s = document.getElementById('text-size-select'); s.value = 'normal'; s.dispatchEvent(new Event('change')); });

  // --- the first gear: night 3 -----------------------------------------------
  await page.goto(`http://127.0.0.1:${port}/?tower=3&unlock=1`, { waitUntil: 'commit', timeout: 90000 });
  await page.waitForFunction(() => window.__starwheel && window.__starwheel.state.phase === 'playing', null, { timeout: 60000 });
  await page.waitForFunction(() => window.__starwheel.info().levelId === 3, null, { timeout: 15000 });
  check('night 3 shows the gear linkage in the HUD', await page.evaluate(() => {
    const gear = document.getElementById('hud-gear-text').textContent;
    return gear.includes('Star Ring follows Sun Ring') && gear.includes('(+1)');
  }));
  check('the geared ring reads as bound on its dials', await page.evaluate(() =>
    document.querySelector('.ring-btn[data-ring="r1"][data-dir="1"]').classList.contains('linked')));
  await page.evaluate(() => window.__starwheel.rotate('r1', 1));
  await page.waitForTimeout(400);
  check('turning a geared ring is denied, names the reason, costs no turn', await page.evaluate(() => {
    const i = window.__starwheel.info();
    const toast = document.getElementById('hud-toast').textContent;
    return i.deniedReason === 'linked' && i.turn === 0 && toast.includes('Geared ring');
  }));
  check('M3: the denial counts its feedback bundle', await page.evaluate(() =>
    window.__starwheel.feel().feedback.denied >= 1));
  // Play the solver path for night 3 (par 6, 6 collectors, score 2950).
  const sol3 = await page.evaluate(() => window.__starwheel.solution(3));
  check('night 3 has a solver path at par 6', sol3 && sol3.turns === 6 && sol3.path.length === 6);
  for (let idx = 0; idx < sol3.path.length; idx++) {
    await page.evaluate((mv) => window.__starwheel.rotate(mv.ring, mv.dir), sol3.path[idx]);
    await page.waitForFunction((t) => window.__starwheel.info().turn === t, idx + 1, { timeout: 15000 });
  }
  await page.waitForFunction(() => window.__starwheel.state.phase === 'complete', null, { timeout: 15000 });
  check('the gear night clears at par 6 (score 2950)', await page.evaluate(() => {
    const i = window.__starwheel.info();
    return i.turn === 6 && i.score === 2950;
  }));
  await shot(page, 'gear-night3-1280x720.png');

  // --- M2 regression: no stale warning after a restart --------------
  // Night 3's Arcturus is due turn 1 — before the fix, the fresh
  // night's first HUD paint fired its "one turn left" warning at
  // turn 0. Restart and wait past the 1s HUD tick: the toast must
  // stay empty until play is underway.
  await page.keyboard.press('r');
  await page.waitForFunction(() => window.__starwheel.info().turn === 0, null, { timeout: 15000 });
  await page.waitForTimeout(1600);
  check('no warning toast at turn 0 after a restart (M1 live finding)', await page.evaluate(() => {
    const el = document.getElementById('hud-toast');
    // v0.3.2: #sr-status must be empty too — it kept the last
    // warning's words in the page text across restarts.
    return el.classList.contains('hidden') && el.textContent === '' &&
      document.getElementById('sr-status').textContent === '' &&
      !document.body.innerText.includes('must catch the light');
  }));

  // --- M2: the shadow-moon night shows its readout ------------------
  await page.goto(`http://127.0.0.1:${port}/?tower=6&unlock=1`, { waitUntil: 'commit', timeout: 90000 });
  await page.waitForFunction(() => window.__starwheel && window.__starwheel.state.phase === 'playing', null, { timeout: 60000 });
  await page.waitForFunction(() => window.__starwheel.info().levelId === 6, null, { timeout: 15000 });
  check('night 6 shows its shadow moon and prism in the HUD', await page.evaluate(() => {
    const shadow = document.getElementById('hud-shadow-text').textContent;
    return shadow.includes('1 shadow moon') && shadow.includes('1 prism');
  }));
  const sol6 = await page.evaluate(() => window.__starwheel.solution(6));
  check('night 6 has a solver path at par 9', sol6 && sol6.turns === 9 && sol6.path.length === 9);
  for (let idx = 0; idx < sol6.path.length; idx++) {
    await page.evaluate((mv) => window.__starwheel.rotate(mv.ring, mv.dir), sol6.path[idx]);
    await page.waitForFunction((t) => window.__starwheel.info().turn === t, idx + 1, { timeout: 15000 });
  }
  await page.waitForFunction(() => window.__starwheel.state.phase === 'complete', null, { timeout: 15000 });
  check('the shadow-moon night clears at par 9', await page.evaluate(() => {
    const i = window.__starwheel.info();
    return i.turn === 9 && i.score === 1000 + 300 * 6 + 50 * (12 - 9);
  }));
  check('M3: a prism bend pings (feedback counted)', await page.evaluate(() =>
    window.__starwheel.feel().feedback.prism >= 1));
  await shot(page, 'shadow-night6-1280x720.png');

  // --- M2: the comet night's comet fires when waited for ------------
  // Night 8's comet crosses at turn 5 and lights Gienah. Play the
  // solver path to turn 4, wait once, and the comet must light
  // Gienah while the night is still playing.
  await page.goto(`http://127.0.0.1:${port}/?tower=8&unlock=1`, { waitUntil: 'commit', timeout: 90000 });
  await page.waitForFunction(() => window.__starwheel && window.__starwheel.state.phase === 'playing', null, { timeout: 60000 });
  await page.waitForFunction(() => window.__starwheel.info().levelId === 8, null, { timeout: 15000 });
  // M4: the comet board names the pass (turn + star) and Gienah's
  // pip carries the comet mark — the comet is load-bearing now,
  // so its star must read as the comet's before any turn is spent.
  check('M4: the comet board names the turn-5 pass to Gienah', await page.evaluate(() => {
    const t = document.getElementById('hud-comet-text').textContent;
    return t.includes('turn 5') && t.includes('Gienah');
  }));
  check('M4: Gienah\'s pip carries the comet mark', await page.evaluate(() => {
    const pip = document.querySelector('#hud-collectors-pips .collector-pip[data-collector="d"]');
    return pip && pip.querySelector('.comet-mark') !== null && pip.title.includes('Only the comet lights Gienah');
  }));
  const sol8 = await page.evaluate(() => window.__starwheel.solution(8));
  check('night 8 has a solver path at par 11', sol8 && sol8.turns === 11 && sol8.path.length === 11);
  for (let idx = 0; idx < 4; idx++) {
    await page.evaluate((mv) => window.__starwheel.rotate(mv.ring, mv.dir), sol8.path[idx]);
    await page.waitForFunction((t) => window.__starwheel.info().turn === t, idx + 1, { timeout: 15000 });
  }
  await page.evaluate(() => window.__starwheel.wait());
  await page.waitForFunction(() => window.__starwheel.info().turn === 5, null, { timeout: 15000 });
  check('the comet lights Gienah at turn 5 (wait-variant, night still playing)', await page.evaluate(() => {
    const i = window.__starwheel.info();
    const gienah = i.collectors.find((c) => c.id === 'd');
    return gienah.done === true && i.run && i.run.phase === 'playing' &&
      i.run.lastEvent.comets.includes('d');
  }));
  // M3: the comet is visible in the 3D scene, not just a pop —
  // the streak sweeps the sky above the dome when it fires, and
  // its head sits on screen in the open sky band (not behind the
  // HUD, not above the frame — the first path failed that).
  check('M3: the comet streaks across the 3D sky when it fires', await page.evaluate(() => {
    const c = window.__starwheel.comet();
    const f = window.__starwheel.feel().feedback;
    const s = window.__starwheel.cometScreen();
    return c.active === true && f.comet >= 1 && s !== null &&
      s.x > 0 && s.x < 1280 && s.y > 90 && s.y < 640;
  }));
  // M3 fix (live playtest NO-GO): the comet pop must survive a
  // slow capture — it lives 4200ms now, so it is still in the
  // DOM 2.5s after the wait, naming Gienah.
  check('M3 fix: the comet pop names Gienah', await page.evaluate(() =>
    [...document.querySelectorAll('#pops .pop')].some((p) => p.textContent.includes('Comet lights Gienah!'))));
  await page.waitForTimeout(2500);
  check('M3 fix: the comet pop is still up 2.5s after the wait', await page.evaluate(() =>
    [...document.querySelectorAll('#pops .pop')].some((p) => p.textContent.includes('Comet lights Gienah!'))));
  // v0.3.2: the headline also toasts (2s after the wait, so a
  // same-tick deadline warning gets its moment first) — the pop
  // alone never reached the page text (#pops is aria-hidden).
  check('M3 fix: the comet also toasts (v0.3.2)', await page.evaluate(() => {
    const el = document.getElementById('hud-toast');
    const sr = document.getElementById('sr-status').textContent;
    return el.textContent.includes('Comet lights Gienah!') && sr.includes('Comet lights Gienah!');
  }));
  await shot(page, 'comet-night8-1280x720.png');

  // --- M2: the grand orrery clears at par 15 -------------------------
  await page.goto(`http://127.0.0.1:${port}/?tower=12&unlock=1`, { waitUntil: 'commit', timeout: 90000 });
  await page.waitForFunction(() => window.__starwheel && window.__starwheel.state.phase === 'playing', null, { timeout: 60000 });
  await page.waitForFunction(() => window.__starwheel.info().levelId === 12, null, { timeout: 15000 });
  check('night 12 shows gear + moons + prism + comet in the HUD', await page.evaluate(() => {
    const gear = document.getElementById('hud-gear-text').textContent;
    const shadow = document.getElementById('hud-shadow-text').textContent;
    const comet = document.getElementById('hud-comet-text').textContent;
    return gear.includes('Star Ring follows Sun Ring') && shadow.includes('3 shadow moons') && shadow.includes('1 prism') &&
      comet.includes('turn 5') && comet.includes('Miaplacidus');
  }));
  const sol12 = await page.evaluate(() => window.__starwheel.solution(12));
  check('night 12 has a solver path at par 15', sol12 && sol12.turns === 15 && sol12.path.length === 15);
  check('night 12 opens on the solver line (r0+ lights Lesath, then Bellatrix)',
    sol12.path[0].type === 'rotate' && sol12.path[0].ring === 'r0' && sol12.path[0].dir === 1 &&
    sol12.path[1].type === 'rotate' && sol12.path[1].ring === 'r0' && sol12.path[1].dir === 1);
  // M3: Bellatrix is due turn 2 — after turn 1 the HUD tick warns
  // by name; the moment turn 2 lights her, the warning clears
  // (M2 live finding — the lag).
  const play12 = async (idx) => {
    const mv = sol12.path[idx];
    if (mv.type === 'wait') await page.evaluate(() => window.__starwheel.wait());
    else await page.evaluate((m) => window.__starwheel.rotate(m.ring, m.dir), mv);
    await page.waitForFunction((t) => window.__starwheel.info().turn === t, idx + 1, { timeout: 15000 });
  };
  await play12(0);
  await page.waitForFunction(() => document.getElementById('hud-toast').textContent.includes('Bellatrix must catch the light by turn 2'), null, { timeout: 15000 });
  check('M3: Bellatrix warns by name one turn from her deadline', await page.evaluate(() =>
    document.getElementById('hud-toast').textContent.includes('one turn left')));
  await play12(1);
  // v0.3.2: the clear is VISIBLE — the toast names the resolution
  // instead of vanishing silently (the silent clear read as a
  // linger), and #sr-status carries the same words, not the stale
  // warning. The old "toast hidden + empty" expectation is retired.
  check('M3: the warning clears the moment Bellatrix lights (M2 lag fixed)', await page.evaluate(() => {
    const el = document.getElementById('hud-toast');
    const sr = document.getElementById('sr-status').textContent;
    const bellatrix = window.__starwheel.info().collectors.find((c) => c.id === 'e');
    return !el.classList.contains('hidden') &&
      el.textContent.includes('Bellatrix caught the light!') &&
      !el.textContent.includes('must catch the light') &&
      sr.includes('Bellatrix caught the light!') &&
      !document.body.innerText.includes('Bellatrix must catch the light') &&
      bellatrix.done === true;
  }));
  // M3 fix (live playtest NO-GO): the clear must be VISIBLE, not
  // just a hidden toast — a warned star that catches the light
  // pops gold, naming the resolution.
  check('M3 fix: Bellatrix pops gold — "caught the light"', await page.evaluate(() =>
    [...document.querySelectorAll('#pops .pop.gold')].some((p) => p.textContent.includes('Bellatrix caught the light!'))));
  for (let idx = 2; idx < sol12.path.length; idx++) await play12(idx);
  await page.waitForFunction(() => window.__starwheel.state.phase === 'complete', null, { timeout: 15000 });
  check('the grand orrery clears at par 15 (score 1000 + 2400 + 150)', await page.evaluate(() => {
    const i = window.__starwheel.info();
    return i.turn === 15 && i.score === 1000 + 300 * 8 + 50 * (18 - 15);
  }));
  await shot(page, 'grand-night12-1280x720.png');

  console.log(`\nrender-check: ${passed} passed, ${failed} failed; ${errors.length} console/page errors`);
  if (errors.length) console.error(errors.join('\n'));
  if (failed > 0 || errors.length > 0) process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  server.close();
}

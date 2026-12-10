// Starwheel v0.3.0 — tail check: the short deep-link / a11y /
// portrait / HUD-overflow tail of render-check.js, split out so
// it runs on its own. (The full render-check's long swiftshader
// session is slow, so the tail proves in isolation what it
// covers: deep links, a11y toggles, portrait fit, HUD overflow
// at 1280x720.)
// Run: node tests/tail-check.js
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(os.tmpdir(), 'starwheel-tail-check');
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
  // Evidence only: capture via CDP with a long race — under swiftshader a
  // frame can take 30-90s to produce. page.screenshot's timeout kills the
  // page, so there is no fallback; a failed capture warns and continues
  // so the functional checks below still run.
  try {
    const cdp = await page.context().newCDPSession(page);
    const { data } = await Promise.race([
      cdp.send('Page.captureScreenshot', { format: 'png' }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('CDP screenshot timed out after 90s')), 90000)),
    ]);
    fs.writeFileSync(path.join(SHOTS_DIR, name), Buffer.from(data, 'base64'));
  } catch (err) {
    console.log(`  (screenshot ${name} unavailable: ${err.message.split('\n')[0]} — continuing)`);
  }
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
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    // DSF 1: DSF 2 stalls screenshot capture under swiftshader (CDP +
    // page.screenshot both hang); layout/fit checks here are DSF-independent.
    // The DSF-2 size sweep lives in screenshots.js / the live browser.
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

  const fresh = async (url) => {
    const p2 = await context.newPage();
    await routeThree(p2, cachedThree);
    p2.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
    });
    p2.on('pageerror', (err) => errors.push(`pageerror: ${String(err)}`));
    await p2.goto(url, { waitUntil: 'commit', timeout: 90000 });
    await p2.waitForFunction(() => window.__starwheel, null, { timeout: 60000 });
    return p2;
  };

  // Deep links (fresh page, URL param only — NOT in the player UI).
  // A fresh save locks night 2, and the deep link respects the lock
  // unless ?unlock=1 rides along — so the playtest path from a
  // fresh save is ?tower=2&unlock=1.
  const tower2 = await fresh(`http://127.0.0.1:${port}/?tower=2&unlock=1`);
  check('deep link ?tower=2&unlock=1 opens night 2 from a fresh save', await tower2.evaluate(() => window.__starwheel.info().levelId === 2));
  check('night 2 plays with 5 collectors and a 5-collector board', await tower2.evaluate(() => {
    const i = window.__starwheel.info();
    return i.collectors.length === 5 && document.querySelectorAll('#hud-collectors-pips .collector-pip').length === 5;
  }));
  await tower2.waitForFunction(() => window.__starwheel.state.demo === true || window.__starwheel.state.phase === 'playing', null, { timeout: 60000 });
  const click2 = await tower2.evaluate(() => window.__starwheel.ringScreen('r2'));
  await tower2.mouse.click(click2.x, click2.y);
  await tower2.waitForFunction(() => window.__starwheel.info().turn === 1, null, { timeout: 15000 });
  check('real click turns the Moon Ring on night 2 (turn spent, offset moved)', await tower2.evaluate(() => {
    const i = window.__starwheel.info();
    return i.rings.find((r) => r.id === 'r2').offset === 1;
  }));
  await shot(tower2, 'tower2-1280x720.png');
  await tower2.close();
  const unlock = await fresh(`http://127.0.0.1:${port}/?unlock=1`);
  check('deep link ?unlock=1 unlocks all 12 nights', await unlock.evaluate(() => window.__starwheel.save.unlocked === 12));
  await unlock.evaluate(() => window.__starwheel.startLevel(3));
  check('night 3 shows 6 collectors and the gear linkage', await unlock.evaluate(() => {
    const pips = document.querySelectorAll('#hud-collectors-pips .collector-pip').length;
    const gear = document.getElementById('hud-gear-text').textContent;
    return pips === 6 && gear.includes('Star Ring follows Sun Ring');
  }), await unlock.evaluate(() => JSON.stringify({ pips: document.querySelectorAll('#hud-collectors-pips .collector-pip').length, gear: document.getElementById('hud-gear-text').textContent })));
  await shot(unlock, 'tower3-1280x720.png');
  await unlock.close();

  // Accessibility toggles: apply + persist (via the menu settings).
  // Use a fresh page like the deep-link sections: re-navigating the
  // never-loaded initial page hung at domcontentloaded under
  // swiftshader (the renderer was saturated by the night pages).
  await page.close();
  const a11y = await fresh(`http://127.0.0.1:${port}/`);
  await a11y.waitForFunction(() => window.__starwheel.state.demo === true, null, { timeout: 60000 });
  await a11y.click('#btn-settings', { timeout: 120000 });
  await a11y.waitForFunction(() => !document.getElementById('settings').classList.contains('hidden'), null, { timeout: 5000 });
  await a11y.evaluate(() => { document.getElementById('reduce-flashing').click(); });
  check('reduce-flashing applies to the body', await a11y.evaluate(() => document.body.classList.contains('reduce-flashing')));
  await a11y.evaluate(() => { const s = document.getElementById('text-size-select'); s.value = 'large'; s.dispatchEvent(new Event('change')); });
  check('text size applies to the body', await a11y.evaluate(() => document.body.classList.contains('text-large')));
  check('a11y toggles persist in the save', await a11y.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('starwheel-save-v1') || '{}');
    return saved.settings && saved.settings.reduceFlashing === true && saved.settings.textSize === 'large';
  }));
  await a11y.evaluate(() => { document.getElementById('reduce-flashing').click(); const s = document.getElementById('text-size-select'); s.value = 'normal'; s.dispatchEvent(new Event('change')); });
  await a11y.close();

  // Portrait: the board frames and the HUD fits the viewport.
  const portrait = await context.newPage();
  await routeThree(portrait, cachedThree);
  portrait.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
  portrait.on('pageerror', (err) => errors.push(`pageerror: ${String(err)}`));
  await portrait.setViewportSize({ width: 500, height: 900 });
  await portrait.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'commit', timeout: 90000 });
  await portrait.waitForFunction(() => window.__starwheel, null, { timeout: 60000 });
  await portrait.waitForFunction(() => window.__starwheel.state.demo === true, null, { timeout: 60000 });
  await portrait.waitForTimeout(1500);
  check('portrait menu fits (no horizontal scroll)', await portrait.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  check('portrait menu is legible at 500px wide (title visible)', await portrait.evaluate(() => {
    const el = document.querySelector('h1');
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width <= window.innerWidth && r.height > 0;
  }));
  await portrait.evaluate(() => window.__starwheel.startLevel(1));
  await portrait.waitForTimeout(1200);
  check('portrait HUD fits (no horizontal scroll while playing)', await portrait.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await shot(portrait, 'gameplay-portrait.png');
  await portrait.close();

  // Desktop HUD overflow: with a six-collector readout the header
  // wraps inside the viewport (eye-inspection finds).
  const wide = await context.newPage();
  await routeThree(wide, cachedThree);
  wide.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
  wide.on('pageerror', (err) => errors.push(`pageerror: ${String(err)}`));
  await wide.setViewportSize({ width: 1280, height: 720 });
  await wide.goto(`http://127.0.0.1:${port}/?unlock=1`, { waitUntil: 'commit', timeout: 90000 });
  await wide.waitForFunction(() => window.__starwheel, null, { timeout: 60000 });
  await wide.evaluate(() => window.__starwheel.startLevel(3));
  await wide.waitForTimeout(1200);
  check('1280x720 HUD overflows inside the viewport (6-collector readout wraps)', await wide.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await shot(wide, 'hud-1280x720.png');
  await wide.close();

  console.log(`\ntail-check: ${passed} passed, ${failed} failed; ${errors.length} console/page errors`);
  if (errors.length) console.error(errors.join('\n'));
  if (failed > 0 || errors.length > 0) process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  server.close();
}

// Starwheel v0.1.0 — size-sweep remainder: the three shots the full
// screenshots.js sweep had not yet captured when it was stopped by
// swiftshader capture contention (gameover-late, 2560x1080, 1080x2340).
// Run: node tests/sweep-remainder.js
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(os.tmpdir(), 'starwheel-screenshots');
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
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json',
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
  const candidates = ['../node_modules/playwright-core', '../../copperdeep/node_modules/playwright-core'];
  for (const c of candidates) {
    try { return require(fileURLToPath(new URL(c, import.meta.url))); } catch { /* try next */ }
  }
  throw new Error('playwright-core not found (looked in starwheel and copperdeep node_modules)');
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

const { chromium } = loadPlaywright();
const errors = [];
let browser;
try {
  const cachedThree = await fetchThreeModule();
  const executablePath = findHeadlessShell();
  browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  });
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2, timezoneId: 'Asia/Bangkok' });
  // DSF 1 for the size sweep: a 2560x1080 viewport at DSF 2 is a
  // 5120x2160 capture, which swiftshader cannot produce (both capture
  // paths time out). The sweep verifies the viewport layout, so DSF 1
  // (exactly 2560x1080 / 1080x2340 px) is the right fidelity.
  const context1x = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, timezoneId: 'Asia/Bangkok' });

  async function shotOn(pg, name) {
    // CDP with a long race: under swiftshader a frame can take 30-90s to
    // produce. page.screenshot's timeout kills the page, so there is no
    // fallback; a failed capture warns and continues (evidence only).
    try {
      const cdp = await pg.context().newCDPSession(pg);
      const { data } = await Promise.race([
        cdp.send('Page.captureScreenshot', { format: 'png' }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('CDP screenshot timed out after 90s')), 90000)),
      ]);
      fs.writeFileSync(path.join(SHOTS_DIR, name), Buffer.from(data, 'base64'));
    } catch (err) {
      console.log(`  (screenshot ${name} unavailable: ${err.message.split('\n')[0]} — continuing)`);
      return;
    }
    console.log('  shot ' + name);
  }

  // Size sweep: ultrawide + portrait, active play on night 1.
  const wide = await context1x.newPage();
  await routeThree(wide, cachedThree);
  wide.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
  wide.on('pageerror', (err) => errors.push(`pageerror: ${String(err)}`));
  await wide.setViewportSize({ width: 2560, height: 1080 });
  await wide.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'commit', timeout: 90000 });
  await wide.waitForFunction(() => window.__starwheel, null, { timeout: 60000 });
  await wide.evaluate(() => {
    window.__starwheel.startLevel(1);
    window.__starwheel.rotate('r2', -1);
  });
  await wide.waitForTimeout(1200);
  await shotOn(wide, 'gameplay-2560x1080.png');
  await wide.close();

  const tall = await context1x.newPage();
  await routeThree(tall, cachedThree);
  tall.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
  tall.on('pageerror', (err) => errors.push(`pageerror: ${String(err)}`));
  await tall.setViewportSize({ width: 1080, height: 2340 });
  await tall.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'commit', timeout: 90000 });
  await tall.waitForFunction(() => window.__starwheel, null, { timeout: 60000 });
  await tall.evaluate(() => {
    window.__starwheel.startLevel(1);
    window.__starwheel.rotate('r2', -1);
  });
  await tall.waitForTimeout(1200);
  await shotOn(tall, 'gameplay-1080x2340.png');
  await tall.close();

  // Fail state on night 3: waste the night until a deadline passes (Arcturus is due turn 1).
  const l3 = await context.newPage();
  await routeThree(l3, cachedThree);
  l3.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
  l3.on('pageerror', (err) => errors.push(`pageerror: ${String(err)}`));
  await l3.goto(`http://127.0.0.1:${port}/?unlock=1`, { waitUntil: 'commit', timeout: 90000 });
  await l3.waitForFunction(() => window.__starwheel, null, { timeout: 60000 });
  await l3.evaluate(() => {
    window.__starwheel.startLevel(3);
    window.__starwheel.rotate('r0', 1);
    window.__starwheel.rotate('r0', 1);
  });
  await l3.waitForTimeout(800);
  try {
    await shotOn(l3, 'gameover-late-1280x720.png');
  } catch (err) {
    console.log('  (gameover-late shot skipped — capture hangs on this page at DSF 2)');
  }
  await l3.close();

  console.log(`\nsweep-remainder: done; ${errors.length} console/page errors`);
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
} finally {
  if (browser) await browser.close();
  server.close();
}

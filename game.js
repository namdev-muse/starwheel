// Starwheel v0.3.1 — a 3D orrery-alignment puzzle (Three.js).
//
// An astronomer's observatory on a mountain peak at night.
// Concentric brass rings carry star-lenses around a central
// sun-lamp; each turn the player taps ONE ring to rotate it one
// step left or right. Starlight from the lamp travels outward
// along the rings and must reach every collector crystal on the
// observatory dome before the night ends. A lit collector stays
// lit — its crystal joins the constellation map. The sim lives in
// physics.js (pure, deterministic); this file is the shell:
// scene, menu, HUD, juice, audio, and the public test hook.
//
// No oracle: no suggested ring, no preview of uncommitted
// rotations. Denied rotations cost nothing and always name the
// reason.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  VERSION, LEVELS, SLOTS, levelById, startRun, act, solve, rankFor,
  collectorsDone, traceBeams, rotatableRings, countMoons, countPrisms,
  countLinks,
} from './physics.js';

const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------------ save
const SAVE_KEY = 'starwheel-save-v1';
let save;
try {
  save = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null') || null;
} catch { save = null; }
if (!save || typeof save !== 'object') {
  save = { unlocked: 1, best: {}, settings: {} };
}
save.settings = {
  volume: 80, shake: 100, music: true, sfx: true,
  reduceFlashing: false, textSize: 'normal', contrast: false,
  ...save.settings,
};
function persistSave() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* private mode */ }
}
const settings = save.settings;

const params = new URLSearchParams(location.search);
const urlTower = Number(params.get('tower') || 0);
const urlUnlock = params.get('unlock') === '1';
if (urlUnlock) save.unlocked = LEVELS.length;

// ------------------------------------------------------------------ state
const state = {
  phase: 'menu', // 'menu' | 'playing' | 'complete' | 'gameover' | 'pause'
  screenStack: ['menu'],
  levelId: 1,
  run: null,
  runTime: 0,
  demo: false,
  demoLevel: 1,
  demoPath: [],
  demoIndex: 0,
  demoNextAt: 0,
  autopilot: false,
  autoPath: [],
  autoIndex: 0,
  autoNextAt: 0,
  trauma: 0,
  hitStopUntil: 0,
  paused: false,
  lastDenialAt: 0,
  beamPulse: 0, // bright pulse on newly lit beams (0..1)
  gatherT: 0,
  hoverRingId: null, // ring highlighted by button hover or canvas hover
  warnedDeadlines: new Set(), // collector ids already warned at due<=1
  warnedLastTurn: false, // the one-turn-left warning fired this run
  warningCollector: null, // collector id the current deadline toast names (M3: the toast clears when they light)
  // Feedback audit (M3): every event counts its bundle, so the
  // render check can assert each event actually fired its feedback
  // instead of trusting that the code path exists.
  feedback: { rotate: 0, lit: 0, denied: 0, miss: 0, comet: 0, prism: 0, wait: 0, restart: 0, win: 0, lose: 0 },
  pulsingPips: new Set(), // collector ids whose HUD pip pops this paint
  cometAnim: null, // { t, dur } while the 3D comet streak sweeps the sky
  lampLevel: 1, // sun-lamp brightness 0..1 (dims on a loss, restored on restart)
  lampTarget: 1,
  pointerX: -1, // last canvas pointer position (for hover raycast)
  pointerY: -1,
  pointerDirty: false,
};

// The orrery: spoke a sits at angle a * 45 degrees (0 = north).
// Ring radii, inner to outer — the sun-lamp at the centre, the
// dome rim (collectors) beyond the outer ring.
const RING_RADII = [2.3, 3.5, 4.7];
const DOME_RADIUS = 6.1;
const STEP_ANGLE = (Math.PI * 2) / SLOTS;
function spokeAngle(spoke) {
  return spoke * STEP_ANGLE;
}
function spokePoint(radius, spoke, y = 0) {
  const a = spokeAngle(spoke);
  return new THREE.Vector3(radius * Math.sin(a), y, -radius * Math.cos(a));
}
// A ring group's rotation.y for a sim offset: the sim says a lens
// at relative slot s sits at absolute angle (s + offset) * 45°.
// A child at local angle s*45° rotated by group rotation.y = -offset*45°
// lands at world angle (s + offset) * 45°. (Verified against the
// sim in the render check: ringScreen + traceBeams agree.)
function offsetToRotation(offset) {
  return -offset * STEP_ANGLE;
}

const DENIED_TEXT = {
  linked: 'That ring is geared to another — turn its driver and it follows.',
  none: 'That turn cannot be made.',
};
const DENIED_TITLE = {
  linked: 'Geared ring',
  none: 'Cannot turn',
};

// ------------------------------------------------------------------ audio
let audioCtx = null;
let masterGain = null;
let musicOn = settings.music !== false;
let sfxOn = settings.sfx !== false;
let musicTimer = null;
let musicBeat = 0;
let musicPlaying = false;

function ensureAudio() {
  if (audioCtx) {
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return;
  }
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = settings.volume / 100 * 0.9;
    masterGain.connect(audioCtx.destination);
  } catch { audioCtx = null; }
}

// A star chime: a bright struck tone with a high shimmer partial —
// glass and brass, not a sine blip.
function chime(freq, vol = 0.4, when = 0) {
  if (!audioCtx || !sfxOn) return;
  const t0 = audioCtx.currentTime + when;
  const partials = [
    [1.0, 1.0, 2.2], [2.0, 0.35, 1.2], [3.01, 0.18, 0.7], [4.16, 0.08, 0.4],
  ];
  for (const [mult, amp, decay] of partials) {
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = 'sine';
    o.frequency.value = freq * mult;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol * amp, t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
    o.connect(g);
    g.connect(masterGain);
    o.start(t0);
    o.stop(t0 + decay + 0.1);
  }
}

function tone(freq, dur, type = 'sine', vol = 0.2, slideTo = null, delay = 0) {
  if (!audioCtx || !sfxOn) return;
  const t0 = audioCtx.currentTime + delay;
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(vol, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g);
  g.connect(masterGain);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

// One chime per ring: the inner ring sings low, the outer high —
// the player hears which ring just moved.
const RING_FREQ = [392.0, 523.25, 659.25];
const SFX = {
  rotate(ringIndex) { chime(RING_FREQ[ringIndex] || 523.25, 0.42); },
  lit() { chime(880, 0.3, 0.1); tone(1318.5, 0.3, 'sine', 0.08, null, 0.06); },
  denied() { tone(140, 0.16, 'triangle', 0.22, 90); },
  // The light found no new star: a soft falling tone, not a buzz
  // — turning is exploration, and exploration must not sting.
  miss() { tone(330, 0.4, 'sine', 0.09, 196); },
  click() { tone(660, 0.05, 'sine', 0.08); },
  win() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => chime(f, 0.35, i * 0.16));
  },
  lose() { chime(392, 0.35); chime(392, 0.25, 0.5); tone(98, 0.9, 'sine', 0.16, 65, 0.1); },
  // Gear drag: a soft brass clunk under the chime — the linkage
  // has a sound of its own, so the player hears the drag.
  gear() { tone(180, 0.12, 'triangle', 0.14, 120); },
  // Comet: a high shimmer that falls like a shooting star.
  comet() { tone(1568, 0.5, 'sine', 0.1, 784); },
  // Prism: a bright ping as the beam bends.
  prism() { tone(2093, 0.18, 'sine', 0.09, 1568); },
  // Wait: a soft low tick — the night deepens, nothing moves.
  wait() { tone(220, 0.25, 'sine', 0.07, 180); },
  // Restart: a rising sweep — a fresh sky, a fresh night.
  restart() { tone(392, 0.22, 'sine', 0.1, 587.33); },
};

// Generative music: a slow night pad plus a pentatonic arpeggio.
// The arpeggio gains a voice for every collector lit — the night
// literally fills in as the dome fills in.
const MUSIC_SCALE = [392.0, 440.0, 523.25, 587.33, 659.25, 783.99];
function musicVoices() {
  if (!state.run) return 1;
  return 1 + collectorsDone(state.run);
}
function musicTick() {
  if (!audioCtx || !musicOn || state.paused) return;
  const beat = musicBeat++;
  const voices = musicVoices();
  // Pad: a low fifth that breathes every 8 beats.
  if (beat % 8 === 0) {
    tone(196.0, 3.4, 'sine', 0.045);
    tone(293.66, 3.4, 'sine', 0.03);
  }
  // Arpeggio: one note per beat, cycling the scale; extra voices
  // join as collectors are lit.
  for (let v = 0; v < voices; v++) {
    const idx = (beat + v * 2) % MUSIC_SCALE.length;
    tone(MUSIC_SCALE[idx], 0.5, 'sine', 0.04 - v * 0.008, null, v * 0.02);
  }
}
function startMusic() {
  if (musicPlaying || !musicOn) return;
  ensureAudio();
  if (!audioCtx) return;
  musicPlaying = true;
  musicTimer = setInterval(musicTick, 420);
}
function stopMusic() {
  musicPlaying = false;
  if (musicTimer) { clearInterval(musicTimer); musicTimer = null; }
}
function audioInfo() {
  return { ctx: !!audioCtx, music: musicPlaying, musicOn, sfxOn, voices: musicVoices() };
}

// ------------------------------------------------------------------ three
let renderer = null;
let composer = null;
let scene = null;
let camera = null;
let boardGroup = null;
let ringViews = []; // per ring { ring, group, torus, lenses, prisms, gearMark }
let collectorViews = []; // per collector { collector, group, crystal, plaque, lit, litT }
let moonViews = [];
let beamPool = []; // pooled cylinders for the persistent beam lines
let beamHeads = []; // pooled glow spheres at beam cell points
let starPool = null; // drifting star motes
let cometStreak = null; // the 3D comet: head + tail, sweeps the sky when a comet fires (M3)
let greatLens = null; // the observatory's great lens — brightens as collectors light
let sunLamp = null; // central sun-lamp mesh
let sunLight = null;
let camBase = new THREE.Vector3(0, 10.5, 13.8);
let camTarget = new THREE.Vector3(0, 0.6, -0.4);
let fpsSamples = [];
let webglOk = false;
let ringRaycaster = new THREE.Raycaster();
let pointerNdc = new THREE.Vector2();
let currentLevel = null;

function canvasTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

// Midnight indigo night sky: deep indigo overhead, a faint teal
// horizon glow, stars, and one comet streaking low.
function skyTexture() {
  return canvasTexture(1024, (g, s) => {
    const grad = g.createLinearGradient(0, 0, 0, s);
    grad.addColorStop(0, '#04060f');
    grad.addColorStop(0.42, '#0b1226');
    grad.addColorStop(0.68, '#16223f');
    grad.addColorStop(0.86, '#1d2f52');
    grad.addColorStop(1, '#274b5e');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 320; i++) {
      const x = Math.random() * s;
      const y = Math.random() * s * 0.62;
      const r = Math.random() * 1.5 + 0.3;
      g.globalAlpha = 0.25 + Math.random() * 0.65;
      g.fillStyle = Math.random() > 0.85 ? '#9fd8d4' : '#e8ecf4';
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
    // Comet: a teal head with a fading tail, low in the sky.
    const cx = s * 0.72;
    const cy = s * 0.3;
    const tail = g.createLinearGradient(cx, cy, cx - 130, cy + 60);
    tail.addColorStop(0, 'rgba(120, 220, 205, 0.9)');
    tail.addColorStop(1, 'rgba(120, 220, 205, 0)');
    g.strokeStyle = tail;
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx - 130, cy + 60);
    g.stroke();
    g.fillStyle = '#c8f5ee';
    g.beginPath();
    g.arc(cx, cy, 5, 0, Math.PI * 2);
    g.fill();
    // The moon, small and silver.
    g.fillStyle = '#dfe6f2';
    g.beginPath();
    g.arc(s * 0.18, s * 0.16, 26, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(160, 170, 195, 0.5)';
    g.beginPath();
    g.arc(s * 0.17, s * 0.15, 6, 0, Math.PI * 2);
    g.arc(s * 0.19, s * 0.18, 4, 0, Math.PI * 2);
    g.fill();
  });
}

// Star-plaque texture: a silver star on a dark brass disc, with a
// state colour (waiting silver / lit teal / urgent ember).
function plaqueTexture(stateColor) {
  return canvasTexture(128, (g, s) => {
    g.clearRect(0, 0, s, s);
    g.beginPath();
    g.arc(s / 2, s / 2, s * 0.46, 0, Math.PI * 2);
    g.fillStyle = '#2a2f45';
    g.fill();
    g.lineWidth = s * 0.05;
    g.strokeStyle = '#8a6d3a';
    g.stroke();
    // Four-point star.
    g.fillStyle = stateColor;
    const cx = s / 2;
    const cy = s / 2;
    const R = s * 0.34;
    const r = s * 0.1;
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
      const rad = i % 2 === 0 ? R : r;
      g[i === 0 ? 'moveTo' : 'lineTo'](cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
    }
    g.closePath();
    g.fill();
  });
}

// Brass ring name plate: the ring's name in large serif capitals
// on a dark brass strip, fixed to the terrace rim. Big and bright
// (M3): the old 26px plate text was unreadable at play distance.
function namePlateTexture(text) {
  const w = 256;
  const h = 64;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#232a44';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = '#c9a227';
  g.lineWidth = 5;
  g.strokeRect(3, 3, w - 6, h - 6);
  g.fillStyle = '#f2e7c0';
  g.font = 'bold 34px Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text.toUpperCase(), w / 2, h / 2 + 1);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

function initThree() {
  const container = $('game-container');
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch (err) {
    $('webgl-error').classList.remove('hidden');
    return false;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b1226);
  scene.fog = new THREE.Fog(0x0b1226, 28, 62);

  camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.1, 140);
  camera.position.copy(camBase);
  camera.lookAt(camTarget);

  // Environment light (IBL) + cold moonlight + the warm sun-lamp.
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const hemi = new THREE.HemisphereLight(0x2c3a5c, 0x141018, 0.5);
  scene.add(hemi);
  const moon = new THREE.DirectionalLight(0x9fb4d8, 1.1);
  moon.position.set(-10, 14, 4);
  moon.castShadow = true;
  moon.shadow.mapSize.set(1024, 1024);
  moon.shadow.camera.left = -14;
  moon.shadow.camera.right = 14;
  moon.shadow.camera.top = 14;
  moon.shadow.camera.bottom = -14;
  moon.shadow.camera.far = 44;
  scene.add(moon);
  sunLight = new THREE.PointLight(0xffd98a, 26, 18, 1.6);
  sunLight.position.set(0, 1.6, 0);
  scene.add(sunLight);

  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(58, 24, 16),
    new THREE.MeshBasicMaterial({ map: skyTexture(), side: THREE.BackSide, fog: false }),
  );
  scene.add(sky);

  buildMountains();
  buildObservatory();

  // Post: restrained bloom — the lamp and lit crystals glow,
  // the brass never blows out.
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight), 0.25, 0.5, 0.92,
  );
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  boardGroup = new THREE.Group();
  scene.add(boardGroup);

  // Beam pool: up to 8 spokes × 5 segments of thin glowing
  // cylinders, plus a glow head per beam cell.
  const beamMat = new THREE.MeshBasicMaterial({ color: 0x9fe8dc, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
  for (let i = 0; i < 40; i++) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1, 6, 1, true), beamMat.clone());
    mesh.visible = false;
    scene.add(mesh);
    beamPool.push(mesh);
  }
  for (let i = 0; i < 32; i++) {
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xc8f5ee, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    head.visible = false;
    scene.add(head);
    beamHeads.push(head);
  }

  starPool = buildStarMotes(70);
  cometStreak = buildCometStreak();

  window.addEventListener('resize', onResize);
  renderer.domElement.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    state.paused = true;
  });
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    state.paused = false;
  });
  webglOk = true;
  return true;
}

function onResize() {
  if (!renderer) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
  frameCamera();
}

function frameCamera() {
  // Keep the whole orrery framed at any aspect: pull back on
  // narrow screens, settle on wide ones.
  const aspect = window.innerWidth / window.innerHeight;
  const dist = aspect < 1 ? 21 : aspect < 1.6 ? 17 : 14.2;
  camBase.set(0, 10.5 * (dist / 14.2), dist);
  if (state.phase === 'menu' || state.demo) {
    camera.position.copy(camBase);
    camera.lookAt(camTarget);
  }
}

// Layered mountain ridges under the night sky: near dark indigo,
// far pale silver, snow caps catching the moon.
function buildMountains() {
  const ridgeMat = new THREE.MeshStandardMaterial({ color: 0x1c2440, roughness: 1, flatShading: true });
  const ridgeMatFar = new THREE.MeshStandardMaterial({ color: 0x2e3a5e, roughness: 1, flatShading: true });
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xb9c2d4, roughness: 0.9, flatShading: true });
  const mkRidge = (z, heights, mat) => {
    const group = new THREE.Group();
    let x = -36;
    for (const h of heights) {
      const w = 9 + Math.random() * 5;
      const peak = new THREE.Mesh(new THREE.ConeGeometry(w * 0.62, h, 5), mat);
      peak.position.set(x + w / 2, h / 2 - 1.4, z);
      peak.rotation.y = Math.random() * Math.PI;
      group.add(peak);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(w * 0.3, h * 0.32, 5), snowMat);
      cap.position.set(x + w / 2, h - 1.4 - h * 0.16, z);
      cap.rotation.y = peak.rotation.y;
      group.add(cap);
      x += w * 0.85;
    }
    scene.add(group);
  };
  mkRidge(-32, [14, 18, 12, 20, 15, 17, 13], ridgeMatFar);
  mkRidge(-24, [10, 13, 9, 12, 10], ridgeMat);
}

// The observatory: a stone terrace on the peak, a copper dome
// with a slit behind the orrery, a telescope silhouette, and
// brass pillars ringing the terrace.
function buildObservatory() {
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x4a4d58, roughness: 0.95 });
  const stoneDark = new THREE.MeshStandardMaterial({ color: 0x353845, roughness: 0.95 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xb08a3e, metalness: 0.85, roughness: 0.35 });
  const copper = new THREE.MeshStandardMaterial({ color: 0x7a5a44, metalness: 0.7, roughness: 0.45 });

  // The terrace: a wide stone disc with a darker rim.
  const terrace = new THREE.Mesh(new THREE.CylinderGeometry(9.2, 9.8, 0.5, 48), stoneMat);
  terrace.position.y = -0.25;
  terrace.receiveShadow = true;
  scene.add(terrace);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(9.2, 0.14, 10, 64), brass);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.02;
  scene.add(rim);

  // The dome: a copper hemisphere on a stone drum, behind the
  // orrery, with a viewing slit facing the table.
  const domeGroup = new THREE.Group();
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.9, 1.6, 32), stoneDark);
  drum.position.y = 0.8;
  drum.castShadow = true;
  domeGroup.add(drum);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(4.6, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), copper);
  dome.position.y = 1.6;
  dome.castShadow = true;
  domeGroup.add(dome);
  // Slit: a dark vertical slot in the dome, facing the table.
  const slit = new THREE.Mesh(
    new THREE.BoxGeometry(1.1, 3.4, 0.3),
    new THREE.MeshStandardMaterial({ color: 0x0a0e1c, roughness: 1 }),
  );
  slit.position.set(0, 3.4, 4.35);
  slit.rotation.x = -0.18;
  domeGroup.add(slit);
  // A brass finial on top.
  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), brass);
  finial.position.y = 6.35;
  domeGroup.add(finial);
  const spike = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.1, 8), brass);
  spike.position.y = 6.9;
  domeGroup.add(spike);
  domeGroup.position.set(0, 0, -11.5);
  scene.add(domeGroup);

  // Telescope silhouette on a brass mount, to the left of the dome.
  const scope = new THREE.Group();
  const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.4, 1.6, 10), brass);
  mount.position.y = 0.8;
  mount.castShadow = true;
  scope.add(mount);
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 4.2, 16), copper);
  tube.position.y = 2.6;
  tube.rotation.z = 0.5;
  tube.castShadow = true;
  scope.add(tube);
  const eyepiece = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.5, 8), brass);
  eyepiece.position.set(-1.05, 1.35, 0);
  eyepiece.rotation.z = 0.5;
  scope.add(eyepiece);
  scope.position.set(-7.2, 0, -6.5);
  scope.rotation.y = 0.6;
  scene.add(scope);

  // Brass pillars at the terrace rim, holding small lanterns.
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x3a2c14, emissive: 0xffd98a, emissiveIntensity: 1.4 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const x = Math.sin(a) * 8.4;
    const z = Math.cos(a) * 8.4;
    if (z < -6) continue; // the dome owns the back of the terrace
    const post = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 2.4, 8), brass);
    pole.position.y = 1.2;
    pole.castShadow = true;
    post.add(pole);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.4, 0.3), lampMat);
    lamp.position.y = 2.55;
    post.add(lamp);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.22, 4), brass);
    cap.position.y = 2.85;
    cap.rotation.y = Math.PI / 4;
    post.add(cap);
    post.position.set(x, 0, z);
    scene.add(post);
  }
}

// The comet streak: a teal head with a long fading tail, parked
// out of sight until a comet fires — then it sweeps the sky above
// the dome (M3: the comet needs a 3D presence, not just a pop).
// The path skims low across the open sky band above the orrery
// (M3 fix: the first path rode at y 5.2, z -9 — screen y ~50px,
// behind the HUD, its start above the frame's top edge — the
// camera looks down steeply, so the sky is a thin band and the
// streak must fly in it, not above it).
// M3 fix (live playtest NO-GO): the streak lasted 1.5s and the
// pop 2.4s — a headline moment no ~2s-latency capture could
// catch, so the playtest never saw it. 2.8s reads for a human
// watching live AND survives a slow capture.
const COMET_PATH = {
  from: new THREE.Vector3(-11, 2.6, -5),
  to: new THREE.Vector3(11, 2.0, -2.5),
  dur: 2.8,
};
function buildCometStreak() {
  const group = new THREE.Group();
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.26, 12, 10),
    new THREE.MeshBasicMaterial({ color: 0xd8fff6, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  group.add(head);
  // Tail: a tapered cone pointing back along the path, plus a
  // soft halo so the bloom pass catches it. The group looks along
  // the path (+Z is the direction of travel), so the tail sits at
  // local -Z, wide at the head, tapering away behind it.
  const tail = new THREE.Mesh(
    new THREE.CylinderGeometry(0.34, 0.03, 4.2, 8, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x78dccd, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  );
  tail.position.set(0, 0, -2.1);
  tail.rotation.x = Math.PI / 2;
  group.add(tail);
  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(0.55, 12, 10),
    new THREE.MeshBasicMaterial({ color: 0x5ee8d4, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  group.add(halo);
  group.visible = false;
  scene.add(group);
  return { group, head, tail, halo };
}
// Start the streak: the head rides the path, the tail trails
// behind it, and the whole thing fades out at the end.
function fireCometStreak() {
  if (!cometStreak) return;
  state.cometAnim = { t: 0, dur: COMET_PATH.dur };
  cometStreak.group.visible = true;
  state.feedback.comet += 1;
}
function updateCometStreak(dt) {
  if (!state.cometAnim || !cometStreak) return;
  const anim = state.cometAnim;
  anim.t += dt;
  const k = Math.min(1, anim.t / anim.dur);
  const pos = new THREE.Vector3().lerpVectors(COMET_PATH.from, COMET_PATH.to, k);
  cometStreak.group.position.copy(pos);
  // Face along the path: the tail points back the way it came.
  const dir = new THREE.Vector3().subVectors(COMET_PATH.to, COMET_PATH.from).normalize();
  cometStreak.group.lookAt(pos.clone().add(dir));
  const fade = k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25;
  cometStreak.head.material.opacity = 0.95 * fade;
  cometStreak.tail.material.opacity = 0.55 * fade;
  cometStreak.halo.material.opacity = 0.22 * fade;
  if (k >= 1) {
    state.cometAnim = null;
    cometStreak.group.visible = false;
  }
}

// Drifting star motes: tiny silver points that float above the
// terrace and ride a slow current, so the night air is never still.
function buildStarMotes(count) {
  const group = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: 0xdfe6f2, transparent: true, opacity: 0.7 });
  for (let i = 0; i < count; i++) {
    const mote = new THREE.Mesh(new THREE.SphereGeometry(0.03 + Math.random() * 0.04, 6, 5), mat);
    mote.position.set(
      (Math.random() - 0.5) * 18,
      0.4 + Math.random() * 4.5,
      (Math.random() - 0.5) * 16,
    );
    mote.userData = { phase: Math.random() * Math.PI * 2, speed: 0.2 + Math.random() * 0.5 };
    group.add(mote);
  }
  scene.add(group);
  return group;
}

// ------------------------------------------------------------------ level view
function clearBoardGroup() {
  if (!boardGroup) return;
  boardGroup.traverse((o) => {
    if (o.isMesh) {
      o.geometry.dispose();
      if (o.material) {
        if (Array.isArray(o.material)) o.material.forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); });
        else { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
      }
    }
  });
  boardGroup.clear();
  ringViews = [];
  collectorViews = [];
  moonViews = [];
  greatLens = null;
  sunLamp = null;
}

const brassMat = () => new THREE.MeshStandardMaterial({ color: 0xb08a3e, metalness: 0.85, roughness: 0.35 });
const brassDarkMat = () => new THREE.MeshStandardMaterial({ color: 0x8a6d3a, metalness: 0.8, roughness: 0.45 });
const lensMat = () => new THREE.MeshStandardMaterial({ color: 0xdfe6f2, metalness: 0.15, roughness: 0.15, emissive: 0x2a3a4a, emissiveIntensity: 0.5, transparent: true, opacity: 0.92 });
const prismMat = () => new THREE.MeshStandardMaterial({ color: 0x3fb8a8, metalness: 0.2, roughness: 0.2, emissive: 0x1a5a50, emissiveIntensity: 0.9, transparent: true, opacity: 0.95 });

function buildLevelView(level) {
  currentLevel = level;
  clearBoardGroup();

  // The orrery table: a low stone disc on the terrace.
  const table = new THREE.Mesh(
    new THREE.CylinderGeometry(5.7, 6.0, 0.24, 48),
    new THREE.MeshStandardMaterial({ color: 0x3a3d48, roughness: 0.95 }),
  );
  table.position.y = 0.12;
  table.receiveShadow = true;
  boardGroup.add(table);
  const tableRim = new THREE.Mesh(new THREE.TorusGeometry(5.7, 0.07, 8, 64), brassMat());
  tableRim.rotation.x = Math.PI / 2;
  tableRim.position.y = 0.24;
  boardGroup.add(tableRim);

  // The sun-lamp: a brass pedestal and a warm glowing sphere —
  // the heart of the orrery, and the light's source.
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.72, 0.5, 16), brassDarkMat());
  pedestal.position.y = 0.5;
  pedestal.castShadow = true;
  boardGroup.add(pedestal);
  sunLamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.55, 24, 18),
    new THREE.MeshStandardMaterial({ color: 0xffe9a8, emissive: 0xffc95e, emissiveIntensity: 2.4, roughness: 0.3 }),
  );
  sunLamp.position.y = 1.05;
  boardGroup.add(sunLamp);
  const lampGlow = new THREE.Mesh(
    new THREE.SphereGeometry(0.78, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  lampGlow.position.y = 1.05;
  boardGroup.add(lampGlow);

  // The great lens: a brass-mounted crystal above the lamp that
  // brightens as collectors light — the night's progress, in the
  // world, not just in the HUD.
  const lensGroup = new THREE.Group();
  const lensRing = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.07, 10, 40), brassMat());
  lensGroup.add(lensRing);
  const lensDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.9, 32),
    new THREE.MeshBasicMaterial({ color: 0x9fe8dc, transparent: true, opacity: 0.16, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  lensGroup.add(lensDisc);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.3, 8), brassMat());
  arm.position.set(0, -1.1, 0.35);
  arm.rotation.x = 0.5;
  lensGroup.add(arm);
  lensGroup.position.set(0, 2.5, -0.35);
  lensGroup.rotation.x = -0.42;
  boardGroup.add(lensGroup);
  greatLens = { disc: lensDisc, ring: lensRing };

  // The rings: brass hoops with star-lens crystals (and prisms)
  // at their slots. Each ring lives in its own group so it can
  // rotate; the lenses are children, so they ride along.
  level.rings.forEach((ring, i) => {
    const radius = RING_RADII[i];
    const group = new THREE.Group();
    group.position.y = 0.55;
    const torus = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.11, 12, 72), brassMat());
    torus.rotation.x = Math.PI / 2;
    torus.castShadow = true;
    group.add(torus);
    // Hit band: a wide invisible annulus over the brass arc, so a
    // tap anywhere on the ring turns it — the thin torus alone is
    // a few pixels wide at play distance and reads as dead (M1/M2
    // live finding). It lives in the ring group, so the raycast
    // walk-up finds the same view as a lens tap.
    const hitBand = new THREE.Mesh(
      new THREE.RingGeometry(radius - 0.38, radius + 0.38, 48),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
    );
    hitBand.rotation.x = -Math.PI / 2;
    group.add(hitBand);
    // Engraved tick marks around the ring: one per spoke, so a
    // rotation reads as a step, not a smear.
    for (let s = 0; s < SLOTS; s++) {
      const tick = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.02, 0.22), brassDarkMat());
      const p = spokePoint(radius, s, 0);
      tick.position.set(p.x, 0.1, p.z);
      tick.rotation.y = spokeAngle(s);
      group.add(tick);
    }
    const lenses = [];
    for (const slot of ring.lenses) {
      const lens = new THREE.Mesh(new THREE.OctahedronGeometry(0.27), lensMat());
      const p = spokePoint(radius, slot, 0);
      lens.position.set(p.x, 0.05, p.z);
      lens.castShadow = true;
      group.add(lens);
      lenses.push(lens);
    }
    const prisms = [];
    if (ring.prisms) {
      for (const [slotStr, bend] of Object.entries(ring.prisms)) {
        const slot = Number(slotStr);
        const prism = new THREE.Mesh(new THREE.TetrahedronGeometry(0.32), prismMat());
        const p = spokePoint(radius, slot, 0);
        prism.position.set(p.x, 0.05, p.z);
        prism.rotation.y = spokeAngle(slot) + (bend > 0 ? 0.6 : -0.6);
        group.add(prism);
        prisms.push({ mesh: prism, slot, bend });
      }
    }
    boardGroup.add(group);
    ringViews.push({ ring, group, torus, lenses, prisms, index: i, turnFlash: 0 });
  });

  // Gear linkage: a brass gear on a post between a driver ring
  // and its follower, at the south spoke where the camera can see
  // it. It spins with the driver — the linkage is visible, not
  // just a line in the HUD.
  for (const ring of level.rings) {
    if (!ring.link) continue;
    const driver = level.rings.find((r) => r.id === ring.link.driver);
    if (!driver) continue;
    const di = level.rings.indexOf(driver);
    const fi = level.rings.indexOf(ring);
    const midR = (RING_RADII[di] + RING_RADII[fi]) / 2;
    const gearGroup = new THREE.Group();
    const p = spokePoint(midR, 4, 0);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.5, 8), brassDarkMat());
    post.position.y = 0.25;
    gearGroup.add(post);
    const gear = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.1, 16), brassMat());
    gear.add(disc);
    for (let t = 0; t < 8; t++) {
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.12), brassMat());
      const a = (t / 8) * Math.PI * 2;
      tooth.position.set(Math.sin(a) * 0.33, 0, -Math.cos(a) * 0.33);
      tooth.rotation.y = a;
      gear.add(tooth);
    }
    gear.position.y = 0.55;
    gearGroup.add(gear);
    gearGroup.position.set(p.x, 0, p.z);
    boardGroup.add(gearGroup);
    ringViews[fi].gearMark = { mesh: gear, driver: di, ratio: ring.link.ratio };
  }

  // Ring name plates on the terrace rim, south side. Raised and
  // leaned back toward the camera (M3: the old plates sat at the
  // viewport's bottom edge and their text was unreadable — the
  // M1/M2 "STAR RING clipped / SUN-MOON signboards" findings).
  // YXZ order: yaw to face outward first, then lean back.
  level.rings.forEach((ring, i) => {
    const a = (i - 1) * 0.55;
    const plate = new THREE.Mesh(
      new THREE.PlaneGeometry(2.3, 0.58),
      new THREE.MeshBasicMaterial({ map: namePlateTexture(ring.name), transparent: true, side: THREE.DoubleSide }),
    );
    plate.position.set(7.0 * Math.sin(a), 1.05, 7.0 * Math.cos(a));
    plate.rotation.order = 'YXZ';
    plate.rotation.y = a;
    plate.rotation.x = -0.35;
    boardGroup.add(plate);
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.05, 0.08), brassDarkMat());
    stand.position.set(7.0 * Math.sin(a), 0.52, 7.0 * Math.cos(a));
    boardGroup.add(stand);
  });

  // Collectors: crystals on brass stands at the dome rim, one per
  // spoke that asks for light. A star plaque above each names its
  // state; a brass tick ring on the terrace marks its deadline.
  for (const collector of level.collectors) {
    const group = new THREE.Group();
    const p = spokePoint(DOME_RADIUS, collector.spoke, 0);
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 0.55, 8), brassDarkMat());
    stand.position.y = 0.28;
    stand.castShadow = true;
    group.add(stand);
    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.42),
      new THREE.MeshStandardMaterial({ color: 0xdfe6f2, metalness: 0.15, roughness: 0.15, emissive: 0x000000, emissiveIntensity: 0, transparent: true, opacity: 0.9 }),
    );
    crystal.position.y = 0.85;
    crystal.castShadow = true;
    group.add(crystal);
    const plaque = new THREE.Mesh(
      new THREE.PlaneGeometry(0.52, 0.52),
      new THREE.MeshBasicMaterial({ map: plaqueTexture('#c8d2e8'), transparent: true, side: THREE.DoubleSide }),
    );
    plaque.position.y = 1.62;
    group.add(plaque);
    const tick = new THREE.Mesh(
      new THREE.TorusGeometry(0.34, 0.035, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0xc9a227 }),
    );
    tick.rotation.x = Math.PI / 2;
    tick.position.y = 0.03;
    group.add(tick);
    group.position.set(p.x, 0, p.z);
    boardGroup.add(group);
    collectorViews.push({ collector, group, crystal, plaque, tick, lit: false, litT: 0 });
  }

  // Shadow moons: dark spheres riding above a ring on their spoke,
  // swallowing any beam that reaches them.
  for (const moon of level.moons) {
    const radius = RING_RADII[moon.ring];
    const p = spokePoint(radius, moon.spoke, 0);
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 16, 12),
      new THREE.MeshStandardMaterial({ color: 0x141a2c, roughness: 1, metalness: 0 }),
    );
    mesh.position.set(p.x, 1.15, p.z);
    mesh.castShadow = true;
    boardGroup.add(mesh);
    moonViews.push({ moon, mesh });
  }

  frameCamera();
  // Update world matrices NOW: the raycast for ring clicks reads
  // mesh.matrixWorld, which the renderer only refreshes on the next
  // frame. A fast click right after Play would otherwise raycast
  // against identity matrices and miss — under swiftshader the
  // next frame can be seconds away.
  boardGroup.updateMatrixWorld(true);
}

// The persistent beams: after every turn, the surviving beams
// (from the sim) draw as faint teal lines from the lamp to the
// dome, so the player always sees where the light IS.
const _up = new THREE.Vector3(0, 1, 0);
function renderBeams() {
  const run = state.run;
  let seg = 0;
  let head = 0;
  const beamY = 0.95;
  if (run) {
    const { beams } = traceBeams(run.level, run.offsets);
    for (const beam of beams) {
      const pts = [new THREE.Vector3(0, beamY, 0)];
      for (const cell of beam.cells) {
        pts.push(spokePoint(RING_RADII[cell.ring], cell.spoke, beamY));
      }
      pts.push(spokePoint(DOME_RADIUS, beam.endSpoke, beamY));
      const lit = beam.collector !== null;
      const pulse = lit ? 0.55 + state.beamPulse * 0.45 : 0.4;
      for (let i = 0; i < pts.length - 1; i++) {
        if (seg >= beamPool.length) break;
        const mesh = beamPool[seg++];
        const a = pts[i];
        const b = pts[i + 1];
        const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
        const dir = new THREE.Vector3().subVectors(b, a);
        const len = dir.length();
        mesh.position.copy(mid);
        mesh.scale.set(1, len, 1);
        mesh.quaternion.setFromUnitVectors(_up, dir.normalize());
        mesh.material.color.setHex(lit ? 0x9fe8dc : 0x8a9ab8);
        mesh.material.opacity = pulse;
        mesh.visible = true;
      }
      // Glow heads at each cell the beam crosses.
      for (const cell of beam.cells) {
        if (head >= beamHeads.length) break;
        const h = beamHeads[head++];
        h.position.copy(spokePoint(RING_RADII[cell.ring], cell.spoke, beamY));
        h.material.opacity = lit ? 0.9 : 0.5;
        h.visible = true;
      }
      if (head < beamHeads.length) {
        const h = beamHeads[head++];
        h.position.copy(spokePoint(DOME_RADIUS, beam.endSpoke, beamY));
        h.material.opacity = lit ? 1 : 0.4;
        h.visible = true;
      }
    }
  }
  for (; seg < beamPool.length; seg++) beamPool[seg].visible = false;
  for (; head < beamHeads.length; head++) beamHeads[head].visible = false;
}

// ------------------------------------------------------------------ particles
const particlePool = [];
function spawnBurst(x, y, z, count, color, speed = 1.6, size = 0.09) {
  for (let i = 0; i < count; i++) {
    let p = particlePool.find((q) => !q.active);
    if (!p) {
      if (particlePool.length >= 240) return;
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(size, 6, 5),
        new THREE.MeshBasicMaterial({ color, transparent: true }),
      );
      scene.add(mesh);
      p = { mesh, active: false, vel: new THREE.Vector3(), life: 0, maxLife: 1 };
      particlePool.push(p);
    }
    p.active = true;
    p.mesh.visible = true;
    p.mesh.material.color.setHex(color);
    p.mesh.position.set(x, y, z);
    const a = Math.random() * Math.PI * 2;
    const up = Math.random() * 1.4 + 0.6;
    p.vel.set(Math.cos(a) * speed * 0.6, up * speed * 0.6, Math.sin(a) * speed * 0.6);
    p.life = 0;
    p.maxLife = 0.5 + Math.random() * 0.5;
    p.mesh.scale.setScalar(1);
  }
}
function updateParticles(dt) {
  for (const p of particlePool) {
    if (!p.active) continue;
    p.life += dt;
    if (p.life >= p.maxLife) {
      p.active = false;
      p.mesh.visible = false;
      continue;
    }
    p.vel.y -= 2.4 * dt;
    p.mesh.position.addScaledVector(p.vel, dt);
    if (p.mesh.position.y < 0.03) p.mesh.position.y = 0.03;
    const k = 1 - p.life / p.maxLife;
    p.mesh.material.opacity = k;
    p.mesh.scale.setScalar(0.5 + k * 0.7);
  }
}
function clearParticles() {
  for (const p of particlePool) {
    p.active = false;
    p.mesh.visible = false;
  }
}

// ------------------------------------------------------------------ feedback
function addTrauma(amount) {
  state.trauma = Math.min(1, state.trauma + amount * (settings.shake / 100));
}
function hitStop(seconds) {
  state.hitStopUntil = Math.max(state.hitStopUntil, performance.now() + seconds * 1000);
}
function flash() {
  if (settings.reduceFlashing) return;
  const el = $('hit-flash');
  el.classList.add('on');
  setTimeout(() => el.classList.remove('on'), 110);
}
function cometFlash() {
  if (settings.reduceFlashing) return;
  const el = $('comet-flash');
  el.classList.add('on');
  // 900ms (M3 fix): the 450ms flash was over before a slow
  // capture could see the sky change colour.
  setTimeout(() => el.classList.remove('on'), 900);
}
function toast(text, ms = 4000) {
  const el = $('hud-toast');
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), ms);
  $('sr-status').textContent = text;
}
// Hide the toast at once (a fresh night must not inherit the last
// night's words — the Carillon M3 stale-toast finding).
function hideToast() {
  clearTimeout(toast._t);
  $('hud-toast').textContent = '';
  $('hud-toast').classList.add('hidden');
  // The screen-reader status mirrors the toast: a hidden toast must
  // not leave its words in the page text (v0.3.2 live finding — the
  // stale warning survived in #sr-status across restarts, so the
  // playtest read it as a lingering warning).
  $('sr-status').textContent = '';
}
function popAt(screenX, screenY, text, kind = '', ms = 2400) {
  const pops = $('pops');
  const el = document.createElement('div');
  el.className = 'pop ' + kind;
  el.textContent = text;
  el.style.left = screenX + 'px';
  el.style.top = screenY + 'px';
  pops.appendChild(el);
  // 2400ms: long enough to read at browser-tooling latency, short
  // enough to stay a pop. Headline moments (comet, a warned star
  // caught) get 4200ms + the stretched .long animation, so a
  // ~2s-latency capture can still catch them (M3 live finding).
  if (ms > 2400) el.classList.add('long');
  setTimeout(() => el.remove(), ms);
}
function screenOf(world) {
  const v = new THREE.Vector3(world.x, world.y, world.z).project(camera);
  return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight };
}
function feelInfo() {
  return {
    trauma: state.trauma, hitStop: performance.now() < state.hitStopUntil,
    beamPulse: state.beamPulse, hover: state.hoverRingId,
    particles: particlePool.filter((p) => p.active).length,
    // M3 feedback audit: counts per event, so the render check can
    // assert each bundle actually fired.
    feedback: { ...state.feedback },
    comet: state.cometAnim ? { active: true, t: state.cometAnim.t } : { active: false, t: 0 },
    lamp: state.lampLevel,
  };
}

import { linkedFollowers } from './physics.js';

// ------------------------------------------------------------------ game flow
function showScreen(name) {
  const ids = ['menu', 'levels', 'howto', 'settings', 'complete', 'gameover', 'pause'];
  for (const id of ids) $(id).classList.toggle('hidden', id !== name);
  state.screenStack = state.screenStack.filter((s) => s !== name);
  state.screenStack.push(name);
  const focusMap = {
    menu: 'btn-play', levels: 'btn-levels-back', howto: 'btn-howto-close',
    settings: 'btn-settings-close', complete: 'btn-next', gameover: 'btn-retry', pause: 'btn-resume',
  };
  const btn = $(focusMap[name]);
  if (btn) btn.focus();
  $('hud').classList.toggle('hidden', name === 'menu' || name === 'levels' || name === 'howto' || name === 'settings');
}
function closeTopScreen() {
  if (state.screenStack.length <= 1) return;
  state.screenStack.pop();
  const top = state.screenStack[state.screenStack.length - 1];
  if (state.phase === 'playing' && top === 'menu') { showScreen('pause'); return; }
  showScreen(top);
}

function startDemoLevel(id) {
  state.demo = true;
  state.demoLevel = id;
  const level = levelById(id);
  if (!level) return;
  state.run = startRun(id);
  state.levelId = id;
  buildLevelView(level);
  const sol = solve(level);
  state.demoPath = sol ? sol.path : [];
  state.demoIndex = 0;
  state.demoNextAt = performance.now() + 900;
  syncLevelView(true);
  renderBeams();
  $('hud').classList.add('hidden');
}

function startLevelById(id, opts = {}) {
  const level = levelById(id);
  if (!level) return false;
  if (id > save.unlocked && !opts.force) return false;
  state.demo = false;
  state.autopilot = false;
  state.run = startRun(id);
  state.levelId = id;
  state.runTime = 0;
  state.phase = 'playing';
  state.paused = false;
  state.hoverRingId = null;
  state.warnedDeadlines = new Set();
  state.warnedLastTurn = false;
  state.warningCollector = null;
  state.pulsingPips = new Set();
  state.beamPulse = 0;
  state.lampLevel = 1;
  state.lampTarget = 1;
  hideToast();
  $('pops').innerHTML = '';
  clearParticles();
  buildLevelView(level);
  buildRingButtons(level);
  syncLevelView(true);
  renderBeams();
  showScreen(null);
  $('hud').classList.remove('hidden');
  $('hud-hint').textContent = level.hint;
  // Suppressed first paint: a fresh night must not open with a
  // warning — the 1s HUD tick fires them once play is underway.
  updateHud(true);
  if (!opts.silent) SFX.click();
  startMusic();
  return true;
}

function doRotate(ringId, dir, via) {
  if (!state.run || state.phase !== 'playing' || state.demo) return false;
  ensureAudio();
  const level = state.run.level;
  const ring = level.rings.find((r) => r.id === ringId);
  if (!ring) return false;
  const ok = act(state.run, { type: 'rotate', ring: ringId, dir });
  if (!ok) {
    const reason = state.run.deniedReason || 'none';
    SFX.denied();
    addTrauma(0.08);
    state.feedback.denied += 1;
    state.lastDenialAt = performance.now();
    toast(`${DENIED_TITLE[reason] || 'Cannot turn'} — ${DENIED_TEXT[reason] || DENIED_TEXT.none}`);
    const view = ringViews.find((v) => v.ring.id === ringId);
    if (view) {
      const s = screenOf(spokePoint(RING_RADII[view.index], 4, 1.2));
      popAt(s.x - 40, s.y - 20, DENIED_TITLE[reason] || 'Cannot turn', 'bad');
    }
    // The brass buttons shake their head too — the denial reads on
    // both the ring and the buttons.
    for (const btn of document.querySelectorAll(`.ring-btn[data-ring="${ringId}"]`)) {
      btn.classList.remove('denied');
      void btn.offsetWidth; // restart the shake animation
      btn.classList.add('denied');
      setTimeout(() => btn.classList.remove('denied'), 350);
    }
    syncLevelView();
    renderBeams();
    return false;
  }
  const ev = state.run.lastEvent;
  const idx = level.rings.indexOf(ring);
  SFX.rotate(idx);
  addTrauma(0.14);
  state.feedback.rotate += 1;
  // The turn answers on the ring itself: the turned ring's lenses
  // flare for a beat (and the followers it drags flare with it),
  // so a rotation reads even before the beam is traced.
  const view = ringViews[idx];
  if (view) view.turnFlash = 1;
  const followers = linkedFollowers(level, ringId);
  for (const f of followers) {
    const fv = ringViews.find((v) => v.ring.id === f.id);
    if (fv) fv.turnFlash = 1;
  }
  // The gear drag has a sound of its own: if this ring drags a
  // follower, the player hears the clunk under the chime.
  if (followers.length) {
    SFX.gear();
    addTrauma(0.06);
  }
  // A beam bending through a prism pings — the prism's sound
  // existed since M1 but was never wired to the turn (M3).
  if (ev && ev.beams) {
    for (const beam of ev.beams) {
      for (const cell of beam.cells) {
        if (!cell.prism) continue;
        const pp = spokePoint(RING_RADII[cell.ring], cell.spoke, 0.7);
        spawnBurst(pp.x, 0.7, pp.z, 8, 0x5ee8d4, 1.1, 0.08);
        SFX.prism();
        state.feedback.prism += 1;
      }
    }
  }
  // Newly lit collectors: a burst at the crystal, a pop, a chime,
  // and the beam pulse — the moment the light arrives must read.
  if (ev && ev.newly && ev.newly.length) {
    for (const cid of ev.newly) {
      const cv = collectorViews.find((v) => v.collector.id === cid);
      if (cv) {
        const wp = new THREE.Vector3(cv.group.position.x, 1.0, cv.group.position.z);
        spawnBurst(wp.x, 1.0, wp.z, 16, 0x9fe8dc, 1.8, 0.1);
        const s = screenOf(wp);
        // M3 fix (live playtest NO-GO): the deadline warning
        // clears the instant its collector lights, but nothing
        // SAID so — the playtest read the clear as a linger. A
        // warned star that catches the light gets a gold,
        // long-lived pop naming the resolution, so the warning's
        // end is as visible as its start.
        if (state.warningCollector === cid) popAt(s.x - 34, s.y - 40, `✦ ${cv.collector.name} caught the light!`, 'gold', 4200);
        else popAt(s.x - 34, s.y - 40, `✦ ${cv.collector.name} lit! +300`, 'good');
      }
    }
    SFX.lit();
    state.beamPulse = 1;
    state.feedback.lit += 1;
    state.pulsingPips = new Set(ev.newly);
    addTrauma(0.22);
    hitStop(0.04);
    flash();
  } else if (!ev.comets || !ev.comets.length) {
    // The light found no new star: a soft falling tone, a word,
    // and a small silver puff on the ring's near arc — turning is
    // exploration, and exploration must not sting (M3: the miss
    // previously had sound + toast but no visible answer on the
    // orrery itself). A comet-only turn skips this: the comet pop
    // below is the news, not a miss.
    SFX.miss();
    state.feedback.miss += 1;
    addTrauma(0.05);
    const pp = spokePoint(RING_RADII[idx], 4, 0.7);
    spawnBurst(pp.x, 0.7, pp.z, 6, 0x8a9ab8, 0.8, 0.07);
    toast('The light found no new star — the rings moved, the night goes on.');
  }
  // A comet did the work (or helped): the streak sweeps the sky,
  // the sky flashes teal, and the pop names the star — the free
  // light never looks like a bug. Independent of the lit branch:
  // a turn can light stars AND catch a comet.
  if (ev && ev.comets && ev.comets.length) {
    for (const cid of ev.comets) {
      const cv = collectorViews.find((v) => v.collector.id === cid);
      if (cv) {
        const wp = new THREE.Vector3(cv.group.position.x, 1.0, cv.group.position.z);
        spawnBurst(wp.x, 1.0, wp.z, 12, 0x78dccd, 1.6, 0.1);
        const s = screenOf(wp);
        popAt(s.x - 40, s.y - 40, `☄ Comet lights ${cv.collector.name}!`, 'good', 4200);
      }
    }
    SFX.comet();
    state.beamPulse = 1;
    fireCometStreak();
    cometFlash();
  }
  syncLevelView();
  renderBeams();
  // The update right after a turn suppresses the deadline/last-turn
  // warnings: the turn's own toast must be readable first. The
  // warnings fire on the next periodic HUD tick instead (within a
  // second), still once per night.
  updateHud(true);
  checkRunEnd();
  // Headline moments also toast (v0.3.2): the floating pop is the
  // in-scene news, but a slow capture can miss it — the toast is
  // front-and-centre for 4s and lands in the page text. Delayed 2s
  // so a deadline warning fired on the same tick gets its moment
  // first (N8: the Achernar warning and the comet land on turn 5);
  // the turn guard keeps a stale toast off the next turn.
  if (ev && ev.comets && ev.comets.length) {
    const first = level.collectors.find((c) => c.id === ev.comets[0]);
    const turn = state.run.turn;
    if (first) setTimeout(() => {
      if (state.run && state.phase === 'playing' && state.run.turn === turn) {
        toast(`☄ Comet lights ${first.name}!`);
      }
    }, 2000);
  }
  return true;
}

function doWait() {
  if (!state.run || state.phase !== 'playing' || state.demo) return false;
  ensureAudio();
  act(state.run, { type: 'wait' });
  // Waiting is a real turn with a real cost, so it answers: a
  // soft low tick and a breath of the lamp — quiet, but not dead.
  SFX.wait();
  state.feedback.wait += 1;
  addTrauma(0.03);
  const ev = state.run.lastEvent;
  if (ev && ev.comets && ev.comets.length) {
    for (const cid of ev.comets) {
      const cv = collectorViews.find((v) => v.collector.id === cid);
      if (cv) {
        const wp = new THREE.Vector3(cv.group.position.x, 1.0, cv.group.position.z);
        spawnBurst(wp.x, 1.0, wp.z, 12, 0x78dccd, 1.6, 0.1);
        const s = screenOf(wp);
        popAt(s.x - 40, s.y - 40, `☄ Comet lights ${cv.collector.name}!`, 'good', 4200);
      }
    }
    SFX.comet();
    state.beamPulse = 1;
    fireCometStreak();
    cometFlash();
  }
  syncLevelView();
  renderBeams();
  updateHud();
  checkRunEnd();
  // Headline moments also toast (v0.3.2 — same reason as in
  // doRotate: the pop alone never reached the page text). Delayed
  // 2s so a same-tick deadline warning gets its moment first.
  if (ev && ev.comets && ev.comets.length) {
    const first = state.run.level.collectors.find((c) => c.id === ev.comets[0]);
    const turn = state.run.turn;
    if (first) setTimeout(() => {
      if (state.run && state.phase === 'playing' && state.run.turn === turn) {
        toast(`☄ Comet lights ${first.name}!`);
      }
    }, 2000);
  }
  return true;
}

function checkRunEnd() {
  const run = state.run;
  if (!run || run.phase === 'playing') return;
  if (run.phase === 'won') {
    state.phase = 'complete';
    const rank = rankFor(run);
    const best = save.best[run.level.id];
    const isBest = !best || run.score > best.score;
    if (isBest) save.best[run.level.id] = { score: run.score, rank };
    if (run.level.id < LEVELS.length && save.unlocked < run.level.id + 1) {
      save.unlocked = run.level.id + 1;
    }
    persistSave();
    SFX.win();
    state.feedback.win += 1;
    addTrauma(0.55);
    hitStop(0.12);
    flash();
    // The whole dome answers the win: a golden burst at the lamp.
    spawnBurst(0, 1.2, 0, 24, 0xffd98a, 2.2, 0.12);
    const parts = run.scoreParts;
    $('complete-score').textContent = `Score ${run.score}`;
    $('complete-parts').textContent = `Clear 1000 · collectors ${parts.collectors} · turns spare ${parts.spare}`;
    $('complete-detail').textContent =
      `Every collector lit in ${run.turn} turns (par ${run.level.par}).` +
      (run.level.id < LEVELS.length ? ` Night ${run.level.id + 1} is unlocked.` : ' That was the last night.');
    $('complete-rank').textContent = `Rank ${rank}${isBest ? ' — a new best!' : ` · best ${best.score} (Rank ${best.rank})`}`;
    $('btn-next').textContent = run.level.id < LEVELS.length ? 'Next Night' : 'Main Menu';
    // On the last night the primary button already says Main Menu —
    // hide the duplicate Main Menu button below it.
    $('btn-menu-complete').style.display = run.level.id < LEVELS.length ? '' : 'none';
    hideToast();
    showScreen('complete');
  } else {
    state.phase = 'gameover';
    SFX.lose();
    state.feedback.lose += 1;
    addTrauma(0.4);
    // The night fades: the sun-lamp dims until a fresh night
    // restores it — the loss reads in the world, not just the panel.
    state.lampTarget = 0.3;
    const reason = run.failReason === 'late'
      ? `A collector's deadline passed unlit — the night moved on without them.`
      : `The turn budget ran out with collectors still dark.`;
    $('gameover-detail').textContent = `${reason} ${collectorsDone(run)} of ${run.level.collectors.length} collectors lit. Restart is instant.`;
    hideToast();
    showScreen('gameover');
  }
  updateHud();
}

function restartLevel() {
  if (!state.run) return;
  ensureAudio();
  // Restart answers too: a rising sweep and a breath of shake —
  // the rings visibly spin back to their opening places.
  SFX.restart();
  state.feedback.restart += 1;
  addTrauma(0.06);
  startLevelById(state.levelId, { silent: true });
}

function syncLevelView(instant = false) {
  const run = state.run;
  if (!run) return;
  for (const cv of collectorViews) {
    const done = run.lit.has(cv.collector.id);
    if (done && !cv.lit) {
      cv.lit = true;
      cv.litT = 0.0001;
      cv.crystal.material.emissive.setHex(0x2a8a7a);
      cv.crystal.material.emissiveIntensity = 1.8;
      cv.plaque.material.map = plaqueTexture('#5ee8d4');
      cv.plaque.material.needsUpdate = true;
      cv.tick.material.color.setHex(0x5ee8d4);
    } else if (!done && cv.lit) {
      cv.lit = false;
      cv.crystal.material.emissive.setHex(0x000000);
      cv.crystal.material.emissiveIntensity = 0;
      cv.plaque.material.map = plaqueTexture('#c8d2e8');
      cv.plaque.material.needsUpdate = true;
      cv.tick.material.color.setHex(0xc9a227);
    }
    if (!done) {
      const due = cv.collector.deadline - run.turn;
      cv.tick.material.color.setHex(due <= 1 ? 0xc96a5e : 0xc9a227);
      if (due <= 1) {
        cv.plaque.material.map = plaqueTexture('#e8a08a');
        cv.plaque.material.needsUpdate = true;
      }
    }
  }
  // The great lens brightens as the dome fills in — the night's
  // progress, in the world.
  if (greatLens) {
    const k = run.level.collectors.length ? run.lit.size / run.level.collectors.length : 0;
    greatLens.disc.material.opacity = 0.16 + k * 0.5;
    greatLens.ring.material.emissive = new THREE.Color(0x2a8a7a);
    greatLens.ring.material.emissiveIntensity = k * 1.2;
  }
  for (const view of ringViews) {
    const linked = !!view.ring.link;
    for (const btn of document.querySelectorAll(`.ring-btn[data-ring="${view.ring.id}"]`)) {
      btn.classList.toggle('linked', linked);
    }
  }
}

function updateHud(suppressWarnings = false) {
  const run = state.run;
  if (!run) return;
  const level = run.level;
  $('hud-level').textContent = `Night ${level.id} — ${level.name}`;
  const mins = Math.floor(state.runTime / 60);
  const secs = Math.floor(state.runTime % 60).toString().padStart(2, '0');
  $('hud-time').textContent = `Time ${mins}:${secs}`;
  // Live score: 300 per collector already lit (the clear bonus and
  // spare-turn bonus land only on a win, so mid-play this is the
  // running total).
  $('hud-score').textContent = `Score ${run.phase === 'won' ? run.score : 300 * run.lit.size}`;
  $('hud-score').title = '300 per collector lit · 1000 for clearing · 50 per turn spare';
  $('hud-actions').textContent = `Turns ${run.turn} · par ${level.par}`;
  const left = level.budget - run.turn;
  $('hud-turns').textContent = `TURNS ${left}`;
  $('hud-turns-fill').style.width = `${Math.max(0, (left / level.budget) * 100)}%`;
  // Collector board: star name + deadline per collector. A
  // collector the comet will light carries the comet mark — the
  // board reads the whole night at a glance (M4: the comet is
  // load-bearing, so its star must be legible as the comet's).
  const pips = $('hud-collectors-pips');
  pips.innerHTML = '';
  for (const c of level.collectors) {
    const done = run.lit.has(c.id);
    const due = c.deadline - run.turn;
    const comet = level.comets.find((cm) => cm.collector === c.id);
    const span = document.createElement('span');
    span.className = 'collector-pip' + (done ? ' done' : due <= 1 ? ' late' : '');
    span.dataset.collector = c.id;
    span.title = done ? `${c.name} is lit`
      : comet ? `Only the comet lights ${c.name} — it arrives at turn ${comet.turn}`
      : `${c.name} waits for light, by turn ${c.deadline}`;
    span.innerHTML = `<span class="star">✦</span> ${c.name} <span class="due">${done ? 'lit' : 'by ' + c.deadline}</span>${comet && !done ? ' <span class="comet-mark" title="The comet lights this star">☄</span>' : ''}`;
    if (state.pulsingPips.has(c.id)) span.classList.add('pulse');
    pips.appendChild(span);
    // M3: a warning names its collector — the moment that
    // collector lights, the warning is stale and clears at once
    // (M2 live finding: the toast lagged a turn behind the light,
    // and only its 4s timer ever cleared it).
    // v0.3.2: the clear is VISIBLE, not silent — the toast names
    // the resolution, so the warning's end reads as clearly as its
    // start (live finding: the silent clear read as a linger, and
    // the gold pop alone never reached the page text). Only while
    // playing; on a winning turn the complete screen is the news.
    if (state.warningCollector === c.id && done) {
      state.warningCollector = null;
      if (run.phase === 'playing') toast(`✦ ${c.name} caught the light!`);
      else hideToast();
    }
    // Deadline explanation, at the moment it matters: the first
    // time a collector is one turn from their deadline, say so —
    // once per collector per night, never an oracle (it names the
    // collector and their deadline, not the ring to turn).
    // Suppressed on the update right after a turn, so the turn's
    // own toast is readable first. And never before the first
    // turn: a "one turn left" warning at turn 0 of a fresh night
    // is stale by definition (M1 live finding — a warning from
    // the previous run's state read as if it belonged to the new
    // one; the turn-0 paint of a deadline-1 collector fired it).
    if (!suppressWarnings && run.turn >= 1 && !done && due === 1 && run.phase === 'playing' && !state.warnedDeadlines.has(c.id)) {
      state.warnedDeadlines.add(c.id);
      state.warningCollector = c.id;
      toast(`${c.name} must catch the light by turn ${c.deadline} — one turn left!`);
      const cv = collectorViews.find((v) => v.collector.id === c.id);
      if (cv) {
        const s = screenOf(new THREE.Vector3(cv.group.position.x, 1.9, cv.group.position.z));
        popAt(s.x - 30, s.y - 30, `by turn ${c.deadline}!`, 'bad');
      }
    }
  }
  // Night end: one turn left in the budget (same suppression as
  // the deadline warnings, and never before the first turn).
  if (!suppressWarnings && run.turn >= 1 && run.phase === 'playing' && left === 1 && !state.warnedLastTurn) {
    state.warnedLastTurn = true;
    toast('One turn left — the night ends after the next turn.');
  }
  // Gear readout: which rings are geared, and which ring drives
  // them (state, not an oracle — the gears keep working).
  const links = level.rings.filter((r) => r.link);
  $('hud-gear-text').textContent = links.length
    ? links.map((r) => {
      const driver = level.rings.find((d) => d.id === r.link.driver);
      return `${r.name} follows ${driver ? driver.name : '?'} (${r.link.ratio > 0 ? '+' : '−'}${Math.abs(r.link.ratio)})`;
    }).join(' · ')
    : 'Free rings — no gears on this night';
  $('hud-gear-text').title = links.length
    ? 'A geared ring cannot be turned directly — turn its driver and it follows.'
    : 'Every ring turns on its own tonight';
  const moonTotal = countMoons(level);
  const prismTotal = countPrisms(level);
  $('hud-shadow-text').textContent = moonTotal || prismTotal
    ? `${moonTotal ? `${moonTotal} shadow moon${moonTotal === 1 ? '' : 's'}` : ''}${moonTotal && prismTotal ? ' · ' : ''}${prismTotal ? `${prismTotal} prism${prismTotal === 1 ? '' : 's'}` : ''}`
    : 'No shadow moons or prisms yet';
  // Comet board (M4): the next comet pass, its turn and its star
  // — state, not an oracle: the comet fires whether or not the
  // player acts for it, and the board names when, not what to do.
  const upcoming = level.comets.find((cm, i) => !run.cometsFired.has(i) && cm.turn > run.turn);
  if (upcoming) {
    const target = level.collectors.find((c) => c.id === upcoming.collector);
    $('hud-comet-text').textContent = `☄ turn ${upcoming.turn} → ${target ? target.name : '?'}`;
  } else {
    $('hud-comet-text').textContent = level.comets.length ? '☄ passed' : 'No comet tonight';
  }
  // Best line on the menu.
  const best = save.best[level.id];
  $('menu-best').textContent = best ? `Night ${level.id} best: ${best.score} (Rank ${best.rank})` : '';
  // The pip pulse plays once, on the paint right after the light
  // arrives — later paints rebuild the pips without it.
  state.pulsingPips.clear();
}

// The ring buttons: a pair per ring (⟲ counter-clockwise, ⟳
// clockwise), named after the ring, with its number key.
function buildRingButtons(level) {
  const wrap = $('ring-buttons');
  wrap.innerHTML = '';
  const keyFor = (i) => String(i + 1);
  level.rings.forEach((ring, i) => {
    const group = document.createElement('div');
    group.className = 'ring-group';
    group.dataset.ring = ring.id;
    const label = document.createElement('div');
    label.className = 'ring-label';
    label.innerHTML = `${ring.name} <span class="key">${keyFor(i)}</span>${ring.link ? ' <span class="gear-mark" title="Geared — turn its driver">⚙</span>' : ''}`;
    group.appendChild(label);
    const row = document.createElement('div');
    row.className = 'ring-btn-row';
    for (const dir of [-1, 1]) {
      const btn = document.createElement('button');
      btn.className = 'ring-btn';
      btn.type = 'button';
      btn.dataset.ring = ring.id;
      btn.dataset.dir = String(dir);
      btn.setAttribute('aria-label', `Turn the ${ring.name} ${dir === 1 ? 'clockwise' : 'counter-clockwise'}`);
      btn.textContent = dir === 1 ? '⟳' : '⟲';
      btn.addEventListener('click', () => doRotate(ring.id, dir, 'button'));
      btn.addEventListener('mouseenter', () => setHoverRing(ring.id));
      btn.addEventListener('mouseleave', () => setHoverRing(null));
      btn.addEventListener('focus', () => setHoverRing(ring.id));
      btn.addEventListener('blur', () => setHoverRing(null));
      row.appendChild(btn);
    }
    group.appendChild(row);
    wrap.appendChild(group);
  });
}

// One hover state for both directions: the button row and the 3D
// orrery share it, so either side lights the other.
function setHoverRing(ringId) {
  if (state.hoverRingId === ringId) return;
  state.hoverRingId = ringId;
  for (const el of document.querySelectorAll('.ring-group')) {
    el.classList.toggle('hover', el.dataset.ring === ringId);
  }
}
function onPointerMove(ev) {
  if (!renderer || state.phase !== 'playing') return;
  state.pointerX = ev.clientX;
  state.pointerY = ev.clientY;
  state.pointerDirty = true;
}
// Once per frame at most, raycast the last pointer position and
// mirror the hovered ring onto its buttons.
function updateHover() {
  if (!state.pointerDirty || !renderer || !ringViews.length) return;
  state.pointerDirty = false;
  const view = pointerToRing({ clientX: state.pointerX, clientY: state.pointerY });
  setHoverRing(view ? view.ring.id : null);
}

function buildLevelGrid() {
  const grid = $('level-grid');
  grid.innerHTML = '';
  for (const level of LEVELS) {
    const locked = level.id > save.unlocked;
    const best = save.best[level.id];
    const card = document.createElement('button');
    card.className = 'track-card';
    card.type = 'button';
    card.disabled = locked;
    card.innerHTML =
      `<span class="t-name">Night ${level.id} — ${level.name}</span>` +
      `<span class="t-meta">${level.collectors.length} collectors · par ${level.par} · ${countLinks(level) ? countLinks(level) + ' gear' + (countLinks(level) === 1 ? '' : 's') : 'free rings'}${countMoons(level) ? ' · ' + countMoons(level) + ' moon' + (countMoons(level) === 1 ? '' : 's') : ''}${level.comets.length ? ' · ☄ turn ' + level.comets[0].turn : ''}</span>` +
      `<span class="t-rank">${locked ? '🔒 locked — clear the previous night' : best ? `Best ${best.score} · Rank ${best.rank}` : 'Not yet lit'}</span>`;
    card.addEventListener('click', () => { SFX.click(); startLevelById(level.id); });
    grid.appendChild(card);
  }
  $('levels-hint').textContent = `Unlocked: ${save.unlocked} of ${LEVELS.length} nights.`;
}

// ------------------------------------------------------------------ input
function pointerToRing(ev) {
  if (!renderer || !ringViews.length) return null;
  const rect = renderer.domElement.getBoundingClientRect();
  pointerNdc.set(
    ((ev.clientX - rect.left) / rect.width) * 2 - 1,
    -((ev.clientY - rect.top) / rect.height) * 2 + 1,
  );
  ringRaycaster.setFromCamera(pointerNdc, camera);
  const meshes = [];
  for (const v of ringViews) {
    v.group.traverse((o) => { if (o.isMesh) meshes.push(o); });
  }
  const hits = ringRaycaster.intersectObjects(meshes, false);
  if (!hits.length) return null;
  // Walk up from the hit mesh to its ring view.
  let obj = hits[0].object;
  while (obj) {
    const view = ringViews.find((v) => v.group === obj);
    if (view) return view;
    obj = obj.parent;
  }
  return null;
}

function onPointerDown(ev) {
  if (state.phase !== 'playing' || state.demo) return;
  ensureAudio();
  const view = pointerToRing(ev);
  if (view) doRotate(view.ring.id, 1, 'canvas');
}

function onKeyDown(ev) {
  if (ev.repeat) return;
  const tag = (ev.target && ev.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  const k = ev.key;
  if (k === 'Escape') {
    if (state.phase === 'playing') { pauseGame(); return; }
    closeTopScreen();
    return;
  }
  if (state.phase === 'menu' && (k === 'Enter' || k === ' ')) {
    startLevelById(Math.min(save.unlocked, urlTower || 1) || 1);
    return;
  }
  if (state.phase === 'playing') {
    if (k === 'p' || k === 'P') { pauseGame(); return; }
    if (k === 'm' || k === 'M') { toggleMute(); return; }
    if (k === 'r' || k === 'R') { restartLevel(); return; }
    if (k === ' ') { ev.preventDefault(); doWait(); return; }
    // Number keys turn a ring clockwise; Shift+number turns it
    // counter-clockwise. Both are discrete taps.
    const idx = Number(k) - 1;
    if (Number.isInteger(idx) && idx >= 0 && state.run && state.run.level.rings[idx]) {
      doRotate(state.run.level.rings[idx].id, ev.shiftKey ? -1 : 1, 'key');
    }
  } else if (state.phase === 'pause' && (k === 'p' || k === 'P' || k === 'Enter')) {
    resumeGame();
  } else if (state.phase === 'complete' || state.phase === 'gameover') {
    if (k === 'r' || k === 'R') { restartLevel(); return; }
    if (k === 'Enter') {
      if (state.phase === 'complete') nextLevel();
      else restartLevel();
    }
  }
}

function pauseGame() {
  if (state.phase !== 'playing') return;
  state.phase = 'pause';
  state.paused = true;
  showScreen('pause');
}
function resumeGame() {
  if (state.phase !== 'pause') return;
  state.phase = 'playing';
  state.paused = false;
  showScreen(null);
  $('hud').classList.remove('hidden');
}
function nextLevel() {
  const next = state.levelId + 1;
  if (next <= LEVELS.length && next <= save.unlocked) startLevelById(next);
  else toMenu();
}
function toMenu() {
  state.phase = 'menu';
  state.run = null;
  state.demo = false;
  state.warningCollector = null;
  state.lampLevel = 1;
  state.lampTarget = 1;
  stopMusic();
  hideToast();
  clearParticles();
  buildLevelGrid();
  updateHud();
  showScreen('menu');
  startDemoLevel(state.demoLevel || 1);
}
function toggleMute() {
  settings.music = !settings.music;
  settings.sfx = settings.music;
  musicOn = settings.music;
  sfxOn = settings.sfx;
  persistSave();
  syncMuteButtons();
  if (musicOn) startMusic(); else stopMusic();
}
function syncMuteButtons() {
  const label = settings.music ? 'Sound: On' : 'Sound: Off';
  $('btn-mute-menu').textContent = label;
  $('btn-mute-hud').textContent = label;
  $('btn-mute-pause').textContent = label;
}

// ------------------------------------------------------------------ demo + autopilot
function updateDemo(now) {
  if (!state.demo || !state.run) return;
  if (now < state.demoNextAt) return;
  state.demoNextAt = now + 700;
  if (state.demoIndex < state.demoPath.length && state.run.phase === 'playing') {
    const mv = state.demoPath[state.demoIndex++];
    const ok = act(state.run, mv);
    if (ok) {
      syncLevelView();
      renderBeams();
    }
  } else {
    const next = (state.demoLevel % LEVELS.length) + 1;
    startDemoLevel(next);
  }
}

function updateAutopilot(now) {
  if (!state.autopilot || !state.run) return;
  if (now < state.autoNextAt) return;
  if (state.autoIndex >= state.autoPath.length) {
    state.autopilot = false;
    return;
  }
  const mv = state.autoPath[state.autoIndex++];
  state.autoNextAt = now + 420;
  doRotate(mv.ring, mv.dir, 'autopilot');
}

// ------------------------------------------------------------------ animate
let lastT = performance.now();
let fpsTimer = 0;
function wrapPi(x) {
  return ((x + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
}
function animate(now) {
  requestAnimationFrame(animate);
  // gapS is the REAL frame gap (uncapped): under swiftshader a
  // frame can span seconds, and purely visual easings (the lamp)
  // must run on wall-clock time, not on the sim's clamped dt —
  // otherwise they crawl frame by frame (M3 render-check find).
  const gapS = Math.min(2, (now - lastT) / 1000 || 0.016);
  const rawDt = Math.min(0.1, gapS);
  lastT = now;
  const dt = now < state.hitStopUntil ? 0 : rawDt;
  if (state.run && state.phase === 'playing' && !state.demo) state.runTime += rawDt;

  updateDemo(now);
  updateAutopilot(now);
  updateHover();
  updateParticles(dt);
  updateCometStreak(dt);

  // Rings ease toward the sim's offsets (shortest way around, so
  // a 7→0 wrap spins one step forward, never 315° back).
  if (state.run) {
    for (const view of ringViews) {
      const target = offsetToRotation(state.run.offsets[view.index]);
      const delta = wrapPi(target - view.group.rotation.y);
      view.group.rotation.y += delta * Math.min(1, dt * 10);
      // Hover link: the hovered ring's lenses lift and brighten,
      // so the button and the ring read as one.
      const hovered = state.hoverRingId === view.ring.id;
      for (const lens of view.lenses) {
        const s = lens.scale.x + ((hovered ? 1.3 : 1) - lens.scale.x) * Math.min(1, dt * 10);
        lens.scale.setScalar(s);
      }
      // Turn flash: the lenses flare bright for a beat after
      // their ring turns, then settle back to their idle glow.
      if (view.turnFlash > 0) {
        view.turnFlash = Math.max(0, view.turnFlash - dt * 2.2);
        for (const lens of view.lenses) lens.material.emissiveIntensity = 0.5 + view.turnFlash * 1.6;
      } else {
        for (const lens of view.lenses) lens.material.emissiveIntensity = 0.5;
      }
      if (view.gearMark) {
        view.gearMark.mesh.rotation.y = -view.group.rotation.y * view.gearMark.ratio * 2;
      }
    }
    // The sun-lamp breathes; the beam pulse decays.
    if (sunLamp) {
      const pulse = 1 + Math.sin(now * 0.002) * 0.06;
      sunLamp.scale.setScalar(pulse);
    }
    state.beamPulse = Math.max(0, state.beamPulse - dt * 1.2);
    if (state.beamPulse > 0) renderBeams();
    // Lit collectors shimmer: a quick scale pulse on lighting,
    // then a slow glow breathing.
    for (const cv of collectorViews) {
      cv.plaque.lookAt(camera.position);
      if (cv.litT > 0) {
        cv.litT += dt;
        const t = cv.litT;
        cv.crystal.scale.setScalar(1 + 0.25 * Math.sin(t * 8) * Math.exp(-t * 2.5));
        if (t > 1.6) { cv.litT = 0; cv.crystal.scale.setScalar(1); }
      } else if (cv.lit) {
        cv.crystal.scale.setScalar(1 + Math.sin(now * 0.003 + cv.collector.spoke) * 0.05);
      }
    }
    // Shadow moons drift slowly above their ring.
    for (const mv of moonViews) {
      mv.mesh.position.y = 1.15 + Math.sin(now * 0.001 + mv.moon.spoke) * 0.08;
    }
  }
  // The sun-lamp eases toward its target brightness on WALL
  // time (gapS): dim on a loss, full again on a fresh night or
  // back at the menu. dt is frame-clamped for the sim and would
  // make the dim crawl under a slow renderer.
  if (sunLamp && sunLight) {
    state.lampLevel += (state.lampTarget - state.lampLevel) * Math.min(1, gapS * 1.5);
    sunLight.intensity = 26 * state.lampLevel;
    sunLamp.material.emissiveIntensity = 2.4 * state.lampLevel;
  }
  // Star motes drift on a slow current.
  if (starPool) {
    for (const mote of starPool.children) {
      const u = mote.userData;
      mote.position.x += Math.sin(now * 0.0004 + u.phase) * u.speed * dt;
      mote.position.y += Math.cos(now * 0.0003 + u.phase) * u.speed * 0.4 * dt;
      if (mote.position.y > 5.2) mote.position.y = 0.4;
      if (mote.position.y < 0.3) mote.position.y = 5.0;
    }
  }
  // Camera: trauma shake decays in real time, never moves colliders.
  if (camera) {
    state.trauma = Math.max(0, state.trauma - rawDt * 1.4);
    const shake = state.trauma * state.trauma;
    camera.position.copy(camBase);
    if (shake > 0.0005) {
      camera.position.x += (Math.random() - 0.5) * shake * 0.5;
      camera.position.y += (Math.random() - 0.5) * shake * 0.35;
    }
    camera.lookAt(camTarget);
  }
  // FPS sampling for the settings readout.
  fpsSamples.push(1 / Math.max(rawDt, 0.001));
  if (fpsSamples.length > 60) fpsSamples.shift();
  fpsTimer += rawDt;
  if (fpsTimer > 1) {
    fpsTimer = 0;
    const avg = fpsSamples.reduce((a, b) => a + b, 0) / fpsSamples.length;
    $('perf-readout').textContent = `Performance: ${Math.round(avg)} fps`;
    if (state.run && state.phase === 'playing') updateHud();
  }

  if (composer) composer.render();
  else if (renderer) renderer.render(scene, camera);
}

// ------------------------------------------------------------------ test hook
window.__starwheel = {
  version: VERSION,
  levels() { return LEVELS.map((l) => ({ id: l.id, name: l.name, par: l.par, budget: l.budget })); },
  info() {
    const run = state.run;
    const base = {
      levelId: state.levelId,
      phase: state.phase,
      demo: state.demo,
      run: run ? {
        turn: run.turn, phase: run.phase, failReason: run.failReason,
        score: run.score, scoreParts: { ...run.scoreParts },
        rings: run.level.rings.map((r) => ({
          id: r.id, name: r.name, offset: run.offsets[run.level.rings.indexOf(r)],
          rotatable: !r.link, linked: r.link ? { driver: r.link.driver, ratio: r.link.ratio } : null,
        })),
        collectors: run.level.collectors.map((c) => ({ id: c.id, name: c.name, spoke: c.spoke, deadline: c.deadline, done: run.lit.has(c.id) })),
        deniedReason: run.deniedReason,
        lastEvent: run.lastEvent,
        moons: { total: countMoons(run.level) },
        comets: { total: run.level.comets.length, fired: run.cometsFired.size },
        prisms: { total: countPrisms(run.level) },
        links: { total: countLinks(run.level) },
      } : null,
    };
    if (run) {
      Object.assign(base, {
        turn: run.turn, turnsLeft: run.level.budget - run.turn,
        failReason: run.failReason, score: run.score,
        par: run.level.par, budget: run.level.budget,
        deniedReason: run.deniedReason,
        collectors: base.run.collectors,
        rings: base.run.rings,
      });
    }
    return base;
  },
  state: {
    get phase() { return state.phase; },
    get demo() { return state.demo; },
    get levelId() { return state.levelId; },
    get demoLevel() { return state.demoLevel; },
    get screenStack() { return [...state.screenStack]; },
  },
  rotate(ringId, dir) { return doRotate(ringId, dir, 'hook'); },
  // 3D collector views — lit state + crystal glow, for the render
  // check's world-visible-progression assertion.
  views() {
    return collectorViews.map((cv) => ({ id: cv.collector.id, lit: cv.lit, glow: cv.crystal.material.emissiveIntensity }));
  },
  wait() { return doWait(); },
  startLevel(id) { return startLevelById(id); },
  solution(id) {
    const level = levelById(id);
    if (!level) return null;
    const sol = solve(level);
    return sol ? { turns: sol.turns, path: sol.path } : null;
  },
  autopilot(id) {
    const level = levelById(id);
    if (!level) return false;
    startLevelById(id);
    const sol = solve(level);
    if (!sol) return false;
    state.autopilot = true;
    state.autoPath = sol.path;
    state.autoIndex = 0;
    state.autoNextAt = performance.now() + 350;
    return true;
  },
  save: {
    get data() { return JSON.parse(JSON.stringify(save)); },
    get settings() { return JSON.parse(JSON.stringify(save.settings)); },
    get unlocked() { return save.unlocked; },
    get best() { return JSON.parse(JSON.stringify(save.best)); },
  },
  feel() { return feelInfo(); },
  audio() { return audioInfo(); },
  // The 3D comet streak, for the render check's comet-presence
  // assertion (M3: the comet must be visible in the scene).
  comet() {
    return state.cometAnim ? { active: true, t: state.cometAnim.t } : { active: false, t: 0 };
  },
  // Screen position of the comet head while it streaks — the
  // render check asserts it is actually on screen (in the open
  // sky band, not behind the HUD or above the frame).
  cometScreen() {
    if (!state.cometAnim || !cometStreak || !camera) return null;
    const wp = new THREE.Vector3();
    cometStreak.head.getWorldPosition(wp);
    return screenOf(wp);
  },
  // Screen position of a point on a ring's bare brass arc (a spoke
  // with no lens) — the render check clicks it to prove the arc
  // itself turns the ring (M1/M2 live finding).
  arcScreen(ringId, spoke) {
    const view = ringViews.find((v) => v.ring.id === ringId);
    if (!view || !camera) return null;
    return screenOf(spokePoint(RING_RADII[view.index], spoke, 0.55));
  },
  ringScreen(id) {
    const view = ringViews.find((v) => v.ring.id === id);
    if (!view || !camera || !view.lenses.length) return null;
    // Aim at the ring's nearest lens (largest world z) — the far
    // side of a concentric ring can hide behind nearer rings, but
    // the near side is always the first thing the ray meets.
    const wp = new THREE.Vector3();
    let best = null;
    let bestZ = -Infinity;
    for (const lens of view.lenses) {
      lens.getWorldPosition(wp);
      if (wp.z > bestZ) { bestZ = wp.z; best = { x: wp.x, y: wp.y, z: wp.z }; }
    }
    return best ? screenOf(new THREE.Vector3(best.x, best.y, best.z)) : null;
  },
  collectorScreen(id) {
    const view = collectorViews.find((v) => v.collector.id === id);
    if (!view || !camera) return null;
    return screenOf(new THREE.Vector3(view.group.position.x, 0.9, view.group.position.z));
  },
  setShake(v) { settings.shake = Math.round(v * 100); persistSave(); },
  setFlash(v) { settings.reduceFlashing = v; persistSave(); document.body.classList.toggle('reduce-flashing', !!v); },
  setMusic(v) { settings.music = v; musicOn = v; if (v) startMusic(); else stopMusic(); persistSave(); syncMuteButtons(); },
  setTextSize(v) {
    settings.textSize = v; persistSave();
    document.body.classList.toggle('text-large', v === 'large');
    document.body.classList.toggle('text-xlarge', v === 'xlarge');
  },
  setContrast(v) { settings.contrast = v; persistSave(); document.body.classList.toggle('high-contrast', !!v); },
};

// ------------------------------------------------------------------ init
function applySettings() {
  document.body.classList.toggle('reduce-flashing', !!settings.reduceFlashing);
  document.body.classList.toggle('text-large', settings.textSize === 'large');
  document.body.classList.toggle('text-xlarge', settings.textSize === 'xlarge');
  document.body.classList.toggle('high-contrast', !!settings.contrast);
  $('volume-range').value = settings.volume;
  $('volume-value').textContent = `${settings.volume}%`;
  $('shake-range').value = settings.shake;
  $('shake-value').textContent = `${settings.shake}%`;
  $('music-toggle').checked = settings.music !== false;
  $('sfx-toggle').checked = settings.sfx !== false;
  $('reduce-flashing').checked = !!settings.reduceFlashing;
  $('text-size-select').value = settings.textSize;
  $('high-contrast-toggle').checked = !!settings.contrast;
  syncMuteButtons();
}

function bindUi() {
  $('btn-play').addEventListener('click', () => {
    ensureAudio();
    SFX.click();
    startLevelById(Math.min(save.unlocked, urlTower || 1) || 1);
  });
  $('btn-levels').addEventListener('click', () => { SFX.click(); buildLevelGrid(); showScreen('levels'); });
  $('btn-levels-back').addEventListener('click', () => { SFX.click(); showScreen('menu'); });
  $('btn-howto').addEventListener('click', () => { SFX.click(); showScreen('howto'); });
  $('btn-howto-close').addEventListener('click', () => { SFX.click(); showScreen('menu'); });
  $('btn-settings').addEventListener('click', () => { SFX.click(); showScreen('settings'); });
  $('btn-settings-close').addEventListener('click', () => { SFX.click(); showScreen(state.phase === 'playing' ? 'pause' : 'menu'); });
  $('btn-next').addEventListener('click', () => { SFX.click(); nextLevel(); });
  $('btn-replay').addEventListener('click', () => { SFX.click(); restartLevel(); });
  $('btn-menu-complete').addEventListener('click', () => { SFX.click(); toMenu(); });
  $('btn-retry').addEventListener('click', () => { SFX.click(); restartLevel(); });
  $('btn-menu-gameover').addEventListener('click', () => { SFX.click(); toMenu(); });
  $('btn-resume').addEventListener('click', () => { SFX.click(); resumeGame(); });
  $('btn-restart').addEventListener('click', () => { SFX.click(); restartLevel(); });
  $('btn-quit').addEventListener('click', () => { SFX.click(); toMenu(); });
  $('btn-mute-menu').addEventListener('click', toggleMute);
  $('btn-mute-hud').addEventListener('click', toggleMute);
  $('btn-mute-pause').addEventListener('click', toggleMute);
  $('btn-pause').addEventListener('click', pauseGame);
  $('btn-wait').addEventListener('click', () => { doWait(); });
  $('chip-gears').addEventListener('click', () => {
    toast('Gears — some rings are geared together. A geared ring cannot be turned directly: turn its driver and the follower rides along, by the ratio on the board. Read the gear line before you turn.');
  });
  $('chip-shadow').addEventListener('click', () => {
    toast('Shadow & Comets — shadow moons swallow any beam that reaches them, and prisms bend a beam onto the next spoke. A comet pass lights its collector for free — watch the sky.');
  });
  $('volume-range').addEventListener('input', (e) => {
    settings.volume = Number(e.target.value);
    $('volume-value').textContent = `${settings.volume}%`;
    if (masterGain) masterGain.gain.value = settings.volume / 100 * 0.9;
    persistSave();
  });
  $('shake-range').addEventListener('input', (e) => {
    settings.shake = Number(e.target.value);
    $('shake-value').textContent = `${settings.shake}%`;
    persistSave();
  });
  $('music-toggle').addEventListener('change', (e) => {
    settings.music = e.target.checked;
    musicOn = settings.music;
    if (musicOn) startMusic(); else stopMusic();
    persistSave();
    syncMuteButtons();
  });
  $('sfx-toggle').addEventListener('change', (e) => {
    settings.sfx = e.target.checked;
    sfxOn = settings.sfx;
    persistSave();
  });
  $('reduce-flashing').addEventListener('change', (e) => {
    settings.reduceFlashing = e.target.checked;
    document.body.classList.toggle('reduce-flashing', settings.reduceFlashing);
    persistSave();
  });
  $('text-size-select').addEventListener('change', (e) => {
    settings.textSize = e.target.value;
    document.body.classList.toggle('text-large', settings.textSize === 'large');
    document.body.classList.toggle('text-xlarge', settings.textSize === 'xlarge');
    persistSave();
  });
  $('high-contrast-toggle').addEventListener('change', (e) => {
    settings.contrast = e.target.checked;
    document.body.classList.toggle('high-contrast', settings.contrast);
    persistSave();
  });
  document.addEventListener('keydown', onKeyDown);
  if (renderer) {
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
  }
}

function boot() {
  applySettings();
  const ok = initThree();
  bindUi();
  buildLevelGrid();
  if (ok) {
    // Deep link: ?tower=N starts that night (if unlocked, or with
    // ?unlock=1); otherwise the menu demo runs behind the panels.
    if (urlTower && urlTower >= 1 && urlTower <= LEVELS.length && urlTower <= save.unlocked) {
      startLevelById(urlTower);
    } else {
      showScreen('menu');
      startDemoLevel(1);
    }
  } else {
    showScreen('menu');
  }
  requestAnimationFrame(animate);
}

boot();

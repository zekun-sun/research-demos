/*
 * Symbol copying task (portfolio demo)
 * Zekun Sun
 *
 * Participants watch a novel symbol being written, then copy it with the
 * mouse/trackpad. Movement is recorded with the Pointer Lock API (raw
 * movementX/Y), so the cursor can't jump and the trace isn't limited by
 * the screen edge.
 *
 * Demo version: data stay in the browser. In the original study, trial data
 * were posted to a server at the end of the session.
 */
'use strict';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
const CONFIG = {
  experimentName: 'symbol-copying',
  version: 'demo-1.0',
  symbolPoolSize: 45,          // symbols/character1.txt ... character45.txt
  nSymbols: 3,                 // full study: 30 symbols
  rotations: [0, 90, 180],     // one repetition per angle; full study: [0, 90, 180, 270, 0]
  breakEvery: 0,               // trials between breaks (0 = no breaks); full study: 30
  canvasSize: 300,
  dotRadius: 4,
  demoPointsPerSecond: 120,    // demo playback speed, independent of frame rate
  moveScale: 0.75,             // mouse gain while copying
  instructionReadMs: 1500,     // Next button is disabled briefly on each instruction page

  // data-quality thresholds (per trial)
  qc: {
    minSamples: 20,            // too few mouse samples = barely moved
    minMovementMs: 300,        // too short to be a real attempt
    maxPropOutside: 0.20,      // trace mostly outside the box
    maxProcrustesDist: 0.60,   // copy shape unrelated to the target
  },
};

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const state = {
  trials: [],
  current: 0,
  instrIndex: 0,
  writing: false,
  paused: false,
  demoEndTime: 0,
  writeStartTime: 0,
  pos: { x: 0, y: 0 },
  sample: { x: [], y: [], t: [] },
  frameTimes: [],
  startedAt: null,
};

const $ = (id) => document.getElementById(id);
const demoCanvas = $('canvas-demo');
const copyCanvas = $('canvas-copy');
const demoCtx = demoCanvas.getContext('2d');
const copyCtx = copyCanvas.getContext('2d');

// ---------------------------------------------------------------------------
// Screens and instructions
// ---------------------------------------------------------------------------
function showScreen(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
  $(id).classList.add('active');
}

const instrPages = document.querySelectorAll('.instr');

function showInstruction(i) {
  instrPages.forEach((p, k) => p.classList.toggle('active', k === i));
  $('btn-back').hidden = i === 0;
  const last = i === instrPages.length - 1;
  $('btn-next').textContent = last ? 'Start Experiment' : 'Next';
  $('btn-next').disabled = true;
  setTimeout(() => { $('btn-next').disabled = false; }, CONFIG.instructionReadMs);
}

// ---------------------------------------------------------------------------
// Stimuli
// ---------------------------------------------------------------------------
function sampleWithoutReplacement(n, max) {
  const pool = Array.from({ length: max }, (_, i) => i + 1);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, n);
}

async function loadSymbol(id) {
  const res = await fetch(`symbols/character${id}.txt`);
  if (!res.ok) throw new Error(`Could not load symbol ${id}`);
  const text = await res.text();
  return text.trim().split(/\r?\n/)
    .map((line) => line.split(',').map(Number))
    .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
}

function rotatePoints(points, degrees, center = CONFIG.canvasSize / 2) {
  const a = (Math.PI / 180) * degrees;
  const c = Math.cos(a), s = Math.sin(a);
  return points.map(([x, y]) => {
    const dx = x - center, dy = y - center;
    return [dx * c + dy * s + center, -dx * s + dy * c + center];
  });
}

// Load all symbols in parallel (each file once), then build the trial list.
async function buildTrials() {
  const ids = sampleWithoutReplacement(CONFIG.nSymbols, CONFIG.symbolPoolSize);
  const paths = await Promise.all(ids.map(loadSymbol));
  ids.forEach((id, s) => {
    CONFIG.rotations.forEach((rotation, rep) => {
      state.trials.push({
        symbolId: id,
        repetition: rep + 1,
        rotation,
        target: rotatePoints(paths[s], rotation),
      });
    });
  });
}

// ---------------------------------------------------------------------------
// Drawing helpers
// ---------------------------------------------------------------------------
function dot(ctx, x, y, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, CONFIG.dotRadius, 0, 2 * Math.PI);
  ctx.fill();
}

function clearCanvases() {
  demoCtx.clearRect(0, 0, CONFIG.canvasSize, CONFIG.canvasSize);
  copyCtx.clearRect(0, 0, CONFIG.canvasSize, CONFIG.canvasSize);
}

// ---------------------------------------------------------------------------
// Trial flow
// ---------------------------------------------------------------------------
function startTrial() {
  clearCanvases();
  state.sample = { x: [], y: [], t: [] };
  $('progress-bar').style.width = `${(100 * state.current) / state.trials.length}%`;
  $('btn-demo').hidden = false;
  $('btn-write').hidden = true;
  $('btn-write').textContent = 'start to write';
}

// Demo playback is time-based, so it runs at the same speed on 60 Hz and 120 Hz screens.
function playDemo() {
  $('btn-demo').hidden = true;
  const target = state.trials[state.current].target;
  const t0 = performance.now();
  let drawn = 0;

  function frame(now) {
    state.frameTimes.push(now);
    const upTo = Math.min(target.length, Math.floor(((now - t0) / 1000) * CONFIG.demoPointsPerSecond));
    for (; drawn < upTo; drawn++) dot(demoCtx, target[drawn][0], target[drawn][1], 'black');

    if (drawn < target.length) {
      requestAnimationFrame(frame);
    } else {
      state.demoEndTime = performance.now();
      $('btn-write').hidden = false;
    }
  }
  requestAnimationFrame(frame);
}

function startWriting() {
  if (state.paused) {           // resuming after Esc released the pointer lock
    state.paused = false;
    state.writing = true;
    $('btn-write').hidden = true;
    copyCanvas.requestPointerLock();
    return;
  }
  const [x0, y0] = state.trials[state.current].target[0];
  state.pos = { x: x0, y: y0 };
  state.writing = true;
  state.writeStartTime = performance.now();
  $('btn-write').hidden = true;
  dot(copyCtx, x0, y0, 'green');
  copyCanvas.requestPointerLock();
}

function onMouseMove(e) {
  if (!state.writing || document.pointerLockElement !== copyCanvas) return;
  state.pos.x += e.movementX * CONFIG.moveScale;
  state.pos.y += e.movementY * CONFIG.moveScale;
  state.sample.x.push(Math.round(state.pos.x));
  state.sample.y.push(Math.round(state.pos.y));
  state.sample.t.push(Math.round(performance.now() - state.demoEndTime));
  dot(copyCtx, state.pos.x, state.pos.y, 'green');
}

function onKeyDown(e) {
  if (e.code !== 'Space' || !(state.writing || state.paused)) return;
  e.preventDefault();
  state.writing = false;
  state.paused = false;
  document.exitPointerLock();
  finishTrial();
}

function finishTrial() {
  const trial = state.trials[state.current];
  const { x, y, t } = state.sample;
  const writeStartRel = Math.round(state.writeStartTime - state.demoEndTime);

  trial.response = { x, y, t };
  trial.writeStartMs = writeStartRel;
  trial.firstMoveLatencyMs = t.length ? t[0] - writeStartRel : null;
  trial.movementDurationMs = t.length ? t[t.length - 1] - t[0] : 0;
  trial.nSamples = t.length;
  trial.procrustesDistance = t.length > 2
    ? round3(procrustesDistance(trial.target, x.map((xi, i) => [xi, y[i]])))
    : null;
  trial.qc = qualityFlags(trial);

  state.current += 1;
  if (state.current >= state.trials.length) return showResults();
  if (CONFIG.breakEvery && state.current % CONFIG.breakEvery === 0) return showScreen('screen-break');
  startTrial();
}

// ---------------------------------------------------------------------------
// Data quality
// ---------------------------------------------------------------------------
function qualityFlags(trial) {
  const { qc, canvasSize } = CONFIG;
  const { x, y } = trial.response;
  const outside = x.filter((xi, i) => xi < 0 || xi > canvasSize || y[i] < 0 || y[i] > canvasSize).length;
  const propOutside = x.length ? outside / x.length : 0;

  const flags = {
    tooFewSamples: trial.nSamples < qc.minSamples,
    tooShort: trial.movementDurationMs < qc.minMovementMs,
    mostlyOutsideBox: propOutside > qc.maxPropOutside,
    shapeMismatch: trial.procrustesDistance === null || trial.procrustesDistance > qc.maxProcrustesDist,
  };
  flags.exclude = Object.values(flags).some(Boolean);
  flags.propOutside = round3(propOutside);
  return flags;
}

// Resample a path to n points equally spaced along its length.
function resample(points, n = 64) {
  const d = [0];
  for (let i = 1; i < points.length; i++) {
    d.push(d[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  }
  const total = d[d.length - 1] || 1;
  const out = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const target = (k / (n - 1)) * total;
    while (j < d.length - 2 && d[j + 1] < target) j++;
    const seg = d[j + 1] - d[j] || 1;
    const f = Math.min(1, Math.max(0, (target - d[j]) / seg));
    out.push([
      points[j][0] + f * (points[j + 1][0] - points[j][0]),
      points[j][1] + f * (points[j + 1][1] - points[j][1]),
    ]);
  }
  return out;
}

// Center and scale a path to unit size.
function normalize(points) {
  const n = points.length;
  const cx = points.reduce((s, p) => s + p[0], 0) / n;
  const cy = points.reduce((s, p) => s + p[1], 0) / n;
  const c = points.map(([x, y]) => [x - cx, y - cy]);
  const norm = Math.sqrt(c.reduce((s, [x, y]) => s + x * x + y * y, 0)) || 1;
  return c.map(([x, y]) => [x / norm, y / norm]);
}

// Procrustes distance between two paths: 0 = identical shape after removing
// position, size and rotation; 1 = unrelated.
function procrustesDistance(a, b) {
  const A = normalize(resample(a));
  const B = normalize(resample(b));
  let dot = 0, cross = 0;
  for (let i = 0; i < A.length; i++) {
    dot += A[i][0] * B[i][0] + A[i][1] * B[i][1];
    cross += A[i][0] * B[i][1] - A[i][1] * B[i][0];
  }
  const fit = Math.min(1, Math.hypot(dot, cross));
  return Math.sqrt(1 - fit * fit);
}

const round3 = (v) => Math.round(v * 1000) / 1000;

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------
function estimateFps() {
  const f = state.frameTimes;
  if (f.length < 10) return null;
  const gaps = f.slice(1).map((t, i) => t - f[i]).filter((g) => g > 0 && g < 100);
  gaps.sort((p, q) => p - q);
  return Math.round(1000 / gaps[Math.floor(gaps.length / 2)]);
}

function buildDataset() {
  return {
    experiment: CONFIG.experimentName,
    version: CONFIG.version,
    startedAt: state.startedAt,
    finishedAt: new Date().toISOString(),
    browser: navigator.userAgent,
    screen: { width: screen.width, height: screen.height, devicePixelRatio: window.devicePixelRatio },
    estimatedFps: estimateFps(),
    config: CONFIG,
    trials: state.trials.map((t, i) => ({
      trial: i + 1,
      symbolId: t.symbolId,
      repetition: t.repetition,
      rotation: t.rotation,
      writeStartMs: t.writeStartMs,
      firstMoveLatencyMs: t.firstMoveLatencyMs,
      movementDurationMs: t.movementDurationMs,
      nSamples: t.nSamples,
      procrustesDistance: t.procrustesDistance,
      qc: t.qc,
      target: t.target.map(([x, y]) => [Math.round(x), Math.round(y)]),
      response: t.response,
    })),
  };
}

function drawThumbnail(trial) {
  const c = document.createElement('canvas');
  const size = 120, s = size / CONFIG.canvasSize;
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const line = (pts, color) => {
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * s, y * s) : ctx.moveTo(x * s, y * s)));
    ctx.stroke();
  };
  line(trial.target, '#bbb');
  line(trial.response.x.map((x, i) => [x, trial.response.y[i]]), 'green');
  return c;
}

function showResults() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  const data = buildDataset();

  const gallery = $('results-gallery');
  state.trials.forEach((t, i) => {
    const fig = document.createElement('figure');
    fig.appendChild(drawThumbnail(t));
    const cap = document.createElement('figcaption');
    cap.textContent = `Trial ${i + 1} (${t.rotation}°)`;
    fig.appendChild(cap);
    gallery.appendChild(fig);
  });

  const yesNo = (v) => (v ? '<span class="flag">yes</span>' : '<span class="ok">no</span>');
  const rows = data.trials.map((t) => `
    <tr><td>${t.trial}</td><td>${t.symbolId}</td><td>${t.rotation}°</td>
    <td>${t.nSamples}</td><td>${t.movementDurationMs}</td>
    <td>${t.procrustesDistance ?? '–'}</td><td>${t.qc.propOutside}</td>
    <td>${yesNo(t.qc.exclude)}</td></tr>`).join('');
  $('results-table').innerHTML = `
    <tr><th>Trial</th><th>Symbol</th><th>Rotation</th><th>Samples</th>
    <th>Movement (ms)</th><th>Procrustes dist.</th><th>Prop. outside box</th><th>Flagged</th></tr>${rows}`;

  $('btn-download').onclick = () => {
    const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `symbol-copying-demo-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  showScreen('screen-results');
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------
const trialsReady = buildTrials().catch((err) => {
  alert('Could not load the symbols. If you opened this file directly, run it from a local web server (see README).');
  console.error(err);
});

$('btn-start').addEventListener('click', () => {
  state.startedAt = new Date().toISOString();
  document.documentElement.requestFullscreen?.().catch(() => {});
  showScreen('screen-instructions');
  showInstruction(0);
});

$('btn-next').addEventListener('click', async () => {
  if (state.instrIndex < instrPages.length - 1) {
    showInstruction(++state.instrIndex);
  } else {
    $('btn-next').disabled = true;
    await trialsReady;
    showScreen('screen-task');
    startTrial();
  }
});

$('btn-back').addEventListener('click', () => {
  if (state.instrIndex > 0) showInstruction(--state.instrIndex);
});

$('btn-continue').addEventListener('click', () => { showScreen('screen-task'); startTrial(); });
$('btn-demo').addEventListener('click', playDemo);
$('btn-write').addEventListener('click', startWriting);
copyCanvas.addEventListener('mousemove', onMouseMove);
document.addEventListener('keydown', onKeyDown);

// If the participant presses Esc while writing, pointer lock is lost: let them resume.
document.addEventListener('pointerlockchange', () => {
  if (state.writing && document.pointerLockElement !== copyCanvas) {
    state.writing = false;
    state.paused = true;
    $('btn-write').textContent = 'resume writing';
    $('btn-write').hidden = false;
  }
});

/*
 * Shape description task (portfolio demo)
 * Zekun Sun
 *
 * Participants see a novel shape and describe it out loud. The task records
 * audio with the MediaRecorder API and logs the timing of each step
 * (shape onset, record, stop, accept). In the original study, each recording
 * was uploaded to a lab server and later transcribed with speech-to-text;
 * description length was then analyzed as a measure of visual complexity.
 *
 * Demo version: recordings stay in the browser. Shapes are generated on the
 * fly here; the original study used a fixed set of 160 polygon images.
 */
'use strict';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
const CONFIG = {
  experimentName: 'shape-description',
  version: 'demo-1.0',
  nTrials: 3,                  // full study: 20 shapes per participant
  maxRecordingMs: 60000,       // recording stops automatically at 1 minute

  // data-quality thresholds (per trial)
  qc: {
    minDurationMs: 1000,       // shorter than this is probably not a description
    minRms: 0.01,              // average loudness below this = likely silence
    maxLatencyMs: 30000,       // very long wait before speaking = possibly away
  },
};

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const state = {
  stream: null,
  recorder: null,
  chunks: [],
  trials: [],
  current: 0,
  shapeOnset: 0,
  recordStart: 0,
  recordStop: 0,
  nAttempts: 0,
  lastBlob: null,
  stopTimer: null,
  startedAt: null,
};

const $ = (id) => document.getElementById(id);

function showScreen(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
  $(id).classList.add('active');
}

// ---------------------------------------------------------------------------
// Microphone check with a live level meter
// ---------------------------------------------------------------------------
async function startMicCheck() {
  showScreen('screen-mic');
  try {
    state.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    $('mic-status').textContent = 'No microphone access. Please allow the microphone and reload the page.';
    return;
  }
  $('mic-status').textContent = 'Microphone connected. Speak to test it.';

  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  ctx.createMediaStreamSource(state.stream).connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  let heardSpeech = false;

  (function update() {
    if (!$('screen-mic').classList.contains('active')) { ctx.close(); return; }
    analyser.getFloatTimeDomainData(buf);
    const level = rms(buf);
    $('meter-level').style.width = `${Math.min(100, level * 600)}%`;
    if (level > CONFIG.qc.minRms * 2 && !heardSpeech) {
      heardSpeech = true;
      $('btn-mic-ok').disabled = false;
    }
    requestAnimationFrame(update);
  })();
}

function rms(samples) {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / samples.length);
}

// ---------------------------------------------------------------------------
// Stimuli: random smooth closed shapes (stand-ins for the study's polygons)
// ---------------------------------------------------------------------------
function makeShape(nVertices) {
  const pts = [];
  for (let i = 0; i < nVertices; i++) {
    const angle = (i / nVertices) * 2 * Math.PI + (Math.random() - 0.5) * 0.5;
    const radius = 60 + Math.random() * 80;
    pts.push([Math.cos(angle) * radius, Math.sin(angle) * radius]);
  }
  return pts;
}

function drawShape(pts) {
  const canvas = $('shape');
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.beginPath();
  // smooth the outline with quadratic curves through edge midpoints
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const n = pts.length;
  ctx.moveTo(...mid(pts[n - 1], pts[0]));
  for (let i = 0; i < n; i++) ctx.quadraticCurveTo(...pts[i], ...mid(pts[i], pts[(i + 1) % n]));
  ctx.closePath();
  ctx.fillStyle = '#222';
  ctx.fill();
  ctx.restore();
}

function buildTrials() {
  for (let i = 0; i < CONFIG.nTrials; i++) {
    const nVertices = 5 + Math.floor(Math.random() * 10); // simple to complex
    state.trials.push({ shapeVertices: nVertices, shape: makeShape(nVertices) });
  }
}

// ---------------------------------------------------------------------------
// Trial flow
// ---------------------------------------------------------------------------
function startTrial() {
  const trial = state.trials[state.current];
  drawShape(trial.shape);
  state.shapeOnset = performance.now();
  state.nAttempts = 0;
  state.lastBlob = null;
  $('progress-bar').style.width = `${(100 * state.current) / state.trials.length}%`;
  $('btn-record').disabled = false;
  $('btn-record').textContent = 'Record';
  $('btn-stop').disabled = true;
  $('btn-accept').hidden = true;
  $('playback').hidden = true;
  $('rec-status').innerHTML = '&nbsp;';
}

function pickMimeType() {
  const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
  return types.find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
}

function startRecording() {
  const mimeType = pickMimeType();
  state.recorder = new MediaRecorder(state.stream, mimeType ? { mimeType } : undefined);
  state.chunks = [];
  state.recorder.ondataavailable = (e) => e.data.size && state.chunks.push(e.data);
  state.recorder.onstop = onRecordingStopped;
  state.recorder.start();

  state.recordStart = performance.now();
  state.nAttempts += 1;
  state.stopTimer = setTimeout(stopRecording, CONFIG.maxRecordingMs);

  $('btn-record').disabled = true;
  $('btn-stop').disabled = false;
  $('btn-accept').hidden = true;
  $('playback').hidden = true;
  $('rec-status').innerHTML = '<span class="recording">● Recording…</span>';
}

function stopRecording() {
  clearTimeout(state.stopTimer);
  if (state.recorder && state.recorder.state === 'recording') {
    state.recordStop = performance.now();
    state.recorder.stop();
  }
}

function onRecordingStopped() {
  state.lastBlob = new Blob(state.chunks, { type: state.recorder.mimeType });
  $('playback').src = URL.createObjectURL(state.lastBlob);
  $('playback').hidden = false;
  $('btn-record').disabled = false;
  $('btn-record').textContent = 'Re-record';
  $('btn-stop').disabled = true;
  $('btn-accept').hidden = false;
  $('rec-status').textContent = 'Listen back if you like, then accept or re-record.';
}

async function acceptTrial() {
  $('btn-accept').hidden = true;
  const trial = state.trials[state.current];
  trial.audio = state.lastBlob;
  trial.mimeType = state.lastBlob.type;
  trial.attempts = state.nAttempts;
  trial.latencyToSpeakMs = Math.round(state.recordStart - state.shapeOnset);
  trial.durationMs = Math.round(state.recordStop - state.recordStart);
  trial.acceptedAtMs = Math.round(performance.now() - state.shapeOnset);
  trial.hitMaxLength = trial.durationMs >= CONFIG.maxRecordingMs - 50;
  trial.meanRms = await measureLoudness(state.lastBlob);
  trial.qc = qualityFlags(trial);

  state.current += 1;
  if (state.current < state.trials.length) startTrial();
  else showResults();
}

// ---------------------------------------------------------------------------
// Data quality
// ---------------------------------------------------------------------------
async function measureLoudness(blob) {
  try {
    const ctx = new AudioContext();
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
    const value = rms(audio.getChannelData(0));
    ctx.close();
    return Math.round(value * 10000) / 10000;
  } catch (err) {
    console.warn('Could not decode audio for loudness check', err);
    return null;
  }
}

function qualityFlags(trial) {
  const { qc } = CONFIG;
  const flags = {
    tooShort: trial.durationMs < qc.minDurationMs,
    likelySilent: trial.meanRms !== null && trial.meanRms < qc.minRms,
    longLatency: trial.latencyToSpeakMs > qc.maxLatencyMs,
    hitMaxLength: trial.hitMaxLength,
  };
  flags.exclude = flags.tooShort || flags.likelySilent;
  return flags;
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------
function buildDataset() {
  return {
    experiment: CONFIG.experimentName,
    version: CONFIG.version,
    startedAt: state.startedAt,
    finishedAt: new Date().toISOString(),
    browser: navigator.userAgent,
    config: CONFIG,
    trials: state.trials.map((t, i) => ({
      trial: i + 1,
      shapeVertices: t.shapeVertices,
      latencyToSpeakMs: t.latencyToSpeakMs,
      durationMs: t.durationMs,
      attempts: t.attempts,
      meanRms: t.meanRms,
      mimeType: t.mimeType,
      qc: t.qc,
    })),
  };
}

function showResults() {
  state.stream.getTracks().forEach((track) => track.stop()); // release the microphone
  const data = buildDataset();
  const yesNo = (v) => (v ? '<span class="flag">yes</span>' : '<span class="ok">no</span>');

  const rows = data.trials.map((t, i) => {
    const issues = Object.entries(t.qc).filter(([k, v]) => k !== 'exclude' && v).map(([k]) => k);
    return `<tr><td>${t.trial}</td>
      <td><audio controls src="${URL.createObjectURL(state.trials[i].audio)}"></audio></td>
      <td>${t.latencyToSpeakMs}</td><td>${t.durationMs}</td><td>${t.attempts}</td>
      <td>${t.meanRms ?? '–'}</td><td>${issues.join(', ') || '–'}</td><td>${yesNo(t.qc.exclude)}</td></tr>`;
  }).join('');

  $('results-table').innerHTML = `
    <tr><th>Trial</th><th>Recording</th><th>Latency to speak (ms)</th><th>Duration (ms)</th>
    <th>Attempts</th><th>Mean RMS</th><th>Flags</th><th>Exclude</th></tr>${rows}`;

  $('btn-download').onclick = () => {
    const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `shape-description-demo-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  showScreen('screen-results');
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------
if (!navigator.mediaDevices || !window.MediaRecorder) {
  $('btn-mic').disabled = true;
  $('btn-mic').insertAdjacentHTML('afterend',
    '<p class="flag">This browser does not support audio recording. Please use a recent Chrome, Edge, Firefox or Safari.</p>');
}

$('btn-mic').addEventListener('click', () => { state.startedAt = new Date().toISOString(); startMicCheck(); });
$('btn-mic-ok').addEventListener('click', () => showScreen('screen-instructions'));
$('btn-begin').addEventListener('click', () => { buildTrials(); showScreen('screen-task'); startTrial(); });
$('btn-record').addEventListener('click', startRecording);
$('btn-stop').addEventListener('click', stopRecording);
$('btn-accept').addEventListener('click', acceptTrial);

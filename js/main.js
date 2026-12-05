/* ============================================================
   Radar Lab v3 — shared shell
   Tab routing, zoom, dark/light themes, animation loop,
   control factories, and a shared drawing kit in the style of
   Marshall Bruner's radar animations (slate stage, thin light
   axes, yellow TX, cyan RX, orange processing ink).
   ============================================================ */
'use strict';

const App = { tab: 'why' };

/* ---------------- physics constants ---------------- */

const C0 = 3e8;          // speed of light [m/s]
const FC = 77e9;         // carrier [Hz]  (automotive band, as in the videos)
const LAMBDA = C0 / FC;  // wavelength [m] ≈ 3.9 mm

/* ---------------- themes ---------------- */

const THEMES = {
  dark: {
    stage: '#17333f', panel: '#122931', line: '#24444f',
    ink: '#e9f2f4', dim: '#7fa3ae',
    tx: '#f2e33b', rx: '#58c4dd', beat: '#f0a050',
    good: '#7bc47f', bad: '#e8534a', grid: '#2e5260', white: '#f4fafa',
    axis: 'rgba(233,242,244,0.75)', axisTick: 'rgba(233,242,244,0.45)',
    wire: 'rgba(233,242,244,0.7)', faint: 'rgba(233,242,244,0.35)',
    blockFill: 'rgba(18,41,49,0.55)', blockSel: 'rgba(88,196,221,0.12)',
    blindFill: 'rgba(232,83,74,0.13)',
    mapBase: [23, 51, 63],          // range-doppler map dark end
  },
  light: {
    stage: '#f7f3e9', panel: '#f1ecdf', line: '#d4ccb8',
    ink: '#1d3742', dim: '#61808c',
    tx: '#b39200', rx: '#1779a8', beat: '#c2660f',
    good: '#2f8a3c', bad: '#cf352c', grid: '#ddd5c2', white: '#1d3742',
    axis: 'rgba(29,55,66,0.8)', axisTick: 'rgba(29,55,66,0.45)',
    wire: 'rgba(29,55,66,0.65)', faint: 'rgba(29,55,66,0.3)',
    blockFill: 'rgba(255,253,247,0.75)', blockSel: 'rgba(23,121,168,0.12)',
    blindFill: 'rgba(207,53,44,0.10)',
    mapBase: [247, 243, 233],
  },
};

/* live palette: modules read COL.* at draw time, so mutating
   this object re-themes every canvas on the next frame */
const COL = Object.assign({}, THEMES.dark);
let THEME = 'dark';

function applyTheme(name) {
  if (!THEMES[name]) name = 'dark';
  THEME = name;
  Object.assign(COL, THEMES[name]);
  document.documentElement.setAttribute('data-theme', name);
  try { localStorage.setItem('radarlab-theme', name); } catch (e) {}
}

function initTheme() {
  const q = new URLSearchParams(location.search).get('theme');
  let saved = null;
  try { saved = localStorage.getItem('radarlab-theme'); } catch (e) {}
  applyTheme(q || saved || 'dark');
}

document.getElementById('theme-toggle').addEventListener('click', () => {
  applyTheme(THEME === 'dark' ? 'light' : 'dark');
});

/* ---------------- DOM helpers ---------------- */

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function note(text) {
  return el('div', 'note-text', text);
}

/* ---------------- tabs ---------------- */

const TABS = ['why', 'build', 'velocity'];
const TAB_RENDER = {};   // name -> render(t, dt)
const TAB_RESIZE = {};   // name -> fn()

function selectTab(name, sub) {
  if (!TABS.includes(name)) name = 'why';
  App.tab = name;
  document.querySelectorAll('.tab-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab-panel').forEach(p =>
    p.classList.toggle('active', p.id === 'tab-' + name));
  history.replaceState(null, '', '#' + name + (sub !== undefined && sub !== '' ? '-' + sub : ''));
  window.dispatchEvent(new Event('rl-resize'));
}

document.querySelectorAll('.tab-btn').forEach(b =>
  b.addEventListener('click', () => selectTab(b.dataset.tab)));

/* ---------------- zoom ---------------- */

const Zoom = { z: 1, min: 0.5, max: 2.5 };

function applyZoom() {
  const root = document.getElementById('zoom-root');
  root.style.transform = 'scale(' + Zoom.z + ')';
  root.style.width  = (100 / Zoom.z) + 'vw';
  root.style.height = (100 / Zoom.z) + 'vh';
  document.getElementById('zoom-level').textContent = Math.round(Zoom.z * 100) + '%';
  window.dispatchEvent(new Event('rl-resize'));
}

function setZoom(z) {
  Zoom.z = Math.min(Zoom.max, Math.max(Zoom.min, Math.round(z * 100) / 100));
  applyZoom();
}

document.getElementById('zoom-in').addEventListener('click', () => setZoom(Zoom.z + 0.1));
document.getElementById('zoom-out').addEventListener('click', () => setZoom(Zoom.z - 0.1));
document.getElementById('zoom-reset').addEventListener('click', () => setZoom(1));

window.addEventListener('wheel', (e) => {
  if (e.ctrlKey) {
    e.preventDefault();
    setZoom(Zoom.z + (e.deltaY < 0 ? 0.1 : -0.1));
  }
}, { passive: false });

/* ---------------- canvas helper ---------------- */

function fitCanvas(canvas) {
  const parent = canvas.parentElement;
  const dpr = window.devicePixelRatio || 1;
  const w = parent.clientWidth;
  const h = parent.clientHeight;
  canvas.width  = Math.max(1, Math.round(w * dpr));
  canvas.height = Math.max(1, Math.round(h * dpr));
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

function clearStage(ctx, w, h) {
  ctx.fillStyle = COL.stage;
  ctx.fillRect(0, 0, w, h);
}

/* ---------------- animation loop ---------------- */

let lastT = 0;
function loop(tms) {
  const t = tms / 1000;
  const dt = Math.min(0.1, t - lastT || 0.016);
  lastT = t;
  const r = TAB_RENDER[App.tab];
  if (r) r(t, dt);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

window.addEventListener('rl-resize', () => {
  const f = TAB_RESIZE[App.tab];
  if (f) f();
});
window.addEventListener('resize', () => {
  const f = TAB_RESIZE[App.tab];
  if (f) f();
});

/* ---------------- slider factory ---------------- */

function addSlider(container, opts) {
  const row = el('div', 'slider-row');
  const top = el('div', 'slider-top');
  top.append(el('span', 'slider-name', opts.label));
  const val = el('span', 'slider-val');
  top.append(val);
  row.append(top);

  const input = document.createElement('input');
  input.type = 'range';
  input.min = opts.min;
  input.max = opts.max;
  input.step = opts.step;
  input.value = opts.value;

  const render = () => { val.textContent = opts.fmt(parseFloat(input.value)); };
  input.addEventListener('input', () => { render(); opts.oninput(parseFloat(input.value)); });
  row.append(input);
  container.append(row);
  render();

  return {
    input,
    set(v) { input.value = v; render(); opts.oninput(v); }
  };
}

/* ---------------- readout factory ---------------- */

function addReadouts(container, defs) {
  const grid = el('div', 'readout-grid');
  const refs = {};
  defs.forEach(d => {
    const box = el('div', 'readout');
    box.append(el('div', 'r-label', d.label));
    const v = el('div', 'r-value' + (d.cls ? ' ' + d.cls : ''));
    box.append(v);
    grid.append(box);
    refs[d.key] = v;
  });
  container.append(grid);
  return refs;
}

function setReadout(ref, value, unit) {
  ref.innerHTML = '';
  ref.append(document.createTextNode(value + ' '));
  if (unit) {
    const u = document.createElement('em');
    u.textContent = unit;
    ref.append(u);
  }
}

function addHeading(container, text) {
  container.append(el('h3', null, text));
}

function addPresets(container, defs) {
  const row = el('div', 'btn-row');
  defs.forEach(d => {
    const b = el('button', 'preset-btn', d.label);
    b.addEventListener('click', d.onclick);
    row.append(b);
  });
  container.append(row);
}

/* ---------------- number formatting ---------------- */

function trim(x, digits) {
  if (digits === undefined) digits = 3;
  return parseFloat(x.toPrecision(digits)).toString();
}

function fmtHz(hz) {
  if (Math.abs(hz) >= 1e6) return [trim(hz / 1e6), 'MHz'];
  if (Math.abs(hz) >= 1e3) return [trim(hz / 1e3), 'kHz'];
  return [trim(hz), 'Hz'];
}

function fmtSI(x, unit, digits) {
  const a = Math.abs(x);
  if (a >= 1e6) return [trim(x / 1e6, digits), 'M' + unit];
  if (a >= 1e3)  return [trim(x / 1e3, digits), 'k' + unit];
  if (a >= 1)    return [trim(x, digits), unit];
  if (a >= 1e-3) return [trim(x * 1e3, digits), 'm' + unit];
  if (a >= 1e-6) return [trim(x * 1e6, digits), 'µ' + unit];
  if (a >= 1e-9) return [trim(x * 1e9, digits), 'n' + unit];
  return [trim(x, digits), unit];
}

/* ============================================================
   Drawing kit
   ============================================================ */

const SERIF = 'Georgia, "Times New Roman", serif';
const MONO  = '"JetBrains Mono", Consolas, monospace';

function mathText(ctx, text, x, y, size, color, align) {
  ctx.font = 'italic ' + (size || 14) + 'px ' + SERIF;
  ctx.fillStyle = color || COL.ink;
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}

function labelText(ctx, text, x, y, size, color, align) {
  ctx.font = (size || 10.5) + 'px ' + MONO;
  ctx.fillStyle = color || COL.dim;
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}

/* thin axes, manim-style: left + bottom spines with ticks */
function drawAxes(ctx, r, opts) {
  opts = opts || {};
  ctx.save();
  ctx.strokeStyle = opts.color || COL.axis;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(r.x, r.y);
  ctx.lineTo(r.x, r.y + r.h);
  ctx.lineTo(r.x + r.w, r.y + r.h);
  ctx.stroke();

  const nx = opts.nx || 4, ny = opts.ny || 3;
  ctx.strokeStyle = opts.tickColor || COL.axisTick;
  ctx.lineWidth = 1;
  for (let i = 1; i <= nx; i++) {
    const x = r.x + (r.w * i) / nx;
    ctx.beginPath(); ctx.moveTo(x, r.y + r.h); ctx.lineTo(x, r.y + r.h + 4); ctx.stroke();
    if (opts.xlabels) labelText(ctx, opts.xlabels(i / nx), x, r.y + r.h + 13, 9.5, COL.dim, 'center');
  }
  for (let i = 1; i <= ny; i++) {
    const y = r.y + r.h - (r.h * i) / ny;
    ctx.beginPath(); ctx.moveTo(r.x - 4, y); ctx.lineTo(r.x, y); ctx.stroke();
    if (opts.ylabels) labelText(ctx, opts.ylabels(i / ny), r.x - 8, y, 9.5, COL.dim, 'right');
  }
  if (opts.xname) mathText(ctx, opts.xname, r.x + r.w + 6, r.y + r.h + 2, 13, COL.ink);
  if (opts.yname) mathText(ctx, opts.yname, r.x - 10, r.y - 8, 13, COL.ink, 'center');
  ctx.restore();
}

function plotFn(ctx, r, fn, color, lw) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw || 2;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  const N = Math.max(64, Math.floor(r.w));
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const x = r.x + u * r.w;
    const y = r.y + r.h / 2 - fn(u) * (r.h / 2) * 0.86;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

/* sine with linearly rising frequency (chirp): phase = 2π (f0 u + k u²/2) */
function chirpFn(cycles0, cycles1, phase) {
  return (u) => Math.sin(2 * Math.PI * (cycles0 * u + (cycles1 - cycles0) * u * u / 2) + (phase || 0));
}

function sineFn(cycles, phase) {
  return (u) => Math.sin(2 * Math.PI * cycles * u + (phase || 0));
}

/* soft radial glow dot */
function glowDot(ctx, x, y, r, color) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3);
  g.addColorStop(0, color);
  g.addColorStop(0.4, color + '99');
  g.addColorStop(1, color + '00');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r * 3, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

/* ---------------- pictograms (line art) ---------------- */

function drawAntennaTower(ctx, x, y, s, color) {
  ctx.save();
  ctx.strokeStyle = color || COL.white;
  ctx.lineWidth = s * 0.09;
  ctx.lineCap = 'round';
  // mast
  ctx.beginPath();
  ctx.moveTo(x - s * 0.35, y + s * 0.9);
  ctx.lineTo(x, y - s * 0.1);
  ctx.lineTo(x + s * 0.35, y + s * 0.9);
  ctx.moveTo(x - s * 0.2, y + s * 0.45);
  ctx.lineTo(x + s * 0.2, y + s * 0.45);
  ctx.stroke();
  // dish head
  ctx.beginPath();
  ctx.ellipse(x, y - s * 0.3, s * 0.16, s * 0.34, 0, 0, Math.PI * 2);
  ctx.stroke();
  // radiating arcs
  for (let i = 1; i <= 3; i++) {
    ctx.beginPath();
    ctx.arc(x, y - s * 0.3, s * (0.3 + i * 0.22), -Math.PI * 0.28, Math.PI * 0.28);
    ctx.stroke();
  }
  ctx.restore();
}

function drawCar(ctx, x, y, s, color, flip) {
  ctx.save();
  ctx.translate(x, y);
  if (flip) ctx.scale(-1, 1);
  ctx.strokeStyle = color || COL.white;
  ctx.fillStyle = color || COL.white;
  ctx.lineWidth = s * 0.09;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // body
  ctx.beginPath();
  ctx.moveTo(-s * 0.95, s * 0.25);
  ctx.lineTo(-s * 0.95, -s * 0.08);
  ctx.quadraticCurveTo(-s * 0.95, -s * 0.22, -s * 0.7, -s * 0.22);
  ctx.lineTo(-s * 0.4, -s * 0.55);
  ctx.quadraticCurveTo(-s * 0.3, -s * 0.65, -s * 0.1, -s * 0.65);
  ctx.lineTo(s * 0.25, -s * 0.65);
  ctx.quadraticCurveTo(s * 0.45, -s * 0.65, s * 0.55, -s * 0.45);
  ctx.lineTo(s * 0.8, -s * 0.2);
  ctx.quadraticCurveTo(s * 0.95, -s * 0.12, s * 0.95, s * 0.05);
  ctx.lineTo(s * 0.95, s * 0.25);
  ctx.closePath();
  ctx.stroke();
  // wheels
  [-s * 0.5, s * 0.5].forEach(wx => {
    ctx.beginPath(); ctx.arc(wx, s * 0.28, s * 0.19, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(wx, s * 0.28, s * 0.05, 0, Math.PI * 2); ctx.fill();
  });
  // window
  ctx.beginPath();
  ctx.moveTo(-s * 0.3, -s * 0.55);
  ctx.lineTo(s * 0.15, -s * 0.55);
  ctx.lineTo(s * 0.3, -s * 0.24);
  ctx.lineTo(-s * 0.42, -s * 0.24);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function drawPerson(ctx, x, y, s, color) {
  ctx.save();
  ctx.strokeStyle = color || COL.white;
  ctx.lineWidth = s * 0.11;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(x, y - s * 0.72, s * 0.2, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x, y - s * 0.5); ctx.lineTo(x, y + s * 0.05);
  ctx.moveTo(x, y - s * 0.34); ctx.lineTo(x - s * 0.3, y - s * 0.05);
  ctx.moveTo(x, y - s * 0.34); ctx.lineTo(x + s * 0.3, y - s * 0.05);
  ctx.moveTo(x, y + s * 0.05); ctx.lineTo(x - s * 0.25, y + s * 0.6);
  ctx.moveTo(x, y + s * 0.05); ctx.lineTo(x + s * 0.25, y + s * 0.6);
  ctx.stroke();
  ctx.restore();
}

/* rounded-rect block for the signal chain diagram */
function drawBlock(ctx, cx, cy, w, h, label, opts) {
  opts = opts || {};
  ctx.save();
  ctx.strokeStyle = opts.color || COL.axis;
  ctx.lineWidth = opts.selected ? 2.4 : 1.4;
  ctx.fillStyle = opts.selected ? COL.blockSel : COL.blockFill;
  const r = 7;
  ctx.beginPath();
  ctx.roundRect(cx - w / 2, cy - h / 2, w, h, r);
  ctx.fill(); ctx.stroke();
  if (opts.glow) {
    ctx.shadowColor = opts.color || COL.rx;
    ctx.shadowBlur = 14;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }
  ctx.fillStyle = opts.textColor || COL.ink;
  ctx.font = '10px ' + MONO;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lines = label.split('\n');
  lines.forEach((ln, i) => ctx.fillText(ln, cx, cy + (i - (lines.length - 1) / 2) * 12));
  ctx.restore();
}

function drawWire(ctx, x1, y1, x2, y2, color, lw) {
  ctx.save();
  ctx.strokeStyle = color || COL.wire;
  ctx.lineWidth = lw || 1.3;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

/* mixer symbol: circle with cross */
function drawMixer(ctx, cx, cy, r, opts) {
  opts = opts || {};
  ctx.save();
  ctx.strokeStyle = opts.color || COL.axis;
  ctx.lineWidth = opts.selected ? 2.4 : 1.4;
  ctx.fillStyle = opts.selected ? COL.blockSel : COL.blockFill;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  const k = r * 0.55;
  ctx.beginPath();
  ctx.moveTo(cx - k, cy - k); ctx.lineTo(cx + k, cy + k);
  ctx.moveTo(cx - k, cy + k); ctx.lineTo(cx + k, cy - k);
  ctx.stroke();
  ctx.restore();
}

/* antenna symbol (triangle) */
function drawAnt(ctx, x, y, s, color, flip) {
  ctx.save();
  ctx.translate(x, y);
  if (flip) ctx.scale(-1, 1);
  ctx.strokeStyle = color || COL.white;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(s, -s * 0.62);
  ctx.lineTo(s, s * 0.62);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-s * 0.42, 0); ctx.stroke();
  ctx.restore();
}

/* ---------------- tiny DFT (magnitude spectrum) ----------------
   Direct transform; N is small (<= 256) and it only reruns when
   a parameter changes, so clarity beats speed here.            */

function fftMagnitudes(samples) {
  const n = samples.length;
  const half = n / 2;
  const win = new Float64Array(n);
  for (let i = 0; i < n; i++) win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
  const out = new Float64Array(half);
  for (let k = 0; k < half; k++) {
    let re = 0, im = 0;
    const step = (-2 * Math.PI * k) / n;
    for (let i = 0; i < n; i++) {
      const a = step * i;
      const s = samples[i] * win[i];
      re += s * Math.cos(a);
      im += s * Math.sin(a);
    }
    out[k] = Math.hypot(re, im) / (n / 4);
  }
  return out;
}

/* deterministic pseudo-noise */
function noiseAt(i, seed) {
  const x = Math.sin(i * 127.1 + (seed || 0) * 311.7) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

/* ---------------- init from URL ---------------- */

(function init() {
  initTheme();
  const h = (location.hash || '').replace('#', '');
  const [tab, sub] = h.split('-');
  if (tab === 'why' && sub !== undefined && sub !== '') App.whyStage = parseInt(sub, 10);
  if (sub) App.hashSub = sub;
  selectTab(tab, sub);
  applyZoom();
})();

/* ============================================================
   Tab 2 — HOW IT'S BUILT
   Follows video 2 ("How do you build an FMCW Radar?"):
   the full signal chain from the video's block diagram —
   PLL signal generator, PA, splitter, antennas, LNA, mixer,
   low-pass filter, ADC, FFT — with a live probe on every
   block and the math the video shows (product-to-sum,
   Ts = 1/fs, |X[k]|, R = c·Tc·f_b/2B).
   ============================================================ */
'use strict';

(function () {

  const S = {
    range: 60,      // m, target 1
    nTargets: 2,
    bw: 300,        // MHz
    probe: 'mixer',
  };
  const TC = 60e-6; // chirp duration (fixed on this bench)

  let bdCanvas, bdCtx, bdW, bdH;
  let prCanvas, prCtx, prW, prH;
  let noteEl;
  let refs = {};

  /* block table: id, label, grid position (col,row), kind */
  const BLOCKS = [
    { id: 'gen',   label: 'SIGNAL GEN\n(PLL)',  col: 0, row: 0 },
    { id: 'pa',    label: 'POWER\nAMP',         col: 1, row: 0 },
    { id: 'split', label: 'SPLITTER',           col: 2, row: 0 },
    { id: 'tx',    label: 'TX',                 col: 3, row: 0, kind: 'ant' },
    { id: 'rx',    label: 'RX',                 col: 0, row: 1, kind: 'ant' },
    { id: 'lna',   label: 'LOW-NOISE\nAMP',     col: 1, row: 1 },
    { id: 'mixer', label: 'MIXER',              col: 2, row: 1, kind: 'mixer' },
    { id: 'lpf',   label: 'LOW-PASS\nFILTER',   col: 3, row: 1 },
    { id: 'adc',   label: 'ADC',                col: 4, row: 1 },
    { id: 'fft',   label: 'FFT',                col: 5, row: 1 },
    { id: 'range', label: 'RANGE',              col: 6, row: 1 },
  ];
  const rects = {};   // id -> {x,y,w,h} in css px

  /* what each block does, as told in video 2 */
  const NOTES = {
    gen:   'The chirp is born in a PLL: a crystal reference, a phase-frequency detector, a loop filter and a VCO. Ramping the 1/N divider ratio sweeps the VCO linearly — that ramp is the chirp.',
    pa:    'The power amplifier boosts the chirp to transmit power — still only ~watts, because FMCW transmits continuously (duty cycle = 100%).',
    split: 'The splitter copies the fresh chirp straight to the mixer as the reference. This is how the radar knows exactly what it sent.',
    tx:    'The TX antenna radiates the chirp toward the scene.',
    rx:    'The RX antenna catches the echo: the same chirp, delayed by t₀ = 2R/c and weakened by path loss (∝ 1/R² each way).',
    lna:   'The low-noise amplifier boosts the weak echo while adding as little extra noise as possible.',
    mixer: 'Multiplying TX × RX gives a slow beat at f_TX − f_RX plus a fast sum near 2f_c. The beat frequency holds the range.',
    lpf:   'The low-pass filter removes the fast sum term and keeps only the beat — the IF signal x(t) = sin(2π f_b t).',
    adc:   'The ADC samples the beat: T_s = 1/f_s turns x(t) into x[n]. Sampling must beat Nyquist: f_s > 2·f_b,max.',
    fft:   'The FFT turns x[n] into |X[k]|: one peak per target. The axis runs to f_s/2; each peak bin k maps to a beat frequency.',
    range: 'Every peak becomes a range through R = c·T_c·f_b / 2B. Several targets just work — that is the point of FMCW.',
  };

  function targets() {
    const list = [{ R: S.range, col: COL.tx }];
    if (S.nTargets >= 2) list.push({ R: Math.min(195, S.range * 1.7), col: COL.rx });
    if (S.nTargets >= 3) list.push({ R: Math.max(12, S.range * 0.45), col: COL.beat });
    return list;
  }

  function fbOf(R) { return (S.bw * 1e6 / TC) * (2 * R / C0); }

  function alpha(hex, a) {
    const h = hex.replace('#', '');
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }

  /* ---------------- controls ---------------- */

  function buildControls() {
    const cEl = document.getElementById('build-controls');
    cEl.innerHTML = '';
    addHeading(cEl, 'SCENE');
    addSlider(cEl, {
      label: 'Target 1 range', min: 10, max: 150, step: 1, value: S.range,
      fmt: v => v + ' m', oninput: v => { S.range = v; refresh(); }
    });
    addSlider(cEl, {
      label: 'Targets', min: 1, max: 3, step: 1, value: S.nTargets,
      fmt: v => v + '', oninput: v => { S.nTargets = v; refresh(); }
    });
    addSlider(cEl, {
      label: 'Bandwidth B', min: 100, max: 500, step: 10, value: S.bw,
      fmt: v => v + ' MHz', oninput: v => { S.bw = v; refresh(); }
    });
    addPresets(cEl, [
      { label: 'PROBE MIXER', onclick: () => setProbe('mixer') },
      { label: 'PROBE FFT', onclick: () => setProbe('fft') },
    ]);
    addHeading(cEl, 'READOUTS');
    refs = addReadouts(cEl, [
      { key: 'fb1', label: 'f_b TARGET 1', cls: 'rx' },
      { key: 'r1', label: 'RANGE 1', cls: 'good' },
      { key: 'fb2', label: 'f_b TARGET 2', cls: 'rx' },
      { key: 'r2', label: 'RANGE 2', cls: 'good' },
      { key: 'res', label: 'RESOLUTION c/2B' },
      { key: 'fs', label: 'ADC: f_s > 2·f_b,max' },
    ]);
    refresh();
  }

  function refresh() {
    const ts = targets();
    const [f1v, f1u] = fmtHz(fbOf(ts[0].R));
    setReadout(refs.fb1, f1v, f1u);
    setReadout(refs.r1, trim(ts[0].R), 'm');
    if (ts[1]) {
      const [f2v, f2u] = fmtHz(fbOf(ts[1].R));
      setReadout(refs.fb2, f2v, f2u);
      setReadout(refs.r2, trim(ts[1].R), 'm');
    } else {
      setReadout(refs.fb2, '—'); setReadout(refs.r2, '—');
    }
    setReadout(refs.res, trim(C0 / (2 * S.bw * 1e6)), 'm');
    const fbMax = fbOf(150 * 1.7);
    const [sv, su] = fmtHz(2 * fbMax);
    setReadout(refs.fs, '>' + sv, su);
  }

  function setProbe(id) {
    S.probe = id;
    const b = BLOCKS.find(x => x.id === id);
    document.getElementById('probe-caption').textContent =
      'PROBE: ' + (b ? b.label.replace('\n', ' ').toUpperCase() : id.toUpperCase());
    noteEl.innerHTML = '<b>' + (b ? b.label.replace('\n', ' ') : id) + '</b> — ' + (NOTES[id] || '');
  }

  /* ---------------- block diagram ---------------- */

  function layout() {
    const cols = 7, rows = 2;
    const gx = bdW * 0.085, gw = (bdW * 0.87) / (cols - 1);
    const gy = bdH * 0.30, gh = bdH * 0.40;
    BLOCKS.forEach(b => {
      rects[b.id] = { x: gx + b.col * gw, y: gy + b.row * gh, w: 78, h: 40 };
    });
  }

  function drawBD(t) {
    clearStage(bdCtx, bdW, bdH);
    layout();

    // domain brackets
    const rGen = rects.gen, rLpf = rects.lpf, rAdc = rects.adc, rRange = rects.range;
    drawWire(bdCtx, rGen.x - 44, bdH * 0.14, rLpf.x + 44, bdH * 0.14, alpha(COL.beat, 0.65), 1.2);
    labelText(bdCtx, 'ANALOG', (rGen.x + rLpf.x) / 2, bdH * 0.14 - 10, 10, COL.beat, 'center');
    drawWire(bdCtx, rAdc.x - 40, bdH * 0.14, rRange.x + 40, bdH * 0.14, alpha(COL.rx, 0.65), 1.2);
    labelText(bdCtx, 'DIGITAL', (rAdc.x + rRange.x) / 2, bdH * 0.14 - 10, 10, COL.rx, 'center');

    // wires row 1: gen->pa->split->tx
    drawWire(bdCtx, rects.gen.x + 39, rects.gen.y, rects.pa.x - 39, rects.pa.y);
    drawWire(bdCtx, rects.pa.x + 39, rects.pa.y, rects.split.x - 39, rects.split.y);
    drawWire(bdCtx, rects.split.x + 39, rects.split.y, rects.tx.x - 6, rects.tx.y);
    // splitter down to mixer (the reference chirp)
    drawWire(bdCtx, rects.split.x, rects.split.y + 20, rects.split.x, rects.mixer.y, alpha(COL.tx, 0.8));
    drawWire(bdCtx, rects.split.x, rects.mixer.y, rects.mixer.x + 15, rects.mixer.y, alpha(COL.tx, 0.8));
    // row 2: rx->lna->mixer->lpf->adc->fft->range
    drawWire(bdCtx, rects.rx.x + 6, rects.rx.y, rects.lna.x - 39, rects.lna.y);
    drawWire(bdCtx, rects.lna.x + 39, rects.lna.y, rects.mixer.x - 15, rects.mixer.y);
    drawWire(bdCtx, rects.mixer.x + 15, rects.mixer.y, rects.lpf.x - 39, rects.lpf.y);
    drawWire(bdCtx, rects.lpf.x + 39, rects.lpf.y, rects.adc.x - 39, rects.adc.y);
    drawWire(bdCtx, rects.adc.x + 39, rects.adc.y, rects.fft.x - 39, rects.fft.y);
    drawWire(bdCtx, rects.fft.x + 39, rects.fft.y, rects.range.x - 39, rects.range.y);

    // wireless hop: tx ant -> target -> rx ant
    const txA = { x: rects.tx.x + 14, y: rects.tx.y };
    const rxA = { x: rects.rx.x - 14, y: rects.rx.y };
    const carX = txA.x + bdW * 0.10, carY = txA.y - bdH * 0.17;
    drawCar(bdCtx, carX, carY, 16, COL.white, true);
    bdCtx.save();
    bdCtx.setLineDash([3, 5]);
    bdCtx.strokeStyle = alpha(COL.tx, 0.55);
    bdCtx.beginPath(); bdCtx.moveTo(txA.x + 4, txA.y - 4); bdCtx.lineTo(carX - 18, carY + 4); bdCtx.stroke();
    bdCtx.strokeStyle = alpha(COL.rx, 0.55);
    bdCtx.beginPath(); bdCtx.moveTo(carX - 18, carY + 8); bdCtx.lineTo(rxA.x - 2, rxA.y - 6); bdCtx.stroke();
    bdCtx.restore();
    // travelling dots on the wireless hop
    for (let i = 0; i < 6; i++) {
      const u = (t * 0.55 + i / 6) % 1;
      const x1 = txA.x + 4 + (carX - 22 - txA.x - 4) * u;
      const y1 = txA.y - 4 + (carY + 4 - txA.y + 4) * u;
      bdCtx.fillStyle = COL.tx;
      bdCtx.beginPath(); bdCtx.arc(x1, y1, 1.8, 0, Math.PI * 2); bdCtx.fill();
      const x2 = carX - 18 + (rxA.x - 2 - carX + 18) * u;
      const y2 = carY + 8 + (rxA.y - 6 - carY - 8) * u;
      bdCtx.fillStyle = COL.rx;
      bdCtx.beginPath(); bdCtx.arc(x2, y2, 1.8, 0, Math.PI * 2); bdCtx.fill();
    }

    // blocks
    BLOCKS.forEach(b => {
      const r = rects[b.id];
      const sel = S.probe === b.id;
      if (b.kind === 'ant') {
        drawAnt(bdCtx, r.x, r.y, 17, b.id === 'tx' ? COL.tx : COL.rx, b.id === 'rx');
        labelText(bdCtx, b.label, r.x, r.y + 22, 9, COL.dim, 'center');
        if (sel) { bdCtx.strokeStyle = COL.rx; bdCtx.lineWidth = 1.6; bdCtx.strokeRect(r.x - 20, r.y - 18, 40, 48); }
      } else if (b.kind === 'mixer') {
        drawMixer(bdCtx, r.x, r.y, 15, { selected: sel });
        labelText(bdCtx, b.label, r.x, r.y + 24, 9, COL.dim, 'center');
      } else {
        drawBlock(bdCtx, r.x, r.y, r.w, r.h, b.label, { selected: sel });
      }
    });

    // animated energy packet along the chain
    const path = [
      [rects.gen.x, rects.gen.y], [rects.pa.x, rects.pa.y], [rects.split.x, rects.split.y],
      [rects.tx.x, rects.tx.y], [carX - 18, carY + 6], [rects.rx.x, rects.rx.y],
      [rects.lna.x, rects.lna.y], [rects.mixer.x, rects.mixer.y], [rects.lpf.x, rects.lpf.y],
      [rects.adc.x, rects.adc.y], [rects.fft.x, rects.fft.y], [rects.range.x, rects.range.y],
    ];
    const seg = (t * 2.2) % (path.length - 1);
    const i0 = Math.floor(seg), u = seg - i0;
    const px = path[i0][0] + (path[i0 + 1][0] - path[i0][0]) * u;
    const py = path[i0][1] + (path[i0 + 1][1] - path[i0][1]) * u;
    glowDot(bdCtx, px, py, 3, COL.tx);

    // mixer math hint
    mathText(bdCtx, 'f_b = f_TX − f_RX', rects.mixer.x, rects.mixer.y + 44, 13, COL.beat, 'center');
  }

  /* ---------------- probe view ---------------- */

  function probeSignal(kind) {
    switch (kind) {
      case 'gen':   return { fn: chirpFn(2, 7), color: COL.tx, label: 'the chirp — frequency ramps f_c → f_c+B' };
      case 'pa':    return { fn: u => 1.6 * chirpFn(2, 7)(u), color: COL.tx, label: 'amplified chirp (same shape, more muscle)' };
      case 'split': return { fn: u => 0.6 * chirpFn(2, 7)(u) + 0.35 * chirpFn(2, 7, Math.PI / 3)(u), color: COL.tx, label: 'one chirp, two paths: antenna + mixer reference' };
      case 'tx':    return { fn: chirpFn(2, 7), color: COL.tx, label: 'radiated toward the target' };
      case 'rx':    return { fn: u => 0.45 * chirpFn(2, 7, -0.9)(u) + 0.16 * noiseAt(Math.floor(u * 200), 3), color: COL.rx, label: 'echo: delayed, weak, noisy' };
      case 'lna':   return { fn: u => 0.9 * chirpFn(2, 7, -0.9)(u) + 0.2 * noiseAt(Math.floor(u * 200), 3), color: COL.rx, label: 'echo boosted (a little noise comes along)' };
      case 'mixer': return { fn: u => 0.5 * sineFn(3)(u) + 0.22 * chirpFn(9, 15)(u), color: COL.beat, label: 'TX × RX = slow beat (f_TX − f_RX) + fast sum (≈2f_c)' };
      case 'lpf':   return { fn: sineFn(3), color: COL.beat, label: 'low-pass keeps only the beat — this is the range' };
      case 'adc':   return { fn: sineFn(3), color: COL.rx, label: 'x[n]: the sampled beat, T_s = 1/f_s', stems: true };
      case 'fft':   return { fft: true, color: COL.beat, label: '|X[k]|: one peak per target → one range per peak' };
      case 'range': return { range: true, color: COL.good, label: 'R = c·T_c·f_b / 2B for every peak' };
    }
    return { fn: sineFn(3), color: COL.ink, label: '' };
  }

  let fftCacheB = { key: '', mags: null, ks: null };

  function drawProbe(t) {
    clearStage(prCtx, prW, prH);
    const info = probeSignal(S.probe);
    const r = { x: prW * 0.11, y: prH * 0.2, w: prW * 0.82, h: prH * 0.52 };

    labelText(prCtx, info.label, prW * 0.5, prH * 0.09, 10.5, COL.dim, 'center');

    if (info.range) {
      const ts = targets();
      ts.forEach((tg, i) => {
        mathText(prCtx, 'R' + (i + 1) + ' = ' + trim(tg.R) + ' m',
          prW * 0.5, prH * (0.32 + i * 0.15), 24, tg.col, 'center');
      });
      mathText(prCtx, 'R = c·T_c·f_b / 2B', prW * 0.5, prH * 0.80, 14, COL.dim, 'center');
      return;
    }

    if (info.fft) {
      drawAxes(prCtx, r, { nx: 4, ny: 2, xname: 'k', yname: '|X[k]|',
        xlabels: u => trim(u * 8) + ' MHz' });
      const ts = targets();
      const key = ts.map(tg => tg.R).join(',') + '|' + S.bw;
      if (fftCacheB.key !== key) {
        const N = 256;
        const sig = new Float64Array(N);
        const ks = ts.map(tg => Math.max(3, Math.round((fbOf(tg.R) / 8e6) * (N / 2))));
        for (let i = 0; i < N; i++) {
          let v = 0.15 * noiseAt(i, 11);
          ks.forEach((k, j) => { v += (j === 0 ? 1 : 0.7) * Math.sin((2 * Math.PI * k * i) / N + j * 1.7); });
          sig[i] = v;
        }
        fftCacheB = { key, mags: fftMagnitudes(sig), ks };
      }
      const mags = fftCacheB.mags;
      prCtx.strokeStyle = COL.beat; prCtx.lineWidth = 1.4;
      prCtx.beginPath();
      for (let i = 2; i < mags.length; i++) {
        const u = i / mags.length;
        const x = r.x + u * r.w;
        const y = r.y + r.h - Math.min(1, mags[i] * 1.2) * r.h;
        if (i === 2) prCtx.moveTo(x, y); else prCtx.lineTo(x, y);
      }
      prCtx.stroke();
      const ts2 = targets();
      fftCacheB.ks.forEach((k, i) => {
        const x = r.x + (k / mags.length) * r.w;
        const y = r.y + r.h - Math.min(1, mags[k] * 1.2) * r.h;
        glowDot(prCtx, x, y, 3.2, ts2[i] ? ts2[i].col : COL.tx);
        labelText(prCtx, 'R' + (i + 1), x, y - 13, 9.5, ts2[i] ? ts2[i].col : COL.tx, 'center');
      });
      // Nyquist edge
      labelText(prCtx, 'f_s/2', r.x + r.w - 2, r.y + r.h + 26, 9, COL.dim, 'right');
      return;
    }

    drawAxes(prCtx, r, { nx: 4, ny: 2, xname: S.probe === 'adc' ? 'n' : 't' });
    if (info.stems) {
      const N = 34;
      prCtx.strokeStyle = COL.rx; prCtx.lineWidth = 1.3;
      for (let i = 0; i < N; i++) {
        const u = i / (N - 1);
        const x = r.x + u * r.w;
        const y = r.y + r.h / 2 - info.fn(u) * (r.h / 2) * 0.86;
        prCtx.beginPath(); prCtx.moveTo(x, r.y + r.h / 2); prCtx.lineTo(x, y); prCtx.stroke();
        prCtx.fillStyle = COL.rx;
        prCtx.beginPath(); prCtx.arc(x, y, 2, 0, Math.PI * 2); prCtx.fill();
      }
      prCtx.save();
      prCtx.globalAlpha = 0.35;
      plotFn(prCtx, r, info.fn, COL.rx, 1);
      prCtx.restore();
    } else {
      plotFn(prCtx, r, u => info.fn(u + t * 0.15), info.color, 1.8);
    }

    // mixer probe: the product-to-sum identity from the video
    if (S.probe === 'mixer') {
      mathText(prCtx,
        'sin(2πf₁t)·sin(2πf₂t) = ½ cos(2π(f₁−f₂)t) − ½ cos(2π(f₁+f₂)t)',
        prW * 0.5, prH * 0.80, 13, COL.ink, 'center');
      labelText(prCtx, 'KEEP the difference — the filter dumps the sum', prW * 0.5, prH * 0.88, 9.5, COL.beat, 'center');
    }
    if (S.probe === 'adc') {
      mathText(prCtx, 'T_s = 1/f_s      f_s > 2·f_b,max (Nyquist)', prW * 0.5, prH * 0.82, 13, COL.ink, 'center');
    }
  }

  /* ---------------- click to probe ---------------- */

  function onClick(e) {
    const b = bdCanvas.getBoundingClientRect();
    const x = e.clientX - b.left, y = e.clientY - b.top;
    let best = null, bd = 1e9;
    Object.entries(rects).forEach(([id, r]) => {
      const d = Math.hypot(x - r.x, y - r.y);
      if (d < 44 && d < bd) { bd = d; best = id; }
    });
    if (best) setProbe(best);
  }

  /* ---------------- plumbing ---------------- */

  function render(t) {
    if (bdCtx) drawBD(t);
    if (prCtx) drawProbe(t);
  }

  function resize() {
    if (bdCanvas) { const f = fitCanvas(bdCanvas); bdCtx = f.ctx; bdW = f.w; bdH = f.h; }
    if (prCanvas) { const f = fitCanvas(prCanvas); prCtx = f.ctx; prW = f.w; prH = f.h; }
  }

  function init() {
    bdCanvas = document.getElementById('bd-canvas');
    prCanvas = document.getElementById('probe-canvas');
    noteEl = document.getElementById('probe-note');
    bdCanvas.addEventListener('click', onClick);
    const sub = App.hashSub;
    setProbe(sub && BLOCKS.some(b => b.id === sub) ? sub : 'mixer');
    buildControls();
    resize();
  }

  TAB_RENDER.build = render;
  TAB_RESIZE.build = resize;
  window.addEventListener('rl-resize', resize);
  init();
})();

/* ============================================================
   Tab 3 — VELOCITY & DOPPLER
   Follows video 4 ("How do automotive (FMCW) radars measure
   velocity?"): one chirp can't see motion — but the PHASE of
   the range peak rotates chirp-to-chirp by Δφ = 4π·v·Tc/λ.
   Stack M chirps (slow time), FFT along that axis, and the
   range profile becomes a Range–Doppler map.
   ============================================================ */
'use strict';

(function () {

  const S = {
    R: 30,        // m
    v: 10,        // m/s (positive = receding)
    M: 40,        // chirps per CPI (slow-time samples, as in the video)
  };
  const TC = 40e-6;       // chirp repetition [s]
  const B = 1.6e9;        // bandwidth [Hz] — the video's automotive chirp
  const MAP_RMAX = 120;   // map range axis [m]

  let sceneC, sceneX, sceneW, sceneH;
  let stackC, stackX, stackW, stackH;
  let mapC, mapX, mapW, mapH;
  let mapCache = { key: '', canvas: null };
  let refs = {};

  function alpha(hex, a) {
    const h = hex.replace('#', '');
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }

  function hexRGB(hex) {
    const h = hex.replace('#', '');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  function phys() {
    const fd = (2 * S.v) / LAMBDA;
    const dphi = 2 * Math.PI * fd * TC;         // = 4π v Tc / λ
    const vmax = LAMBDA / (4 * TC);
    const dv = LAMBDA / (2 * S.M * TC);
    const fr = (B / TC) * (2 * S.R / C0);
    const aliased = Math.abs(S.v) > vmax;
    let vShown = S.v;
    if (aliased) {
      const span = 2 * vmax;
      vShown = ((S.v + vmax) % span + span) % span - vmax;
    }
    return { fd, dphi, vmax, dv, fr, aliased, vShown };
  }

  /* ---------------- controls ---------------- */

  function buildControls() {
    const cEl = document.getElementById('vel-controls');
    cEl.innerHTML = '';
    addHeading(cEl, 'TARGET');
    addSlider(cEl, {
      label: 'Range R', min: 5, max: 80, step: 1, value: S.R,
      fmt: v => v + ' m', oninput: v => { S.R = v; refresh(); }
    });
    addSlider(cEl, {
      label: 'Velocity v', min: -30, max: 30, step: 0.5, value: S.v,
      fmt: v => (v > 0 ? '+' : '') + v + ' m/s', oninput: v => { S.v = v; refresh(); }
    });
    addSlider(cEl, {
      label: 'Chirps M', min: 4, max: 64, step: 4, value: S.M,
      fmt: v => v + '', oninput: v => { S.M = v; refresh(); }
    });
    addPresets(cEl, [
      { label: 'PARKED', onclick: () => setAll({ v: 0 }) },
      { label: 'HIGHWAY', onclick: () => setAll({ v: 22 }) },
      { label: 'TOO FAST', onclick: () => setAll({ v: 30 }) },
    ]);
    cEl.append(note(
      'One chirp alone mixes range and velocity (f_b shifts by f_d). The radar instead ' +
      'watches the PHASE of the range peak across M chirps and FFTs that slow-time axis.'));
    addHeading(cEl, 'READOUTS');
    refs = addReadouts(cEl, [
      { key: 'fd', label: 'DOPPLER f_d = 2v/λ', cls: 'rx' },
      { key: 'dphi', label: 'Δφ PER CHIRP', cls: 'rx' },
      { key: 'dv', label: 'Δv = λ/2MT_c' },
      { key: 'vmax', label: 'v_max = λ/4T_c' },
      { key: 'fr', label: 'RANGE BEAT f_r' },
      { key: 'status', label: 'STATUS' },
    ]);
    refresh();
  }

  function setAll(patch) {
    Object.assign(S, patch);
    buildControls();
  }

  function refresh() {
    const p = phys();
    const [fdv, fdu] = fmtHz(Math.abs(p.fd));
    setReadout(refs.fd, fdv, fdu);
    setReadout(refs.dphi, trim(p.dphi / Math.PI) + '·π', 'rad');
    setReadout(refs.dv, trim(p.dv), 'm/s');
    setReadout(refs.vmax, trim(p.vmax), 'm/s');
    const [frv, fru] = fmtHz(p.fr);
    setReadout(refs.fr, frv, fru);
    setReadout(refs.status, p.aliased ? 'ALIASING — v wraps!' : (S.v === 0 ? 'STATIC SCENE' : 'LOCKED'));
    refs.status.className = 'r-value ' + (p.aliased ? 'bad' : 'good');
  }

  /* ---------------- scene (top view) ---------------- */

  function drawScene(t) {
    clearStage(sceneX, sceneW, sceneH);
    const p = phys();

    const y = sceneH * 0.34;
    const xRadar = sceneW * 0.16;
    const xT = sceneW * 0.16 + sceneW * 0.68 * (S.R / 80);

    // range line
    drawWire(sceneX, xRadar, y + 52, xT, y + 52, COL.faint, 1);
    sceneX.strokeStyle = COL.faint;
    [xRadar, xT].forEach(x => {
      sceneX.beginPath(); sceneX.moveTo(x, y + 46); sceneX.lineTo(x, y + 58); sceneX.stroke();
    });
    mathText(sceneX, 'R = ' + trim(S.R) + ' m', (xRadar + xT) / 2, y + 68, 14, COL.ink, 'center');

    // ego car with radar
    drawCar(sceneX, xRadar, y, 24, COL.white);
    glowDot(sceneX, xRadar + 26, y - 4, 3, COL.tx);
    labelText(sceneX, 'RADAR', xRadar, y + 34, 9, COL.dim, 'center');

    // wave dots radar -> target (chirps)
    for (let i = 0; i < 8; i++) {
      const u = (t * 0.5 + i / 8) % 1;
      const x = xRadar + 26 + (xT - xRadar - 40) * u;
      if (x < xT - 20) {
        sceneX.fillStyle = COL.tx;
        sceneX.beginPath(); sceneX.arc(x, y - 4, 1.8, 0, Math.PI * 2); sceneX.fill();
      }
      const uu = (t * 0.5 + i / 8 + 0.5) % 1;
      const x2 = xT - 20 - (xT - xRadar - 46) * uu;
      if (x2 > xRadar + 26) {
        sceneX.fillStyle = COL.rx;
        sceneX.beginPath(); sceneX.arc(x2, y + 6, 1.8, 0, Math.PI * 2); sceneX.fill();
      }
    }

    // target car
    drawCar(sceneX, xT, y, 24, COL.white, S.v >= 0);

    // velocity arrow: red receding, cyan approaching (video convention)
    if (S.v !== 0) {
      const dir = S.v > 0 ? 1 : -1;
      const ac = S.v > 0 ? COL.bad : COL.rx;
      sceneX.strokeStyle = ac; sceneX.lineWidth = 2.4;
      const ax0 = xT, ax1 = xT + dir * (18 + Math.abs(S.v) * 1.6);
      const ay = y - 42;
      sceneX.beginPath();
      sceneX.moveTo(ax0, ay); sceneX.lineTo(ax1, ay);
      sceneX.lineTo(ax1 - dir * 8, ay - 5);
      sceneX.moveTo(ax1, ay); sceneX.lineTo(ax1 - dir * 8, ay + 5);
      sceneX.stroke();
      mathText(sceneX, 'v = ' + (S.v > 0 ? '+' : '') + S.v + ' m/s', (ax0 + ax1) / 2, ay - 14, 14, ac, 'center');
    } else {
      mathText(sceneX, 'v = 0', xT, y - 52, 14, COL.dim, 'center');
    }

    // per-chirp range shrink/grow note
    const dR = S.v * TC;
    const [drv, dru] = fmtSI(Math.abs(dR), 'm');
    labelText(sceneX, 'per chirp, range changes by only', sceneW * 0.5, sceneH * 0.74, 10.5, COL.dim, 'center');
    mathText(sceneX, 'ΔR = v·T_c = ' + drv + ' ' + dru, sceneW * 0.5, sceneH * 0.81, 16,
      Math.abs(dR) < 1e-9 ? COL.dim : COL.beat, 'center');
    labelText(sceneX, 'invisible in range — but it rotates the phase',
      sceneW * 0.5, sceneH * 0.88, 10.5, COL.dim, 'center');

    // formula footer
    mathText(sceneX, 'f_d = 2v/λ', sceneW * 0.5, sceneH * 0.96, 14, COL.rx, 'center');
  }

  /* ---------------- chirp stack (fast/slow time) ---------------- */

  function drawStack(t) {
    clearStage(stackX, stackW, stackH);
    const p = phys();

    // grid geometry
    const gx = stackW * 0.14, gw = stackW * 0.78;
    const gy = stackH * 0.08, gh = stackH * 0.52;
    const rows = S.M, cols = 32;

    labelText(stackX, 'FAST TIME →  (samples inside one chirp)', gx + gw / 2, gy + gh + 16, 9.5, COL.dim, 'center');
    stackX.save();
    stackX.translate(gx - 24, gy + gh / 2);
    stackX.rotate(-Math.PI / 2);
    labelText(stackX, 'SLOW TIME →  (chirp index m)', 0, 0, 9.5, COL.dim, 'center');
    stackX.restore();

    // which column holds the target's range peak
    const peakCol = Math.max(2, Math.min(cols - 3, Math.round((S.R / MAP_RMAX) * cols)));
    // animation: rows fill in quickly, then stay filled; the
    // "current chirp" marker keeps cycling through them
    const fillRow = Math.min(rows, Math.floor(t / 0.12) + 1);
    const curM = Math.floor(t / 0.3) % rows;

    const cw = gw / cols, ch = gh / rows;
    for (let m = 0; m < rows; m++) {
      const done = m < fillRow;
      for (let n = 0; n < cols; n++) {
        let col;
        if (!done) col = alpha(COL.grid, 0.25);
        else if (n === peakCol) col = alpha(COL.rx, 0.85);
        else if (Math.abs(n - peakCol) === 1) col = alpha(COL.rx, 0.35);
        else col = alpha(COL.rx, 0.07 + 0.05 * Math.abs(noiseAt(m * 64 + n, 5)));
        stackX.fillStyle = col;
        stackX.fillRect(gx + n * cw + 0.5, gy + m * ch + 0.5, cw - 1, ch - 1);
      }
      // phasor in the peak column: rotates by m·Δφ
      if (done) {
        const cxp = gx + peakCol * cw + cw / 2;
        const cyp = gy + m * ch + ch / 2;
        const ang = -m * p.dphi;
        stackX.strokeStyle = COL.tx; stackX.lineWidth = 1.6;
        const rr = Math.min(cw, ch) * 0.42;
        stackX.beginPath();
        stackX.moveTo(cxp, cyp);
        stackX.lineTo(cxp + Math.cos(ang) * rr, cyp + Math.sin(ang) * rr);
        stackX.stroke();
        stackX.fillStyle = COL.tx;
        stackX.beginPath(); stackX.arc(cxp + Math.cos(ang) * rr, cyp + Math.sin(ang) * rr, 1.6, 0, Math.PI * 2); stackX.fill();
      }
    }
    // frame
    stackX.strokeStyle = COL.axisTick; stackX.lineWidth = 1.1;
    stackX.strokeRect(gx, gy, gw, gh);
    labelText(stackX, 'range peak', gx + peakCol * cw + cw / 2, gy - 8, 9.5, COL.rx, 'center');

    // current chirp phase wheel
    const m = curM;
    const wx = stackW * 0.28, wy = stackH * 0.8, wr = stackH * 0.1;
    stackX.strokeStyle = COL.axisTick; stackX.lineWidth = 1.2;
    stackX.beginPath(); stackX.arc(wx, wy, wr, 0, Math.PI * 2); stackX.stroke();
    const ang = -m * p.dphi;
    stackX.strokeStyle = COL.tx; stackX.lineWidth = 2;
    stackX.beginPath(); stackX.moveTo(wx, wy);
    stackX.lineTo(wx + Math.cos(ang) * wr, wy + Math.sin(ang) * wr); stackX.stroke();
    glowDot(stackX, wx + Math.cos(ang) * wr, wy + Math.sin(ang) * wr, 3, COL.tx);
    labelText(stackX, 'chirp m = ' + m, wx, wy + wr + 14, 9.5, COL.dim, 'center');

    mathText(stackX, 'φ_m = φ₀ + m·Δφ', stackW * 0.62, stackH * 0.74, 15, COL.ink, 'center');
    mathText(stackX, 'Δφ = 4π·v·T_c/λ = ' + trim(p.dphi / Math.PI) + 'π', stackW * 0.62, stackH * 0.82, 15, COL.tx, 'center');
    labelText(stackX, 'same range bin, rotating phase → motion', stackW * 0.62, stackH * 0.9, 10, COL.dim, 'center');
  }

  /* ---------------- range-doppler map ---------------- */

  function buildMap() {
    const p = phys();
    const nx = 72, ny = 72;
    const off = document.createElement('canvas');
    off.width = nx; off.height = ny;
    const octx = off.getContext('2d');
    const img = octx.createImageData(nx, ny);

    const Rt = S.R, vt = p.vShown;
    const sigR = 1.6, sigV = Math.max(1.2, (p.dv / (2 * p.vmax)) * ny * 0.7);
    const ix0 = (Rt / MAP_RMAX) * nx;
    const iy0 = (0.5 - vt / (2 * p.vmax)) * ny;

    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        const dx = (ix - ix0) / sigR;
        const dy = (iy - iy0) / sigV;
        let m = Math.exp(-(dx * dx + dy * dy));
        // faint range sidelobes
        m += 0.12 * Math.exp(-dy * dy) * Math.abs(Math.sin((ix - ix0) * 1.9)) / (1 + Math.abs(ix - ix0) * 0.7);
        m += 0.05 * Math.abs(noiseAt(ix * 131 + iy * 17, 9));
        m = Math.min(1, m);
        // colormap: stage -> rx -> tx (theme aware)
        const idx = (iy * nx + ix) * 4;
        const cA = COL.mapBase, cB = hexRGB(COL.rx), cC = hexRGB(COL.tx);
        let r, g, b;
        if (m < 0.45) {
          const u = m / 0.45;
          r = cA[0] + (cB[0] - cA[0]) * u; g = cA[1] + (cB[1] - cA[1]) * u; b = cA[2] + (cB[2] - cA[2]) * u;
        } else {
          const u = (m - 0.45) / 0.55;
          r = cB[0] + (cC[0] - cB[0]) * u; g = cB[1] + (cC[1] - cB[1]) * u; b = cB[2] + (cC[2] - cB[2]) * u;
        }
        img.data[idx] = r; img.data[idx + 1] = g; img.data[idx + 2] = b; img.data[idx + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);
    return { canvas: off, ix0, iy0, nx, ny };
  }

  function drawMap() {
    clearStage(mapX, mapW, mapH);
    const p = phys();
    const key = [S.R, S.v, S.M].join('|');
    if (mapCache.key !== key) {
      mapCache = { key, ...buildMap() };
    }
    const r = { x: mapW * 0.16, y: mapH * 0.1, w: mapW * 0.74, h: mapH * 0.62 };

    mapX.imageSmoothingEnabled = false;
    mapX.drawImage(mapCache.canvas, r.x, r.y, r.w, r.h);

    // axes
    drawAxes(mapX, r, {
      nx: 4, ny: 4,
      xlabels: u => trim(u * MAP_RMAX) + ' m',
      ylabels: u => trim((u - 0.5) * 2 * p.vmax),
    });
    mathText(mapX, 'R', r.x + r.w + 6, r.y + r.h + 2, 13, COL.ink);
    mathText(mapX, 'v', r.x - 12, r.y - 10, 13, COL.ink, 'center');

    // crosshair on the blob
    const bx = r.x + (mapCache.ix0 / mapCache.nx) * r.w;
    const by = r.y + (mapCache.iy0 / mapCache.ny) * r.h;
    mapX.strokeStyle = COL.tx; mapX.lineWidth = 1;
    mapX.setLineDash([3, 4]);
    mapX.beginPath();
    mapX.moveTo(bx, r.y); mapX.lineTo(bx, r.y + r.h);
    mapX.moveTo(r.x, by); mapX.lineTo(r.x + r.w, by);
    mapX.stroke();
    mapX.setLineDash([]);

    mathText(mapX, 'R = ' + trim(S.R) + ' m', bx, r.y + r.h + 26, 13, COL.tx, 'center');
    mathText(mapX, 'v = ' + trim(p.vShown, 3) + ' m/s' + (p.aliased ? '  (wrapped!)' : ''),
      bx, r.y - 18, 13, p.aliased ? COL.bad : COL.tx, 'center');

    // 2D FFT recipe strip
    const ry = r.y + r.h + 52;
    labelText(mapX, 'FFT ALONG SLOW TIME  →  ONE BLOB PER TARGET', r.x + r.w / 2, ry, 9.5, COL.dim, 'center');
    mathText(mapX, 'range_doppler = |FFT2(CPI)|', r.x + r.w / 2, ry + 22, 13, COL.rx, 'center');
    if (p.aliased) {
      labelText(mapX, '|v| > v_max: velocity folds around — raise chirp rate or M',
        r.x + r.w / 2, ry + 46, 10, COL.bad, 'center');
    } else {
      labelText(mapX, 'position across R comes from f_b · across v from Δφ',
        r.x + r.w / 2, ry + 46, 10, COL.dim, 'center');
    }
  }

  /* ---------------- plumbing ---------------- */

  function render(t) {
    if (sceneX) drawScene(t);
    if (stackX) drawStack(t);
    if (mapX) drawMap(t);
  }

  function resize() {
    if (sceneC) { const f = fitCanvas(sceneC); sceneX = f.ctx; sceneW = f.w; sceneH = f.h; }
    if (stackC) { const f = fitCanvas(stackC); stackX = f.ctx; stackW = f.w; stackH = f.h; }
    if (mapC) { const f = fitCanvas(mapC); mapX = f.ctx; mapW = f.w; mapH = f.h; }
  }

  function init() {
    sceneC = document.getElementById('vel-scene');
    stackC = document.getElementById('vel-stack');
    mapC = document.getElementById('vel-map');
    buildControls();
    resize();
  }

  TAB_RENDER.velocity = render;
  TAB_RESIZE.velocity = resize;
  window.addEventListener('rl-resize', resize);
  init();
})();

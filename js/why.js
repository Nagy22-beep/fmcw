/* ============================================================
   Tab 1 — WHY FMCW?
   Follows video 1 ("What is FMCW Radar and why is it
   useful?") step by step:
     1 PULSED   — round-trip timing works (R = c·t0/2), but
                  duty cycle forces brutal peak power, and the
                  receiver is blind while transmitting.
     2 CW       — always on: tiny average power, no blind
                  zone, Doppler gives velocity — but no
                  timing marks, so range is gone (R = ?).
     3 MODULATE — "what if we change the frequency with
                  time?" — no modulation / triangular / FSK /
                  sawtooth (LFM).
     4 FMCW     — the LFM chirp puts timing marks back in:
                  f_beat = f_TX - f_RX  =>  R = c·Tc·f_b/2B.
   ============================================================ */
'use strict';

(function () {

  const STAGES = [
    'PULSED RADAR — TIMING WORKS, POWER HURTS',
    'CONTINUOUS WAVE — CHEAP, BUT R = ?',
    'MODULATION — PUT TIMING MARKS IN THE FREQUENCY',
    'FMCW — SAWTOOTH LFM: RANGE FROM A FREQUENCY',
  ];
  const N_STAGES = 4;

  /* ---------------- state ---------------- */

  const S = {
    stage: 0,
    // pulsed
    pRange: 150,      // m
    pPower: 50,       // kW peak
    pDuty: 1,        // % duty cycle
    // cw
    cRange: 40,       // m
    cVel: 5,          // m/s target velocity
    // modulation gallery
    modSel: 3,        // 0 none, 1 triangular, 2 FSK, 3 sawtooth
    // fmcw
    fRange: 80,       // m
    fBw: 300,         // MHz
    fTc: 60,          // µs
  };

  const PRF = 10000;         // pulsed PRF [Hz] (fixed, didactic)
  const T_REC = 0;           // recovery time folded into tau for the demo

  let canvas, ctx, W, H;
  let verdictEl, controlsEl, captionEl;
  let refs = {};

  /* ---------------- derived physics ---------------- */

  function pulsedPhysics() {
    const duty = S.pDuty / 100;
    const tau = duty / PRF;                       // pulse width from duty
    const t0 = (2 * S.pRange) / C0;               // round-trip delay
    const rmin = (C0 * (tau + T_REC)) / 2;        // blind range
    const rmax = C0 / (2 * PRF);                  // unambiguous range
    const pav = S.pPower * 1e3 * duty;            // average power
    return { duty, tau, t0, rmin, rmax, pav, blind: S.pRange < rmin };
  }

  function cwPhysics() {
    const phase = ((4 * Math.PI * S.cRange) / LAMBDA) % (2 * Math.PI);
    const fd = 2 * S.cVel / LAMBDA;               // Doppler shift
    return { phase, fd };
  }

  function fmcwPhysics() {
    const B = S.fBw * 1e6;
    const Tc = S.fTc * 1e-6;
    const slope = B / Tc;                          // chirp slope µ [Hz/s]
    const tau = (2 * S.fRange) / C0;
    const fb = slope * tau;                        // beat frequency
    return { B, Tc, slope, tau, fb, res: C0 / (2 * B) };
  }

  /* ---------------- controls ---------------- */

  function buildControls() {
    controlsEl.innerHTML = '';
    const colA = el('div', 'ctl-col');
    const colB = el('div', 'ctl-col');
    controlsEl.append(colA, colB);

    if (S.stage === 0) {
      addHeading(colA, 'TARGET');
      addSlider(colA, {
        label: 'Range R', min: 10, max: 500, step: 1, value: S.pRange,
        fmt: v => v + ' m', oninput: v => { S.pRange = v; refresh(); }
      });
      addHeading(colA, 'TRANSMITTER');
      addSlider(colA, {
        label: 'Peak power', min: 1, max: 1000, step: 1, value: S.pPower,
        fmt: v => v + ' kW', oninput: v => { S.pPower = v; refresh(); }
      });
      addSlider(colA, {
        label: 'Duty cycle t_on/(t_on+t_off)', min: 0.1, max: 20, step: 0.1, value: S.pDuty,
        fmt: v => v + ' %', oninput: v => { S.pDuty = v; refresh(); }
      });
      addHeading(colB, 'WHAT THE RADAR SEES');
      refs = addReadouts(colB, [
        { key: 't0', label: 'ROUND-TRIP t₀' },
        { key: 'avg', label: 'AVG POWER = PEAK·DUTY', cls: 'bad' },
        { key: 'rmin', label: 'BLIND < c·τ/2', cls: 'bad' },
        { key: 'status', label: 'STATUS' },
      ]);
    } else if (S.stage === 1) {
      addHeading(colA, 'TARGET');
      addSlider(colA, {
        label: 'Range R', min: 1, max: 100, step: 0.5, value: S.cRange,
        fmt: v => v + ' m', oninput: v => { S.cRange = v; refresh(); }
      });
      addSlider(colA, {
        label: 'Velocity v', min: -10, max: 10, step: 0.5, value: S.cVel,
        fmt: v => (v > 0 ? '+' : '') + v + ' m/s', oninput: v => { S.cVel = v; refresh(); }
      });
      addHeading(colA, 'TRY IT');
      colA.append(note(
        'CW is always on, so average power = transmit power (~2 W, cheap) and it ' +
        'never goes blind. Doppler shift f_d = 2v/λ gives velocity. But the wave ' +
        'carries no timing mark — slide the range and only the phase spins. R is gone.'));
      addHeading(colB, 'WHAT THE RADAR SEES');
      refs = addReadouts(colB, [
        { key: 'fd', label: 'DOPPLER f_d = 2v/λ', cls: 'rx' },
        { key: 'v', label: 'VELOCITY ✓', cls: 'good' },
        { key: 'power', label: 'TX POWER', cls: 'good' },
        { key: 'r', label: 'RANGE', cls: 'bad' },
      ]);
    } else if (S.stage === 2) {
      addHeading(colA, 'PICK A MODULATION f(t)');
      addPresets(colA, [
        { label: 'NONE', onclick: () => setMod(0) },
        { label: 'TRIANGULAR', onclick: () => setMod(1) },
        { label: 'FSK', onclick: () => setMod(2) },
        { label: 'SAWTOOTH', onclick: () => setMod(3) },
      ]);
      colA.append(note(
        'CW failed because a constant frequency carries no time reference. So change ' +
        'the frequency with time. Triangular and FSK also work, but the sawtooth — ' +
        'linear frequency modulation (LFM) — is the simplest to generate and to ' +
        'process: the TX/RX frequency gap is the same at every instant.'));
      addHeading(colB, 'WHY SAWTOOTH (LFM)');
      refs = addReadouts(colB, [
        { key: 'm1', label: 'CONSTANT GAP f_b', cls: 'good' },
        { key: 'm2', label: 'EASY TO GENERATE', cls: 'good' },
        { key: 'm3', label: 'ONE FFT → RANGE', cls: 'good' },
        { key: 'm4', label: 'USED IN CARS', cls: 'good' },
      ]);
    } else {
      addHeading(colA, 'TARGET & CHIRP');
      addSlider(colA, {
        label: 'Range R', min: 5, max: 200, step: 1, value: S.fRange,
        fmt: v => v + ' m', oninput: v => { S.fRange = v; refresh(); }
      });
      addSlider(colA, {
        label: 'Bandwidth B', min: 50, max: 500, step: 10, value: S.fBw,
        fmt: v => v + ' MHz', oninput: v => { S.fBw = v; refresh(); }
      });
      addSlider(colA, {
        label: 'Chirp time T_c', min: 20, max: 100, step: 5, value: S.fTc,
        fmt: v => v + ' µs', oninput: v => { S.fTc = v; refresh(); }
      });
      addHeading(colB, 'WHAT THE RADAR SEES');
      refs = addReadouts(colB, [
        { key: 'fb', label: 'BEAT f_b = f_TX−f_RX', cls: 'rx' },
        { key: 'r', label: 'R = c·T_c·f_b/2B', cls: 'good' },
        { key: 'res', label: 'RESOLUTION c/2B' },
        { key: 'power', label: 'TX POWER', cls: 'good' },
      ]);
    }
    refresh();
  }

  function setMod(i) {
    S.modSel = i;
    refresh();
  }

  function refresh() {
    if (S.stage === 0) {
      const p = pulsedPhysics();
      const [t0v, t0u] = fmtSI(p.t0, 's');
      setReadout(refs.t0, t0v, t0u);
      const [av, au] = fmtSI(p.pav, 'W');
      setReadout(refs.avg, av, au);
      setReadout(refs.rmin, trim(p.rmin), 'm');
      setReadout(refs.status, p.blind ? 'DEAF — echo buried' : 'CLEAR');
      refs.status.className = 'r-value ' + (p.blind ? 'bad' : 'good');
    } else if (S.stage === 1) {
      const p = cwPhysics();
      const [fv, fu] = fmtHz(Math.abs(p.fd));
      setReadout(refs.fd, fv, fu);
      setReadout(refs.v, (S.cVel > 0 ? '+' : '') + trim(S.cVel), 'm/s');
      setReadout(refs.power, '~2', 'W');
      setReadout(refs.r, '?');
    } else if (S.stage === 2) {
      const names = ['NONE', 'TRIANGULAR', 'FSK', 'SAWTOOTH (LFM)'];
      const ok = S.modSel === 3;
      setReadout(refs.m1, ok ? 'YES' : 'no');
      setReadout(refs.m2, S.modSel >= 2 ? 'YES' : '~');
      setReadout(refs.m3, ok ? 'YES' : (S.modSel === 1 ? '2 FFTs' : 'no'));
      setReadout(refs.m4, names[S.modSel]);
    } else {
      const p = fmcwPhysics();
      const [fv, fu] = fmtHz(p.fb);
      setReadout(refs.fb, fv, fu);
      setReadout(refs.r, trim(S.fRange), 'm');
      setReadout(refs.res, trim(p.res), 'm');
      setReadout(refs.power, '~2', 'W');
    }
  }

  /* ---------------- verdict card ---------------- */

  function buildVerdict() {
    verdictEl.innerHTML = '';
    const rows = {
      0: [
        ['h4', 'PULSED — THE VERDICT'],
        ['good', 'Range works: R = c·t₀/2'],
        ['bad',  'Low duty → P_avg tiny unless P_peak huge'],
        ['bad',  'Huge peak power → big, hot, expensive'],
        ['bad',  'Blind while transmitting: R_min = c·τ/2'],
      ],
      1: [
        ['h4', 'CW — THE VERDICT'],
        ['good', 'Duty = 100% → ~2 W is enough: small, cheap'],
        ['good', 'Always listening — no blind zone'],
        ['good', 'Velocity from Doppler: f_d = 2v/λ'],
        ['bad',  'No timing marks → cannot measure range'],
      ],
      2: [
        ['h4', 'MODULATION — THE IDEA'],
        ['good', 'f(t) makes frequency a time stamp'],
        ['good', 'Sawtooth LFM: gap f_b is constant'],
        ['bad',  'No modulation → no range (still CW)'],
      ],
      3: [
        ['h4', 'FMCW — THE VERDICT'],
        ['good', 'Low power, small, cheap (like CW)'],
        ['good', 'No blind zone (TX and RX together)'],
        ['good', 'Range back: f_b ∝ R (timing via frequency)'],
        ['good', 'Resolution c/2B — set by B, not pulse width'],
      ],
    }[S.stage];
    rows.forEach(([k, txt]) => {
      if (k === 'h4') { verdictEl.append(el('h4', null, txt)); return; }
      const line = el('div', 'verdict-line');
      line.append(el('span', 'dot ' + k));
      line.append(el('span', null, txt));
      verdictEl.append(line);
    });
  }

  /* ================= PULSED stage drawing =================
     Top view (pulses out and back, blind zone) over a TX/RX
     timeline with the duty-cycle brace, and a power panel
     showing why average power forces peak power up.         */

  function drawPulsed(t) {
    const p = pulsedPhysics();
    const topH = H * 0.46;

    /* --- top view --- */
    const x0 = W * 0.12;
    const x1 = W * 0.90;
    const yMid = topH * 0.60;
    const tx = x0 + (x1 - x0) * (S.pRange / 500);

    drawWire(ctx, x0, topH * 0.86, x1 + 20, topH * 0.86, COL.faint, 1);
    labelText(ctx, '0', x0, topH * 0.86 + 12, 9.5, COL.dim, 'center');
    labelText(ctx, '500 m', x1, topH * 0.86 + 12, 9.5, COL.dim, 'center');
    labelText(ctx, 'TOP VIEW', x0, topH * 0.10, 9.5, COL.dim);

    // blind zone (R_min = c·(τ + t_recovery)/2; video 2: τ≈1 µs → 150 m)
    const blindX = x0 + (x1 - x0) * Math.min(1, p.rmin / 500);
    ctx.fillStyle = COL.blindFill;
    ctx.fillRect(x0, topH * 0.16, blindX - x0, topH * 0.70);
    ctx.strokeStyle = COL.bad; ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(blindX, topH * 0.16); ctx.lineTo(blindX, topH * 0.86); ctx.stroke();
    ctx.setLineDash([]);
    labelText(ctx, 'BLIND < c·τ/2 = ' + trim(p.rmin) + ' m', Math.min((x0 + blindX) / 2 + 40, x0 + 130), topH * 0.22, 9.5, COL.bad, 'center');

    // radar tower + hardware box scaled by peak power
    drawAntennaTower(ctx, x0, yMid - 30, 24);
    const boxS = 14 + 30 * Math.cbrt(S.pPower / 1000);
    ctx.strokeStyle = COL.dim; ctx.lineWidth = 1.5;
    ctx.strokeRect(x0 - boxS / 2, yMid + 26, boxS, boxS * 0.75);
    labelText(ctx, 'RF', x0, yMid + 26 + boxS * 0.36, 9, COL.dim, 'center');
    labelText(ctx, trim(S.pPower) + ' kW peak', x0, yMid + 34 + boxS * 0.75, 9.5,
      S.pPower > 300 ? COL.bad : COL.dim, 'center');

    // target
    drawCar(ctx, tx, yMid - 14, 20, COL.white, true);
    if (p.blind) {
      ctx.strokeStyle = COL.bad; ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(tx - 13, yMid - 40); ctx.lineTo(tx + 13, yMid - 16);
      ctx.moveTo(tx + 13, yMid - 40); ctx.lineTo(tx - 13, yMid - 16);
      ctx.stroke();
    }

    // travelling pulses
    const speed = (x1 - x0) / 1.1;
    const outT = (tx - x0) / speed;
    const period = 2 * outT + 0.9;
    for (let i = 0; i < 3; i++) {
      const pt = (t + (i * period) / 3) % period;
      let px, col;
      if (pt < outT) { px = x0 + pt * speed; col = COL.tx; }
      else if (pt < 2 * outT) { px = tx - (pt - outT) * speed; col = COL.rx; }
      else continue;
      if (px < x0 - 6) continue;
      ctx.strokeStyle = col; ctx.lineWidth = 2;
      ctx.beginPath();
      for (let k = 0; k <= 20; k++) {
        const u = k / 20;
        const xx = px - u * 24;
        const yy = yMid - 14 + Math.sin(u * Math.PI * 4) * 6.5 * (1 - u);
        if (k === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
      }
      ctx.stroke();
    }
    // transmitting indicator: deaf while on
    const txDutyFrac = Math.min(0.5, p.duty * 3);
    if ((t % 1) < txDutyFrac) {
      glowDot(ctx, x0, yMid - 46, 5, COL.tx);
      labelText(ctx, 'TX ON — RECEIVER DEAF', x0 + 16, yMid - 46, 9.5, COL.tx);
    }

    /* --- TX/RX timeline with duty-cycle braces --- */
    const r = { x: W * 0.08, y: topH + 40, w: W * 0.52, h: H - topH - 88 };
    drawAxes(ctx, r, { nx: 4, ny: 2, xname: 't' });
    const txY = r.y + r.h * 0.30, rxY = r.y + r.h * 0.74;
    const onFrac = 0.02 + p.duty / 100 * 0.4;   // drawn pulse width
    const pwPx = onFrac * r.w;

    ctx.strokeStyle = COL.tx; ctx.lineWidth = 2;
    for (let i = 0; i < 2; i++) {
      const px = r.x + (0.06 + i * 0.5) * r.w;
      ctx.strokeRect(px, txY - 15, pwPx, 15);
    }
    labelText(ctx, 'TX', r.x + 6, txY - 7, 10, COL.tx);
    // echo
    const echoAt = Math.min(0.92, 0.06 + (S.pRange / 500) * 0.8);
    const ex = r.x + echoAt * r.w;
    ctx.strokeStyle = p.blind ? COL.bad : COL.rx;
    ctx.lineWidth = 2;
    ctx.strokeRect(ex, rxY - 9, pwPx, 9);
    labelText(ctx, 'RX', r.x + 6, rxY - 4, 10, COL.rx);

    // t0 arrow TX->echo
    const ax1 = r.x + 0.06 * r.w + pwPx * 0.5;
    ctx.strokeStyle = COL.ink; ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(ax1, txY + 6); ctx.lineTo(ax1, rxY - 22);
    ctx.lineTo(ex + pwPx * 0.5, rxY - 22); ctx.lineTo(ex + pwPx * 0.5, rxY - 12);
    ctx.stroke();
    mathText(ctx, 't₀', (ax1 + ex) / 2, rxY - 32, 14, COL.ink, 'center');
    mathText(ctx, 'R = c·t₀ / 2', r.x + 6, r.y + 10, 14, COL.tx);

    // duty brace: t_on vs whole period
    const by = r.y + r.h - 2;
    ctx.strokeStyle = COL.dim; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(r.x + 0.06 * r.w, by); ctx.lineTo(r.x + 0.06 * r.w + pwPx, by); ctx.stroke();
    labelText(ctx, 't_on', r.x + 0.06 * r.w + pwPx / 2, by + 10, 9, COL.tx, 'center');
    ctx.beginPath();
    ctx.moveTo(r.x + 0.06 * r.w + pwPx, by); ctx.lineTo(r.x + 0.56 * r.w, by); ctx.stroke();
    labelText(ctx, 't_off (waiting)', r.x + (0.06 + 0.56) / 2 * r.w + pwPx / 2, by + 10, 9, COL.dim, 'center');
    mathText(ctx, 'duty = t_on/(t_on+t_off) = ' + S.pDuty + '%', r.x + r.w - 6, r.y + 10, 12.5, COL.dim, 'right');
    if (p.blind) labelText(ctx, 'ECHO ARRIVES WHILE STILL TRANSMITTING', r.x + r.w / 2, r.y - 12, 9.5, COL.bad, 'center');

    /* --- power panel: required peak vs duty ---
       P_avg = P_peak · duty, so holding a useful average
       (60 W here) forces the peak up as duty shrinks.      */
    const px0 = W * 0.66, pw2 = W * 0.30;
    const py0 = topH + 40, ph2 = H - topH - 88;
    labelText(ctx, 'THE POWER PROBLEM', px0 + pw2 / 2, py0 - 12, 9.5, COL.dim, 'center');
    labelText(ctx, 'echo power ∝ 1/R² each way — average power must stay up', px0 + pw2 / 2, py0 + 2, 9, COL.dim, 'center');

    const pr = { x: px0 + 36, y: py0 + 16, w: pw2 - 50, h: ph2 * 0.50 };
    drawAxes(ctx, pr, { nx: 2, ny: 1, xname: 'duty' });
    const dutyAxisMax = 0.20;
    const pMax = 60000;
    ctx.strokeStyle = COL.bad; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= 100; i++) {
      const d = 0.001 + (dutyAxisMax - 0.001) * (i / 100);
      const preq = Math.min(pMax, 60 / d);
      const x = pr.x + (d / dutyAxisMax) * pr.w;
      const y = pr.y + pr.h - (preq / pMax) * pr.h;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    // operating point
    const dNow = p.duty;
    const pReqClamped = Math.min(pMax, 60 / dNow);
    const dx = pr.x + (Math.min(dutyAxisMax, dNow) / dutyAxisMax) * pr.w;
    const dy = pr.y + pr.h - (pReqClamped / pMax) * pr.h;
    glowDot(ctx, dx, dy, 3.4, COL.bad);
    const [rqv, rqu] = fmtSI(60 / dNow, 'W');
    labelText(ctx, 'duty ' + trim(dNow * 100) + '% needs ' + rqv + ' ' + rqu + ' peak',
      Math.min(dx + 84, pr.x + pr.w - 10), dy - 10, 9, COL.bad, 'center');
    labelText(ctx, '60 kW', pr.x - 6, pr.y + 4, 8.5, COL.dim, 'right');
    labelText(ctx, '0', pr.x - 6, pr.y + pr.h, 8.5, COL.dim, 'right');
    labelText(ctx, '0%', pr.x, pr.y + pr.h + 14, 8.5, COL.dim, 'center');
    labelText(ctx, '20%', pr.x + pr.w, pr.y + pr.h + 14, 8.5, COL.dim, 'center');

    mathText(ctx, 'P_avg = P_peak · duty', px0 + pw2 / 2, pr.y + pr.h + 34, 13, COL.ink, 'center');
    const ok = p.pav >= 60;
    const [av2, au2] = fmtSI(p.pav, 'W');
    labelText(ctx,
      ok ? ('your average = ' + av2 + ' ' + au2 + ' ≥ 60 W desired')
         : ('your average = ' + av2 + ' ' + au2 + ' < 60 W desired — raise peak: size, heat, cost'),
      px0 + pw2 / 2, pr.y + pr.h + 52, 9.5, ok ? COL.good : COL.bad, 'center');
  }

  /* ================= CW stage drawing =================
     Always-on waves, Doppler spectrum proves velocity,
     phase wheel spins — but R = ? blinks: no timing.      */

  function drawCW(t) {
    const p = cwPhysics();
    const topH = H * 0.46;
    const x0 = W * 0.12, x1 = W * 0.90;
    const yMid = topH * 0.58;
    const tx = x0 + (x1 - x0) * (S.cRange / 100);

    drawWire(ctx, x0, topH * 0.86, x1 + 20, topH * 0.86, COL.faint, 1);
    labelText(ctx, '0', x0, topH * 0.86 + 12, 9.5, COL.dim, 'center');
    labelText(ctx, '100 m', x1, topH * 0.86 + 12, 9.5, COL.dim, 'center');

    drawAntennaTower(ctx, x0, yMid - 30, 24);
    // tiny cheap box: duty 100% means ~2 W is enough
    ctx.strokeStyle = COL.dim; ctx.lineWidth = 1.5;
    ctx.strokeRect(x0 - 9, yMid + 26, 18, 14);
    labelText(ctx, 'RF', x0, yMid + 33, 8, COL.dim, 'center');
    labelText(ctx, '~2 W · small · cheap', x0, yMid + 52, 9.5, COL.good, 'center');

    drawCar(ctx, tx, yMid - 14, 20, COL.white, true);

    // continuous waves both ways
    const speed = (x1 - x0) / 1.1;
    for (let i = 0; i < 26; i++) {
      const px = x0 + ((t * speed + i * 34) % (x1 - x0));
      if (px <= tx) {
        ctx.fillStyle = COL.tx;
        ctx.beginPath(); ctx.arc(px, yMid - 14 + Math.sin(px * 0.22) * 6, 2, 0, Math.PI * 2); ctx.fill();
      }
      const qx = tx - ((t * speed + i * 34) % (x1 - x0));
      if (qx > x0 + 4) {
        ctx.fillStyle = COL.rx;
        ctx.beginPath(); ctx.arc(qx, yMid + 6 + Math.sin(qx * 0.22) * 6, 2, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Doppler spectrum mini-plot: f_d spike → velocity works
    const sx = W * 0.70, sy = topH * 0.16, sw = W * 0.24, sh = topH * 0.30;
    drawAxes(ctx, { x: sx, y: sy, w: sw, h: sh }, { nx: 2, ny: 1, xname: 'f' });
    labelText(ctx, 'DOPPLER SPECTRUM', sx + sw / 2, sy - 10, 9, COL.dim, 'center');
    if (S.cVel !== 0) {
      const u = 0.5 + 0.42 * (S.cVel / 10);
      const pxp = sx + u * sw;
      ctx.strokeStyle = COL.rx; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(pxp, sy + sh); ctx.lineTo(pxp, sy + sh * 0.15); ctx.stroke();
      glowDot(ctx, pxp, sy + sh * 0.15, 3, COL.rx);
      const [fv, fu] = fmtHz(Math.abs(p.fd));
      labelText(ctx, 'f_d = ' + fv + ' ' + fu, pxp, sy + sh * 0.15 - 12, 9, COL.rx, 'center');
      labelText(ctx, 'v ✓', sx + sw - 4, sy + sh + 26, 10, COL.good, 'right');
    } else {
      labelText(ctx, 'v = 0 → no shift', sx + sw / 2, sy + sh / 2, 9.5, COL.dim, 'center');
    }

    // phase wheel: spins with range, repeats every λ/2 ≈ 2 mm
    const wx = W * 0.33, wy = topH * 0.26, wr = 36;
    ctx.strokeStyle = COL.axisTick; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(wx, wy, wr, 0, Math.PI * 2); ctx.stroke();
    const ang = -p.phase;
    ctx.strokeStyle = COL.rx; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(wx, wy); ctx.lineTo(wx + Math.cos(ang) * wr, wy + Math.sin(ang) * wr); ctx.stroke();
    glowDot(ctx, wx + Math.cos(ang) * wr, wy + Math.sin(ang) * wr, 3.2, COL.rx);
    mathText(ctx, 'Δφ', wx, wy - wr - 12, 13, COL.rx, 'center');
    labelText(ctx, 'PHASE ONLY', wx, wy + wr + 12, 8.5, COL.dim, 'center');
    labelText(ctx, 'repeats every λ/2 ≈ 2 mm', wx, wy + wr + 24, 8.5, COL.dim, 'center');

    // R = ? blinking
    if ((t % 1.2) < 0.85) {
      mathText(ctx, 'R = ?', W * 0.48, topH * 0.20, 26, COL.bad, 'center');
    }
    labelText(ctx, 'no timing marks on a constant wave', W * 0.48, topH * 0.20 + 24, 9.5, COL.dim, 'center');

    /* --- waveform strip --- */
    const r = { x: W * 0.12, y: topH + 36, w: W * 0.76, h: H - topH - 80 };
    drawAxes(ctx, r, { nx: 4, ny: 2, xname: 't' });
    plotFn(ctx, { x: r.x, y: r.y + 6, w: r.w, h: r.h * 0.42 }, sineFn(6, t * 3), COL.tx, 1.8);
    plotFn(ctx, { x: r.x, y: r.y + r.h * 0.5, w: r.w, h: r.h * 0.42 }, sineFn(6, t * 3 - p.phase), COL.rx, 1.8);
    labelText(ctx, 'TX (always on, ~2 W)', r.x + r.w - 4, r.y + 14, 9.5, COL.tx, 'right');
    labelText(ctx, 'RX (always listening)', r.x + r.w - 4, r.y + r.h * 0.5 + 14, 9.5, COL.rx, 'right');
    mathText(ctx, 'same frequency, no marks → round-trip time = ?', r.x + 6, r.y + 12, 12.5, COL.ink);
  }

  /* ================= MODULATION stage drawing =================
     The video's pivot: "what if we changed the frequency
     with time?" — a gallery of f(t) shapes.                  */

  function drawModulation(t) {
    const names = ['NO MODULATION', 'TRIANGULAR', 'FREQUENCY SHIFT KEYING (FSK)', 'SAWTOOTH — LFM'];
    const notes = [
      'constant f → this is just CW → no range',
      'up then down — works, needs both slopes',
      'frequency hops in steps — works, more complex',
      'linear ramp — gap f_b constant → one FFT gives range',
    ];
    const cols = [COL.dim, COL.rx, COL.beat, COL.tx];

    const gx = W * 0.06, gw = W * 0.21, gy = H * 0.10, gh = H * 0.34;

    for (let i = 0; i < 4; i++) {
      const x = gx + i * (gw + W * 0.025);
      const sel = i === S.modSel;
      // card
      ctx.strokeStyle = sel ? COL.tx : COL.line;
      ctx.lineWidth = sel ? 2.2 : 1.2;
      ctx.fillStyle = sel ? COL.blockSel : COL.blockFill;
      ctx.beginPath(); ctx.roundRect(x, gy, gw, gh + 74, 10); ctx.fill(); ctx.stroke();

      labelText(ctx, names[i], x + gw / 2, gy + 16, 9.5, sel ? COL.tx : COL.dim, 'center');

      // f-t mini axes
      const r = { x: x + 26, y: gy + 34, w: gw - 40, h: gh - 46 };
      drawAxes(ctx, r, { nx: 2, ny: 1, xname: 't', yname: 'f' });
      ctx.strokeStyle = cols[i]; ctx.lineWidth = 2.2;
      ctx.beginPath();
      if (i === 0) {                       // none
        ctx.moveTo(r.x, r.y + r.h * 0.5); ctx.lineTo(r.x + r.w, r.y + r.h * 0.5);
      } else if (i === 1) {                // triangular
        ctx.moveTo(r.x, r.y + r.h);
        ctx.lineTo(r.x + r.w / 2, r.y);
        ctx.lineTo(r.x + r.w, r.y + r.h);
      } else if (i === 2) {                // FSK
        const steps = 4;
        for (let sIdx = 0; sIdx < steps; sIdx++) {
          const xa = r.x + (sIdx / steps) * r.w;
          const xb = r.x + ((sIdx + 1) / steps) * r.w;
          const yy = r.y + r.h * (sIdx % 2 === 0 ? 0.75 : 0.2);
          if (sIdx === 0) ctx.moveTo(xa, yy); else ctx.lineTo(xa, yy);
          ctx.lineTo(xb, yy);
        }
      } else {                             // sawtooth: repeated ramps
        for (let k = 0; k < 2; k++) {
          const xa = r.x + (k / 2) * r.w;
          ctx.moveTo(xa, r.y + r.h);
          ctx.lineTo(xa + r.w / 2, r.y);
        }
      }
      ctx.stroke();

      // RX delayed copy for the selected sawtooth: the gap is f_b
      if (i === 3) {
        ctx.strokeStyle = COL.rx; ctx.lineWidth = 1.8;
        const shift = r.w * 0.10;
        ctx.beginPath();
        for (let k = 0; k < 2; k++) {
          const xa = r.x + (k / 2) * r.w + shift;
          ctx.moveTo(xa, r.y + r.h);
          ctx.lineTo(xa + r.w / 2, r.y);
        }
        ctx.stroke();
        // f_b double arrow
        const cxp = r.x + r.w * 0.32;
        const yTx = r.y + r.h - (cxp - r.x) / (r.w / 2) * r.h;
        const yRx = r.y + r.h - (cxp - r.x - shift) / (r.w / 2) * r.h;
        ctx.strokeStyle = COL.beat; ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(cxp + 5, yTx); ctx.lineTo(cxp + 5, yRx);
        ctx.moveTo(cxp + 1, yTx); ctx.lineTo(cxp + 9, yTx);
        ctx.moveTo(cxp + 1, yRx); ctx.lineTo(cxp + 9, yRx);
        ctx.stroke();
        mathText(ctx, 'f_b', cxp + 14, (yTx + yRx) / 2, 13, COL.beat);
        labelText(ctx, 'TX', r.x + r.w * 0.28, r.y + r.h * 0.30, 9, COL.tx);
        labelText(ctx, 'RX', r.x + r.w * 0.52, r.y + r.h * 0.62, 9, COL.rx);
      }

      labelText(ctx, notes[i], x + gw / 2, gy + gh + 12, 9, sel ? COL.ink : COL.dim, 'center');
      if (sel) {
        labelText(ctx, i === 3 ? '▸ OUR CHOICE' : '▸ SELECTED', x + gw / 2, gy + gh + 30, 9.5, i === 3 ? COL.good : COL.tx, 'center');
      }
      if (i === 3 && sel) {
        labelText(ctx, 'PRESS NEXT FOR THE FULL FMCW PICTURE ▸', x + gw / 2, gy + gh + 48, 9.5, COL.good, 'center');
      }
    }

    mathText(ctx, '“What if we changed the frequency with time?”  f = f(t)', W / 2, H * 0.62, 18, COL.ink, 'center');
    labelText(ctx, 'frequency becomes a clock: when the echo arrives, its frequency tells you when it left',
      W / 2, H * 0.62 + 26, 11, COL.dim, 'center');

    // timeline hint: big arrow to stage 4
    ctx.strokeStyle = COL.faint; ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(W * 0.30, H * 0.76); ctx.lineTo(W * 0.70, H * 0.76);
    ctx.lineTo(W * 0.70 - 8, H * 0.76 - 5); ctx.moveTo(W * 0.70, H * 0.76); ctx.lineTo(W * 0.70 - 8, H * 0.76 + 5);
    ctx.stroke();
    labelText(ctx, 'modulated CW keeps the low power of CW and restores timing', W / 2, H * 0.76 + 18, 10, COL.dim, 'center');
  }

  /* ================= FMCW stage drawing =================
     The payoff: repeated sawtooth ramps, RX delayed by t0,
     constant gap f_b, beat sine, FFT peak -> range.         */

  let fftCache = { key: '', mags: null, k: 0 };

  function drawFMCW(t) {
    const p = fmcwPhysics();
    const topH = H * 0.46;

    /* --- chirp chart (frequency vs time), 2 ramps --- */
    const r = { x: W * 0.10, y: topH * 0.16, w: W * 0.62, h: topH * 0.60 };
    drawAxes(ctx, r, {
      nx: 4, ny: 2, xname: 't', yname: 'f',
      ylabels: u => u === 0.5 ? 'f_c' : (u === 1 ? 'f_c+B' : ''),
    });

    // exaggerated delay so the gap is visible (numbers stay real)
    const tauDraw = Math.max(p.tau / (2 * p.Tc), 0.12) * r.w;
    const chirpW = r.w * 0.36;
    const xStart = r.x + r.w * 0.02;

    function ramps(xoff, color, lw) {
      ctx.strokeStyle = color; ctx.lineWidth = lw;
      ctx.beginPath();
      for (let k = 0; k < 2; k++) {
        const xa = xStart + xoff + k * (chirpW * 1.18);
        ctx.moveTo(xa, r.y + r.h);
        ctx.lineTo(xa + chirpW, r.y);
      }
      ctx.stroke();
    }
    ramps(0, COL.tx, 2.2);
    ramps(tauDraw, COL.rx, 2.0);
    labelText(ctx, 'TX', xStart + chirpW * 0.40, r.y + r.h * 0.50, 11, COL.tx);
    labelText(ctx, 'RX', xStart + tauDraw + chirpW * 0.55, r.y + r.h * 0.50, 11, COL.rx);

    // sweeping cursor with f_b double arrow
    const cu = ((t * 0.22) % 1);
    const cxp = xStart + tauDraw + cu * chirpW;
    if (cxp < xStart + tauDraw + chirpW) {
      ctx.strokeStyle = COL.faint; ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      ctx.beginPath(); ctx.moveTo(cxp, r.y); ctx.lineTo(cxp, r.y + r.h); ctx.stroke();
      ctx.setLineDash([]);
      const yTx = r.y + r.h - ((cxp - xStart) / chirpW) * r.h;
      const yRx = r.y + r.h - ((cxp - xStart - tauDraw) / chirpW) * r.h;
      ctx.strokeStyle = COL.beat; ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cxp + 6, yTx); ctx.lineTo(cxp + 6, yRx);
      ctx.moveTo(cxp + 2, yTx); ctx.lineTo(cxp + 10, yTx);
      ctx.moveTo(cxp + 2, yRx); ctx.lineTo(cxp + 10, yRx);
      ctx.stroke();
      glowDot(ctx, cxp, yTx, 3, COL.tx);
      glowDot(ctx, cxp, yRx, 3, COL.rx);
      mathText(ctx, 'f_b', cxp + 15, (yTx + yRx) / 2, 15, COL.beat);
    }
    // t0 arrow
    const ty = r.y + r.h + 14;
    ctx.strokeStyle = COL.ink; ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(xStart, ty); ctx.lineTo(xStart + tauDraw, ty);
    ctx.moveTo(xStart, ty - 3); ctx.lineTo(xStart, ty + 3);
    ctx.moveTo(xStart + tauDraw, ty - 3); ctx.lineTo(xStart + tauDraw, ty + 3);
    ctx.stroke();
    mathText(ctx, 't₀ (exaggerated)', xStart + tauDraw + 52, ty, 11, COL.dim);

    mathText(ctx, 'f_beat = f_TX − f_RX = const  →  R = c·T_c·f_b / 2B', W * 0.40, topH * 0.055, 15, COL.ink, 'center');

    /* --- beat + spectrum (bottom) --- */
    const rb = { x: W * 0.08, y: topH + 40, w: W * 0.40, h: H - topH - 82 };
    drawAxes(ctx, rb, { nx: 4, ny: 1, xname: 't' });
    const fbDisp = 3 + Math.min(6, (p.fb / 3e6) * 6);
    plotFn(ctx, rb, sineFn(fbDisp, t * 4), COL.beat, 1.8);
    labelText(ctx, 'BEAT  x(t) = sin(2π f_b t)', rb.x + rb.w - 2, rb.y - 8, 9.5, COL.beat, 'right');

    const rs = { x: W * 0.56, y: topH + 40, w: W * 0.38, h: H - topH - 82 };
    drawAxes(ctx, rs, {
      nx: 4, ny: 2, xname: 'f',
      xlabels: u => trim(u * 8) + ' MHz',
    });
    const key = p.fb.toFixed(0);
    if (fftCache.key !== key) {
      const N = 256;
      const sig = new Float64Array(N);
      const k = Math.max(2, Math.round((p.fb / 8e6) * (N / 2)));
      for (let i = 0; i < N; i++) {
        sig[i] = Math.sin((2 * Math.PI * k * i) / N) + 0.12 * noiseAt(i, 7);
      }
      fftCache = { key, mags: fftMagnitudes(sig), k };
    }
    const mags = fftCache.mags;
    ctx.strokeStyle = COL.beat; ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 2; i < mags.length; i++) {
      const u = i / mags.length;
      const x = rs.x + u * rs.w;
      const y = rs.y + rs.h - Math.min(1, mags[i] * 1.35) * rs.h;
      if (i === 2) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    const pkX = rs.x + (fftCache.k / mags.length) * rs.w;
    const pkY = rs.y + rs.h - Math.min(1, mags[fftCache.k] * 1.35) * rs.h;
    glowDot(ctx, pkX, pkY, 3.4, COL.beat);
    const [fv, fu] = fmtHz(p.fb);
    labelText(ctx, 'f_b = ' + fv + ' ' + fu + ' → R = ' + trim(S.fRange) + ' m', pkX, pkY - 14, 10, COL.tx, 'center');
    labelText(ctx, 'RANGE SPECTRUM (FFT)', rs.x + rs.w - 2, rs.y - 8, 9.5, COL.beat, 'right');
  }

  /* ---------------- render dispatch ---------------- */

  function render(t) {
    if (!ctx) return;
    clearStage(ctx, W, H);
    if (S.stage === 0) drawPulsed(t);
    else if (S.stage === 1) drawCW(t);
    else if (S.stage === 2) drawModulation(t);
    else drawFMCW(t);
  }

  /* ---------------- stage switching ---------------- */

  function setStage(i, updateHash) {
    S.stage = Math.max(0, Math.min(N_STAGES - 1, i));
    document.querySelectorAll('.why-step').forEach(b =>
      b.classList.toggle('active', parseInt(b.dataset.stage, 10) === S.stage));
    captionEl.textContent = STAGES[S.stage];
    if (updateHash !== false) history.replaceState(null, '', '#why-' + S.stage);
    buildVerdict();
    buildControls();
  }

  /* ---------------- init ---------------- */

  function init() {
    canvas = document.getElementById('why-canvas');
    verdictEl = document.getElementById('why-verdict');
    controlsEl = document.getElementById('why-controls');
    captionEl = document.getElementById('why-caption');

    document.querySelectorAll('.why-step').forEach(b =>
      b.addEventListener('click', () => setStage(parseInt(b.dataset.stage, 10))));
    document.getElementById('why-prev').addEventListener('click', () => setStage(S.stage - 1));
    document.getElementById('why-next').addEventListener('click', () => setStage(S.stage + 1));

    setStage(App.whyStage || 0, false);
    resize();
  }

  function resize() {
    if (!canvas) return;
    const f = fitCanvas(canvas);
    ctx = f.ctx; W = f.w; H = f.h;
  }

  TAB_RENDER.why = render;
  TAB_RESIZE.why = resize;
  window.addEventListener('rl-resize', resize);

  init();
})();

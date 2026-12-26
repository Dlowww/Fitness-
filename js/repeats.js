// Repeat-run screen: big Start/Stop for each repeat, automatic rep times, 3:1 rest countdown.
// Progress lives in `rr` (saved in the session draft), so closing the app mid-run loses nothing.
//   rr = { plan: [400, 400, 200, ...], reps: [{dist, sec}], phase: 'ready'|'run'|'rest'|'done', t0, restSec }
import { fmtTime, esc } from './util.js';
import { unlockAudio, beep, vibrate } from './timer.js';
import { PACE_CUE, HALF_RULE, fmtDist } from './plan.js';

export function repStats(reps) {
  const done = reps.filter((r) => r.sec > 0);
  const totalM = done.reduce((a, r) => a + r.dist, 0);
  const totalSec = done.reduce((a, r) => a + r.sec, 0);
  const avg400 = totalM ? (totalSec / totalM) * 400 : null;
  let fastest = null;
  for (const r of done) if (!fastest || r.sec / r.dist < fastest.sec / fastest.dist) fastest = r;
  const f400 = done.filter((r) => r.dist === 400).reduce((m, r) => (m == null || r.sec < m ? r.sec : m), null);
  return { count: done.length, totalM, totalSec, avg400, fastest, fastest400: f400 };
}

export class RepeatRun {
  // opts: { root, rr, restMode: 'ratio'|'asNeeded', easy, sound, vibrate, onSave(), onClose(finished) }
  constructor(opts) {
    this.o = opts;
    this.rr = opts.rr;
    this.lastWhole = null;
  }
  get total() { return this.rr.plan.length; }
  get i() { return this.rr.reps.length; } // index of the next / current repeat
  elapsed() { return this.rr.t0 ? (Date.now() - this.rr.t0) / 1000 : 0; }

  open() {
    unlockAudio();
    this.loop = setInterval(() => this.tick(), 200);
    this.onVis = () => { if (document.visibilityState === 'visible') { this.lock(); this.tick(); } };
    document.addEventListener('visibilitychange', this.onVis);
    this.lock();
    this.render();
  }
  async lock() {
    try { if ('wakeLock' in navigator) this.wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* not supported */ }
  }
  close(finished = false) {
    clearInterval(this.loop);
    document.removeEventListener('visibilitychange', this.onVis);
    try { if (this.wakeLock) this.wakeLock.release(); } catch (e) { /* ignore */ }
    this.o.onClose(finished);
  }
  save() { this.o.onSave(this.rr); }
  buzz(p) { if (this.o.vibrate) vibrate(p); }

  // ---------- actions ----------
  handle(a) {
    const rr = this.rr;
    if (a === 'go' && (rr.phase === 'ready' || rr.phase === 'rest')) {
      rr.phase = 'run'; rr.t0 = Date.now();
      if (this.o.sound) beep(988, 0.15);
      this.buzz(60);
    } else if (a === 'stop' && rr.phase === 'run') {
      const sec = Math.max(1, Math.round(this.elapsed()));
      rr.reps.push({ dist: rr.plan[this.i], sec });
      if (this.o.sound) beep(660, 0.12);
      this.buzz([40, 40, 40]);
      if (this.i >= this.total) { rr.phase = 'done'; rr.t0 = null; }
      else if (this.o.restMode === 'ratio') { rr.phase = 'rest'; rr.restSec = sec * 3; rr.t0 = Date.now(); }
      else { rr.phase = 'ready'; rr.t0 = Date.now(); } // rest as needed: show how long you've rested
    } else if (a === 'skipRest' && rr.phase === 'rest') {
      rr.phase = 'ready'; rr.t0 = Date.now();
    } else if (a === 'undo' && rr.reps.length && rr.phase !== 'run') {
      rr.reps.pop();
      rr.phase = 'ready'; rr.t0 = null;
    } else if (a === 'cancelRep' && rr.phase === 'run') {
      rr.phase = 'ready'; rr.t0 = null;
    } else if (a === 'finish') {
      if (rr.phase === 'run' && !confirm('Stop the clock and end the session without this repeat?')) return;
      rr.phase = 'done'; rr.t0 = null;
    } else if (a === 'exit') {
      this.save();
      return this.close(false);
    } else if (a === 'done') {
      this.save();
      return this.close(true);
    } else return;
    this.lastWhole = null;
    this.save();
    this.render();
  }

  tick() {
    const rr = this.rr;
    if (rr.phase === 'rest') {
      const left = rr.restSec - this.elapsed();
      const whole = Math.ceil(left);
      if (whole !== this.lastWhole) {
        if (this.o.sound && whole <= 3 && whole >= 1) beep(880, 0.08);
        this.lastWhole = whole;
      }
      if (left <= 0) {
        if (this.o.sound) { beep(1319, 0.5); beep(1319, 0.5, 0.6); }
        this.buzz([300, 120, 300]);
        rr.phase = 'ready'; rr.t0 = Date.now(); rr.restOver = true;
        this.save();
        return this.render();
      }
    }
    this.update();
  }

  // ---------- drawing ----------
  clockText() {
    const rr = this.rr;
    if (rr.phase === 'run') return fmtTime(Math.floor(this.elapsed()));
    if (rr.phase === 'rest') return fmtTime(Math.max(0, Math.ceil(rr.restSec - this.elapsed())));
    if (rr.phase === 'ready' && rr.t0) return fmtTime(Math.floor(this.elapsed()));
    return '0:00';
  }
  update() {
    const c = this.o.root.querySelector('[data-rclock]');
    if (c) c.textContent = this.clockText();
  }
  render() {
    const rr = this.rr;
    const done = rr.reps.reduce((a, r) => a + r.dist, 0);
    const target = rr.plan.reduce((a, d) => a + d, 0);
    const pct = Math.round((done / target) * 100);
    const cur = rr.plan[Math.min(this.i, this.total - 1)];
    const st = repStats(rr.reps);
    let main = '';
    if (rr.phase === 'run') {
      main = `<div class="rr-phase k-run">RUN · ${fmtDist(cur)}</div>
        <div class="rr-clock" data-rclock>${this.clockText()}</div>
        <button class="rr-btn stop" data-r="stop">STOP</button>
        <button class="link" data-r="cancelRep">Cancel this repeat</button>`;
    } else if (rr.phase === 'rest') {
      main = `<div class="rr-phase k-walk">REST · 3× your last repeat</div>
        <div class="rr-clock" data-rclock>${this.clockText()}</div>
        <div class="muted">Walk around. Next: ${fmtDist(cur)}</div>
        <button class="rr-btn go ghosty" data-r="go">START NOW ▶︎</button>
        <button class="link" data-r="skipRest">Skip rest</button>`;
    } else if (rr.phase === 'ready') {
      const resting = !!rr.t0;
      main = `<div class="rr-phase k-warm">${resting ? (this.o.restMode === 'ratio' ? 'REST DONE · GO WHEN READY' : 'REST AS NEEDED') : 'READY'}</div>
        <div class="rr-clock ${resting ? '' : 'dim'}" data-rclock>${this.clockText()}</div>
        <div class="muted">${resting ? 'Resting. Start when your breathing settles.' : `First repeat: ${fmtDist(cur)}`}</div>
        <button class="rr-btn go" data-r="go">START ${fmtDist(cur)} ▶︎</button>`;
    } else {
      main = `<div class="rr-phase k-tt">ALL DONE 🎉</div>
        <div class="statgrid">
          <div><b>${fmtDist(st.totalM)}</b><span>distance</span></div>
          <div><b>${st.avg400 ? fmtTime(Math.round(st.avg400)) : '–'}</b><span>avg 400 m</span></div>
          <div><b>${st.fastest ? fmtTime(st.fastest.sec) : '–'}</b><span>fastest${st.fastest ? ` (${st.fastest.dist} m)` : ''}</span></div>
        </div>
        <button class="rr-btn go" data-r="done">SAVE & CONTINUE ✓</button>`;
    }
    const laps = rr.reps.map((r, k) => `<div><span>${k + 1}. ${r.dist} m</span><b>${fmtTime(r.sec)}</b><span class="muted">${fmtTime(Math.round((r.sec / r.dist) * 400))}/400</span></div>`).reverse().join('');
    this.o.root.innerHTML = `
      <div class="rr">
        <div class="rr-top">
          <button class="btn small ghost" data-r="exit">✕</button>
          <div class="rr-count"><b>Rep ${Math.min(this.i + (rr.phase === 'done' ? 0 : 1), this.total)} of ${this.total}</b><br><span class="muted small">${fmtDist(done)} / ${fmtDist(target)}</span></div>
          ${rr.phase !== 'done' ? '<button class="btn small ghost" data-r="finish">End</button>' : '<span></span>'}
        </div>
        <div class="rr-bar"><i style="width:${pct}%"></i></div>
        <div class="rr-main">${main}</div>
        <div class="rr-cues"><div>🏃 ${esc(PACE_CUE)}</div><div>🧠 ${esc(HALF_RULE)}</div>${this.o.easy ? '<div>😌 Relaxed session: keep every repeat smooth.</div>' : ''}</div>
        ${laps ? `<div class="laps rr-laps">${laps}</div>` : ''}
        ${rr.reps.length && rr.phase !== 'run' && rr.phase !== 'done' ? '<div class="center"><button class="link" data-r="undo">Undo last repeat</button></div>' : ''}
      </div>`;
  }
}

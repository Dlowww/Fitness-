// Guided mobility session: one exercise per screen, timers, side switching, resume.
import { fmtTime, esc } from './util.js';
import { unlockAudio, beep, vibrate } from './timer.js';

const AUTO_NEXT_MS = 3000; // after a hold ends
const SWITCH_MS = 5000; // "switch sides" screen
const RELAX_SEC = 3; // between timed reps (chin tucks)

// The version of an exercise you picked (main or alternative)
export function variant(ex, choice) {
  return choice === 'alt' && ex.alt ? { ...ex, ...ex.alt, id: ex.id, alt: ex.alt, section: ex.section } : ex;
}

// Break one exercise into the screens you go through
export function subSteps(v) {
  const sides = v.sides ? (Array.isArray(v.sideNames) && v.sideNames.length === 2 ? v.sideNames : ['Left side', 'Right side']) : [null];
  const sets = Math.max(1, Number(v.sets) || 1);
  const out = [];
  for (let s = 0; s < sets; s++) {
    const setLabel = sets > 1 ? `${v.setLabels && v.setLabels[s] ? v.setLabels[s] + ' · ' : ''}Set ${s + 1} of ${sets}` : null;
    sides.forEach((side, k) => {
      if (k > 0 && v.type === 'timed') out.push({ kind: 'switch', side });
      if (v.type === 'timed') out.push({ kind: 'hold', sec: Number(v.sec) || 30, side, setLabel });
      else if (Number(v.hold) > 0) out.push({ kind: 'holdReps', reps: Number(v.reps) || 10, hold: Number(v.hold), side, setLabel });
      else out.push({ kind: 'reps', reps: Number(v.reps) || 10, side, setLabel });
    });
  }
  return out;
}

export function targetText(v) {
  const each = v.sides ? ` each ${v.sideNames && /leg/i.test(v.sideNames[0]) ? 'leg' : 'side'}` : '';
  if (v.type === 'timed') {
    const t = v.sec >= 90 && v.sec % 60 === 0 ? `${v.sec / 60} min` : v.sec >= 90 ? fmtTime(v.sec) : `${v.sec} s`;
    return `${t}${each}`;
  }
  const sets = Number(v.sets) || 1;
  if (v.setLabels && v.setLabels.length && sets > 1) return `${v.reps} reps × ${v.setLabels.join(' · ')}${each}`;
  const base = `${sets > 1 ? sets + ' × ' : ''}${v.reps} reps${each}`;
  return v.hold ? `${base}, ${v.hold} s hold each` : base;
}

export function sessionExercises(routine, finisher) {
  return routine.filter((e) => e.enabled !== false && (!e.runDayOnly || finisher));
}

export class MobilitySession {
  // opts: { routine, draft, root, sound, vibrate, onSave(draft), onFinish(draft, exercises), onExit() }
  constructor(opts) {
    this.o = opts;
    this.d = opts.draft;
    this.list = sessionExercises(opts.routine, this.d.finisher);
    if (this.d.exIdx >= this.list.length) this.d.exIdx = Math.max(0, this.list.length - 1);
    this.resetTimer();
    this.menu = false;
  }

  // ---------- lifecycle ----------
  open() {
    unlockAudio();
    this.openedAt = Date.now();
    this.loop = setInterval(() => this.tick(), 200);
    this.onVis = () => { if (document.visibilityState === 'visible') { this.lock(); this.tick(); } };
    document.addEventListener('visibilitychange', this.onVis);
    this.lock();
    this.render();
  }
  async lock() {
    try { if ('wakeLock' in navigator) this.wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* not supported */ }
  }
  close() {
    clearInterval(this.loop);
    document.removeEventListener('visibilitychange', this.onVis);
    try { if (this.wakeLock) this.wakeLock.release(); } catch (e) { /* ignore */ }
  }
  save() {
    const now = Date.now();
    this.d.activeMs = (this.d.activeMs || 0) + (now - this.openedAt);
    this.openedAt = now;
    this.o.onSave(this.d);
  }

  // ---------- where we are ----------
  get ex() { return this.list[this.d.exIdx]; }
  get v() { return variant(this.ex, this.d.choices[this.ex.id]); }
  get steps() { return subSteps(this.v); }
  get step() { return this.steps[Math.min(this.d.sub, this.steps.length - 1)]; }

  resetTimer() {
    this.t = { running: false, acc: 0, seg: null, phase: 'ready', rep: 0, ended: false };
    this.autoAt = null; this.autoAction = null; this.lastWhole = null;
  }
  elapsed() { return (this.t.acc + (this.t.running ? Date.now() - this.t.seg : 0)) / 1000; }
  phaseLength() {
    const st = this.step;
    if (st.kind === 'hold') return st.sec;
    if (st.kind === 'holdReps') return this.t.phase === 'relax' ? RELAX_SEC : st.hold;
    return 0;
  }
  startTimer() {
    unlockAudio();
    if (this.t.ended) return;
    if (this.t.phase === 'ready') this.t.phase = 'hold';
    this.t.running = true; this.t.seg = Date.now();
    this.update();
  }
  pauseTimer() {
    this.t.acc = this.elapsed() * 1000; this.t.running = false;
    this.update();
  }

  // ---------- the clock ----------
  tick() {
    const now = Date.now();
    if (this.autoAt && now >= this.autoAt) {
      const a = this.autoAction;
      this.autoAt = null; this.autoAction = null;
      if (a === 'complete') this.complete();
      else if (a === 'afterSwitch') this.afterSwitch();
      return;
    }
    const st = this.step;
    if (this.t.running && (st.kind === 'hold' || st.kind === 'holdReps')) {
      const len = this.phaseLength();
      const el = this.elapsed();
      const remain = Math.ceil(len - el);
      if (this.t.phase === 'hold' && remain !== this.lastWhole && remain <= 3 && remain >= 1 && this.o.sound) beep(660, 0.08, 0, 0.35);
      this.lastWhole = remain;
      if (el >= len) this.phaseDone();
    }
    this.update();
  }
  phaseDone() {
    const st = this.step;
    this.t.acc = 0; this.t.seg = Date.now(); this.lastWhole = null;
    if (st.kind === 'holdReps') {
      if (this.t.phase === 'hold') {
        this.t.rep += 1;
        if (this.t.rep >= st.reps) return this.holdEnded();
        if (this.o.sound) beep(880, 0.12);
        if (this.o.vibrate) vibrate(80);
        this.t.phase = 'relax';
      } else {
        if (this.o.sound) beep(1046, 0.1);
        this.t.phase = 'hold';
      }
      this.render();
      return;
    }
    this.holdEnded();
  }
  holdEnded() {
    this.t.running = false; this.t.ended = true; this.t.phase = 'ended';
    if (this.o.sound) { beep(988, 0.18); beep(1319, 0.3, 0.2); }
    if (this.o.vibrate) vibrate([250, 100, 250]);
    this.autoAt = Date.now() + AUTO_NEXT_MS; this.autoAction = 'complete';
    this.render();
  }

  // ---------- moving around ----------
  complete() { // this screen is done
    const steps = this.steps;
    if (this.d.sub >= steps.length - 1) {
      this.d.results[this.ex.id] = 'done';
      return this.nextExercise();
    }
    this.d.sub += 1;
    this.resetTimer();
    if (this.step.kind === 'switch') {
      this.autoAt = Date.now() + SWITCH_MS; this.autoAction = 'afterSwitch';
      if (this.o.sound) beep(784, 0.15);
    }
    this.save();
    this.render();
  }
  afterSwitch() {
    this.d.sub = Math.min(this.d.sub + 1, this.steps.length - 1);
    this.resetTimer();
    this.save();
    this.render();
    if (this.step.kind === 'hold') this.startTimer(); // second side starts by itself
  }
  nextExercise() {
    this.d.exIdx += 1; this.d.sub = 0;
    this.resetTimer();
    if (this.d.exIdx >= this.list.length) {
      this.d.exIdx = this.list.length - 1;
      return this.finish();
    }
    this.save();
    this.render();
  }
  back() {
    this.resetTimer();
    if (this.d.sub > 0) {
      this.d.sub -= 1;
      if (this.step.kind === 'switch' && this.d.sub > 0) this.d.sub -= 1;
    } else if (this.d.exIdx > 0) {
      this.d.exIdx -= 1;
      const n = this.steps.length;
      this.d.sub = n - 1;
    }
    this.save();
    this.render();
  }
  skip() {
    this.d.results[this.ex.id] = 'skipped';
    this.nextExercise();
  }
  choose(which) {
    this.d.choices[this.ex.id] = which;
    this.d.sub = 0;
    this.resetTimer();
    this.save();
    this.render();
  }
  finish() {
    this.save();
    this.close();
    this.o.onFinish(this.d, this.list);
  }

  handle(action, el) {
    unlockAudio();
    switch (action) {
      case 'toggle':
        if (this.t.ended) { this.autoAt = null; this.complete(); }
        else if (this.t.running) this.pauseTimer(); else this.startTimer();
        break;
      case 'next': this.autoAt = null; this.complete(); break;
      case 'back': this.back(); break;
      case 'skip': this.skip(); break;
      case 'afterSwitch': this.autoAt = null; this.afterSwitch(); break;
      case 'choose': this.choose(el.dataset.v); break;
      case 'menu': this.menu = true; if (this.t.running) this.pauseTimer(); this.render(); break;
      case 'keep': this.menu = false; this.render(); break;
      case 'exit': this.save(); this.close(); this.o.onExit(); break;
      case 'finishNow': this.finish(); break;
    }
  }

  // ---------- drawing ----------
  render() {
    const root = this.o.root;
    if (!root) return;
    const ex = this.ex, v = this.v, st = this.step, steps = this.steps;
    const n = this.list.length;
    const pct = ((this.d.exIdx + this.d.sub / steps.length) / n) * 100;
    let main = '';
    const chips = [st.side ? `<span class="m-chip side">${esc(st.side)}</span>` : '', st.setLabel ? `<span class="m-chip">${esc(st.setLabel)}</span>` : ''].join('');
    if (st.kind === 'switch') {
      main = `
        <div class="m-word">SWITCH SIDES</div>
        <div class="m-sub">Next: <b>${esc(st.side)}</b></div>
        <div class="m-big" data-mt="big"></div>
        <button class="btn huge primary m-go" data-m="afterSwitch">START NOW ▶︎</button>`;
    } else if (st.kind === 'hold' || st.kind === 'holdReps') {
      main = `
        ${st.kind === 'holdReps' ? `<div class="m-repcount" data-mt="rep"></div>` : ''}
        <div class="m-big" data-mt="big"></div>
        <div class="m-ring"><i data-mt="bar"></i></div>
        <div class="m-sub" data-mt="sub"></div>
        <button class="btn huge primary m-go" data-m="toggle" data-mt="go">START</button>`;
    } else {
      main = `
        <div class="m-reps">${st.reps}<span>reps</span></div>
        <button class="btn huge m-done" data-m="next">DONE ✓</button>`;
    }
    const doneCount = Object.values(this.d.results).filter((r) => r === 'done').length;
    root.innerHTML = `
    <div class="mob ${st.kind === 'switch' ? 'm-switch' : ''}">
      <div class="m-top">
        <button class="t-x" data-m="menu" aria-label="Close">✕</button>
        <div class="m-sec">${esc(ex.section || '')}</div>
        <div class="m-count">${this.d.exIdx + 1} of ${n}</div>
      </div>
      <div class="m-bar"><i style="width:${pct}%"></i></div>
      ${ex.alt ? `<div class="m-choice">
          <button class="${this.d.choices[ex.id] !== 'alt' ? 'on' : ''}" data-m="choose" data-v="main">${esc(ex.name)}</button>
          <button class="${this.d.choices[ex.id] === 'alt' ? 'on' : ''}" data-m="choose" data-v="alt">${esc(ex.alt.name)}</button>
        </div>` : ''}
      <div class="m-name">${esc(v.name)}</div>
      <div class="m-cue">${esc(v.cue || '')}</div>
      <div class="m-meta">
        <span class="m-target">🎯 ${esc(targetText(v))}</span>
        ${v.url ? `<a class="m-demo" href="${esc(v.url)}" target="_blank" rel="noopener">▶︎ Watch demo</a>` : ''}
      </div>
      <div class="m-chips">${chips}</div>
      <div class="m-main">${main}</div>
      <div class="t-row m-nav">
        <button class="btn ghost" data-m="back" ${this.d.exIdx === 0 && this.d.sub === 0 ? 'disabled' : ''}>◀︎ Back</button>
        <button class="btn ghost" data-m="skip">Skip</button>
        <button class="btn ghost" data-m="next">Next ▶︎</button>
      </div>
      ${this.menu ? `
      <div class="m-menu-bg"></div>
      <div class="m-menu">
        <h3>Pause mobility?</h3>
        <p class="muted small">${doneCount} of ${n} exercises done. Finish 80% or more to check off today.</p>
        <button class="btn big primary" data-m="keep">KEEP GOING</button>
        <button class="btn big ghost" data-m="exit">Save & exit (resume later)</button>
        <button class="btn big ghost" data-m="finishNow">Finish now</button>
      </div>` : ''}
    </div>`;
    this.update();
  }

  // Only numbers and labels change here, so buttons never move under your finger
  update() {
    const root = this.o.root;
    if (!root || !this.ex) return;
    const q = (k) => root.querySelector(`[data-mt="${k}"]`);
    const st = this.step;
    const big = q('big');
    if (st.kind === 'switch') {
      if (big) big.textContent = this.autoAt ? Math.max(0, Math.ceil((this.autoAt - Date.now()) / 1000)) : '';
      return;
    }
    if (st.kind !== 'hold' && st.kind !== 'holdReps') return;
    const len = this.phaseLength();
    const el = this.t.ended ? len : this.elapsed();
    if (big) big.textContent = fmtTime(Math.max(0, Math.ceil(len - el)));
    const bar = q('bar');
    if (bar) bar.style.width = Math.min(100, (el / len) * 100) + '%';
    const rep = q('rep');
    if (rep) rep.textContent = `Rep ${Math.min(st.reps, this.t.rep + (this.t.ended ? 0 : 1))} of ${st.reps}`;
    const sub = q('sub');
    const go = q('go');
    const mob = root.querySelector('.mob');
    if (mob) mob.classList.toggle('m-relax', this.t.phase === 'relax');
    if (this.t.ended) {
      const s = Math.max(1, Math.ceil((this.autoAt - Date.now()) / 1000));
      if (sub) sub.textContent = 'Nice work!';
      if (go) { go.textContent = `NEXT IN ${s} ▶︎`; go.classList.add('ended'); }
    } else {
      if (sub) sub.textContent = this.t.phase === 'relax' ? 'Relax…' : st.kind === 'holdReps' ? (this.t.running ? 'Hold…' : `${st.hold} s hold per rep`) : (this.t.running ? 'Breathe and hold' : '');
      if (go) { go.textContent = this.t.running ? '❚❚ PAUSE' : this.t.acc > 0 || this.t.rep > 0 ? '▶︎ RESUME' : '▶︎ START'; go.classList.remove('ended'); }
    }
  }
}

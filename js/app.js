// Main app: screens, buttons and logging.
import { load, save, validateImport, requestPersist, defaultState, BACKUP_KEY } from './store.js';
import {
  today, addDays, diffDays, fmtDate, fmtShort, fmtTime, parseTime, round5, e1rm, esc, uid, plates, DAY_FULL, clamp,
} from './util.js';
import {
  LIFTS, LIFT_ORDER, ACCESSORY_SLOTS, nextSession, weekSessions, weekLabel, advance, syncPlan, accName, freshStart,
  setTestDate, migrateToForever, weekInfo, calendarWeeks, tmStep, raiseTm, tmTestResult, repList, optLabel, fmtDist,
  PACE_CUE, HALF_RULE, REMINDERS,
} from './plan.js';
import { RepeatRun, repStats } from './repeats.js';
import { icon } from './icons.js';
import { FB_QUESTIONS, sessionTarget, applyFeedback, accTarget } from './feedback.js';
import {
  realSessions, streakInfo, weekProgress, avg7, latestWeight, weightSeries, sessionE1rm, e1rmHistory, bestE1rm,
  trialHistory, bestTrial, totalMiles, bestStreakInRange, mobilityStreak,
  conditioningWeek, conditioningTarget, conditioningWeeksInARow, nutritionWeek, best400, COND_TARGET,
} from './stats.js';
import { BADGES, BADGE_BY_ID, award, evaluate, badgeCount } from './badges.js';
import { lineChart, heatmap } from './charts.js';
import { IntervalTimer, unlockAudio, vibrate, beep } from './timer.js';
import { confetti } from './confetti.js';
import { MobilitySession, sessionExercises, targetText, variant } from './mobility.js';
import { DEFAULT_ROUTINE, MOBILITY_SECTIONS } from './mobility-data.js';
import {
  computeXp, rankFor, nextRank, dayRings, perfectStreak, rollChest, daysSinceLastSession, COMEBACK_DAYS, XP, CHEST_TIERS,
} from './xp.js';

let state = load();
let view = { name: state.onboarded ? 'home' : 'onboard' };
let timer = null;
let mob = null; // guided mobility session in progress
let runner = null; // repeat-run screen in progress
let minuteT = null; // 1-minute max-test timer
let hmYear = Number(today().slice(0, 4));

const $app = document.getElementById('app');
const $modal = document.getElementById('modal');
const $overlay = document.getElementById('overlay');
const $toast = document.getElementById('toast');

function persist() { save(state); }
function commit() { save(state); render(); }
const clone = (o) => JSON.parse(JSON.stringify(o));
const num = (v) => { const n = parseFloat(v); return isNaN(n) ? null : n; };
const KIND_ICON = { lift: icon('lift', 20), run: icon('run', 20), pt: icon('flag', 20), done: icon('check', 20) };
const KIND_TAG = { lift: 'Lift', run: 'Run', pt: 'Test', done: 'Done' };
const COND_TYPES = ['Brisk walk', 'Bike', 'Weight-vest walk'];

function toast(msg, ms = 2200) {
  $toast.textContent = msg;
  $toast.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => $toast.classList.remove('show'), ms);
}
// Quiet achievement notice: slides in at the top, stacks, never blocks the screen.
function notice(title, sub = '', ic = 'award') {
  let box = document.getElementById('notices');
  if (!box) { box = document.createElement('div'); box.id = 'notices'; document.body.appendChild(box); }
  const n = document.createElement('div');
  n.className = 'notice';
  n.innerHTML = `<span class="n-ic">${icon(ic, 18)}</span><div><b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</div>`;
  box.appendChild(n);
  requestAnimationFrame(() => n.classList.add('show'));
  setTimeout(() => { n.classList.remove('show'); setTimeout(() => n.remove(), 400); }, 3800);
}
function buzz(p = 30) { if (state.settings.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) vibrate(p); }

function planSig() {
  const p = state.plan;
  return `${p.weekStart}-${p.idx}`;
}
function sessionHeading(d) {
  if (d.kind === 'lift') return `${d.title} · ${d.liftName}`;
  if (d.kind === 'pt') return 'PT TEST';
  if (d.kind === 'done') return d.title;
  if (d.type === 'mile') return 'Run 3 · 1-mile test';
  if (d.type === 'repeats') return `Run ${d.which} · ${fmtDist(d.dist)} repeats`;
  const t = { quality: 'Run 1 · Quality', easy: 'Run 2 · Easy', long: 'Run 3 · Long' }[d.type];
  return t || 'Run';
}

// ================= RENDER =================
// Safety net: if a screen fails to draw, show what happened and a way out instead of freezing.
function render() {
  try {
    renderInner();
  } catch (err) {
    console.error(err);
    showCrash(err);
  }
}
function showCrash(err) {
  const msg = esc(String((err && err.message) || err)).slice(0, 200);
  const where = esc(view.name);
  $app.innerHTML = `<div class="screen"><div class="card warn-card">
    <h3>Something went wrong</h3>
    <p>This screen couldn't load. <b>Your data is safe</b> (nothing was deleted).</p>
    <button class="btn big primary" data-a="crashHome">Go to home</button>
    <button class="btn ghost" data-a="repairApp">Repair app (reloads the app, keeps your data)</button>
    <p class="muted small">Details for support: v${esc(window.APP_VERSION || '')} · ${where} · ${msg}</p>
  </div></div>`;
}
function renderInner() {
  if (state.onboarded && state.plan.cal) {
    const n = syncPlan(state, today());
    if (n.length) { state.pending.planNotes = [...(state.pending.planNotes || []), ...n]; persist(); }
  }
  document.body.dataset.view = view.name;
  const nav = ['home', 'progress', 'badges', 'settings'].includes(view.name);
  let html = '';
  switch (view.name) {
    case 'onboard': html = renderOnboard(); break;
    case 'home': html = renderHome(); break;
    case 'session': html = renderSession(); break;
    case 'summary': html = renderSummary(); break;
    case 'progress': html = renderProgress(); break;
    case 'badges': html = renderBadges(); break;
    case 'settings': html = renderSettings(); break;
    case 'mobEdit': html = renderMobEdit(); break;
  }
  $app.innerHTML = html + (nav ? renderNav() : '');
  tickSince();
  // show the current part of the year in the heatmap
  const hw = $app.querySelector('.hm-wrap');
  const td = hw && hw.querySelector('.hm-today');
  if (td) hw.scrollLeft = Math.max(0, Number(td.getAttribute('x')) - hw.clientWidth + 60);
  else if (hw) hw.scrollLeft = hw.scrollWidth;
  if (view.name === 'home' || view.name === 'summary') checkLevelUp();
}

function renderNav() {
  const items = [['home', 'home', 'Today'], ['progress', 'chart', 'Progress'], ['badges', 'award', 'Badges'], ['settings', 'gear', 'Settings']];
  return `<nav class="nav">${items.map(([v, i, l]) => `<button data-a="go" data-v="${v}" class="${view.name === v ? 'on' : ''}">${icon(i, 23)}<span>${l}</span></button>`).join('')}</nav>`;
}

// ---------- Onboarding ----------
function renderOnboard() {
  const s = state.settings;
  const tmRow = (lift) => `
    <div class="field">
      <label>${LIFTS[lift]} TM (lb)</label>
      <div class="row">
        <input type="number" inputmode="decimal" data-s="tm.${lift}" value="${s.tm[lift] ?? ''}" placeholder="e.g. 155">
        <button class="btn small ghost" data-a="tmHelper" data-lift="${lift}">Calculate</button>
      </div>
    </div>`;
  return `
  <div class="screen">
    <div class="hero">
      <div class="hero-check">${icon('flame', 30)}</div>
      <h1>Let's build the habit.</h1>
      <p class="muted">Quick setup — you can change all of this later in Settings.</p>
    </div>
    <div class="card">
      <h3>Training Maxes</h3>
      <p class="muted small">Don't know them? Tap <b>Calculate</b> and enter a recent set (e.g. 185 × 5). TM = 85% of your estimated max. You can leave the trap bar deadlift blank until Anchor.</p>
      ${LIFT_ORDER.map(tmRow).join('')}
    </div>
    <div class="card">
      <h3>Body & running</h3>
      <div class="field"><label>Starting weight (lb)</label><input type="number" inputmode="decimal" data-s="startWeight" value="${s.startWeight ?? ''}"></div>
      <div class="field"><label>Goal weight (lb)</label><input type="number" inputmode="decimal" data-s="goal.target" value="${s.goal.target ?? 185}"></div>
      <div class="field"><label>Goal 2-mile time (mm:ss)</label><input type="text" inputmode="numeric" data-s="goal2mi" data-type="time" value="${fmtTime(s.goal2mi)}"></div>
      <div class="field"><label>PT test date</label><input type="date" data-s="nextTestDate" value="${s.nextTestDate || ''}"></div>
    </div>
    <button class="btn big primary" data-a="finishOnboard">Get started</button>
  </div>`;
}

// ---------- Home ----------
function flameHtml(st) {
  const d = st.days;
  const lv = d === 0 ? 0 : d < 7 ? 1 : d < 28 ? 2 : d < 84 ? 3 : 4;
  return `<div class="flame lv${lv}">${icon('flame', 30)}</div>`;
}

function renderHome() {
  const s = state.settings;
  const nx = nextSession(state);
  const w = nx.week;
  const st = streakInfo(state);
  const wk = weekProgress(state);
  const t = today();
  const hasDraft = state.draft && state.draft.sig === planSig();
  const mob = state.mobility[t];
  let extra = '';

  if (window.__updateReady) {
    extra += `<button class="card banner gold" data-a="reloadApp">${icon('up', 20)}<div><b>New version ready</b><br><span class="muted small">Tap to update the app</span></div></button>`;
  }
  const pn = state.pending.planNotes || [];
  if (pn.length) {
    extra += `<div class="callout plan-notes">${icon('info', 18)}<div>${pn.slice(-4).map((n) => `<div>${esc(n)}</div>`).join('')}<button class="link-btn" data-a="dismissNotes">Dismiss</button></div></div>`;
  }
  if (state.pending.backupNotice) {
    extra += `<button class="card banner gold" data-a="exportPre">${icon('shield', 20)}<div><b>Your data was backed up before the update</b><br><span class="muted small">Tap to also save the backup as a file</span></div></button>`;
  }
  const yr = reviewYear();
  if (yr) extra += `<button class="card banner gold" data-a="yearReview" data-y="${yr}">${icon('calendar', 20)}<div><b>Your ${yr} in review is ready</b><br><span class="muted small">Tap to see your year</span></div></button>`;
  const lastB = state.lastBackup;
  if (realSessions(state).length >= 3 && (!lastB || diffDays(lastB, t) >= 14)) {
    extra += `<button class="card banner warn" data-a="export">${icon('shield', 20)}<div><b>Back up your data</b><br><span class="muted small">${lastB ? `Last backup ${diffDays(lastB, t)} days ago` : 'No backup yet'} — tap to save a copy</span></div></button>`;
  }

  // Next up card
  let nextBody = '';
  let startLabel = hasDraft ? 'Resume workout' : 'Start workout';
  let showStart = true;
  if (nx.kind === 'done') {
    showStart = false;
    nextBody = nx.before
      ? `<div class="nx-detail">Your 5/3/1 plan starts ${fmtDate(state.plan.cal.blockStart)}.</div>`
      : `<div class="nx-detail">All ${nx.weekLength} sessions done this week</div>
         <div class="muted small">Next week (${esc(weekInfo(state, addDays(w.end, 1)).label)}) starts ${fmtDate(addDays(w.end, 1))}. Until then: mobility, easy conditioning and rest. Your streak is safe.</div>`;
  } else if (nx.kind === 'pt') {
    const days = diffDays(t, nx.date);
    nextBody = `<div class="nx-detail">2-mile run · push-ups · sit-ups</div>
      <div class="muted small">${days > 0 ? `Test day is <b>${fmtDate(nx.date)}</b> — in ${days} day${days === 1 ? '' : 's'}. ${days <= 2 ? 'These are your 2 full rest days. ' : 'Rest, mobility and easy walks until then. '}Your streak is paused.` : days === 0 ? '<b>Today is test day. You\'re ready.</b>' : `Test was ${fmtDate(nx.date)} — log your results.`}</div>`;
    startLabel = 'Log PT test';
  } else if (nx.kind === 'lift') {
    nextBody = `<div class="nx-detail">${esc(nx.detail)}</div><div class="muted small">${esc(nx.note)}</div>`;
    if (!s.tm[nx.lift]) nextBody += `<div class="warn-text small">Set your ${LIFTS[nx.lift]} Training Max to see weights.</div>`;
  } else if (nx.type === 'mile') {
    nextBody = `<div class="nx-detail">1 mile, all-out</div><div class="muted small">${esc(nx.detail)}</div>`;
  } else {
    const sug = nx.options && nx.options[nx.pick || 0];
    nextBody = `<div class="nx-detail">${sug ? `Suggested: ${esc(optLabel(sug))}` : esc(nx.title)}</div><div class="muted small">${esc(nx.detail)}</div>`;
    if (nx.maxTest) nextBody += '<div class="muted small">Starts with a 1-minute push-up and sit-up max test.</div>';
    if (nx.capNote) nextBody += `<div class="warn-text small">${esc(nx.capNote)}</div>`;
  }
  if (nx.afterB) nextBody += '<div class="warn-text small">Yesterday was Lift B. Do this test tomorrow. Today: rest, mobility or easy conditioning.</div>';

  const ptDays = s.nextTestDate ? diffDays(t, s.nextTestDate) : null;
  const countdown = ptDays != null && ptDays >= 0
    ? `<div class="stat"><div class="stat-big">${ptDays}</div><div class="stat-lbl">days to PT test<br><span class="muted">${fmtShort(s.nextTestDate)}</span></div></div>`
    : `<div class="stat"><div class="stat-big">${w.cycle || 1}</div><div class="stat-lbl">training cycle<br><span class="muted">no test scheduled</span></div></div>`;

  const total = nx.weekLength + COND_TARGET;
  const doneTotal = Math.min(wk.done, nx.weekLength) + Math.min(wk.cond, COND_TARGET);
  const dots = Array.from({ length: total }, (_, i) => `<i class="${i < doneTotal ? 'on' : ''}"></i>`).join('');

  return `
  <div class="screen home">
    <header class="pagehead">
      <div><div class="ph-date">${fmtDate(t)}</div><h1>Today</h1></div>
      ${xpCard()}
    </header>
    ${weekStrip(nx)}
    <div class="reminder">${esc(todaysReminder())}</div>
    ${comebackCard()}
    ${extra}
    <div class="card next ${nx.kind}">
      <div class="nx-label"><span class="tag ${nx.kind === 'done' ? '' : 'accent'}">${KIND_TAG[nx.kind]}</span>${nx.kind === 'done' ? 'This week' : 'Next workout'}</div>
      <div class="nx-title">${esc(sessionHeading(nx))}</div>
      ${nextBody}
      ${comebackDue() && nx.kind !== 'pt' && showStart ? '<div class="cb-note">Comeback bonus: this workout earns an Epic reward</div>' : ''}
      ${showStart ? `<button class="btn big primary" data-a="start">${startLabel}</button>` : ''}
      ${showStart && nx.kind !== 'pt' ? `<div class="nx-foot"><span class="muted small">Session ${nx.weekIndex + 1} of ${nx.weekLength} this week</span><button class="link" data-a="skip">Skip</button></div>` : ''}
    </div>
    ${chestBanner()}

    ${ringsCard(nx)}
    ${foodCard()}
    ${condCard()}
    <div class="card streak ${st.atRisk ? 'risk' : ''}">
      ${flameHtml(st)}
      <div>
        <div class="streak-num">${st.days}<span> day${st.days === 1 ? '' : 's'}</span></div>
        <div class="muted small">${st.days ? `Streak${st.weeks ? ` · ${st.weeks} week${st.weeks === 1 ? '' : 's'}` : ''} · best ${st.best}` : 'Log a workout to start a streak'}</div>
        ${shieldLine(st, wk)}
        ${st.atRisk ? '<div class="risk-text">You missed yesterday. Train or do easy conditioning today to keep it going.</div>' : st.doneToday ? '<div class="ok-text">Done today</div>' : ''}
      </div>
    </div>
    ${mobStreakCard()}

    <div class="stats2">
      ${countdown}
      <div class="stat"><div class="stat-big">${doneTotal}<span>/${total}</span></div><div class="stat-lbl">this week<br><span class="muted small">${Math.min(wk.done, nx.weekLength)}/${nx.weekLength} sessions · ${Math.min(wk.cond, COND_TARGET)}/3 easy</span><div class="dots">${dots}</div></div></div>
    </div>

    ${mob ? '' : '<div class="center"><button class="link" data-a="mobQuick">Did your mobility on your own? Quick check-off</button></div>'}
    ${weightLine()}
  </div>`;
}

// This week's sessions as a strip: done / next / upcoming (like a training-block day list)
function weekStrip(nx) {
  const list = weekSessions(state);
  if (!list.length) return '';
  const idx = state.plan.idx;
  const short = (x) => (x.kind === 'lift' ? { bench: 'Bench', squat: 'Squat', press: 'Press', deadlift: 'Deadlift' }[x.lift] : x.kind === 'pt' ? 'PT test' : x.type === 'mile' ? 'Mile' : fmtDist(x.dist).replace(' m', ''));
  return `<button class="weekstrip" data-a="go" data-v="settings" aria-label="See the plan">
    <div class="ws-h"><b>${esc(nx.week ? nx.week.label : weekLabel(state))}</b><span>${Math.min(idx, list.length)}/${list.length}</span></div>
    <div class="ws-days">${list.map((x, i) => `<div class="wsd ${i < idx ? 'done' : i === idx ? 'now' : ''}"><i>${i < idx ? icon('check', 13) : i + 1}</i><span>${esc(x.kind === 'lift' ? x.key.replace('lift', 'Lift ') : x.kind === 'pt' ? 'Test' : 'Run')}</span><small>${esc(short(x))}</small></div>`).join('')}</div>
  </button>`;
}

function todaysReminder() {
  return REMINDERS[((diffDays('2026-01-01', today()) % REMINDERS.length) + REMINDERS.length) % REMINDERS.length];
}

function foodCard() {
  const t = today();
  const v = (state.nutrition || {})[t];
  const nw = nutritionWeek(state);
  const body = v === undefined
    ? `<div class="two"><button class="btn primary" data-a="food" data-v="1">Yes, on plan</button><button class="btn ghost" data-a="food" data-v="0">Not today</button></div>`
    : `<div class="food-state ${v ? 'ok-text' : 'muted'}">${v ? 'On plan today.' : 'Off plan today. Tomorrow is a new day.'} <button class="link" data-a="foodClear">change</button></div>`;
  return `<div class="card food">
    <div class="row between"><b class="ch">${icon('leaf', 18)}Nutrition on plan?</b><span class="food-week">${nw.yes}/7 this week</span></div>
    <div class="muted small">Hit protein · ate prepped meals · no delivery</div>
    ${body}
  </div>`;
}

function condCard() {
  const c = conditioningWeek(state);
  const tg = conditioningTarget(state);
  const dots = Array.from({ length: COND_TARGET }, (_, i) => `<i class="${i < c.count ? 'on' : ''}"></i>`).join('');
  return `<div class="card cond">
    <div class="row between"><b class="ch">${icon('walk', 18)}Easy conditioning · ${Math.min(c.count, COND_TARGET)}/3</b><span class="dots">${dots}</span></div>
    <div class="muted small">${tg.min}–${tg.max} min brisk walk, bike or vest walk, ideally right after a lift. Recovery, not a workout.</div>
    <button class="btn ${c.count >= COND_TARGET ? 'ghost' : 'primary'}" data-a="condModal">+ Log easy conditioning</button>
  </div>`;
}

function weightLine() {
  const a = avg7(state);
  const nw = nutritionWeek(state);
  const food = ` · nutrition ${nw.yes}/7 this week`;
  if (a == null) return `<p class="muted small center">Log your morning weight to see your trend${food}</p>`;
  const g = state.settings.goal;
  let txt = `7-day avg <b>${a.toFixed(1)} lb</b>`;
  if (g.type === 'lose') {
    const left = a - g.target;
    txt += left > 0 ? ` · ${left.toFixed(1)} to go to ${g.target}` : ' · goal reached!';
  } else if (g.type === 'maintain') {
    txt += a >= g.min && a <= g.max ? ` · in your ${g.min}–${g.max} range ✓` : ` · target range ${g.min}–${g.max}`;
  }
  const start = state.settings.startWeight;
  if (start) txt += ` · ${start - a >= 0 ? '−' : '+'}${Math.abs(start - a).toFixed(1)} since start`;
  return `<p class="muted small center">${txt}<b>${food}</b></p>`;
}

function reviewYear() {
  const t = today();
  const md = t.slice(5);
  const y = Number(t.slice(0, 4));
  const yr = md >= '12-20' ? y : md <= '01-31' ? y - 1 : null;
  if (!yr) return null;
  if (!realSessions(state).some((x) => x.date.startsWith(String(yr)))) return null;
  if ((state.seenReview || []).includes(yr)) return null;
  return yr;
}

// ---------- Session (logging) ----------
function lastAcc(name) {
  for (let i = state.sessions.length - 1; i >= 0; i--) {
    const x = state.sessions[i];
    if (!x.lift) continue;
    const a = x.lift.acc.find((q) => q.name === name && q.sets.length);
    if (a) return a;
  }
  return null;
}
function lastLiftSession(lift) {
  for (let i = state.sessions.length - 1; i >= 0; i--) {
    const x = state.sessions[i];
    if (x.lift && x.lift.lift === lift) return x;
  }
  return null;
}

function makeDraft(d) {
  const base = { sig: planSig(), week: state.plan.weekStart, key: d.key, desc: d, startedAt: Date.now(), notes: '' };
  if (d.kind === 'lift') {
    return {
      ...base,
      warm: d.warmups.map((w) => ({ ...w, done: false })),
      sets: d.sets.map((x) => ({ pct: x.pct, w: x.w, r: x.r, target: x.target, tmSet: !!x.tmSet, done: false })),
      fsl: (d.fsl || []).map((x) => ({ pct: x.pct, w: x.w, r: x.r, target: x.target, done: false })),
      acc: d.accessories.map((a) => {
        const last = lastAcc(a.name);
        const ls = last ? last.sets[last.sets.length - 1] : null;
        return { slot: a.slot, name: a.name, cat: a.cat, sets: [], addR: ls ? ls.r : 10, addW: ls && ls.w ? ls.w : '', last: last ? last.sets.map((q) => q.r + (q.w ? `@${q.w}` : '')).join(' · ') : '' };
      }),
      lastCheck: null,
    };
  }
  if (d.kind === 'run' && d.type === 'repeats') {
    return { ...base, pick: d.pick || 0, rr: null, effort: null, pushups: '', situps: '' };
  }
  if (d.kind === 'run') {
    return { ...base, time: '', miles: d.estMiles && d.tt ? String(d.estMiles) : '', effort: null, pushups: '', situps: '', timerResult: null };
  }
  return { ...base, time: '', pushups: '', situps: '', passed: null };
}

function renderSession() {
  const dr = state.draft;
  if (!dr) { view = { name: 'home' }; return renderHome(); }
  const d = dr.desc;
  const head = `
    <header class="topbar">
      <button class="iconbtn" data-a="leaveSession" aria-label="Back">${icon('back', 22)}</button>
      <div class="tb-mid"><div class="tb-title">${esc(sessionHeading(d))}</div>
      <div class="tb-sub">${esc(weekLabel(state))}</div></div>
      <div class="tb-time">${icon('clock', 15)}<span data-since="${dr.startedAt}"></span></div>
    </header>`;
  if (d.kind === 'lift') return `<div class="screen sess">${head}${renderLiftBody(dr)}</div>`;
  if (d.kind === 'run') return `<div class="screen sess">${head}${renderRunBody(dr)}</div>`;
  return `<div class="screen sess">${head}${renderPtBody(dr)}</div>`;
}

function setRow(s, i, group, label) {
  return `
    <div class="trow ${s.done ? 'done' : ''} ${s.tmSet ? 'tmset' : ''}">
      <div class="c-set"><b>${label}</b><span>${s.pct}%${s.tmSet ? ' TM' : ''}</span></div>
      <div class="c-w"><input type="number" inputmode="decimal" data-f="${group}.${i}.w" value="${s.w ?? ''}" placeholder="lb" aria-label="Weight"></div>
      <div class="c-r"><input type="number" inputmode="numeric" data-f="${group}.${i}.r" value="${s.r ?? ''}" aria-label="Reps"></div>
      <div class="c-ok"><button class="okc ${s.done ? 'on' : ''}" data-a="toggleSet" data-g="${group}" data-i="${i}" aria-label="Log set">${icon('check', 18)}</button></div>
    </div>
    ${s.target && s.target !== String(s.r) || (s.w && !s.done) ? `<div class="tnote">${s.target && s.target !== String(s.r) ? `Target ${esc(s.target)} reps` : ''}${s.target && s.target !== String(s.r) && s.w ? ' · ' : ''}${s.w && !s.done ? plates(Number(s.w)) : ''}</div>` : ''}`;
}
const THEAD = '<div class="thead"><span>Set</span><span>Weight</span><span>Reps</span><span>Log</span></div>';

// when: 'before' = soreness (asked when you start the exercise), 'after' = pump/joints/workload
function fbBlock(a, i, when) {
  const qs = Object.entries(FB_QUESTIONS).filter(([, q]) => (when === 'before' ? q.before : !q.before));
  if (!qs.length) return '';
  return `<div class="fb">${qs.map(([k, q]) => `
    <div class="fb-q"><span>${q.label}</span>
      <div class="seg">${q.opts.map(([v, l]) => `<button class="${(a.fb || {})[k] === v ? 'on' : ''}" data-a="fb" data-i="${i}" data-q="${k}" data-v="${v}">${l}</button>`).join('')}</div>
    </div>`).join('')}</div>`;
}

function renderLiftBody(dr) {
  const d = dr.desc;
  const tm = state.settings.tm[d.lift];
  const last = lastLiftSession(d.lift);
  const warmDone = dr.warm.filter((w) => w.done).length;
  const warm = dr.warm.map((w, i) => `
    <div class="trow warm ${w.done ? 'done' : ''}">
      <div class="c-set"><b>W${i + 1}</b><span>${esc(w.label)}</span></div>
      <div class="c-w"><div class="ro">${w.w}</div></div>
      <div class="c-r"><div class="ro">${w.r}</div></div>
      <div class="c-ok"><button class="okc ${w.done ? 'on' : ''}" data-a="toggleWarm" data-i="${i}" aria-label="Log warm-up">${icon('check', 18)}</button></div>
    </div>`).join('');
  const sets = dr.sets.map((s, i) => setRow(s, i, 'sets', String(i + 1))).join('');
  const fsl = (dr.fsl || []).map((s, i) => setRow(s, i, 'fsl', String(i + 1))).join('');
  const accMax = d.accMax || 50;
  const acc = dr.acc.map((a, i) => {
    const total = a.sets.reduce((x, y) => x + (Number(y.r) || 0), 0);
    const target = sessionTarget(state, a.slot, accMax);
    const pct = Math.min(100, Math.round((total / target) * 100));
    const rows = a.sets.map((q, j) => `
      <div class="trow done">
        <div class="c-set"><b>${j + 1}</b></div>
        <div class="c-w"><input type="number" inputmode="decimal" data-f="acc.${i}.sets.${j}.w" value="${q.w ?? ''}" placeholder="BW" aria-label="Weight"></div>
        <div class="c-r"><input type="number" inputmode="numeric" data-f="acc.${i}.sets.${j}.r" value="${q.r}" aria-label="Reps"></div>
        <div class="c-ok"><button class="iconbtn sm" data-a="accDel" data-i="${i}" data-j="${j}" aria-label="Delete set">${icon('close', 16)}</button></div>
      </div>`).join('');
    const prev = !!a.last;
    return `
    <section class="ex">
      <div class="ex-head">
        <div><div class="ex-name">${esc(a.name)}</div>
        <div class="ex-meta">${a.cat ? `<span class="tag">${esc(a.cat)}</span>` : ''}Target ${target} reps · max ${accMax}</div></div>
        <div class="ex-count ${total > accMax ? 'over' : total >= target ? 'ok' : ''}"><b>${total}</b><span>/ ${target}</span></div>
      </div>
      <div class="pbar"><i style="width:${pct}%"></i></div>
      ${a.last ? `<div class="ex-last">Last time: ${esc(a.last)}</div>` : ''}
      ${prev ? fbBlock(a, i, 'before') : ''}
      ${a.sets.length ? THEAD + rows : ''}
      ${total > accMax ? '<div class="warn-text small pad">That\'s plenty. Do way less than you want.</div>' : ''}
      <div class="addrow">
        <input type="number" inputmode="decimal" data-f="acc.${i}.addW" value="${a.addW}" placeholder="BW" aria-label="Weight">
        <div class="stepper">
          <button data-a="accStep" data-i="${i}" data-d="-1" aria-label="Fewer reps">${icon('minus', 18)}</button>
          <input type="number" inputmode="numeric" data-f="acc.${i}.addR" value="${a.addR}" aria-label="Reps">
          <button data-a="accStep" data-i="${i}" data-d="1" aria-label="More reps">${icon('plus', 18)}</button>
        </div>
        <button class="btn primary addset" data-a="accAdd" data-i="${i}">Add set</button>
      </div>
      ${a.sets.length ? fbBlock(a, i, 'after') : ''}
    </section>`;
  }).join('');
  const lastTxt = last ? last.lift.sets.filter((s) => s.done).map((s) => `${s.w}×${s.r}`).join(', ') : '';
  return `
    ${!tm ? `<div class="card warn-card">No Training Max set for ${LIFTS[d.lift]}. <button class="btn small" data-a="tmQuick" data-lift="${d.lift}">Set TM</button></div>` : ''}
    ${d.note ? `<div class="callout">${icon('info', 18)}<span>${esc(d.note)}</span></div>` : ''}
    <section class="ex main">
      <div class="ex-head">
        <div><div class="ex-name">${esc(d.liftName)}</div>
        <div class="ex-meta"><span class="tag accent">${esc(d.scheme || 'Main')}</span>${tm ? `TM ${tm} lb` : ''}</div></div>
      </div>
      ${lastTxt ? `<div class="ex-last">Last time ${fmtShort(last.date)}: ${esc(lastTxt)}</div>` : ''}
      <details class="warmups" ${warmDone && warmDone < dr.warm.length ? 'open' : ''}><summary>Warm-up <span>${warmDone}/${dr.warm.length}</span></summary>${THEAD}${warm}</details>
      ${THEAD}${sets}
    </section>
    ${fsl ? `<section class="ex">
      <div class="ex-head"><div><div class="ex-name">${esc(d.liftName)} · FSL</div><div class="ex-meta"><span class="tag">Supplemental</span>3×5 @ ${dr.fsl[0].pct}%</div></div></div>
      ${THEAD}${fsl}</section>` : ''}
    <div class="rest-bar ${dr.lastCheck ? '' : 'hidden'}">${icon('clock', 16)} Rest <b data-since="${dr.lastCheck || ''}"></b></div>
    <h3 class="sec">Assistance</h3>
    ${acc}
    <div class="field"><label>Notes</label><textarea data-f="notes" rows="2" placeholder="How did it feel?">${esc(dr.notes)}</textarea></div>
    <button class="btn big primary finish" data-a="finish">Finish workout</button>`;
}

function effortRow(val) {
  return `<div class="effort">${Array.from({ length: 10 }, (_, i) => `<button class="${val === i + 1 ? 'on' : ''}" data-a="effort" data-v="${i + 1}">${i + 1}</button>`).join('')}</div>`;
}

function maxTestCard(dr, first) {
  return `
    <div class="card">
      <h3>Push-up & sit-up max test</h3>
      <p class="muted small">${first ? 'Do this first, while you\'re fresh. ' : ''}Max push-ups in 1 minute, rest 3 minutes, then max sit-ups in 1 minute. This part is all-out.</p>
      <button class="btn ghost" data-a="minuteTimer"><span id="minT">▶︎ 1-minute timer</span></button>
      <div class="two">
        <div class="field"><label>Push-ups</label><input type="number" inputmode="numeric" data-f="pushups" value="${esc(dr.pushups)}" class="bigin"></div>
        <div class="field"><label>Sit-ups</label><input type="number" inputmode="numeric" data-f="situps" value="${esc(dr.situps)}" class="bigin"></div>
      </div>
    </div>`;
}

function renderRunBody(dr) {
  const d = dr.desc;
  if (d.type === 'repeats') return renderRepeatsBody(dr);
  const totalSec = d.steps.reduce((a, s) => a + (s.sec || s.target || 0), 0);
  const tr = dr.timerResult;
  const lapRows = tr && tr.laps.length ? `<div class="laps">${tr.laps.map((l, i) => `<div><span>Rep ${i + 1}</span><b>${fmtTime(l.sec)}</b>${l.target ? `<span class="${l.sec <= l.target ? 'under' : 'over'}">${l.sec <= l.target ? '✓' : '+' + fmtTime(l.sec - l.target)}</span>` : ''}</div>`).join('')}</div>` : '';
  return `
    <div class="card">
      <div class="nx-detail">${esc(d.title)}</div>
      <p class="muted">${esc(d.detail)}</p>
      ${d.tt ? '<div class="cue-card card">This is a test, so it\'s all-out. Every other run leaves something in the tank.</div>' : `<div class="cue-card card">${esc(PACE_CUE)}<br>${esc(HALF_RULE)}</div>`}
      <details><summary class="muted small">${d.steps.length} steps · about ${Math.round(totalSec / 60)} min</summary>
        <ol class="steps">${d.steps.map((s) => `<li>${esc(s.label)}${s.sec ? ` — ${fmtTime(s.sec)}` : s.target ? ` — target ${fmtTime(s.target)}` : ''}</li>`).join('')}</ol>
      </details>
      <button class="btn huge primary" data-a="startTimer">${tr ? 'Restart timer' : 'Start timer'}</button>
      ${tr ? `<div class="ok-text">Timer done: ${fmtTime(tr.totalSec)} total${tr.completedAll ? '' : ' (ended early)'}</div>${lapRows}` : ''}
    </div>
    <div class="card">
      <div class="field"><label>${d.tt ? `${d.tt === '2mi' ? '2-mile' : '1-mile'} time (mm:ss)` : 'Total time (mm:ss)'}</label>
        <input type="text" inputmode="numeric" data-f="time" value="${esc(dr.time)}" placeholder="e.g. 7:45" class="bigin"></div>
      <label>Effort (1 = easy, 10 = all-out) <span class="muted small">optional</span></label>
      ${effortRow(dr.effort)}
    </div>
    ${d.maxTest ? maxTestCard(dr, false) : ''}
    <div class="field"><label>Notes</label><textarea data-f="notes" rows="2" placeholder="Weather, how you felt…">${esc(dr.notes)}</textarea></div>
    <button class="btn big primary finish" data-a="finish">Finish workout</button>`;
}

function renderRepeatsBody(dr) {
  const d = dr.desc;
  const started = dr.rr && dr.rr.reps.length > 0;
  const opt = d.options[dr.pick] || d.options[0];
  const st = dr.rr ? repStats(dr.rr.reps) : null;
  const finished = dr.rr && dr.rr.phase === 'done';
  const laps = st && st.count ? `<div class="laps">${dr.rr.reps.map((r, i) => `<div><span>${i + 1}. ${r.dist} m</span><b>${fmtTime(r.sec)}</b><span class="muted">${fmtTime(Math.round((r.sec / r.dist) * 400))}/400</span></div>`).join('')}</div>` : '';
  return `
    ${d.maxTest ? maxTestCard(dr, true) : ''}
    <div class="card">
      <div class="nx-detail">${fmtDist(d.dist)} in repeats${d.easy ? ' · relaxed' : ''}</div>
      <p class="muted small">Pick how to split it up${started ? ' (locked once you start)' : ''}:</p>
      <div class="chips opts">${d.options.map((o, i) => `<button class="chip ${i === dr.pick ? 'on' : ''}" data-a="pickOpt" data-i="${i}" ${started ? 'disabled' : ''}>${optLabel(o)}</button>`).join('')}</div>
      <div class="cue-card card">${esc(PACE_CUE)}<br>${esc(HALF_RULE)}<br>${d.restMode === 'ratio' ? 'Rest 3× each repeat\'s time (a 70 s 400 m gets 3:30). The app counts it down and beeps.' : 'Rest as needed between repeats. Start the next one when your breathing settles.'}</div>
      ${d.capNote ? `<div class="warn-text small">${esc(d.capNote)}</div>` : ''}
      <button class="btn huge primary" data-a="startRepeats">${finished ? 'Repeats done · view' : started ? 'Resume repeats' : `Start ${optLabel(opt)} ▶︎`}</button>
      ${st && st.count ? `<div class="statgrid">
        <div><b>${fmtDist(st.totalM)}</b><span>of ${fmtDist(d.dist)}</span></div>
        <div><b>${st.avg400 ? fmtTime(Math.round(st.avg400)) : '–'}</b><span>avg 400 m</span></div>
        <div><b>${st.fastest ? fmtTime(st.fastest.sec) : '–'}</b><span>fastest${st.fastest ? ` (${st.fastest.dist} m)` : ''}</span></div>
      </div>${laps}` : ''}
    </div>
    <div class="card">
      <label>Effort (1 = easy, 10 = all-out) <span class="muted small">optional · aim for 5–7</span></label>
      ${effortRow(dr.effort)}
    </div>
    <div class="field"><label>Notes</label><textarea data-f="notes" rows="2" placeholder="Weather, how you felt…">${esc(dr.notes)}</textarea></div>
    <button class="btn big primary finish" data-a="finish">Finish workout</button>`;
}

function renderPtBody(dr) {
  return `
    <div class="card">
      <div class="nx-detail">PT test · ${fmtDate(dr.desc.date, true)}</div>
      <p class="muted small">Log your official results. Then celebrate — you earned it.</p>
      <div class="field"><label>2-mile run time (mm:ss)</label><input type="text" inputmode="numeric" data-f="time" value="${esc(dr.time)}" class="bigin" placeholder="e.g. 15:58"></div>
      <div class="two">
        <div class="field"><label>Push-ups</label><input type="number" inputmode="numeric" data-f="pushups" value="${esc(dr.pushups)}" class="bigin"></div>
        <div class="field"><label>Sit-ups</label><input type="number" inputmode="numeric" data-f="situps" value="${esc(dr.situps)}" class="bigin"></div>
      </div>
      <label>Did you pass?</label>
      <div class="two">
        <button class="btn ${dr.passed === true ? 'primary' : 'ghost'}" data-a="ptPass" data-v="1">Passed</button>
        <button class="btn ${dr.passed === false ? 'primary' : 'ghost'}" data-a="ptPass" data-v="0">Not this time</button>
      </div>
    </div>
    <div class="field"><label>Notes</label><textarea data-f="notes" rows="2">${esc(dr.notes)}</textarea></div>
    <button class="btn big primary finish" data-a="finish">Finish</button>`;
}

// ---------- Finishing a session ----------
function snapshot() {
  return clone({ plan: state.plan, tm: state.settings.tm, holds: state.holds, bestStreak: state.bestStreak, accTargets: state.accTargets || {} });
}

function finishSession() {
  const dr = state.draft;
  const d = dr.desc;
  const t = today();
  const rec = { id: uid(), date: t, key: d.key, kind: d.kind, title: sessionHeading(d), detail: d.kind === 'lift' ? d.detail : d.title, planLabel: weekLabel(state), phase: d.phase || null, week: state.plan.weekStart, startedAt: dr.startedAt, finishedAt: Date.now(), notes: dr.notes || '', prs: [], before: snapshot() };
  const badgeCands = [];

  if (d.kind === 'lift') {
    const sets = dr.sets.map((s) => ({ pct: s.pct, w: num(s.w), r: num(s.r), done: s.done, tmSet: !!s.tmSet }));
    const fsl = (dr.fsl || []).map((s) => ({ pct: s.pct, w: num(s.w), r: num(s.r), done: s.done }));
    if (!sets.some((s) => s.done) && !fsl.some((s) => s.done) && !dr.acc.some((a) => a.sets.length)) {
      if (!confirm('Nothing is checked off yet. Log this session anyway?')) return;
    }
    rec.lift = { lift: d.lift, scheme: d.scheme, sets, fsl, warm: dr.warm, acc: dr.acc.map((a) => ({ slot: a.slot, name: a.name, cat: a.cat, sets: a.sets.map((q) => ({ r: num(q.r) || 0, w: num(q.w) })).filter((q) => q.r > 0), fb: a.fb ? Object.fromEntries(Object.entries(a.fb).filter(([, v]) => v)) : undefined })) };
    rec.accChanges = applyFeedback(state, rec.lift.acc, t);
    // 7th Week TM test: 5 strong reps raises the TM; fewer suggests a new one (85% of est. 1RM)
    const tmSet = sets.find((x) => x.tmSet);
    if (d.phase === 'tmtest' && tmSet && tmSet.done && tmSet.w && tmSet.r) {
      const res = tmTestResult(d.lift, tmSet.w, tmSet.r);
      if (res.passed) {
        const up = raiseTm(state, d.lift, t, 'TM test passed');
        if (up) state.tmHistory[state.tmHistory.length - 1].sid = rec.id;
        rec.tmTest = { lift: d.lift, reps: tmSet.r, passed: true, from: up && up.from, to: up && up.to };
        rec.prs.push(`TM TEST PASSED: ${Math.min(tmSet.r, 5)} strong reps at ${tmSet.w}. ${LIFTS[d.lift]} TM ${up ? `${up.from} → ${up.to} lb` : 'goes up'}.`);
      } else {
        rec.tmTest = { lift: d.lift, reps: tmSet.r, passed: false, from: state.settings.tm[d.lift], suggest: res.suggest };
        rec.prs.push(`TM test: ${tmSet.r} rep${tmSet.r === 1 ? '' : 's'} at ${tmSet.w}. Suggested new TM: ${res.suggest} lb.`);
      }
    }
    const e = sessionE1rm(rec);
    const prev = bestE1rm(state, d.lift);
    if (e) {
      if (prev == null) rec.prs.push(`Baseline set: ${LIFTS[d.lift]} est. 1RM ${Math.round(e)} lb`);
      else if (e > prev + 0.01) {
        rec.prs.push(`NEW PR! ${LIFTS[d.lift]} est. 1RM ${Math.round(e)} lb (+${Math.round(e - prev)})`);
        badgeCands.push({ id: 'pr_' + d.lift, key: `pr_${d.lift}:${rec.id}`, text: `${LIFTS[d.lift]} est. 1RM ${Math.round(e)} lb` });
      }
    }
  } else if (d.kind === 'run' && d.type === 'repeats') {
    const reps = dr.rr ? dr.rr.reps : [];
    if (!reps.length && !confirm('No repeats logged yet. Log this session anyway?')) return;
    const st = repStats(reps);
    const opt = d.options[dr.pick] || d.options[0];
    rec.run = {
      type: 'repeats', dist: d.dist, option: optLabel(opt), reps, totalM: st.totalM, timeSec: st.totalSec || null,
      avg400: st.avg400 ? Math.round(st.avg400) : null, miles: st.totalM ? Math.round((st.totalM / 1609.34) * 100) / 100 : null,
      effort: dr.effort, restMode: d.restMode,
    };
    if (st.fastest400) {
      const prev = best400(state);
      if (prev == null) rec.prs.push(`First 400 m repeat: ${fmtTime(st.fastest400)}`);
      else if (st.fastest400 < prev) {
        rec.prs.push(`NEW FASTEST 400 m! ${fmtTime(st.fastest400)} (−${prev - st.fastest400} s)`);
        badgeCands.push({ id: 'best_400', key: `best_400:${rec.id}`, text: `400 m in ${fmtTime(st.fastest400)}` });
      }
    }
    if (d.maxTest) maxTestPRs(rec, num(dr.pushups), num(dr.situps), badgeCands);
  } else if (d.kind === 'run') {
    const timeSec = parseTime(dr.time);
    const miles = num(dr.miles) || d.estMiles || null;
    const tr = dr.timerResult;
    const longest = tr ? tr.longestRunSec : (d.continuousMin && timeSec ? Math.min(timeSec, d.continuousMin * 60) : 0);
    rec.run = { type: d.type, tt: d.tt || null, timeSec, miles, effort: dr.effort, laps: tr ? tr.laps : [], continuous20: (d.continuousMin || 0) >= 20 && longest >= 1170 };
    if (d.tt && timeSec) {
      const prev = bestTrial(state, d.tt);
      const name = d.tt === '2mi' ? '2-mile' : '1-mile';
      if (prev == null) {
        rec.prs.push(`First ${name} time trial: ${fmtTime(timeSec)}`);
        if (d.tt === '1mi') badgeCands.push({ id: 'best_1mi', key: `best_1mi:${rec.id}`, text: `1-mile: ${fmtTime(timeSec)}` });
      } else if (timeSec < prev) {
        rec.prs.push(`NEW ${name.toUpperCase()} BEST! ${fmtTime(timeSec)} (−${fmtTime(prev - timeSec)})`);
        badgeCands.push({ id: d.tt === '2mi' ? 'best_2mi' : 'best_1mi', key: `best_${d.tt}:${rec.id}`, text: `${name}: ${fmtTime(timeSec)}` });
      }
    }
    if (d.maxTest) maxTestPRs(rec, num(dr.pushups), num(dr.situps), badgeCands);
  } else {
    const run2mi = parseTime(dr.time);
    const pu = num(dr.pushups), su = num(dr.situps);
    rec.pt = { run2mi, pushups: pu, situps: su, passed: dr.passed, testDate: d.date };
    if (run2mi) {
      const prev = bestTrial(state, '2mi');
      if (prev != null && run2mi < prev) {
        rec.prs.push(`NEW 2-MILE BEST! ${fmtTime(run2mi)}`);
        badgeCands.push({ id: 'best_2mi', key: `best_2mi:${rec.id}`, text: `2-mile: ${fmtTime(run2mi)}` });
      }
    }
    maxTestPRs(rec, pu, su, badgeCands);
    state.ptResults.push({ date: t, testDate: d.date, run2mi, pushups: pu, situps: su, passed: dr.passed, sid: rec.id });
    if (dr.passed) rec.prs.push('PT test passed');
  }

  const gap = daysSinceLastSession(state, t);
  rec.comeback = gap != null && gap >= COMEBACK_DAYS;
  if (rec.comeback) {
    rec.prs.unshift(`COMEBACK! First session in ${gap} days`);
    badgeCands.push({ id: 'comeback', key: `comeback:${rec.id}`, text: `Back after ${gap} days off` });
  }
  rec.chest = rollChest(Math.random, rec.comeback || d.kind === 'pt' ? 3 : 0);
  rec.chestOpened = false;
  rec.xpBefore = computeXp(state, t).total;
  state.sessions.push(rec);
  rec.notesPlan = advance(state, t);
  state.draft = null;
  const fresh = [...award(state, badgeCands, t), ...evaluate(state, t)];
  rec.badgeKeys = fresh.map((b) => b.key);
  persist();
  view = { name: 'summary', id: rec.id, fresh };
  render();
  window.scrollTo(0, 0);
  buzz([40, 60, 40, 60, 120]);
  if (state.settings.sound) { unlockAudio(); beep(784, 0.12); beep(988, 0.12, 0.13); beep(1319, 0.35, 0.26); }
  confetti(fresh.length ? 2 : 1);
}

function maxTestPRs(rec, pu, su, cands) {
  if (pu == null && su == null) return;
  const prevPu = Math.max(-1, ...state.maxTests.map((m) => m.pushups || 0));
  const prevSu = Math.max(-1, ...state.maxTests.map((m) => m.situps || 0));
  const first = !state.maxTests.length;
  state.maxTests.push({ date: rec.date, pushups: pu, situps: su, sid: rec.id });
  rec.maxTest = { pushups: pu, situps: su };
  if (first) { rec.prs.push(`Baseline: ${pu ?? '–'} push-ups, ${su ?? '–'} sit-ups`); return; }
  if (pu != null && pu > prevPu) { rec.prs.push(`NEW PUSH-UP MAX! ${pu}`); cands.push({ id: 'pushup_max', key: `pushup_max:${rec.id}`, text: `${pu} push-ups` }); }
  if (su != null && su > prevSu) { rec.prs.push(`NEW SIT-UP MAX! ${su}`); cands.push({ id: 'situp_max', key: `situp_max:${rec.id}`, text: `${su} sit-ups` }); }
}

function undoLast() {
  const rec = state.sessions[state.sessions.length - 1];
  if (!rec) return;
  if (!confirm(`Undo "${rec.title}" from ${fmtShort(rec.date)}? The plan goes back one step.`)) return;
  const b = rec.before;
  if (b) {
    // only restore the plan position if it was saved by this version of the plan
    if (b.plan && b.plan.cal) { state.plan.idx = b.plan.idx; state.plan.weekStart = b.plan.weekStart; state.plan.raised = b.plan.raised || []; }
    state.settings.tm = b.tm; state.holds = b.holds;
    if (b.accTargets) state.accTargets = b.accTargets;
    state.bestStreak = b.bestStreak;
  }
  const keys = new Set(rec.badgeKeys || []);
  state.badges = state.badges.filter((x) => !keys.has(x.key));
  state.maxTests = state.maxTests.filter((m) => m.sid !== rec.id);
  state.ptResults = state.ptResults.filter((m) => m.sid !== rec.id);
  state.tmHistory = state.tmHistory.filter((h) => h.sid !== rec.id);
  state.sessions.pop();
  commit();
  toast('Session undone');
}

// ---------- Summary ----------
function renderSummary() {
  const rec = state.sessions.find((x) => x.id === view.id);
  if (!rec) { view = { name: 'home' }; return renderHome(); }
  const st = streakInfo(state);
  const wk = weekProgress(state);
  const nx = nextSession(state);
  const mins = Math.max(1, Math.round((rec.finishedAt - rec.startedAt) / 60000));
  let stats = [];
  if (rec.lift) {
    const done = rec.lift.sets.filter((s) => s.done);
    const top = done[done.length - 1];
    const vol = done.reduce((a, s) => a + s.w * s.r, 0) + rec.lift.acc.reduce((a, q) => a + q.sets.reduce((b, s) => b + (Number(s.w) || 0) * (Number(s.r) || 0), 0), 0);
    const accReps = rec.lift.acc.reduce((a, q) => a + q.sets.reduce((b, s) => b + (Number(s.r) || 0), 0), 0);
    const fslDone = (rec.lift.fsl || []).filter((s) => s.done);
    const vol2 = vol + fslDone.reduce((a, s) => a + (s.w || 0) * (s.r || 0), 0);
    stats = [[`${done.length}/${rec.lift.sets.length}`, 'main sets'], [top ? `${top.w}×${top.r}` : '–', 'top set'], [vol2.toLocaleString(), 'lb moved'], [accReps, 'assistance reps'], [mins + ' min', 'duration']];
    if ((rec.lift.fsl || []).length) stats.splice(1, 0, [`${fslDone.length}/3`, 'FSL sets']);
  } else if (rec.run && rec.run.type === 'repeats') {
    const r = rec.run;
    const st = repStats(r.reps || []);
    stats = [[fmtDist(r.totalM || 0), `of ${fmtDist(r.dist)}`], [String(st.count), 'repeats'], [r.avg400 ? fmtTime(r.avg400) : '–', 'avg 400 m'], [st.fastest ? `${fmtTime(st.fastest.sec)}` : '–', st.fastest ? `fastest (${st.fastest.dist} m)` : 'fastest rep']];
    if (rec.maxTest) stats.push([rec.maxTest.pushups ?? '–', 'push-ups'], [rec.maxTest.situps ?? '–', 'sit-ups']);
  } else if (rec.run) {
    const r = rec.run;
    stats = [[fmtTime(r.timeSec), r.tt ? 'trial time' : 'time'], [r.miles ? r.miles.toFixed(2) : '–', 'miles']];
    if (r.miles && r.timeSec) stats.push([fmtTime(r.timeSec / r.miles), 'per mile']);
    if (r.effort) stats.push([r.effort + '/10', 'effort']);
    if (rec.maxTest) stats.push([rec.maxTest.pushups ?? '–', 'push-ups'], [rec.maxTest.situps ?? '–', 'sit-ups']);
  } else if (rec.pt) {
    stats = [[fmtTime(rec.pt.run2mi), '2-mile'], [rec.pt.pushups ?? '–', 'push-ups'], [rec.pt.situps ?? '–', 'sit-ups']];
  }
  const fresh = view.fresh || [];
  const wl = nx.weekLength || 6;
  const doneTotal = Math.min(wk.done, wl) + Math.min(wk.cond, COND_TARGET);
  const dots = Array.from({ length: wl + COND_TARGET }, (_, i) => `<i class="${i < doneTotal ? 'on' : ''}"></i>`).join('');
  const tt = rec.tmTest;
  const tmCard = tt && !tt.passed && !tt.decided ? `<div class="card warn-card">
      <b>New Training Max for ${LIFTS[tt.lift]}?</b>
      <p class="small">You got ${tt.reps} rep${tt.reps === 1 ? '' : 's'} at your TM. 5 strong reps means the TM fits. Fewer means it's a bit heavy, so the app suggests 85% of your estimated 1RM.</p>
      <button class="btn primary" data-a="acceptTm" data-id="${rec.id}">Use ${tt.suggest} lb</button>
      <button class="btn ghost" data-a="keepTm" data-id="${rec.id}">Keep ${tt.from} lb</button>
    </div>` : '';
  const cw = conditioningWeek(state);
  const ctg = conditioningTarget(state);
  const condOffer = rec.lift && cw.count < COND_TARGET && !(state.conditioning || []).some((c) => c.date === today())
    ? `<button class="btn big primary mob-offer" data-a="condModal">Easy conditioning · ${ctg.min}–${ctg.max} min</button>` : '';
  const ac = rec.accChanges || [];
  const accCard = ac.length ? `<div class="card list">
      <div class="card-h">Assistance next time</div>
      ${ac.map((c) => `<div class="li"><div><b>${esc(c.name)}</b><div class="muted small">${esc(c.why)}</div></div>
        <div class="delta ${c.to > c.from ? 'up' : c.to < c.from ? 'down' : ''}">${icon(c.to > c.from ? 'up' : c.to < c.from ? 'down' : 'hold', 16)}${c.to}</div></div>`).join('')}
    </div>` : '';
  return `
  <div class="screen summary">
    <div class="hero">
      <div class="hero-check">${icon('check', 34)}</div>
      <h1>Workout complete</h1>
      <p class="muted">${esc(rec.title)} · ${fmtShort(rec.date)}</p>
    </div>
    <div class="statgrid">${stats.map(([v, l]) => `<div><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('')}</div>
    ${rec.prs.length ? `<div class="card prs">${rec.prs.map((p) => `<div class="pr">${icon('bolt', 16)}<span>${esc(p)}</span></div>`).join('')}</div>` : ''}
    ${tmCard}
    ${accCard}
    ${summaryXp(rec, fresh)}
    ${fresh.length ? `<div class="card list"><div class="card-h">Badges unlocked</div>${fresh.map((b) => `<div class="unlocked"><span class="bicon">${BADGE_BY_ID[b.id].icon}</span><div><b>${esc(BADGE_BY_ID[b.id].name)}</b><br><span class="muted small">${esc(b.text !== BADGE_BY_ID[b.id].name ? b.text : BADGE_BY_ID[b.id].desc)}</span></div></div>`).join('')}</div>` : ''}
    <div class="card streak">
      ${flameHtml(st)}
      <div><div class="streak-num">${st.days}<span> day streak</span></div><div class="muted">Best ${st.best} · ${doneTotal}/${wl + COND_TARGET} this week</div><div class="dots">${dots}</div></div>
    </div>
    ${(rec.notesPlan || []).map((n) => `<div class="callout">${icon('info', 18)}<span>${esc(n)}</span></div>`).join('')}
    <div class="card next ${nx.kind}">
      <div class="nx-label">Next up</div>
      <div class="nx-title">${esc(sessionHeading(nx))}</div>
      <div class="muted">${esc(nx.kind === 'lift' ? nx.detail : nx.kind === 'done' ? 'Rest, mobility and easy conditioning until next week' : nx.options ? `Suggested: ${optLabel(nx.options[nx.pick || 0])}` : nx.title)}</div>
    </div>
    ${condOffer}
    ${state.mobility[today()] ? '' : `<button class="btn big ghost mob-offer" data-a="mobility" data-from="${rec.kind}">Start mobility (~15 min)</button>`}
    <button class="btn big ${condOffer ? 'ghost' : 'primary'}" data-a="go" data-v="home">Done</button>
  </div>`;
}

// ---------- Progress ----------
function renderProgress() {
  const s = state.settings, p = state.plan, t = today();
  const ptDays = s.nextTestDate ? diffDays(t, s.nextTestDate) : null;
  const doneDays = {};
  for (const x of realSessions(state)) doneDays[x.date] = (doneDays[x.date] || 0) + 1;
  const level = (d) => doneDays[d] ? (doneDays[d] > 1 ? 3 : 2) : state.mobility[d] ? 1 : 0;
  const yearCount = realSessions(state).filter((x) => x.date.startsWith(String(hmYear))).length;

  // weight
  const ws = weightSeries(state);
  const g = s.goal;
  const wChart = lineChart({
    series: [
      { points: ws.map((w) => ({ date: w.date, y: w.lb })), color: '#7c8aa5', line: false, r: 2.5, dotOpacity: 0.6, label: 'Daily' },
      { points: ws.map((w) => ({ date: w.date, y: w.avg })), color: '#ff7a1a', dots: false, width: 3, label: '7-day avg' },
    ],
    yFmt: (v) => Math.round(v),
    goal: g.type === 'lose' ? { y: g.target, label: `Goal ${g.target}` } : null,
    band: g.type === 'maintain' ? { min: g.min, max: g.max } : null,
    emptyText: 'Log your morning weight to see your trend',
  });
  const colors = { bench: '#ff7a1a', squat: '#3fb8ff', deadlift: '#b07cff', press: '#3ddc84' };
  const eChart = lineChart({
    series: LIFT_ORDER.map((l) => ({ points: e1rmHistory(state, l).map((q) => ({ date: q.date, y: q.v })), color: colors[l], label: LIFTS[l].replace('Trap bar ', '') })).filter((x) => x.points.length),
    emptyText: 'Finish a lift session to start tracking',
  });
  const t1 = trialHistory(state, '1mi'), t2 = trialHistory(state, '2mi');
  const rChart = lineChart({
    series: [{ points: t2.map((q) => ({ date: q.date, y: q.sec })), color: '#ff7a1a', label: '2-mile' }].filter((x) => x.points.length),
    yFmt: (v) => fmtTime(v),
    goal: t2.length ? { y: s.goal2mi, label: `Goal ${fmtTime(s.goal2mi)}` } : null,
    emptyText: 'Your PT test 2-mile times show up here',
  });
  const r1Chart = lineChart({
    series: [{ points: t1.map((q) => ({ date: q.date, y: q.sec })), color: '#3fb8ff', label: '1-mile' }].filter((x) => x.points.length),
    yFmt: (v) => fmtTime(v),
    emptyText: 'The 1-mile test is Run 3 of each deload 7th Week',
  });
  const repRuns = realSessions(state).filter((x) => x.run && x.run.type === 'repeats' && x.run.avg400);
  const repChart = lineChart({
    series: [{ points: repRuns.map((x) => ({ date: x.date, y: x.run.avg400 })), color: '#3ddc84', label: 'Avg 400 m' }].filter((x) => x.points.length),
    yFmt: (v) => fmtTime(v),
    emptyText: 'Repeat sessions will show up here',
  });
  const b400 = best400(state);
  const condAll = (state.conditioning || []).slice().sort((a, b) => (a.date < b.date ? 1 : -1));
  const condRun = conditioningWeeksInARow(state);
  const mChart = lineChart({
    series: [
      { points: state.maxTests.filter((m) => m.pushups != null).map((m) => ({ date: m.date, y: m.pushups })), color: '#ff7a1a', label: 'Push-ups' },
      { points: state.maxTests.filter((m) => m.situps != null).map((m) => ({ date: m.date, y: m.situps })), color: '#3ddc84', label: 'Sit-ups' },
    ].filter((x) => x.points.length),
    emptyText: 'Max tests happen in each 7th Week',
  });
  const hist = [...state.sessions].reverse().slice(0, view.allHist ? 400 : 12);
  const best2 = bestTrial(state, '2mi'), best1 = bestTrial(state, '1mi');
  const years = [...new Set(realSessions(state).map((x) => Number(x.date.slice(0, 4))))].sort((a, b) => b - a);

  return `
  <div class="screen">
    <h2>Progress</h2>
    <div class="card countdown">
      ${ptDays != null && ptDays >= 0
        ? `<div class="cd-big">${ptDays}<span>days</span></div><div><b>Next PT test</b><br>${fmtDate(s.nextTestDate, true)}<br><span class="muted small">${esc(weekLabel(state))}</span></div>`
        : `<div class="cd-big">∞</div><div><b>${esc(weekLabel(state))}</b><br><span class="muted small">No upcoming PT test. Add one in Settings and the app schedules the 8 weeks before it.</span></div>`}
    </div>
    <div class="card">
      <div class="row between"><h3>${hmYear} · ${yearCount} sessions</h3>
        <div><button class="btn small ghost" data-a="hmYear" data-d="-1">◀︎</button> <button class="btn small ghost" data-a="hmYear" data-d="1">▶︎</button></div></div>
      ${heatmap(hmYear, level, t, (d) => !!state.mobility[d])}
      <div class="legend"><span><i class="hm2"></i>Trained</span><span><i class="hm3"></i>2+ sessions</span><span><i class="hm1"></i>Mobility only</span><span><i class="dot"></i>+ mobility</span></div>
    </div>
    <div class="card"><h3>Bodyweight</h3>${weightLine()}${wChart}</div>
    <div class="card"><h3>Estimated 1RM</h3>
      <div class="pbs">${LIFT_ORDER.map((l) => { const v = bestE1rm(state, l); return v ? `<div><b>${Math.round(v)}</b><span>${LIFTS[l].replace('Trap bar ', '')}</span></div>` : ''; }).join('')}</div>
      ${eChart}</div>
    <div class="card"><h3>Repeat runs</h3>
      <div class="pbs"><div><b>${repRuns.length}</b><span>repeat sessions</span></div>${b400 ? `<div><b>${fmtTime(b400)}</b><span>fastest 400 m</span></div>` : ''}<div><b>${totalMiles(state).toFixed(1)}</b><span>total miles</span></div></div>
      ${repChart}</div>
    <div class="card"><h3>1-mile test</h3>
      <div class="pbs">${best1 ? `<div><b>${fmtTime(best1)}</b><span>1-mile best</span></div>` : ''}<div><b>${t1.length}</b><span>tests</span></div></div>
      ${r1Chart}</div>
    <div class="card"><h3>2-mile (PT test)</h3>
      <div class="pbs">${best2 ? `<div><b>${fmtTime(best2)}</b><span>2-mile best</span></div>` : ''}<div><b>${fmtTime(s.goal2mi)}</b><span>goal</span></div></div>
      ${rChart}</div>
    <div class="card"><h3>Easy conditioning</h3>
      <div class="pbs"><div><b>${Math.min(conditioningWeek(state).count, 3)}/3</b><span>this week</span></div><div><b>${condRun}</b><span>full weeks in a row</span></div><div><b>${condAll.reduce((a, c) => a + (Number(c.minutes) || 0), 0)}</b><span>total minutes</span></div></div>
      ${condAll.length ? condAll.slice(0, 8).map((c) => `<div class="hist"><div><b>${esc(c.type)}</b> · ${c.minutes} min<br><span class="muted small">${fmtDate(c.date)}</span></div><button class="btn small ghost" data-a="condDel" data-id="${c.id}">✕</button></div>`).join('') : '<p class="muted small">Log 3 easy sessions a week: brisk walk, bike or weight-vest walk.</p>'}
    </div>
    <div class="card"><h3>Push-up & sit-up max</h3>${mChart}</div>
    <div class="card"><h3>PT test history</h3>
      ${state.ptResults.length ? state.ptResults.map((r) => `<div class="hist"><div><b>${fmtDate(r.date, true)}</b><br><span class="muted small">2-mile ${fmtTime(r.run2mi)} · ${r.pushups ?? '–'} push-ups · ${r.situps ?? '–'} sit-ups</span></div><span>${r.passed ? '✅' : r.passed === false ? '—' : ''}</span></div>`).join('') : '<p class="muted small">Your PT test results will be saved here.</p>'}
    </div>
    <div class="card"><h3>Year in review</h3>
      ${years.length ? years.map((y) => `<button class="btn ghost" data-a="yearReview" data-y="${y}">${y} recap</button>`).join(' ') : '<p class="muted small">Your first recap unlocks after your first session.</p>'}
    </div>
    <div class="card"><h3>History</h3>
      ${hist.length ? hist.map((x, i) => `
        <div class="hist">
          <div><b>${KIND_ICON[x.kind] || ''} ${esc(x.title)}</b>${x.skipped ? ' <span class="muted">(skipped)</span>' : ''}<br><span class="muted small">${fmtDate(x.date)} · ${esc(histLine(x))}</span></div>
          ${i === 0 ? '<button class="btn small ghost" data-a="undo">Undo</button>' : ''}
        </div>`).join('') : '<p class="muted small">Nothing logged yet.</p>'}
      ${!view.allHist && state.sessions.length > 12 ? '<button class="btn ghost" data-a="allHist">Show all</button>' : ''}
    </div>
  </div>`;
}

function histLine(x) {
  if (x.skipped) return x.detail || '';
  if (x.lift) return [...x.lift.sets, ...(x.lift.fsl || [])].filter((s) => s.done).map((s) => `${s.w}×${s.r}`).join(', ') || x.detail;
  if (x.run && x.run.type === 'repeats') return [x.run.option, fmtDist(x.run.totalM || 0), x.run.avg400 ? `avg ${fmtTime(x.run.avg400)}/400` : ''].filter(Boolean).join(' · ');
  if (x.run) return [x.detail, x.run.timeSec ? fmtTime(x.run.timeSec) : '', x.run.miles ? x.run.miles + ' mi' : ''].filter(Boolean).join(' · ');
  if (x.pt) return `2-mile ${fmtTime(x.pt.run2mi)}`;
  return '';
}

// ---------- Badges ----------
function renderBadges() {
  const unlocked = BADGES.filter((b) => badgeCount(state, b.id) > 0).length;
  return `
  <div class="screen">
    <h2>Badges</h2>
    <p class="muted">${unlocked} of ${BADGES.length} unlocked · ${state.badges.length} earned in total</p>
    <div class="shelf">
      ${BADGES.map((b) => {
        const c = badgeCount(state, b.id);
        return `<button class="badge ${c ? 'got' : 'locked'}" data-a="badgeInfo" data-id="${b.id}">
          <span class="bicon">${b.icon}</span>
          <b>${esc(b.name)}</b>
          ${c > 1 ? `<span class="bcount">×${c}</span>` : ''}
        </button>`;
      }).join('')}
    </div>
  </div>`;
}

// ---------- Settings ----------
function renderSettings() {
  const s = state.settings, p = state.plan;
  const tmRow = (lift) => `
    <div class="field"><label>${LIFTS[lift]}</label>
      <div class="row">
        <input type="number" inputmode="decimal" data-s="tm.${lift}" value="${s.tm[lift] ?? ''}" placeholder="lb">
        <button class="btn small ghost" data-a="tmHelper" data-lift="${lift}">Calc</button>
      </div>
    </div>`;
  const swapRow = (slot) => {
    const def = ACCESSORY_SLOTS[slot];
    const cur = accName(s, slot);
    const opts = def.options.includes(cur) ? def.options : [...def.options, cur];
    return `<div class="field"><label>${def.day} · ${def.cat}</label>
      <select data-swap="${slot}">${opts.map((o) => `<option ${o === cur ? 'selected' : ''}>${esc(o)}</option>`).join('')}<option value="__custom">Custom…</option></select></div>`;
  };
  const g = s.goal;
  const sess = weekSessions(state);
  const curWS = p.weekStart;
  const calRows = p.cal ? calendarWeeks(state, 1).map((w) => `
      <div class="calrow ${w.start === curWS ? 'now' : ''} ${w.isTest ? 'test' : ''}">
        <span class="cal-d">${fmtShort(w.start)}–${fmtShort(w.end)}</span>
        <span class="cal-l">${esc(w.label)}${w.isTest ? ` · test ${fmtShort(p.cal.testDate)}` : ''}</span>
        <span class="cal-r muted small">${w.runs.join(' / ')}</span>
      </div>`).join('') : '';
  const hasPre = (() => { try { return !!localStorage.getItem(BACKUP_KEY); } catch (e) { return false; } })();
  return `
  <div class="screen">
    <h2>Settings</h2>
    <div class="card"><h3>PT test & running</h3>
      <div class="field"><label>PT test date</label><input type="date" id="ptDate" value="${(p.cal && p.cal.testDate) || s.nextTestDate || ''}">
        <p class="muted small">The plan is built backward from this date. Move it later and extra Anchor weeks are added; move it earlier and Anchor gets shorter. After the test, the ongoing 5/3/1 Forever cycle starts automatically. Add a new date any time and the 8 weeks before it are scheduled like this block.</p></div>
      <div class="field"><label>Goal 2-mile time (mm:ss)</label><input type="text" inputmode="numeric" data-s="goal2mi" data-type="time" value="${fmtTime(s.goal2mi)}">
        <p class="muted small">Goal pace: ${fmtTime(s.goal2mi / 8)} per 400 m lap · ${fmtTime(s.goal2mi / 2)} per mile</p></div>
    </div>
    ${calRows ? `<div class="card"><h3>Your plan</h3><div class="cal">${calRows}</div>
      <p class="muted small">Runs per session. 7th Weeks include a push-up & sit-up max test on Run 1.</p></div>` : ''}
    <div class="card"><h3>Training Maxes (lb)</h3>
      <p class="muted small">Weights = TM × the day's %, rounded to 5 lb. TMs go up only +5 lb (bench, press) or +10 lb (squat, trap bar deadlift): after a passed TM test and when Anchor starts. Never more.</p>
      ${LIFT_ORDER.map(tmRow).join('')}
      ${state.tmHistory.length ? `<details><summary class="muted small">TM change history</summary>${state.tmHistory.slice().reverse().map((h) => `<div class="small muted">${h.date}: ${LIFTS[h.lift]} ${h.from} → ${h.to} (${esc(h.reason)})</div>`).join('')}</details>` : ''}
    </div>
    <div class="card"><h3>Exercises</h3>${Object.keys(ACCESSORY_SLOTS).map(swapRow).join('')}</div>
    <div class="card"><h3>Bodyweight goal</h3>
      <div class="field"><label>Starting weight (lb)</label><input type="number" inputmode="decimal" data-s="startWeight" value="${s.startWeight ?? ''}"></div>
      <div class="field"><label>Goal type</label><select data-a2="goalType"><option value="lose" ${g.type === 'lose' ? 'selected' : ''}>Reach a target weight</option><option value="maintain" ${g.type === 'maintain' ? 'selected' : ''}>Maintain a range</option></select></div>
      ${g.type === 'lose' ? `<div class="field"><label>Target (lb)</label><input type="number" inputmode="decimal" data-s="goal.target" value="${g.target ?? ''}"></div>`
        : `<div class="two"><div class="field"><label>Min (lb)</label><input type="number" inputmode="decimal" data-s="goal.min" value="${g.min ?? ''}"></div><div class="field"><label>Max (lb)</label><input type="number" inputmode="decimal" data-s="goal.max" value="${g.max ?? ''}"></div></div>`}
    </div>
    <div class="card"><h3>Schedule</h3>
      <div class="field"><label>Rest / catch-up day</label><select data-s="restDay" data-type="int">${DAY_FULL.map((d, i) => `<option value="${i}" ${i === s.restDay ? 'selected' : ''}>${d}</option>`).join('')}</select>
      <p class="muted small">Sessions roll in order (Lift A → Run 1 → Lift B → Run 2 → Lift C → Run 3). This day doesn't count against your streak.</p></div>
      <button class="btn ghost" data-a="freshStartModal">Fresh start (after time off)</button>
      <details><summary class="muted small">Change which session is next this week</summary>
        <div class="field"><label>Next session</label><select id="adjIdx">${sess.map((x, i) => `<option value="${i}" ${i === p.idx ? 'selected' : ''}>${i + 1}. ${esc(sessionHeading(x))}</option>`).join('')}<option value="${sess.length}" ${p.idx >= sess.length ? 'selected' : ''}>Week complete</option></select></div>
        <button class="btn ghost" data-a="adjustPlan">Apply</button>
      </details>
    </div>
    <div class="card"><h3>Sound & feel</h3>
      <label class="toggle-row"><input type="checkbox" data-s="sound" data-type="bool" ${s.sound ? 'checked' : ''}> Beeps</label>
      <label class="toggle-row"><input type="checkbox" data-s="voice" data-type="bool" ${s.voice !== false ? 'checked' : ''}> Voice cues in the run timer ("Run", "Walk")</label>
      <label class="toggle-row"><input type="checkbox" data-s="vibrate" data-type="bool" ${s.vibrate ? 'checked' : ''}> Vibration <span class="muted small">(Android only — iPhones don't allow it)</span></label>
      <button class="btn small ghost" data-a="testSound">Test sound</button>
    </div>
    <div class="card"><h3>Your data</h3>
      <p class="muted small">Everything is stored only on this phone. Export a backup now and then (save it to Files, iCloud Drive, Google Drive, or email it to yourself).${state.lastBackup ? ` Last backup: ${fmtDate(state.lastBackup, true)}.` : ''}</p>
      <button class="btn primary" data-a="export">Export backup</button>
      <button class="btn ghost" data-a="import">Import backup</button>
      ${hasPre ? '<p class="muted small">A copy of your data from before the 5/3/1 Forever update is saved on this phone.</p><button class="btn ghost" data-a="exportPre">Save pre-update backup file</button> <button class="btn ghost" data-a="restorePre">↩️ Restore pre-update data</button>' : ''}
      <input type="file" id="importFile" accept="application/json,.json" hidden>
    </div>
    <div class="card"><h3>Mobility routine</h3>
      <p class="muted small">Daily routine: ${mobCount(false, 'main')} exercises (~15 min). Optional posture mini-session: ${mobCount(false, 'posture')} exercises (~4 min). Either one checks off mobility for the day${state.settings.mobilityRoutine ? '. (Customized.)' : '.'}</p>
      <button class="btn ghost" data-a="go" data-v="mobEdit">Edit mobility routine</button>
    </div>
    <div class="card"><h3>Help</h3>
      <p class="small muted"><b>Install on iPhone:</b> open in Safari → Share button → "Add to Home Screen".<br><b>Android:</b> open in Chrome → ⋮ menu → "Install app" / "Add to Home screen".<br>Works offline once installed.</p>
    </div>
    <button class="btn ghost danger" data-a="reset">Erase all data</button>
    <p class="muted small center">Workout Log v${window.APP_VERSION || ''}</p>
  </div>`;
}

// ================= MODALS =================
function openModal(html, onClose) {
  $modal.innerHTML = `<div class="modal-bg" data-a="closeModal"></div><div class="modal-card">${html}</div>`;
  $modal.classList.add('show');
  $modal._onClose = onClose;
  const inp = $modal.querySelector('[autofocus]');
  if (inp) setTimeout(() => inp.focus(), 50);
}
function closeModal() {
  $modal.classList.remove('show');
  $modal.innerHTML = '';
  const f = $modal._onClose; $modal._onClose = null;
  if (f) f();
  if (celebQueue.length) { const [h, l] = celebQueue.shift(); setTimeout(() => showCelebration(h, l), 250); }
}

function weightModal() {
  const t = today();
  const lw = latestWeight(state);
  const cur = state.weights[t] ?? (lw ? lw.lb : state.settings.startWeight || '');
  openModal(`
    <h3>Morning weight</h3>
    <p class="muted small">${fmtDate(t)} · after the bathroom, before eating</p>
    <div class="wrow">
      <button class="btn step" data-a="wStep" data-d="-0.2">−</button>
      <input id="wIn" type="number" inputmode="decimal" step="0.1" value="${cur}" class="hugein">
      <button class="btn step" data-a="wStep" data-d="0.2">+</button>
    </div>
    <button class="btn big primary" data-a="saveWeight">Save</button>
    ${state.weights[t] ? '<button class="btn ghost" data-a="delWeight">Delete today\'s entry</button>' : ''}
  `);
}

function tmHelperModal(lift) {
  openModal(`
    <h3>Training Max calculator</h3>
    <p class="muted small">Enter a recent hard set (ideally 3–8 reps). Est. 1RM = weight × reps × 0.0333 + weight. TM = 85% of that.</p>
    <div class="two">
      <div class="field"><label>Weight (lb)</label><input id="hW" type="number" inputmode="decimal" autofocus></div>
      <div class="field"><label>Reps</label><input id="hR" type="number" inputmode="numeric"></div>
    </div>
    <div id="hOut" class="calc-out muted">—</div>
    <div class="field"><label>Use for</label><select id="hLift">${LIFT_ORDER.map((l) => `<option value="${l}" ${l === lift ? 'selected' : ''}>${LIFTS[l]}</option>`).join('')}</select></div>
    <button class="btn big primary" data-a="useTM">Use this TM</button>
  `);
}
function calcHelper() {
  const w = num(document.getElementById('hW')?.value), r = num(document.getElementById('hR')?.value);
  const out = document.getElementById('hOut');
  if (!out) return null;
  if (!w || !r) { out.textContent = '—'; return null; }
  const est = e1rm(w, r);
  const tm = round5(est * 0.85);
  out.innerHTML = `Est. 1RM <b>${Math.round(est)} lb</b> → TM <b>${tm} lb</b>`;
  return tm;
}

function condModal() {
  const tg = conditioningTarget(state);
  const c = conditioningWeek(state);
  const lastType = ((state.conditioning || []).slice(-1)[0] || {}).type || COND_TYPES[0];
  openModal(`
    <h3>Easy conditioning</h3>
    <p class="muted small">Recovery, not a workout. Aim for <b>${tg.min}–${tg.max} min</b>${tg.min === 20 ? ' (you build to 30–45 after 3 full weeks in a row)' : ''}. This week: ${c.count}/3.</p>
    <div class="cue-card card">${esc(HALF_RULE)}</div>
    <div class="seg-row">${COND_TYPES.map((x) => `<label class="segbtn"><input type="radio" name="condType" value="${esc(x)}" ${x === lastType ? 'checked' : ''}><span>${esc(x)}</span></label>`).join('')}</div>
    <div class="wrow">
      <button class="btn step" data-a="condStep" data-d="-5">−</button>
      <input id="condMin" type="number" inputmode="numeric" value="${tg.def}" class="hugein">
      <button class="btn step" data-a="condStep" data-d="5">+</button>
    </div>
    <p class="center muted small">minutes</p>
    <button class="btn big primary" data-a="condSave">Save</button>
    <button class="btn ghost" data-a="closeModal">Cancel</button>
  `);
}

function tmCapModal(lift, from, wanted) {
  const step = tmStep(lift);
  openModal(`
    <h3>Not so fast</h3>
    <p>Training Maxes only go up <b>${step} lb at a time</b> for ${LIFTS[lift].toLowerCase()}, even after a great set. A TM you can own for months beats one you have to grind. <b>Training is not testing.</b></p>
    <button class="btn big primary" data-a="tmCapOk" data-lift="${lift}" data-v="${from + step}">Raise to ${from + step} lb</button>
    <button class="btn ghost" data-a="closeModal">Keep ${from} lb</button>
    <button class="link" data-a="tmCapForce" data-lift="${lift}" data-v="${wanted}">I'm fixing a typo: set ${wanted} lb</button>
  `);
}

function backupNoticeModal() {
  openModal(`
    <div class="center"><div class="hero-check">${icon('shield', 30)}</div><h3>New plan: 5/3/1 Forever</h3></div>
    <p>Before switching your plan, the app saved a <b>full backup</b> of everything (workouts, weigh-ins, streaks, badges, mobility) on this phone. Nothing was deleted.</p>
    <p class="muted small">Want an extra copy as a file? Tap below and save it to Files, iCloud Drive or email.</p>
    <button class="btn big primary" data-a="exportPre">Save backup file</button>
    <button class="btn ghost" data-a="closeModal">Later</button>
  `);
}

function badgeInfoModal(id) {
  const b = BADGE_BY_ID[id];
  const got = state.badges.filter((x) => x.id === id);
  openModal(`
    <div class="center"><div class="bicon xl ${got.length ? '' : 'locked'}">${b.icon}</div>
    <h3>${esc(b.name)}</h3><p class="muted">${esc(b.desc)}</p></div>
    ${got.length ? got.slice().reverse().slice(0, 12).map((x) => `<div class="hist"><span>${esc(x.text)}</span><span class="muted small">${fmtShort(x.date)}</span></div>`).join('') : `<p class="center muted small">Locked — ${esc(nextHint(b))}</p>`}
    <button class="btn big ghost" data-a="closeModal">Close</button>
  `);
}
function nextHint(b) {
  const n = realSessions(state).length;
  if (b.count) return `${b.count - n} more session${b.count - n === 1 ? '' : 's'} to go`;
  if (b.days) { const st = streakInfo(state); return `${Math.max(0, b.days - st.days)} more days of streak`; }
  return 'keep going!';
}

function celebrate(list) {
  if (!list.length) return;
  buzz(40);
  for (const b of list) notice(`Badge: ${BADGE_BY_ID[b.id].name}`, b.text !== BADGE_BY_ID[b.id].name ? b.text : BADGE_BY_ID[b.id].desc);
  if (list.some((b) => b.id === 'goal_weight')) notice('Goal weight reached', `New goal: maintain ${state.settings.goal.min}–${state.settings.goal.max} lb`, 'scale');
}

function yearReviewModal(y) {
  const from = `${y}-01-01`, to = `${y}-12-31`;
  const ss = realSessions(state).filter((x) => x.date >= from && x.date <= to);
  const lifts = ss.filter((x) => x.lift).length, runs = ss.filter((x) => x.run || x.pt).length;
  const miles = totalMiles(state, from, to);
  const bs = bestStreakInRange(state, from, to);
  const badges = state.badges.filter((b) => b.date >= from && b.date <= to);
  const prs = badges.filter((b) => /^(pr_|best_|pushup|situp)/.test(b.id));
  const wk = Object.keys(state.weights).filter((k) => k >= from && k <= to).sort();
  const wchange = wk.length > 1 ? state.weights[wk[wk.length - 1]] - state.weights[wk[0]] : null;
  const mob = Object.keys(state.mobility).filter((k) => k >= from && k <= to).length;
  if (!(state.seenReview || []).includes(y)) { state.seenReview = [...(state.seenReview || []), y]; persist(); }
  confetti(1);
  openModal(`
    <div class="center"><div class="hero-check">${icon('calendar', 30)}</div><h2>${y} in review</h2></div>
    <div class="statgrid">
      <div><b>${ss.length}</b><span>sessions</span></div>
      <div><b>${lifts}</b><span>lifts</span></div>
      <div><b>${runs}</b><span>runs</span></div>
      <div><b>${miles.toFixed(1)}</b><span>miles run</span></div>
      <div><b>${bs}</b><span>best streak (days)</span></div>
      <div><b>${mob}</b><span>mobility days</span></div>
      <div><b>${wchange == null ? '–' : (wchange > 0 ? '+' : '') + wchange.toFixed(1)}</b><span>lb change</span></div>
      <div><b>${prs.length}</b><span>PRs</span></div>
    </div>
    ${badges.length ? `<h3>Badges earned (${badges.length})</h3><div class="mini-badges">${badges.map((b) => `<span title="${esc(b.text)}">${BADGE_BY_ID[b.id].icon}</span>`).join('')}</div>` : ''}
    ${prs.length ? `<h3>PRs</h3>${prs.slice(-10).map((b) => `<div class="small">${esc(b.text)}</div>`).join('')}` : ''}
    <button class="btn big primary" data-a="closeModal">ON TO THE NEXT YEAR</button>
  `);
}

// ================= XP, RINGS, CHESTS, COMEBACK =================
const celebQueue = [];
function showCelebration(html) {
  if ($modal.classList.contains('show')) { celebQueue.push([html, 1]); return; }
  openModal(html);
}

function xpCard() {
  const x = computeXp(state);
  const r = rankFor(x.level);
  const pct = Math.round((x.into / x.need) * 100);
  return `<button class="xpline" data-a="xpInfo" aria-label="XP details">
    <span class="rank-pill">${esc(r.short)}</span>
    <span class="xp-txt"><b>${esc(r.name)}</b><span>Lv ${x.level} · ${x.toNext} XP to next</span></span>
    <span class="xp-bar"><i style="width:${pct}%"></i></span>
  </button>`;
}

function ring(done, color, ic, label, sub, action) {
  const C = (2 * Math.PI * 30).toFixed(1);
  return `<button class="ring ${done ? 'done' : ''}" ${action ? `data-a="${action}"` : ''}>
    <span class="ring-svg"><svg viewBox="0 0 72 72"><circle cx="36" cy="36" r="30" class="ring-track"/>
      <circle cx="36" cy="36" r="30" class="ring-fill" stroke="${color}" stroke-dasharray="${done ? C : 0} ${C}" transform="rotate(-90 36 36)"/></svg>
      <span class="ring-icon" style="color:${done ? color : ''}">${icon(done ? 'check' : ic, 20)}</span></span>
    <b>${label}</b><small>${sub}</small>
  </button>`;
}
function ringsCard(nx) {
  const t = today();
  const r = dayRings(state, t);
  const rings = [r.train, r.mobility, r.weigh, r.food];
  const n = rings.filter(Boolean).length;
  const ps = perfectStreak(state, t);
  const w = state.weights[t];
  const trainSub = r.trained ? 'Done' : r.rest ? 'Rest day' : 'Tap to start';
  const mobSub = r.mobility ? 'Done' : mobResumable() ? `Resume ${state.mobDraft.exIdx + 1}/${mobCount(state.mobDraft.finisher, state.mobDraft.kind)}` : '~15 min';
  const fv = (state.nutrition || {})[t];
  return `<div class="card rings ${r.perfect ? 'perfect' : ''}">
    <div class="rings-head"><b>Daily habits · ${n}/4</b>${ps ? `<span>${ps}-day perfect streak</span>` : ''}</div>
    <div class="ring-row four">
      ${ring(r.train, 'var(--accent)', 'lift', 'Train', trainSub, r.train || nx.kind === 'done' ? '' : 'start')}
      ${ring(r.mobility, 'var(--blue)', 'stretch', 'Mobility', mobSub, 'mobility')}
      ${ring(r.weigh, 'var(--green)', 'scale', 'Weigh-in', w ? `${w} lb` : 'Tap to log', 'weight')}
      ${ring(r.food, 'var(--gold)', 'leaf', 'Nutrition', fv === undefined ? 'Tap if on plan' : fv ? 'On plan' : 'Off plan', 'foodRing')}
    </div>
    <div class="rings-foot">${r.perfect ? `<b>Perfect day</b> +${XP.perfectDay} XP` : `Close all 4 for a <b>Perfect Day</b> (+${XP.perfectDay} XP)`}</div>
  </div>`;
}

function shieldLine(st, wk) {
  const icons = Array.from({ length: 3 }, (_, i) => `<span class="shield ${i < st.shields ? 'on' : ''}">${icon('shield', 16)}</span>`).join('');
  const need = Math.max(0, 5 - wk.done);
  const msg = st.shields >= 3 ? 'Shields full: a missed day can\'t break your streak'
    : need ? `${need} more session${need === 1 ? '' : 's'} this week = +1 streak shield`
    : 'Shield locked in for this week ✓';
  return `<div class="shields">${icons}<span class="muted small">${msg}</span></div>`;
}

function chestBanner() {
  const rec = [...state.sessions].reverse().find((x) => x.chest && !x.chestOpened && !x.skipped);
  if (!rec) return '';
  return `<button class="quiet-row" data-a="openChest" data-id="${rec.id}">${icon('gift', 18)}<span>Bonus reward from ${esc(rec.title || 'your last session')}</span><b>Open</b></button>`;
}

function summaryXp(rec, fresh) {
  const x = computeXp(state);
  const base = rec.kind === 'pt' ? XP.pt : rec.kind === 'lift' ? XP.lift : XP.run;
  const pct = Math.round((x.into / x.need) * 100);
  const chest = !rec.chest ? '' : rec.chestOpened
    ? `<span>+${rec.chest.xp} XP ${esc(rec.chest.tier.toLowerCase())} bonus</span>`
    : `<button class="link-btn" data-a="openChest" data-id="${rec.id}">${icon('gift', 16)} Open bonus</button>`;
  return `<div class="card xpsum">
    <div class="xp-lines"><span>+${base} XP</span>${fresh.length ? `<span>+${fresh.length * XP.badge} XP badges</span>` : ''}${chest}</div>
    <div class="xp-top"><span class="rank-pill">${esc(rankFor(x.level).short)}</span><b>Lv ${x.level}</b><span class="muted small">${x.toNext} XP to Lv ${x.level + 1}</span></div>
    <div class="xp-bar"><i style="width:${pct}%"></i></div>
  </div>`;
}

function checkLevelUp() {
  const x = computeXp(state);
  if (state.lastLevel == null) {
    state.lastLevel = x.level;
    persist();
    return;
  }
  if (x.level > state.lastLevel) {
    const oldRank = rankFor(state.lastLevel).name;
    state.lastLevel = x.level;
    persist();
    const r = rankFor(x.level);
    const promoted = r.name !== oldRank;
    notice(promoted ? `Promoted: ${r.name}` : `Level ${x.level}`, `${x.toNext} XP to the next level`, promoted ? 'shield' : 'up');
  } else if (x.level < state.lastLevel) {
    state.lastLevel = x.level; // e.g. after an undo
    persist();
  }
}

function lastSessionDate() {
  const ds = realSessions(state).map((x) => x.date).sort();
  return ds.length ? ds[ds.length - 1] : null;
}
function comebackDue() {
  const gap = daysSinceLastSession(state);
  return gap != null && gap >= COMEBACK_DAYS;
}
function comebackCard() {
  if (!comebackDue()) return '';
  const last = lastSessionDate();
  const fs = (state.freshStarts || []).filter((f) => f.date > last);
  if (fs.length || state.comebackDismissed === last) return '';
  const gap = daysSinceLastSession(state);
  const st = streakInfo(state);
  const pv = freshPreview();
  return `<div class="card comeback">
    
    <h2>Welcome back!</h2>
    <p>It's been <b>${gap} days</b>. No guilt: the best time to restart is today.</p>
    <ul class="cb-list">
      <li>A fresh start lines your plan up with today: <b>${esc(pv.label)}</b>, starting with <b>${esc(pv.next)}</b></li>
      <li>Your first session back opens an <b>Epic chest</b> and earns <b>The Comeback</b> badge</li>
      <li>Your best streak (${st.best} day${st.best === 1 ? '' : 's'}) stays on record. Start a new one today.</li>
    </ul>
    <button class="btn huge primary" data-a="freshStartModal">Fresh start</button>
    <div class="center"><button class="link" data-a="dismissComeback">Keep my current plan instead</button></div>
  </div>`;
}
function freshPreview(easeTm = false) {
  const c = clone(state);
  const notes = freshStart(c, today(), { easeTm });
  const nx = nextSession(c);
  return { label: weekLabel(c), next: sessionHeading(nx), notes };
}
function freshStartModal() {
  const gap = daysSinceLastSession(state) || 0;
  const pv = freshPreview();
  openModal(`
    <h3>Fresh start</h3>
    <p>${pv.notes.map(esc).join('<br>')}</p>
    <p class="muted small">Next up: <b>${esc(pv.next)}</b>. Your history, badges and best streak stay exactly as they are.</p>
    <label class="toggle-row"><input type="checkbox" id="fsEase" ${gap >= 21 ? 'checked' : ''}><span>Ease back in: lower Training Maxes 10%<br><span class="muted small">${gap >= 21 ? 'Recommended after 3+ weeks off.' : 'Usually not needed after less than 3 weeks off.'}</span></span></label>
    <button class="btn big primary" data-a="applyFreshStart">Start fresh</button>
    <button class="btn ghost" data-a="closeModal">Cancel</button>
  `);
}

// ================= MOBILITY =================
function getRoutine() {
  return state.settings.mobilityRoutine || DEFAULT_ROUTINE;
}
function editableRoutine() {
  if (!state.settings.mobilityRoutine) state.settings.mobilityRoutine = clone(DEFAULT_ROUTINE);
  return state.settings.mobilityRoutine;
}
const POSTURE = 'Posture add-ons';
function routineFor(kind) {
  return getRoutine().filter((e) => (kind === 'posture' ? e.section === POSTURE : e.section !== POSTURE));
}
function mobCount(finisher, kind = 'main') {
  return sessionExercises(routineFor(kind), finisher).length;
}
function mobResumable() {
  return !!(state.mobDraft && state.mobDraft.date === today());
}
function ranToday() {
  return realSessions(state).some((x) => x.date === today() && (x.run || x.kind === 'run'));
}
function mobStreakCard() {
  const ms = mobilityStreak(state);
  return `<div class="card mobstreak-wrap"><button class="mobstreak" data-a="mobility">
    <span class="ms-icon ${ms.days ? '' : 'off'}">${icon('stretch', 26)}</span>
    <div><b>${ms.days}-day mobility streak</b>${ms.doneToday ? ' <span class="ok-text">✓ today</span>' : ''}<br>
    <span class="muted small">Daily routine ~15 min · best ${ms.best} day${ms.best === 1 ? '' : 's'}${!ms.doneToday && ms.days ? ' · do it today to keep it going' : ''}</span></div>
  </button>
  <button class="btn ghost posture-btn" data-a="mobPosture">Posture (4 min) · optional</button></div>`;
}

function openMobility(from) {
  if (mobResumable()) {
    const d = state.mobDraft;
    const n = mobCount(d.finisher, d.kind);
    return openModal(`
      <h3>Pick up where you left off?</h3>
      <p class="muted">You stopped at exercise ${d.exIdx + 1} of ${n} (${Object.values(d.results).filter((r) => r === 'done').length} done).</p>
      <button class="btn big primary" data-a="mobResume">RESUME</button>
      <button class="btn ghost" data-a="mobRestart">Start over</button>
    `);
  }
  if (state.mobility[today()]) {
    return openModal(`
      <h3>Mobility is done for today ✓</h3>
      <p class="muted small">Want to go again, or remove today's check-off?</p>
      <button class="btn big primary" data-a="mobAgain">DO THE ROUTINE AGAIN</button>
      <button class="btn ghost" data-a="mobPosture">Posture (4 min)</button>
      <button class="btn ghost" data-a="mobUndo">Remove today's check-off</button>
      <button class="btn ghost" data-a="closeModal">Close</button>
    `);
  }
  startMobility(true, from === 'run');
}

function startMobility(fresh, fromRun = false, kind = 'main') {
  if (fresh || !mobResumable()) {
    state.mobDraft = {
      date: today(), startedAt: Date.now(), activeMs: 0, exIdx: 0, sub: 0, results: {}, kind,
      choices: { ...(state.settings.mobChoices || {}) }, finisher: kind === 'main' && (fromRun || ranToday()),
    };
  }
  persist();
  if (!sessionExercises(routineFor(state.mobDraft.kind || 'main'), state.mobDraft.finisher).length) {
    state.mobDraft = null;
    return toast('Your mobility routine is empty — add exercises in Settings');
  }
  $overlay.classList.add('show');
  document.body.classList.add('noscroll');
  mob = new MobilitySession({
    routine: routineFor(state.mobDraft.kind || 'main'), draft: state.mobDraft, root: $overlay,
    sound: state.settings.sound, vibrate: state.settings.vibrate,
    onSave(d) { state.mobDraft = d; persist(); },
    onExit() { closeMobilityOverlay(); toast('Saved — tap Mobility to resume'); },
    onFinish: finishMobility,
  });
  mob.open();
}

function closeMobilityOverlay() {
  if (mob) mob.close();
  mob = null;
  $overlay.classList.remove('show');
  $overlay.innerHTML = '';
  document.body.classList.remove('noscroll');
  render();
}

function finishMobility(d, list) {
  const t = today();
  const counted = list.filter((e) => !e.runDayOnly);
  const total = counted.length;
  const done = counted.filter((e) => d.results[e.id] === 'done').length;
  const bonus = list.filter((e) => e.runDayOnly && d.results[e.id] === 'done').length;
  const need = Math.ceil(total * 0.8);
  const checked = done >= need;
  const already = !!state.mobility[t];
  if (checked) state.mobility[t] = true;
  state.mobilitySessions.push({ date: t, kind: d.kind || 'main', startedAt: d.startedAt, finishedAt: Date.now(), activeSec: Math.round((d.activeMs || 0) / 1000), done, total, bonus, checked });
  state.settings.mobChoices = { ...(state.settings.mobChoices || {}), ...d.choices };
  state.mobDraft = null;
  const fresh = evaluate(state);
  persist();
  const ms = mobilityStreak(state);
  const mins = Math.max(1, Math.round((d.activeMs || 0) / 60000));
  $overlay.innerHTML = `
    <div class="mob m-complete">
      <div class="hero">
        <div class="hero-check">${icon('stretch', 30)}</div>
        <h1>${checked ? (d.kind === 'posture' ? 'POSTURE COMPLETE' : 'MOBILITY COMPLETE') : 'SESSION SAVED'}</h1>
      </div>
      <div class="statgrid">
        <div><b>${mins} min</b><span>time taken</span></div>
        <div><b>${done}/${total}</b><span>exercises done</span></div>
        <div><b>${ms.days}</b><span>day mobility streak</span></div>
      </div>
      <div class="card ${checked || already ? 'ok-card' : 'warn-card'}">
        ${checked || already ? `<b>Today's mobility is checked off.</b>${bonus ? ' Plus the foam-roll bonus!' : ''}`
          : `You did ${done} of ${total}. Do at least ${need} to check off today — tap Mobility to go again or use quick check-off.`}
      </div>
      ${fresh.length ? `<div class="card"><h3>Badges unlocked!</h3>${fresh.map((b) => `<div class="unlocked"><span class="bicon">${BADGE_BY_ID[b.id].icon}</span><div><b>${esc(BADGE_BY_ID[b.id].name)}</b><br><span class="muted small">${esc(BADGE_BY_ID[b.id].desc)}</span></div></div>`).join('')}</div>` : ''}
      ${d.kind !== 'posture' ? '<button class="btn big ghost" data-a="mobPostureNow">Add posture (4 min) · optional</button>' : ''}
      <button class="btn big primary" data-a="mobDoneClose">Done</button>
    </div>`;
  if (checked) {
    buzz([40, 60, 40, 60, 120]);
    if (state.settings.sound) { beep(784, 0.12); beep(988, 0.12, 0.13); beep(1319, 0.35, 0.26); }
    confetti(fresh.length ? 2 : 1);
  }
}

// ---------- Routine editor ----------
function renderMobEdit() {
  const r = getRoutine();
  const rows = r.map((ex, i) => `
    <div class="mrow ${ex.enabled === false ? 'off' : ''}">
      <button class="mcheck ${ex.enabled === false ? '' : 'on'}" data-a="mobToggle" data-i="${i}" aria-label="Include">${ex.enabled === false ? '' : '✓'}</button>
      <button class="mtext" data-a="mobEditEx" data-i="${i}">
        <b>${esc(ex.name)}${ex.alt ? ` / ${esc(ex.alt.name)}` : ''}</b>
        <span class="muted small">${esc(ex.section)} · ${esc(targetText(ex))}${ex.runDayOnly ? ' · run days only' : ''}</span>
      </button>
      <div class="mmove">
        <button data-a="mobMove" data-i="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''}>▲</button>
        <button data-a="mobMove" data-i="${i}" data-d="1" ${i === r.length - 1 ? 'disabled' : ''}>▼</button>
      </div>
    </div>`).join('');
  return `
  <div class="screen">
    <div class="sess-head"><button class="btn small ghost" data-a="go" data-v="settings">◀︎</button><div class="sess-title">Mobility routine</div></div>
    <p class="muted small">Tap an exercise to edit it. The checkmark includes or leaves it out. Arrows change the order.</p>
    ${rows}
    <button class="btn big primary" data-a="mobEditEx" data-i="new">+ Add exercise</button>
    <button class="btn ghost danger" data-a="mobReset">Reset to the original routine</button>
  </div>`;
}

function mobEditModal(i) {
  const ex = i == null ? { name: '', cue: '', url: '', type: 'timed', sec: 30, reps: 10, sets: 1, sides: false, section: 'Daily mobility' } : getRoutine()[i];
  const a = ex.alt || {};
  const typeSel = (id, v) => `<select id="${id}"><option value="timed" ${v === 'timed' ? 'selected' : ''}>Timed hold</option><option value="reps" ${v === 'reps' ? 'selected' : ''}>Reps</option></select>`;
  openModal(`
    <h3>${i == null ? 'Add exercise' : 'Edit exercise'}</h3>
    <div class="field"><label>Name</label><input id="eName" type="text" value="${esc(ex.name)}"></div>
    <div class="field"><label>How-to cue (one line)</label><input id="eCue" type="text" value="${esc(ex.cue)}"></div>
    <div class="field"><label>Demo video link</label><input id="eUrl" type="text" inputmode="url" value="${esc(ex.url)}" placeholder="https://…"></div>
    <div class="two">
      <div class="field"><label>Section</label><select id="eSec">${MOBILITY_SECTIONS.map((x) => `<option ${x === ex.section ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="field"><label>Type</label>${typeSel('eType', ex.type)}</div>
    </div>
    <div class="two">
      <div class="field"><label>Seconds (timed)</label><input id="eSecs" type="number" inputmode="numeric" value="${ex.sec ?? ''}"></div>
      <div class="field"><label>Reps (reps)</label><input id="eReps" type="number" inputmode="numeric" value="${ex.reps ?? ''}"></div>
    </div>
    <div class="two">
      <div class="field"><label>Sets</label><input id="eSets" type="number" inputmode="numeric" value="${ex.sets ?? 1}"></div>
      <div class="field"><label>Hold per rep (s, optional)</label><input id="eHold" type="number" inputmode="numeric" value="${ex.hold ?? ''}"></div>
    </div>
    <div class="field"><label>Set names (optional, comma-separated)</label><input id="eLabels" type="text" value="${esc((ex.setLabels || []).join(', '))}" placeholder="e.g. Y, T, W"></div>
    <label class="toggle-row"><input id="eSides" type="checkbox" ${ex.sides ? 'checked' : ''}> Each side (timer runs twice)</label>
    <label class="toggle-row"><input id="eRun" type="checkbox" ${ex.runDayOnly ? 'checked' : ''}> Run days only (optional finisher)</label>
    <details ${ex.alt ? 'open' : ''}><summary class="muted">Alternative option (pick on the screen)</summary>
      <div class="field"><label>Alternative name (leave empty for none)</label><input id="aName" type="text" value="${esc(a.name || '')}"></div>
      <div class="field"><label>Alternative cue</label><input id="aCue" type="text" value="${esc(a.cue || '')}"></div>
      <div class="field"><label>Alternative video link</label><input id="aUrl" type="text" value="${esc(a.url || '')}"></div>
      <div class="two">
        <div class="field"><label>Type</label>${typeSel('aType', a.type || 'timed')}</div>
        <div class="field"><label>Seconds or reps</label><input id="aAmt" type="number" inputmode="numeric" value="${a.type === 'reps' ? a.reps ?? '' : a.sec ?? ''}"></div>
      </div>
    </details>
    <button class="btn big primary" data-a="mobSaveEx" data-i="${i == null ? 'new' : i}">Save</button>
    ${i == null ? '' : `<button class="btn ghost danger" data-a="mobDelEx" data-i="${i}">Delete exercise</button>`}
    <button class="btn ghost" data-a="closeModal">Cancel</button>
  `);
}

function saveMobExercise(iStr) {
  const g = (id) => document.getElementById(id);
  const name = g('eName').value.trim();
  if (!name) return toast('Give the exercise a name');
  const type = g('eType').value;
  const ex = {
    id: iStr === 'new' ? 'custom-' + uid() : getRoutine()[Number(iStr)].id,
    name, cue: g('eCue').value.trim(), url: g('eUrl').value.trim(),
    section: g('eSec').value, type,
    sec: num(g('eSecs').value) || (type === 'timed' ? 30 : undefined),
    reps: num(g('eReps').value) || (type === 'reps' ? 10 : undefined),
    sets: Math.max(1, num(g('eSets').value) || 1),
    sides: g('eSides').checked, runDayOnly: g('eRun').checked,
  };
  const hold = num(g('eHold').value);
  if (hold) ex.hold = hold;
  const labels = g('eLabels').value.split(',').map((x) => x.trim()).filter(Boolean);
  if (labels.length) ex.setLabels = labels;
  const aName = g('aName').value.trim();
  if (aName) {
    const aType = g('aType').value, amt = num(g('aAmt').value);
    ex.alt = { name: aName, cue: g('aCue').value.trim(), url: g('aUrl').value.trim(), type: aType };
    if (aType === 'timed') ex.alt.sec = amt || 30; else ex.alt.reps = amt || 10;
  }
  const r = editableRoutine();
  if (iStr === 'new') r.push(ex);
  else {
    const old = r[Number(iStr)];
    if (old.sideNames && ex.sides) ex.sideNames = old.sideNames;
    if (old.enabled === false) ex.enabled = false;
    r[Number(iStr)] = ex;
  }
  state.mobDraft = null; // routine changed, so an unfinished session can't be resumed
  closeModal();
  commit();
  toast('Routine saved');
}

// Show any unexpected error on screen instead of failing silently
window.addEventListener('error', (e) => { toast('Something went wrong: ' + (e.message || 'error'), 5000); });
window.addEventListener('unhandledrejection', (e) => { toast('Something went wrong: ' + ((e.reason && e.reason.message) || 'error'), 5000); });

// ================= ACTIONS =================
const actions = {
  go(el) { view = { name: el.dataset.v }; render(); window.scrollTo(0, 0); },
  closeModal,
  finishOnboard() {
    state.onboarded = true;
    state.version = 2;
    state.settings.nutritionSince = today();
    setTestDate(state, state.settings.nextTestDate || '2027-02-25', today());
    syncPlan(state, today());
    view = { name: 'home' };
    commit();
    requestPersist();
  },
  start() {
    const nx = nextSession(state);
    if (nx.kind === 'done') return toast('All sessions are done this week');
    if (!(state.draft && state.draft.sig === planSig())) {
      if (nx.kind === 'lift' && !state.settings.tm[nx.lift]) return tmQuickModal(nx.lift, true);
      state.draft = makeDraft(nx);
    }
    unlockAudio();
    view = { name: 'session' };
    commit();
    window.scrollTo(0, 0);
  },
  skip() {
    const nx = nextSession(state);
    if (nx.kind === 'done') return;
    if (!confirm(`Skip ${sessionHeading(nx)} and move on to the next session? Skipped sessions don't count toward your streak.`)) return;
    const t = today();
    const rec = { id: uid(), date: t, key: nx.key, kind: nx.kind, title: sessionHeading(nx), detail: nx.kind === 'lift' ? nx.detail : nx.title, skipped: true, before: snapshot(), badgeKeys: [] };
    state.sessions.push(rec);
    if (state.draft && state.draft.sig === planSig()) state.draft = null;
    const notes = advance(state, t);
    commit();
    toast(notes[0] || 'Skipped — next session is up');
  },
  leaveSession() { view = { name: 'home' }; commit(); },
  toggleWarm(el) { const w = state.draft.warm[el.dataset.i]; w.done = !w.done; buzz(15); commit(); },
  toggleSet(el) {
    const s = state.draft[el.dataset.g || 'sets'][el.dataset.i];
    s.done = !s.done;
    if (s.done) { state.draft.lastCheck = Date.now(); buzz(30); }
    commit();
  },
  accStep(el) {
    const a = state.draft.acc[el.dataset.i];
    a.addR = clamp((Number(a.addR) || 0) + Number(el.dataset.d), 1, 200);
    commit();
  },
  accAdd(el) {
    const a = state.draft.acc[el.dataset.i];
    const r = Number(a.addR);
    if (!r) return;
    a.sets.push({ r, w: num(a.addW) });
    state.draft.lastCheck = Date.now();
    buzz(20);
    commit();
  },
  accDel(el) { state.draft.acc[el.dataset.i].sets.splice(Number(el.dataset.j), 1); commit(); },
  fb(el) {
    const a = state.draft.acc[el.dataset.i];
    a.fb = a.fb || {};
    a.fb[el.dataset.q] = a.fb[el.dataset.q] === el.dataset.v ? undefined : el.dataset.v;
    buzz(10);
    commit();
  },
  effort(el) { const v = Number(el.dataset.v); state.draft.effort = state.draft.effort === v ? null : v; commit(); },
  ptPass(el) { state.draft.passed = el.dataset.v === '1'; commit(); },
  finish: finishSession,
  startTimer() {
    const d = state.draft.desc;
    unlockAudio();
    $overlay.classList.add('show');
    document.body.classList.add('noscroll');
    timer = new IntervalTimer(d.steps, {
      root: $overlay, sound: state.settings.sound, vibrate: state.settings.vibrate, voice: state.settings.voice !== false,
      onDone(res) {
        $overlay.classList.remove('show');
        document.body.classList.remove('noscroll');
        $overlay.innerHTML = '';
        timer = null;
        const dr = state.draft;
        if (!dr) return;
        dr.timerResult = res;
        if (!dr.time) dr.time = fmtTime(d.tt ? res.ttSec || res.totalSec : res.totalSec);
        if (!dr.miles && d.estMiles) dr.miles = d.estMiles.toFixed(2);
        commit();
      },
    });
    timer.start();
  },
  pickOpt(el) {
    const dr = state.draft;
    if (dr.rr && dr.rr.reps.length) return toast('Already started. Finish these repeats.');
    dr.pick = Number(el.dataset.i);
    dr.rr = null;
    commit();
  },
  startRepeats() {
    const dr = state.draft;
    const d = dr.desc;
    if (!dr.rr) dr.rr = { plan: repList(d.options[dr.pick] || d.options[0]), reps: [], phase: 'ready', t0: null, restSec: 0 };
    persist();
    unlockAudio();
    $overlay.classList.add('show');
    document.body.classList.add('noscroll');
    runner = new RepeatRun({
      root: $overlay, rr: dr.rr, restMode: d.restMode, easy: d.easy, sound: state.settings.sound, vibrate: state.settings.vibrate,
      onSave() { persist(); },
      onClose(finished) {
        runner = null;
        $overlay.classList.remove('show');
        $overlay.innerHTML = '';
        document.body.classList.remove('noscroll');
        commit();
        if (finished) { window.scrollTo(0, document.body.scrollHeight); toast('Repeats saved. Tap FINISH SESSION when you\'re done.'); }
      },
    });
    runner.open();
  },
  minuteTimer() {
    const el = document.getElementById('minT');
    if (!el) return;
    unlockAudio();
    if (minuteT) { clearInterval(minuteT); minuteT = null; el.textContent = '▶︎ 1-minute timer'; return; }
    const end = Date.now() + 60000;
    let lastWhole = 60;
    const tick = () => {
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      const e = document.getElementById('minT');
      if (e) e.textContent = left ? `${fmtTime(left)} (tap to stop)` : '✓ Time! ▶︎ again';
      if (left !== lastWhole && left <= 3 && left > 0 && state.settings.sound) beep(880, 0.08);
      lastWhole = left;
      if (!left) { clearInterval(minuteT); minuteT = null; if (state.settings.sound) beep(1319, 0.6); buzz([300, 100, 300]); }
    };
    if (state.settings.sound) beep(988, 0.15);
    minuteT = setInterval(tick, 200);
    tick();
  },
  acceptTm(el) {
    const rec = state.sessions.find((x) => x.id === el.dataset.id);
    if (!rec || !rec.tmTest) return;
    setTM(rec.tmTest.lift, rec.tmTest.suggest, 'TM test (85% of est. 1RM)');
    state.tmHistory[state.tmHistory.length - 1].sid = rec.id;
    rec.tmTest.decided = 'accepted';
    commit();
    toast(`${LIFTS[rec.tmTest.lift]} TM set to ${rec.tmTest.suggest} lb`);
  },
  keepTm(el) {
    const rec = state.sessions.find((x) => x.id === el.dataset.id);
    if (!rec || !rec.tmTest) return;
    rec.tmTest.decided = 'kept';
    commit();
  },
  condModal,
  condStep(el) { const i = document.getElementById('condMin'); i.value = clamp((num(i.value) || 0) + Number(el.dataset.d), 5, 120); },
  condSave() {
    const min = num(document.getElementById('condMin').value);
    if (!min || min < 5) return toast('Enter the minutes');
    const type = ($modal.querySelector('input[name="condType"]:checked') || {}).value || COND_TYPES[0];
    state.conditioning = [...(state.conditioning || []), { id: uid(), date: today(), minutes: Math.round(min), type }];
    closeModal();
    const fresh = evaluate(state);
    commit();
    buzz(40);
    const c = conditioningWeek(state);
    toast(`Easy conditioning logged ✓ ${Math.min(c.count, 3)}/3 this week`);
    if (c.count === COND_TARGET) confetti(1);
    celebrate(fresh);
  },
  condDel(el) {
    if (!confirm('Delete this easy conditioning entry?')) return;
    state.conditioning = (state.conditioning || []).filter((c) => c.id !== el.dataset.id);
    commit();
  },
  food(el) {
    const yes = el.dataset.v === '1';
    state.nutrition = { ...(state.nutrition || {}), [today()]: yes };
    const fresh = evaluate(state);
    commit();
    buzz(30);
    toast(yes ? `On plan · ${nutritionWeek(state).yes}/7 this week` : 'Logged. Tomorrow is a new day.');
    celebrate(fresh);
  },
  foodRing() {
    if ((state.nutrition || {})[today()] === undefined) return actions.food({ dataset: { v: '1' } });
    toast('Nutrition is logged for today. Tap "change" on the nutrition card to edit.');
  },
  foodClear() { delete state.nutrition[today()]; commit(); },
  dismissNotes() { state.pending.planNotes = []; commit(); },
  mobPosture() { closeModal(); if (mobResumable() && state.mobDraft.kind === 'posture') return startMobility(false, false, 'posture'); startMobility(true, false, 'posture'); },
  mobPostureNow() { if (mob) mob.close(); mob = null; startMobility(true, false, 'posture'); },
  tmCapOk(el) { setTM(el.dataset.lift, Number(el.dataset.v), 'Settings'); closeModal(); commit(); },
  tmCapForce(el) { setTM(el.dataset.lift, Number(el.dataset.v), 'Settings (typo fix)'); closeModal(); commit(); },
  exportPre() {
    let raw = null;
    try { raw = localStorage.getItem(BACKUP_KEY); } catch (e) { /* ignore */ }
    state.pending.backupNotice = false;
    closeModal();
    if (!raw) { commit(); return actions.export(); }
    persist();
    return downloadJSON(raw, `workout-backup-before-update-${today()}.json`).then(() => { render(); toast('Pre-update backup saved'); });
  },
  restorePre() {
    let raw = null;
    try { raw = localStorage.getItem(BACKUP_KEY); } catch (e) { /* ignore */ }
    if (!raw) return toast('No pre-update backup on this phone');
    if (!confirm('Replace your current data with the copy saved before the 5/3/1 Forever update? Anything logged since then will be lost.')) return;
    state = validateImport(JSON.parse(raw));
    state.onboarded = true;
    migrateToForever(state, today());
    state.pending.planNotes = syncPlan(state, today());
    view = { name: 'home' };
    commit();
    toast('Pre-update data restored ✓');
  },
  weight: weightModal,
  wStep(el) { const i = document.getElementById('wIn'); i.value = (Math.round(((num(i.value) || 0) + Number(el.dataset.d)) * 10) / 10).toFixed(1); },
  saveWeight() {
    const v = num(document.getElementById('wIn').value);
    if (!v || v < 50 || v > 700) return toast('Enter a weight in lb');
    state.weights[today()] = Math.round(v * 10) / 10;
    closeModal();
    const fresh = evaluate(state);
    commit();
    buzz(30);
    const a = avg7(state);
    toast(`Saved ${v} lb · 7-day avg ${a.toFixed(1)}`);
    celebrate(fresh);
  },
  delWeight() { delete state.weights[today()]; closeModal(); commit(); },
  mobility(el) { openMobility(el && el.dataset.from); },
  mobQuick() {
    const t = today();
    if (state.mobility[t]) return toast('Mobility is already checked off today ✓');
    state.mobility[t] = 'quick';
    buzz(40);
    const fresh = evaluate(state);
    commit();
    toast(`Mobility checked off ✓ ${mobilityStreak(state).days}-day mobility streak`);
    celebrate(fresh);
  },
  mobUndo() {
    if (!confirm("Remove today's mobility check-off?")) return;
    delete state.mobility[today()];
    closeModal();
    commit();
    toast("Today's mobility check-off removed");
  },
  mobAgain() { closeModal(); startMobility(true); },
  mobResume() { closeModal(); startMobility(false); },
  mobRestart() { closeModal(); state.mobDraft = null; startMobility(true); },
  mobDoneClose() { closeMobilityOverlay(); },
  mobMove(el) {
    const r = editableRoutine();
    const i = Number(el.dataset.i), j = i + Number(el.dataset.d);
    if (j < 0 || j >= r.length) return;
    [r[i], r[j]] = [r[j], r[i]];
    commit();
  },
  mobToggle(el) {
    const r = editableRoutine();
    const ex = r[Number(el.dataset.i)];
    ex.enabled = ex.enabled === false;
    commit();
  },
  mobEditEx(el) { mobEditModal(el.dataset.i === 'new' ? null : Number(el.dataset.i)); },
  mobSaveEx(el) { saveMobExercise(el.dataset.i); },
  mobDelEx(el) {
    const r = editableRoutine();
    const i = Number(el.dataset.i);
    if (!confirm(`Delete "${r[i].name}" from your routine?`)) return;
    r.splice(i, 1);
    closeModal();
    commit();
  },
  mobReset() {
    if (!confirm('Reset the mobility routine to the original 14 exercises + foam roll?')) return;
    state.settings.mobilityRoutine = null;
    state.mobDraft = null;
    commit();
    toast('Routine reset');
  },
  reloadApp() { location.reload(); },
  crashHome() { closeModal(); view = { name: 'home' }; render(); },
  async repairApp() {
    // Clears only the app's saved files (offline copy). Workout data in localStorage is untouched.
    try {
      if (window.caches) for (const k of await caches.keys()) await caches.delete(k);
      if (navigator.serviceWorker) for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    } catch (e) { /* ignore */ }
    location.replace(location.pathname + '?r=' + Date.now());
  },
  openChest(el) {
    const rec = state.sessions.find((x) => x.id === el.dataset.id);
    if (!rec || !rec.chest || rec.chestOpened) return;
    rec.chestOpened = true;
    const c = rec.chest;
    const big = c.tier === 'Epic' || c.tier === 'JACKPOT';
    if (c.tier === 'JACKPOT') {
      const got = award(state, [{ id: 'jackpot', key: `jackpot:${rec.id}`, text: `Jackpot! +${c.xp} XP` }]);
      rec.badgeKeys = [...(rec.badgeKeys || []), ...got.map((b) => b.key)];
    }
    persist();
    buzz(big ? [60, 40, 60] : 30);
    render();
    notice(`${c.tier} bonus`, `+${c.xp} XP`, 'gift');
  },
  xpInfo() {
    const x = computeXp(state);
    const b = x.breakdown;
    const nr = nextRank(x.level);
    openModal(`
      <div class="center"><div class="hero-check">${icon('award', 30)}</div><h3>${esc(rankFor(x.level).name)} · Lv ${x.level}</h3>
      <p class="muted">${x.total.toLocaleString()} XP total${nr ? ` · ${esc(nr.name)} at Lv ${nr.at}` : ''}</p></div>
      <div class="hist"><span>Sessions</span><b>${b.sessions}</b></div>
      <div class="hist"><span>Bonus chests</span><b>${b.chests}</b></div>
      <div class="hist"><span>Mobility</span><b>${b.mobility}</b></div>
      <div class="hist"><span>Weigh-ins</span><b>${b.weighIns}</b></div>
      <div class="hist"><span>Perfect days</span><b>${b.perfect}</b></div>
      <div class="hist"><span>Badges</span><b>${b.badges}</b></div>
      <div class="hist"><span>Easy conditioning</span><b>${b.conditioning}</b></div>
      <div class="hist"><span>Nutrition on plan</span><b>${b.nutrition}</b></div>
      <p class="muted small">Lift/run ${XP.lift} · PT test ${XP.pt} · easy conditioning ${XP.conditioning} · nutrition on plan ${XP.nutrition} · guided mobility ${XP.mobilityGuided} (quick ${XP.mobilityQuick}) · weigh-in ${XP.weighIn} · Perfect Day ${XP.perfectDay} · badge ${XP.badge} · chests 10–250</p>
      <button class="btn big ghost" data-a="closeModal">Close</button>
    `);
  },
  freshStartModal() { freshStartModal(); },
  applyFreshStart() {
    const easeTm = !!document.getElementById('fsEase')?.checked;
    const notes = freshStart(state, today(), { easeTm });
    closeModal();
    commit();
    window.scrollTo(0, 0);
    toast('Fresh start! ' + (notes[0] || ''), 4500);
  },
  dismissComeback() { state.comebackDismissed = lastSessionDate(); commit(); },
  tmHelper(el) { tmHelperModal(el.dataset.lift); },
  tmQuick(el) { tmQuickModal(el.dataset.lift, false); },
  useTM() {
    const tm = calcHelper();
    if (!tm) return toast('Enter weight and reps');
    const lift = document.getElementById('hLift').value;
    setTM(lift, tm, 'Calculator');
    closeModal();
    commit();
    toast(`${LIFTS[lift]} TM set to ${tm} lb`);
  },
  saveQuickTM(el) {
    const v = num(document.getElementById('qTM').value);
    if (!v) return toast('Enter a Training Max');
    setTM(el.dataset.lift, round5(v), 'Manual');
    if (state.draft && state.draft.desc.kind === 'lift') refreshDraftWeights();
    const thenStart = el.dataset.start === '1';
    closeModal();
    if (thenStart) actions.start(); else commit();
  },
  badgeInfo(el) { badgeInfoModal(el.dataset.id); },
  yearReview(el) { yearReviewModal(Number(el.dataset.y)); render(); },
  hmYear(el) { hmYear += Number(el.dataset.d); render(); },
  undo: undoLast,
  allHist() { view.allHist = true; render(); },
  adjustPlan() {
    const idx = Number(document.getElementById('adjIdx').value) || 0;
    state.plan.idx = clamp(idx, 0, weekSessions(state).length);
    state.draft = null;
    commit();
    toast('Plan position updated');
  },
  testSound() { unlockAudio(); beep(988, 0.18); beep(1319, 0.3, 0.2); vibrate([200, 100, 200]); },
  async export() {
    if (!(await downloadJSON(JSON.stringify(state, null, 1), `workout-backup-${today()}.json`))) return;
    state.lastBackup = today();
    commit();
    toast('Backup saved');
  },
  import() { document.getElementById('importFile').click(); },
  reset() {
    if (!confirm('Erase ALL data on this phone? This cannot be undone. (Export a backup first!)')) return;
    if (!confirm('Really erase everything?')) return;
    state = defaultState();
    view = { name: 'onboard' };
    commit();
  },
};

// Save a JSON file (share sheet on phones, download elsewhere). Returns false if cancelled.
async function downloadJSON(data, name) {
  const file = new File([data], name, { type: 'application/json' });
  let ok = false;
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) {
      await navigator.share({ files: [file], title: 'Workout backup' });
      ok = true;
    }
  } catch (e) { if (e.name === 'AbortError') return false; }
  if (!ok) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  return true;
}

function setTM(lift, v, reason) {
  const from = state.settings.tm[lift];
  state.settings.tm[lift] = v;
  if (from !== v) state.tmHistory.push({ date: today(), lift, from, to: v, reason });
}
function refreshDraftWeights() {
  const dr = state.draft;
  const tm = state.settings.tm[dr.desc.lift];
  if (!tm) return;
  dr.sets.forEach((s) => { if (!s.done) s.w = Math.max(45, round5(tm * s.pct / 100)); });
  (dr.fsl || []).forEach((s) => { if (!s.done) s.w = Math.max(45, round5(tm * s.pct / 100)); });
  const nx = nextSession(state);
  if (nx.key === dr.key) { dr.desc = nx; dr.warm = nx.warmups.map((w) => ({ ...w, done: false })); }
}
function tmQuickModal(lift, thenStart) {
  openModal(`
    <h3>${LIFTS[lift]} Training Max</h3>
    <p class="muted small">Enter your TM, or use the calculator with a recent set.</p>
    <input id="qTM" type="number" inputmode="decimal" class="hugein" placeholder="lb" autofocus>
    <button class="btn big primary" data-a="saveQuickTM" data-lift="${lift}" data-start="${thenStart ? 1 : 0}">Save</button>
    <button class="btn ghost" data-a="tmHelper" data-lift="${lift}">Use calculator</button>
  `);
}

// ================= EVENTS =================
document.addEventListener('click', (e) => {
  // Older Safari can report the text inside a button as the target; use its element
  const node = e.target && e.target.nodeType === 1 ? e.target : e.target && e.target.parentElement;
  if (!node) return;
  const t = node.closest('[data-t]');
  if (t && timer) { timer.handle(t.dataset.t); return; }
  const r = node.closest('[data-r]');
  if (r && runner) { e.preventDefault(); runner.handle(r.dataset.r); return; }
  const m = node.closest('[data-m]');
  if (m && mob) { e.preventDefault(); mob.handle(m.dataset.m, m); return; }
  const el = node.closest('[data-a]');
  if (!el) return;
  const fn = actions[el.dataset.a];
  if (fn) {
    e.preventDefault();
    try {
      const r2 = fn(el);
      if (r2 && r2.catch) r2.catch((err) => { console.error(err); toast('Something went wrong: ' + ((err && err.message) || err), 4000); });
    } catch (err) {
      console.error(err);
      showCrash(err);
    }
  }
});

function setPath(obj, path, val) {
  const parts = path.split('.');
  let o = obj;
  for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]];
  o[parts[parts.length - 1]] = val;
}

document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.id === 'hW' || el.id === 'hR') { calcHelper(); return; }
  if (el.dataset.f && state.draft) {
    const v = el.dataset.type === 'bool' ? el.checked : el.value;
    setPath(state.draft, el.dataset.f, v);
    persist();
    if (/^sets\.\d+\.w$/.test(el.dataset.f)) {
      const p = el.closest('.setrow')?.querySelector('.plates');
      if (p) p.textContent = num(v) ? plates(num(v)) : '';
    }
  }
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.id === 'importFile') return handleImport(el);
  if (el.id === 'ptDate') {
    const res = setTestDate(state, el.value, today());
    if (res.error) { toast(res.error, 3500); return render(); }
    commit();
    toast(`PT test ${fmtDate(el.value, true)}. Plan recalculated ✓`, 3500);
    return;
  }
  if (el.dataset.f && el.dataset.type === 'bool' && state.draft) { setPath(state.draft, el.dataset.f, el.checked); persist(); return; }
  if (el.dataset.s) {
    let v = el.value;
    const type = el.dataset.type || (el.type === 'number' ? 'num' : el.type === 'checkbox' ? 'bool' : 'str');
    if (type === 'num') v = num(v);
    else if (type === 'int') v = parseInt(v, 10);
    else if (type === 'bool') v = el.checked;
    else if (type === 'time') { v = parseTime(v); if (!v) return toast('Use mm:ss, e.g. 16:00'); }
    else if (v === '') v = null;
    if (el.dataset.s.startsWith('tm.')) {
      const lift = el.dataset.s.slice(3);
      const from = state.settings.tm[lift];
      const to = v == null ? null : round5(v);
      if (view.name !== 'onboard' && from && to && to > from + tmStep(lift)) { el.value = from; return tmCapModal(lift, from, to); }
      setTM(lift, to, 'Settings');
    } else {
      setPath(state.settings, el.dataset.s, v);
    }
    if (view.name === 'onboard') { persist(); return; }
    commit();
    return;
  }
  if (el.dataset.swap) {
    let v = el.value;
    if (v === '__custom') {
      v = prompt('Exercise name:');
      if (!v) return render();
    }
    state.settings.swaps[el.dataset.swap] = v;
    commit();
    toast(`Swapped to ${v}`);
    return;
  }
  if (el.dataset.a2 === 'goalType') {
    const a = avg7(state) || state.settings.startWeight || 185;
    state.settings.goal = el.value === 'lose' ? { type: 'lose', target: 185 } : { type: 'maintain', min: Math.round(a) - 5, max: Math.round(a) + 5 };
    commit();
  }
});

async function handleImport(el) {
  const f = el.files && el.files[0];
  el.value = '';
  if (!f) return;
  try {
    const obj = validateImport(JSON.parse(await f.text()));
    const n = (obj.sessions || []).filter((x) => !x.skipped).length;
    if (!confirm(`Replace all data on this phone with this backup (${n} sessions, ${Object.keys(obj.weights || {}).length} weigh-ins)?`)) return;
    state = obj;
    state.onboarded = true;
    migrateToForever(state, today());
    state.pending.planNotes = syncPlan(state, today());
    view = { name: 'home' };
    commit();
    toast('Backup restored ✓');
  } catch (err) {
    alert('Could not import: ' + err.message);
  }
}

// Live "time since" counters (session duration, rest timer)
function tickSince() {
  const now = Date.now();
  document.querySelectorAll('[data-since]').forEach((el) => {
    const t = Number(el.dataset.since);
    el.textContent = t ? fmtTime(Math.floor((now - t) / 1000)) : '';
  });
}
setInterval(tickSince, 1000);

// When coming back to the app on a new day, refresh the screen
let lastDay = today();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && today() !== lastDay) {
    lastDay = today();
    syncPlan(state, today());
    const fresh = evaluate(state);
    commit();
    celebrate(fresh);
  }
});

// Offline support
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').then((reg) => {
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw && nw.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) {
          window.__updateReady = true;
          if (view.name === 'home') render();
        }
      });
    });
  }).catch(() => {});
}

// ================= START =================
// for debugging in the browser console (also tells index.html the app started)
window.__app = { get state() { return state; }, render };
try {
  if (state.onboarded) {
    if (migrateToForever(state, today())) {
      state.pending.backupNotice = true;
      state.pending.planNotes = [`New plan: 5/3/1 Forever, built backward from your PT test on ${fmtDate(state.plan.cal.testDate, true)}.`];
      setTimeout(backupNoticeModal, 400);
    }
    const startNotes = syncPlan(state, today());
    if (startNotes.length) state.pending.planNotes = [...(state.pending.planNotes || []), ...startNotes];
    const fresh = evaluate(state);
    save(state);
    render();
    celebrate(fresh);
  } else {
    render();
  }
  if (state.draft && view.name === 'home') {
    // resume an unfinished session after the app was closed
    if (state.draft.sig === planSig() && state.draft.desc && !$modal.classList.contains('show')) { view = { name: 'session' }; render(); toast('Resumed your session in progress'); }
  }
} catch (err) {
  console.error(err);
  showCrash(err);
}


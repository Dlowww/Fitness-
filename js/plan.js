// The training plan engine: Jim Wendler's 5/3/1 Forever, laid out on the calendar.
//
// Weeks run from the day after the rest day through the rest day (Sat → Fri by default).
// Which week you are in comes from the calendar and the PT test date. Inside a week the six
// sessions roll in order: Lift A → Run 1 → Lift B → Run 2 → Lift C → Run 3.
//
// Prep block (built backward from the PT test date):
//   7th Week TM test · Leader 1–3 · 7th Week deload + mile test · Anchor 1–3 (+ repeats of 3) · Test week
// Ongoing (after the test, repeats forever):
//   7th Week TM test · Leader 1–3 · Leader 1–3 · 7th Week deload + mile test · Anchor 1–3
import { round5, diffDays, addDays, today, fmtDate, e1rm } from './util.js';
import { weekStart, avg7, realSessions } from './stats.js';

export const LIFTS = { bench: 'Bench press', squat: 'Squat', press: 'Overhead press', deadlift: 'Trap bar deadlift' };
export const LIFT_ORDER = ['bench', 'squat', 'deadlift', 'press'];
export const tmStep = (lift) => (lift === 'bench' || lift === 'press' ? 5 : 10);

// Assistance: push, pull and core on every lift day. No lower-back and no single-leg work.
export const ACCESSORY_SLOTS = {
  A1: { day: 'Lift A', cat: 'push', def: 'Push-ups', options: ['Push-ups', 'Incline push-ups', 'Dumbbell bench'] },
  A2: { day: 'Lift A', cat: 'pull', def: 'Dumbbell row', options: ['Dumbbell row', 'Chest-supported row', 'Inverted row', 'Cable row'] },
  A3: { day: 'Lift A', cat: 'core', def: 'Sit-ups', options: ['Sit-ups', 'Crunches', 'Decline sit-ups'] },
  B1: { day: 'Lift B', cat: 'push', def: 'Dips', options: ['Dips', 'Dumbbell bench', 'Bench dips'] },
  B2: { day: 'Lift B', cat: 'pull', def: 'Chin-ups', options: ['Chin-ups', 'Band-assisted chin-ups', 'Lat pulldown'] },
  B3: { day: 'Lift B', cat: 'core', def: 'Hanging knee raises', options: ['Hanging knee raises', 'Lying leg raises', "Captain's chair knee raises"] },
  C1: { day: 'Lift C', cat: 'push', def: 'Push-ups', options: ['Push-ups', 'Incline push-ups', 'Dumbbell bench'] },
  C2: { day: 'Lift C', cat: 'pull', def: 'Face pulls', options: ['Face pulls', 'Band pull-aparts', 'Rear delt flyes'] },
  C3: { day: 'Lift C', cat: 'core', def: 'Sit-ups', options: ['Sit-ups', 'Crunches', 'Decline sit-ups'] },
};

export const PRO_PCT = { 1: [65, 75, 85], 2: [70, 80, 90], 3: [75, 85, 95] };
export const WEEK_KEYS = ['liftA', 'run1', 'liftB', 'run2', 'liftC', 'run3'];
export const PREP_DAYS = 56; // the prep block starts 8 weeks before the test week
export const ONGOING = [
  ['tmtest', 0], ['leader', 1], ['leader', 2], ['leader', 3], ['leader', 1], ['leader', 2], ['leader', 3],
  ['deload', 0], ['anchor', 1], ['anchor', 2], ['anchor', 3],
];

export const PACE_CUE = 'Pace: about 60–70% of max speed. Harder than a jog, well short of a sprint.';
export const HALF_RULE = 'Training is not testing. Leave something in the tank.';
export const REMINDERS = ['Do way less than you want.', 'Leave the gym hungry.', 'Training is not testing.'];

// Repeat options per total distance: lists of [distance, count]
export const REP_OPTIONS = {
  1600: [[[400, 4]], [[200, 8]], [[400, 2], [200, 4]], [[100, 16]]],
  2400: [[[400, 6]], [[400, 4], [200, 4]], [[200, 12]]],
  3200: [[[400, 8]], [[400, 4], [200, 8]], [[200, 16]]],
};
export const repList = (opt) => opt.flatMap(([d, n]) => Array(n).fill(d));
export const optLabel = (opt) => opt.map(([d, n]) => `${n}×${d}`).join(' + ');
export const fmtDist = (m) => `${m.toLocaleString('en-US')} m`;

const maxD = (a, b) => (a > b ? a : b);
const minD = (a, b) => (a < b ? a : b);

// ---------- Calendar ----------
// cal = { blockStart, testDate, ongoingFrom, firstAnchor, baseline }
export function newCal(state, todayKey, testDate) {
  const curWS = weekStart(state, todayKey);
  const testWS = weekStart(state, testDate);
  const blockStart = minD(maxD(addDays(testWS, -PREP_DAYS), curWS), testWS);
  return {
    blockStart, testDate,
    ongoingFrom: blockStart > curWS ? curWS : null,
    firstAnchor: addDays(blockStart, 35),
    baseline: blockStart,
  };
}

// Calendar dates lined up with the user's own week (their rest day decides which day a week starts).
// Stored dates may not match if the rest day isn't Friday or was changed later: use the first week start on/after each.
function aligned(state) {
  const cal = state.plan.cal;
  const al = (x) => (x ? weekStart(state, addDays(x, 6)) : null);
  return { bs: al(cal.blockStart), of: al(cal.ongoingFrom), fa: al(cal.firstAnchor), testWS: weekStart(state, cal.testDate) };
}

export function weekInfo(state, d = today()) {
  const cal = state.plan.cal;
  const { bs, of, fa, testWS } = aligned(state);
  let ws = weekStart(state, d);
  // Opened before the first week begins (e.g. the day before): start week 1 early instead of waiting.
  let early = false;
  if (ws < bs && !(of && ws >= of)) { ws = bs; early = true; }
  let w;
  if (ws >= bs && ws <= testWS) {
    const k = Math.floor(diffDays(bs, ws) / 7);
    if (ws === testWS) w = { phase: 'testweek', wk: 0 };
    else if (k === 0) w = { phase: 'tmtest', wk: 0 };
    else if (k <= 3) w = { phase: 'leader', wk: k };
    else if (k === 4) w = { phase: 'deload', wk: 0 };
    else w = { phase: 'anchor', wk: k - 4 };
    w.block = 'prep';
  } else {
    let from = null;
    if (ws > testWS) from = addDays(testWS, 7);
    else if (of && ws >= of) from = of;
    if (from) {
      const n = Math.max(0, Math.floor(diffDays(from, ws) / 7));
      const [phase, wk] = ONGOING[n % ONGOING.length];
      const pos = n % ONGOING.length;
      w = { phase, wk, block: 'ongoing', cycle: Math.floor(n / ONGOING.length) + 1, leaderNo: pos >= 1 && pos <= 3 ? 1 : pos >= 4 && pos <= 6 ? 2 : 0 };
    } else {
      w = { phase: 'tmtest', wk: 0, block: 'prep', before: true };
    }
  }
  if (early) w.early = true;
  w.start = ws;
  w.end = addDays(ws, 6);
  w.liftB = w.phase === 'anchor' || w.phase === 'deload' ? 'deadlift' : 'squat';
  w.fsl = w.phase === 'leader';
  w.accMax = w.phase === 'leader' || w.phase === 'anchor' ? (w.block === 'ongoing' && w.phase === 'anchor' ? 75 : 50) : 25;
  w.restMode = ws < fa ? 'asNeeded' : 'ratio';
  w.seventh = w.phase === 'tmtest' || w.phase === 'deload';
  w.label = labelFor(w, { ...cal, blockStart: bs });
  return w;
}

function labelFor(w, cal) {
  if (w.before) return `Plan starts ${fmtDate(cal.blockStart)}`;
  const pre = w.block === 'ongoing' ? `Cycle ${w.cycle} · ` : '';
  switch (w.phase) {
    case 'tmtest': return `${pre}7th Week · TM test${w.early ? ' (starting early)' : ''}`;
    case 'deload': return `${pre}7th Week · Deload + mile test`;
    case 'leader': return `${pre}Leader${w.leaderNo ? ' ' + w.leaderNo : ''} · Week ${w.wk} of 3`;
    case 'anchor': return w.wk <= 3 ? `${pre}Anchor · Week ${w.wk} of 3` : `${pre}Anchor · Week 3 (repeat ${w.wk - 3})`;
    case 'testweek': return 'PT test week';
    default: return '';
  }
}
export function weekLabel(state, d = today()) {
  return state.plan.cal ? weekInfo(state, d).label : '';
}

// Weeks from the block start through a few weeks after the test (for the calendar view)
export function calendarWeeks(state, extra = 2) {
  const { bs, testWS } = aligned(state);
  const out = [];
  for (let ws = bs; ws <= addDays(testWS, 7 * extra); ws = addDays(ws, 7)) {
    const w = weekInfo(state, ws);
    const runs = weekSessions(state, ws).filter((x) => x.kind === 'run').map((x) => (x.type === 'mile' ? 'mile test' : fmtDist(x.dist)));
    out.push({ ...w, runs, isTest: ws === testWS });
  }
  return out;
}

// ---------- Bodyweight check for running volume ----------
export function weightCheck(state, t = today()) {
  const base = avg7(state, state.plan.cal.baseline);
  const now = avg7(state, t);
  const drop = base != null && now != null ? base - now : null;
  return { ok: drop != null && drop >= 5, base, now, drop };
}

// ---------- Lifts ----------
export function accName(s, slot) {
  return (s.swaps && s.swaps[slot]) || ACCESSORY_SLOTS[slot].def;
}

export function liftSession(key, slot, lift, w, s) {
  const tm = s.tm[lift];
  const W = (p) => (tm ? Math.max(45, round5((tm * p) / 100)) : null);
  let sets, scheme, note;
  if (w.phase === 'tmtest') {
    sets = [{ pct: 70, r: 5 }, { pct: 80, r: 5 }, { pct: 90, r: 5 }, { pct: 100, r: 5, target: '3–5', tmSet: true }];
    scheme = 'TM test';
    note = 'Last set is your Training Max: 3–5 strong reps. Stop at 5. Never grind.';
  } else if (w.phase === 'deload' || w.phase === 'testweek') {
    sets = [{ pct: 70, r: 5 }, { pct: 80, r: 5, target: '3–5' }, { pct: 90, r: 1 }, { pct: 100, r: 1 }];
    scheme = 'Deload';
    note = 'Deload: crisp, fast and easy. No supplemental work, light assistance.';
  } else {
    sets = PRO_PCT[Math.min(w.wk, 3)].map((p) => ({ pct: p, r: 5 }));
    scheme = '5s PRO';
    note = '3 × 5. No AMRAP, nothing to failure.';
  }
  sets = sets.map((x) => ({ ...x, w: W(x.pct), target: x.target || String(x.r) }));
  const fslOn = w.fsl && (lift === 'bench' || lift === 'press');
  const fsl = fslOn ? [0, 1, 2].map(() => ({ pct: sets[0].pct, w: W(sets[0].pct), r: 5, target: '5' })) : [];
  const warmups = [{ label: 'Empty bar', w: 45, r: 5 }];
  if (tm) {
    for (const p of [40, 50, 60]) {
      const wt = round5((tm * p) / 100);
      if (wt > 45 && wt < sets[0].w && warmups[warmups.length - 1].w < wt) warmups.push({ label: `${p}%`, w: wt, r: p === 60 ? 3 : 5 });
    }
  }
  const accessories = [1, 2, 3].map((n) => {
    const id = slot + n;
    return { slot: id, name: accName(s, id), cat: ACCESSORY_SLOTS[id].cat };
  });
  const pcts = sets.map((x) => x.pct);
  return {
    key, kind: 'lift', slot, lift, title: `Lift ${slot}`, liftName: LIFTS[lift], phase: w.phase, scheme, note,
    detail: `${LIFTS[lift]} · ${scheme} ${pcts.join('/')}%${fslOn ? ` + FSL 3×5 @ ${sets[0].pct}%` : ''}`,
    pcts, sets, fsl, warmups, accessories, accMax: w.accMax, deload: w.phase === 'deload' || w.phase === 'testweek',
  };
}

// ---------- Runs ----------
const warmUp = () => ({ label: 'Warm-up: 5 min walk + 5 min easy jog', kind: 'warm', sec: 600 });
const coolDown = () => ({ label: 'Cool-down walk', kind: 'walk', sec: 300 });

function baseDist(w) {
  if (w.phase === 'anchor') return w.wk <= 2 ? 2400 : 3200;
  if (w.block === 'ongoing' && (w.phase === 'leader' || w.phase === 'tmtest')) return 2400;
  return 1600;
}

export function runSession(key, which, w, state, t) {
  const s = state.settings;
  if (w.phase === 'deload' && which === 3) {
    return {
      key, kind: 'run', type: 'mile', which, tt: '1mi', title: '1-MILE TEST', phase: w.phase,
      detail: 'Warm up, then run 1 mile all-out. This one IS a test.',
      steps: [warmUp(), { label: '1-mile test — go!', kind: 'tt', target: s.goal2mi / 2 }, coolDown()],
      estMiles: 1, hard: true,
    };
  }
  let dist = baseDist(w);
  let capNote = null;
  if (dist > 2400) {
    const wc = weightCheck(state, t);
    if (!wc.ok) {
      dist = 2400;
      capNote = wc.base == null || wc.now == null
        ? 'Capped at 2,400 m: log your morning weight (on and around Dec 26 and now) so the app can check your 7-day average. Running volume goes up only once your weight is coming down.'
        : `Capped at 2,400 m: your 7-day average is down ${Math.max(0, wc.drop).toFixed(1)} lb since ${fmtDate(state.plan.cal.baseline)} (needs 5 lb). Weight loss comes first, so running volume waits.`;
    }
  }
  const easy = (w.phase === 'deload' && which === 1) || w.phase === 'testweek';
  const options = REP_OPTIONS[dist];
  const done = realSessions(state).filter((x) => x.run && x.run.type === 'repeats' && x.run.dist === dist).length;
  return {
    key, kind: 'run', type: 'repeats', which, dist, options, pick: done % options.length, phase: w.phase,
    restMode: w.restMode, easy, capNote,
    maxTest: w.seventh && which === 1,
    title: `${fmtDist(dist)} repeats${easy ? ' · relaxed' : ''}`,
    detail: `${fmtDist(dist)} total in 100–400 m repeats. ${w.restMode === 'ratio' ? 'Rest 3× each repeat\'s time.' : 'Rest as needed between repeats.'}`,
  };
}

// ---------- Week + position ----------
export function weekSessions(state, t = today()) {
  const s = state.settings;
  const w = weekInfo(state, t);
  if (w.before) return [];
  if (w.phase === 'testweek') {
    return [
      liftSession('liftA', 'A', 'bench', w, s),
      runSession('run1', 1, w, state, t),
      liftSession('liftC', 'C', 'press', w, s),
      { key: 'pttest', kind: 'pt', title: 'PT TEST', detail: '2-mile run · push-ups · sit-ups', date: state.plan.cal.testDate, hard: true },
    ];
  }
  return [
    liftSession('liftA', 'A', 'bench', w, s),
    runSession('run1', 1, w, state, t),
    liftSession('liftB', 'B', w.liftB, w, s),
    runSession('run2', 2, w, state, t),
    liftSession('liftC', 'C', 'press', w, s),
    runSession('run3', 3, w, state, t),
  ];
}

export function nextSession(state, t = today()) {
  const w = weekInfo(state, t);
  const list = weekSessions(state, t);
  const idx = state.plan.idx;
  if (idx >= list.length) {
    return { key: 'done', kind: 'done', title: w.before ? w.label : 'Week complete', weekIndex: idx, weekLength: list.length, before: !!w.before, week: w };
  }
  const d = { ...list[idx], weekIndex: idx, weekLength: list.length, week: w };
  if (d.hard) {
    // Never a hard run or a test the day after Lift B
    const last = realSessions(state).filter((x) => x.date <= t).slice(-1)[0];
    if (last && last.key === 'liftB' && last.date === addDays(t, -1)) d.afterB = true;
  }
  return d;
}

// Called after a session is logged or skipped. Returns notes about changes.
export function advance(state, todayKey) {
  const notes = [];
  syncPlan(state, todayKey, notes);
  state.plan.idx += 1;
  const w = weekInfo(state, todayKey);
  const list = weekSessions(state, todayKey);
  if (state.plan.idx >= list.length) {
    if (todayKey < w.end) state.holds.push({ from: addDays(todayKey, 1), to: w.end });
    notes.push(`Week complete! Next week starts ${fmtDate(addDays(w.end, 1))}. Until then: rest, mobility and easy conditioning.`);
  } else {
    const nx = nextSession(state, todayKey);
    if (nx.kind === 'pt' && nx.date && diffDays(todayKey, nx.date) > 1) {
      state.holds.push({ from: addDays(todayKey, 1), to: addDays(nx.date, -1) });
    }
  }
  return notes;
}

export function raiseTm(state, lift, todayKey, reason) {
  const tm = state.settings.tm[lift];
  if (!tm) return null;
  const to = tm + tmStep(lift);
  state.settings.tm[lift] = to;
  state.tmHistory.push({ date: todayKey, lift, from: tm, to, reason });
  return { from: tm, to };
}

// Keeps the plan in step with the calendar. Safe to call any time.
export function syncPlan(state, todayKey, notes = []) {
  const p = state.plan;
  if (!p.cal) return notes;
  const w = weekInfo(state, todayKey);
  if (p.weekStart !== w.start) {
    const first = p.weekStart == null;
    p.weekStart = w.start;
    p.idx = 0;
    if (state.draft && state.draft.week !== w.start) state.draft = null;
    if (!first && !w.before) notes.push(`New week: ${w.label}.`);
  }
  // Leader → Anchor: Training Maxes go up once per Anchor block
  if (w.phase === 'anchor') {
    const key = 'anchor:' + addDays(w.start, -7 * (w.wk - 1));
    p.raised = p.raised || [];
    if (!p.raised.includes(key)) {
      p.raised.push(key);
      const ups = LIFT_ORDER.map((l) => (raiseTm(state, l, todayKey, 'Leader → Anchor') ? l : null)).filter(Boolean);
      if (ups.length) notes.push('Anchor starts: Training Maxes +5 lb (bench, press) and +10 lb (squat, trap bar deadlift). Lift B is now the trap bar deadlift.');
    }
  }
  return notes;
}

// Change the PT test date and rebuild the calendar around it.
export function setTestDate(state, newDate, todayKey) {
  const p = state.plan;
  const curWS = weekStart(state, todayKey);
  if (!newDate) return { error: 'Pick a date' };
  if (!p.cal) {
    p.cal = newCal(state, todayKey, newDate);
    state.settings.nextTestDate = newDate;
    return { notes: [] };
  }
  const cal = p.cal;
  const newWS = weekStart(state, newDate);
  if (newWS < curWS) return { error: 'The test date can\'t be in a past week.' };
  const oldWS = weekStart(state, cal.testDate);
  if (curWS <= oldWS) {
    if (curWS < cal.blockStart) cal.blockStart = minD(maxD(addDays(newWS, -PREP_DAYS), curWS), newWS);
    // block in progress: keep its start; Anchor gets longer or shorter
  } else {
    // the last test is behind you: keep the ongoing cycle going until the new prep block
    cal.ongoingFrom = cal.ongoingFrom && cal.ongoingFrom > oldWS ? cal.ongoingFrom : addDays(oldWS, 7);
    cal.blockStart = minD(maxD(addDays(newWS, -PREP_DAYS), curWS), newWS);
    cal.firstAnchor = minD(cal.firstAnchor, addDays(cal.blockStart, 35));
  }
  cal.testDate = newDate;
  state.settings.nextTestDate = newDate;
  const notes = syncPlan(state, todayKey);
  if (state.draft && state.draft.week === curWS) state.draft = null;
  return { notes };
}

// Upgrade older data to the 5/3/1 Forever calendar. Returns true if anything changed.
export function migrateToForever(state, todayKey) {
  if (state.plan.cal) return false;
  const testDate = '2027-02-25';
  state.settings.nextTestDate = testDate;
  if (todayKey <= '2027-02-19') {
    state.plan.cal = { blockStart: '2026-12-26', testDate, ongoingFrom: null, firstAnchor: '2027-01-30', baseline: '2026-12-26' };
  } else {
    state.plan.cal = newCal(state, todayKey, testDate);
  }
  state.plan.idx = 0;
  state.plan.weekStart = null;
  state.plan.raised = [];
  state.pending.cycleTM = false;
  state.draft = null;
  // old assistance picks that no longer fit (back extensions etc.)
  const sw = state.settings.swaps || {};
  for (const slot of Object.keys(sw)) {
    if (!ACCESSORY_SLOTS[slot] || !ACCESSORY_SLOTS[slot].options.includes(sw[slot])) delete sw[slot];
  }
  state.settings.swaps = sw;
  if (!state.settings.nutritionSince) state.settings.nutritionSince = todayKey;
  state.version = 2;
  return true;
}

// TM test result: 5 strong reps passes (+5/+10). Fewer: new TM = 85% of estimated 1RM.
export function tmTestResult(lift, weight, reps) {
  if (!weight || !reps) return null;
  if (reps >= 5) return { passed: true };
  return { passed: false, suggest: Math.max(45, round5(e1rm(weight, reps) * 0.85)) };
}

// "Fresh start" after time off: the calendar already knows the week; restart it from Lift A.
export function freshStart(state, todayKey, { easeTm = false } = {}) {
  const s = state.settings;
  const notes = [];
  syncPlan(state, todayKey);
  state.plan.idx = 0;
  state.draft = null;
  notes.push(`Your plan follows the calendar. This week is ${weekLabel(state, todayKey)}. Starting from Lift A.`);
  if (easeTm) {
    for (const lift of Object.keys(s.tm)) {
      const tm = s.tm[lift];
      if (!tm) continue;
      const to = Math.max(45, round5(tm * 0.9));
      s.tm[lift] = to;
      state.tmHistory.push({ date: todayKey, lift, from: tm, to, reason: 'Fresh start (eased back in)' });
    }
    notes.push('Training Maxes lowered 10% to ease back in.');
  }
  state.freshStarts = [...(state.freshStarts || []), { date: todayKey, easeTm }];
  return notes;
}

// Run with: node tests/plan.test.js   (add -v to print the calendar)
import assert from 'node:assert/strict';
import { defaultState } from '../js/store.js';
import {
  nextSession, advance, weekLabel, syncPlan, weekSessions, weekInfo, setTestDate, migrateToForever,
  calendarWeeks, tmTestResult, liftSession,
} from '../js/plan.js';
import { streakInfo, weekProgress, conditioningTarget } from '../js/stats.js';
import { addDays, setTodayOverride } from '../js/util.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
function v1User() {
  const s = defaultState();
  s.version = 1; s.onboarded = true; s.plan.cal = null;
  s.settings.tm = { bench: 150, squat: 200, press: 100, deadlift: 250 };
  s.settings.swaps = { B3: 'Back extensions', A1: 'Incline push-ups' };
  s.sessions.push({ id: 'old1', date: '2026-12-01', key: 'liftA', kind: 'lift', title: 'Lift A · Bench press' });
  s.weights = { '2026-12-01': 215 };
  return s;
}

// ---------- Migration ----------
let s = v1User();
assert.equal(migrateToForever(s, '2026-12-26'), true);
assert.equal(s.plan.cal.blockStart, '2026-12-26');
assert.equal(s.settings.nextTestDate, '2027-02-25');
assert.equal(s.settings.swaps.B3, undefined, 'back extensions removed');
assert.equal(s.settings.swaps.A1, 'Incline push-ups', 'valid swaps kept');
assert.equal(s.sessions.length, 1, 'old sessions kept');
assert.equal(migrateToForever(s, '2026-12-26'), false, 'runs once');
syncPlan(s, '2026-12-26');

// ---------- Calendar ----------
const ph = (d) => { const w = weekInfo(s, d); return `${w.phase}${w.wk || ''}`; };
assert.equal(ph('2026-12-26'), 'tmtest');
assert.equal(ph('2027-01-01'), 'tmtest');
assert.equal(ph('2027-01-02'), 'leader1');
assert.equal(ph('2027-01-09'), 'leader2');
assert.equal(ph('2027-01-22'), 'leader3');
assert.equal(ph('2027-01-23'), 'deload');
assert.equal(ph('2027-01-30'), 'anchor1');
assert.equal(ph('2027-02-06'), 'anchor2');
assert.equal(ph('2027-02-19'), 'anchor3');
assert.equal(ph('2027-02-20'), 'testweek');
assert.equal(ph('2027-02-25'), 'testweek');
assert.equal(ph('2027-02-27'), 'tmtest');
assert.equal(weekInfo(s, '2027-02-27').block, 'ongoing');
assert.equal(weekLabel(s, '2027-01-09'), 'Leader · Week 2 of 3');

// ---------- Lifts ----------
const ws = (d) => weekSessions(s, d);
const liftA = (d) => ws(d)[0];
assert.deepEqual(liftA('2026-12-26').pcts, [70, 80, 90, 100]);
assert.equal(liftA('2026-12-26').sets[3].tmSet, true);
assert.equal(liftA('2026-12-26').fsl.length, 0);
assert.deepEqual(liftA('2027-01-02').pcts, [65, 75, 85]);
assert.deepEqual(liftA('2027-01-09').pcts, [70, 80, 90]);
assert.deepEqual(liftA('2027-01-16').pcts, [75, 85, 95]);
assert.deepEqual(liftA('2027-01-02').sets.map((x) => x.w), [100, 115, 130]); // 150 × 65/75/85%
assert.equal(liftA('2027-01-02').fsl.length, 3, 'FSL on bench in Leader');
assert.equal(liftA('2027-01-02').fsl[0].w, 100);
assert.equal(ws('2027-01-02')[4].fsl.length, 3, 'FSL on press in Leader');
assert.equal(ws('2027-01-02')[2].lift, 'squat');
assert.equal(ws('2027-01-02')[2].fsl.length, 0, 'no FSL on Lift B');
assert.equal(ws('2027-01-30')[2].lift, 'deadlift', 'trap bar in Anchor');
assert.equal(liftA('2027-01-30').fsl.length, 0, 'no FSL in Anchor');
assert.deepEqual(liftA('2027-01-23').sets.map((x) => `${x.pct}x${x.target}`), ['70x5', '80x3–5', '90x1', '100x1'], 'deload');
assert.equal(ws('2027-01-02')[2].accessories[2].name, 'Hanging knee raises', 'back extensions replaced');
assert.ok(ws('2027-01-02').every((x) => x.kind !== 'lift' || x.accessories.every((a) => !/back ext|good morning|lunge|split|step-up|single/i.test(a.name))));

// ---------- Runs ----------
const runs = (d) => ws(d).filter((x) => x.kind === 'run').map((x) => (x.type === 'mile' ? 'mile' : x.dist));
assert.deepEqual(runs('2026-12-26'), [1600, 1600, 1600]);
assert.deepEqual(runs('2027-01-02'), [1600, 1600, 1600]);
assert.deepEqual(runs('2027-01-23'), [1600, 1600, 'mile']);
assert.equal(ws('2027-01-23')[1].easy, true);
assert.equal(ws('2027-01-23')[1].maxTest, true, 'max test in 7th Week');
assert.equal(ws('2026-12-26')[1].maxTest, true, 'max test in TM week');
assert.deepEqual(runs('2027-01-30'), [2400, 2400, 2400]);
assert.deepEqual(runs('2027-02-06'), [2400, 2400, 2400]);
// Anchor week 3 wants 3,200 m but no weight drop logged yet -> capped at 2,400 with a note
assert.deepEqual(runs('2027-02-13'), [2400, 2400, 2400]);
assert.ok(ws('2027-02-13')[1].capNote.includes('2,400'));
// log a 5+ lb drop in the 7-day average since Dec 26
const sw = clone(s);
for (let i = 0; i < 7; i++) sw.weights[addDays('2026-12-26', -i)] = 215;
for (let i = 0; i < 7; i++) sw.weights[addDays('2027-02-13', -i)] = 209;
assert.deepEqual(weekSessions(sw, '2027-02-13').filter((x) => x.kind === 'run').map((x) => x.dist), [3200, 3200, 3200]);
assert.equal(weekSessions(sw, '2027-02-13')[1].capNote, null);
// rest rule: as needed before Anchor, 3:1 from Anchor on
assert.equal(ws('2027-01-16')[1].restMode, 'asNeeded');
assert.equal(ws('2027-01-30')[1].restMode, 'ratio');
// every repeat option adds up to its distance and uses 100–400 m repeats
for (const x of ws('2027-01-02').filter((q) => q.kind === 'run')) {
  for (const o of x.options) {
    assert.equal(o.reduce((a, [d, n]) => a + d * n, 0), x.dist);
    assert.ok(o.every(([d]) => d >= 100 && d <= 400));
  }
}

// ---------- Test week ----------
const tw = ws('2027-02-20');
assert.deepEqual(tw.map((x) => x.key), ['liftA', 'run1', 'liftC', 'pttest']);
assert.equal(tw[1].dist, 1600);
assert.equal(tw[3].date, '2027-02-25');
assert.equal(tw[0].sets[0].pct, 70, 'test week lifts are deload');

// ---------- Moving the test date ----------
const later = clone(s);
assert.ok(!setTestDate(later, '2027-03-11', '2026-12-26').error);
assert.equal(weekInfo(later, '2027-02-20').phase, 'anchor');
assert.equal(weekInfo(later, '2027-02-20').wk, 4);
assert.equal(weekInfo(later, '2027-02-27').phase, 'anchor');
assert.equal(weekInfo(later, '2027-03-06').phase, 'testweek');
assert.deepEqual(weekSessions(later, '2027-02-20')[0].pcts, [75, 85, 95], 'extra Anchor weeks repeat week 3');
const earlier = clone(s);
setTestDate(earlier, '2027-02-11', '2026-12-26');
assert.equal(weekInfo(earlier, '2027-01-30').phase, 'anchor');
assert.equal(weekInfo(earlier, '2027-02-06').phase, 'testweek');
assert.ok(setTestDate(clone(s), '2026-12-01', '2026-12-26').error, 'past week refused');

// ---------- Ongoing + new test date ----------
const og = clone(s);
const seq = [];
for (let d = '2027-02-27'; d < '2027-05-15'; d = addDays(d, 7)) {
  const w = weekInfo(og, d);
  seq.push(`${w.phase}${w.wk || ''}`);
}
assert.deepEqual(seq, ['tmtest', 'leader1', 'leader2', 'leader3', 'leader1', 'leader2', 'leader3', 'deload', 'anchor1', 'anchor2', 'anchor3']);
assert.deepEqual(weekSessions(og, '2027-03-06').filter((x) => x.kind === 'run').map((x) => x.dist), [2400, 2400, 2400], 'Leader runs held at 2,400');
assert.equal(weekSessions(og, '2027-03-06')[2].lift, 'squat');
assert.equal(weekSessions(og, '2027-04-24')[2].lift, 'deadlift');
assert.equal(weekInfo(og, '2027-05-15').phase, 'tmtest', 'cycle repeats');
assert.equal(weekInfo(og, '2027-05-15').cycle, 2);
// add a new test Sep 2 2027 while in the ongoing cycle (today Apr 1 2027)
assert.ok(!setTestDate(og, '2027-09-02', '2027-04-01').error);
assert.equal(og.plan.cal.blockStart, '2027-07-03');
assert.equal(weekInfo(og, '2027-04-03').block, 'ongoing', 'ongoing continues until the new block');
assert.equal(weekInfo(og, '2027-04-03').phase, seq[5].replace(/\d/, ''));
assert.equal(weekInfo(og, '2027-07-03').phase, 'tmtest');
assert.equal(weekInfo(og, '2027-08-28').phase, 'testweek');
assert.equal(weekInfo(og, '2027-09-04').block, 'ongoing');

// ---------- TM rules ----------
assert.deepEqual(tmTestResult('bench', 150, 5), { passed: true });
assert.deepEqual(tmTestResult('bench', 150, 3), { passed: false, suggest: 140 }); // 150×3×0.0333+150 = 165 → ×0.85 = 140
const sim = clone(s);
syncPlan(sim, '2027-01-30');
assert.equal(sim.settings.tm.bench, 155);
assert.equal(sim.settings.tm.squat, 210);
syncPlan(sim, '2027-02-06');
syncPlan(sim, '2027-01-31');
assert.equal(sim.settings.tm.bench, 155, 'raised only once per Anchor');

// ---------- Rolling order through the whole block ----------
const r = clone(s);
const log = [];
for (let d = '2026-12-26'; d <= '2027-03-05'; d = addDays(d, 1)) {
  syncPlan(r, d);
  if (new Date(d + 'T12:00').getDay() === 5) continue; // Friday rest
  const nx = nextSession(r, d);
  if (nx.kind === 'done') continue;
  if (nx.kind === 'pt' && d < nx.date) continue;
  log.push({ d, key: nx.key, label: weekLabel(r, d) });
  r.sessions.push({ id: d, date: d, key: nx.key, kind: nx.kind, title: nx.key });
  advance(r, d);
}
if (process.argv[2] === '-v') {
  for (const w of calendarWeeks(s)) console.log(w.start, w.label.padEnd(34), w.runs.join(' / '));
  for (const x of log) console.log(x.d, x.key.padEnd(7), x.label);
}
assert.deepEqual(log.filter((x) => x.d <= '2027-01-01').map((x) => x.key), ['liftA', 'run1', 'liftB', 'run2', 'liftC', 'run3']);
assert.ok(log.some((x) => x.key === 'pttest' && x.d === '2027-02-25'), 'PT test on test day');
assert.equal(log.filter((x) => x.d >= '2027-02-20' && x.d <= '2027-02-26').map((x) => x.key).join(), 'liftA,run1,liftC,pttest');
// streak survives the 2 rest days before the test and the rest of a completed week
const st = streakInfo(r, '2027-03-05');
assert.ok(st.days >= 60, JSON.stringify(st));

// ---------- Easy conditioning ----------
const c = clone(s);
assert.equal(weekProgress(c, '2026-12-28').cond, 0);
c.conditioning = [{ id: 'a', date: '2026-12-26', minutes: 25, type: 'Brisk walk' }];
assert.equal(weekProgress(c, '2026-12-28').cond, 1);
assert.equal(streakInfo(c, '2026-12-26').doneToday, true, 'conditioning counts toward streak');
assert.equal(conditioningTarget(c, '2026-12-28').max, 30);
for (const wk of ['2026-12-26', '2027-01-02', '2027-01-09']) for (let i = 0; i < 3; i++) c.conditioning.push({ id: wk + i, date: addDays(wk, i), minutes: 25, type: 'Bike' });
assert.equal(conditioningTarget(c, '2027-01-16').max, 45, 'builds to 30–45 after 3 full weeks');

// liftSession on its own
const one = liftSession('liftA', 'A', 'bench', weekInfo(s, '2027-01-02'), s.settings);
assert.match(one.detail, /FSL 3×5 @ 65%/);

// ---------- Every rest day works (weeks can start on any day) ----------
for (let rd = 0; rd < 7; rd++) {
  const u = v1User();
  u.settings.restDay = rd;
  migrateToForever(u, '2026-12-25');
  for (const today of ['2026-12-25', '2026-12-26']) {
    const q = clone(u);
    syncPlan(q, today);
    const nx = nextSession(q, today);
    assert.equal(nx.key, 'liftA', `rest day ${rd}, ${today}: can start Lift A (got ${nx.kind} ${nx.title})`);
    assert.match(weekLabel(q, today), /^7th Week · TM test/);
  }
  const q = clone(u);
  const seen = [];
  for (let d = '2026-12-20'; d <= '2027-12-31'; d = addDays(d, 1)) {
    const w = weekInfo(q, d);
    assert.ok(w.phase && w.label && !/NaN|undefined/.test(w.label), `rest day ${rd} ${d}: ${w.label}`);
    assert.ok(Number.isInteger(w.wk), `rest day ${rd} ${d}: wk ${w.wk}`);
    const list = weekSessions(q, d);
    assert.ok(list.length >= 4, `rest day ${rd} ${d}: ${list.length} sessions`);
    for (const x of list) if (x.kind === 'lift') assert.ok(x.sets.every((st) => st.pct > 0 && st.w > 0), `rest day ${rd} ${d} ${x.key}`);
    if (!seen.length || seen[seen.length - 1] !== w.label) seen.push(w.label);
  }
  assert.ok(calendarWeeks(q).length >= 9);
  assert.equal(seen.filter((l) => l === 'PT test week').length, 1);
  assert.ok(weekInfo(q, '2027-02-25').phase === 'testweek', `rest day ${rd}: Feb 25 is in test week`);
  // changing the rest day later never breaks the calendar
  q.settings.restDay = (rd + 3) % 7;
  for (let d = '2026-12-26'; d <= '2027-06-30'; d = addDays(d, 1)) assert.ok(Number.isInteger(weekInfo(q, d).wk));
}

console.log('ALL TESTS PASSED');

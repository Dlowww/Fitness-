// Run with: node tests/xp.test.js
import assert from 'node:assert/strict';
import { defaultState } from '../js/store.js';
import { syncPlan, freshStart, nextSession, weekLabel } from '../js/plan.js';
import { streakInfo } from '../js/stats.js';
import { levelFromXp, computeXp, rankFor, nextRank, rollChest, dayRings, perfectDays, perfectStreak, daysSinceLastSession, CHEST_TIERS } from '../js/xp.js';
import { addDays } from '../js/util.js';

// Levels
assert.equal(levelFromXp(0).level, 1);
assert.equal(levelFromXp(199).level, 1);
assert.equal(levelFromXp(200).level, 2);
assert.equal(levelFromXp(200 + 250).level, 3);
assert.equal(levelFromXp(449).toNext, 1);
assert.equal(rankFor(1).short, 'AB');
assert.equal(rankFor(5).short, 'A1C');
assert.equal(nextRank(1).at, 3);

// Chest odds roughly match and minTier is respected
let r = 0; const rand = () => (r = (r * 9301 + 49297) % 233280) / 233280;
const counts = {};
for (let i = 0; i < 20000; i++) { const c = rollChest(rand); counts[c.tier] = (counts[c.tier] || 0) + 1; }
assert.ok(counts.Common > 9000 && counts.Common < 11000, JSON.stringify(counts));
assert.ok(counts.JACKPOT > 200 && counts.JACKPOT < 700, JSON.stringify(counts));
for (let i = 0; i < 500; i++) assert.ok(['Epic', 'JACKPOT'].includes(rollChest(Math.random, 3).tier));
assert.equal(CHEST_TIERS.reduce((a, t) => a + t.p, 0).toFixed(2), '1.00');

// Fresh start on Dec 18 -> PT week 5 of 8 (test Jan 15, 28 days away)
let s = defaultState();
s.settings.tm = { bench: 150, squat: 200, press: 100, deadlift: 250 };
s.settings.nextTestDate = '2027-01-15';
syncPlan(s, '2026-11-17');
s.sessions.push({ id: 'a', date: '2026-12-07', key: 'liftA', kind: 'lift', title: 'Lift A' });
assert.equal(daysSinceLastSession(s, '2026-12-18'), 11);
const notes = freshStart(s, '2026-12-18', { easeTm: false });
assert.equal(s.plan.mode, 'pt');
assert.equal(s.plan.ptWeek, 5, notes.join());
assert.equal(s.plan.idx, 0);
assert.equal(nextSession(s).key, 'liftA');
assert.match(weekLabel(s.plan), /5/);
assert.equal(s.settings.tm.bench, 150);
// Ease-in lowers TMs 10%
const s2 = JSON.parse(JSON.stringify(s));
freshStart(s2, '2026-12-18', { easeTm: true });
assert.equal(s2.settings.tm.bench, 135);
assert.equal(s2.settings.tm.deadlift, 225);
// Far from test -> ongoing cycle week 1
const s3 = defaultState(); s3.settings.nextTestDate = '2027-07-01'; syncPlan(s3, '2026-12-18');
freshStart(s3, '2026-12-18');
assert.equal(s3.plan.mode, 'ongoing');
assert.equal(s3.plan.ongoingWeek, 1);

// XP from history; chest XP only counts once opened
const x = defaultState();
x.sessions.push({ id: '1', date: '2026-12-01', kind: 'lift', chest: { tier: 'Rare', xp: 50 }, chestOpened: false });
x.weights['2026-12-01'] = 215;
assert.equal(computeXp(x, '2026-12-18').total, 100 + 15);
x.sessions[0].chestOpened = true;
assert.equal(computeXp(x, '2026-12-18').total, 165);

// Rings / perfect day
x.mobility = { '2026-12-01': true };
const rg = dayRings(x, '2026-12-01');
assert.ok(rg.train && rg.mobility && rg.weigh && rg.perfect);
assert.equal(perfectDays(x, '2026-12-18').length, 1);
assert.equal(perfectStreak(x, '2026-12-01'), 1);

// Shields: a full week (5+ sessions) earns a shield that saves a double miss
const sh = defaultState(); syncPlan(sh, '2026-11-17');
let d = '2026-11-17'; const rest = sh.settings.restDay ?? 5;
for (let i = 0; i < 14; i++) { if (new Date(d + 'T12:00').getDay() !== rest) sh.sessions.push({ id: 's' + i, date: d, kind: 'lift' }); d = addDays(d, 1); }
const before = streakInfo(sh, addDays(d, -1));
assert.ok(before.shields >= 1, JSON.stringify(before));
// miss two planned days in a row, then train again
let m = d, missed = 0;
while (missed < 2) { if (new Date(m + 'T12:00').getDay() !== rest) missed++; m = addDays(m, 1); }
while (new Date(m + 'T12:00').getDay() === rest) m = addDays(m, 1);
sh.sessions.push({ id: 'back', date: m, kind: 'lift' });
const after = streakInfo(sh, m);
assert.equal(after.shieldsUsed, 1, JSON.stringify(after));
assert.ok(after.days > before.days, JSON.stringify({ before, after }));

console.log('XP TESTS PASSED');

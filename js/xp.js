// XP, levels, ranks, daily rings, perfect days and bonus chests.
// XP is recalculated from your history every time, so undo/import never mess it up.
import { today, addDays, diffDays } from './util.js';
import { realSessions, isPlannedDay } from './stats.js';

export const XP = {
  lift: 100, run: 100, pt: 500,
  mobilityGuided: 60, mobilityQuick: 30,
  weighIn: 15, perfectDay: 50, badge: 25, conditioning: 40, nutrition: 20,
};

// Promotions as you level up
export const RANKS = [
  [1, 'Airman Basic', 'AB'],
  [3, 'Airman', 'Amn'],
  [5, 'Airman First Class', 'A1C'],
  [8, 'Senior Airman', 'SrA'],
  [12, 'Staff Sergeant', 'SSgt'],
  [16, 'Technical Sergeant', 'TSgt'],
  [21, 'Master Sergeant', 'MSgt'],
  [27, 'Senior Master Sergeant', 'SMSgt'],
  [34, 'Chief Master Sergeant', 'CMSgt'],
  [45, 'Command Chief', 'CCM'],
  [60, 'Chief Master Sergeant of the Air Force', 'CMSAF'],
];
export function rankFor(level) {
  let r = RANKS[0];
  for (const x of RANKS) if (level >= x[0]) r = x;
  return { name: r[1], short: r[2], from: r[0] };
}
export function nextRank(level) {
  const r = RANKS.find((x) => x[0] > level);
  return r ? { name: r[1], short: r[2], at: r[0] } : null;
}

// Level 2 needs 200 XP; each level after needs 50 more than the last.
export function levelFromXp(xp) {
  let level = 1, acc = 0, need = 200;
  while (xp >= acc + need) { acc += need; level += 1; need += 50; }
  return { level, into: xp - acc, need, toNext: acc + need - xp };
}

// ---------- Daily rings ----------
export function dayRings(state, d, sessionDates) {
  const trained = sessionDates ? sessionDates.has(d) : realSessions(state).some((x) => x.date === d);
  const rest = !trained && !isPlannedDay(state, d);
  const mobility = !!(state.mobility || {})[d];
  const weigh = !!(state.weights || {})[d];
  const food = (state.nutrition || {})[d] === true;
  const since = state.settings && state.settings.nutritionSince;
  const needFood = !!since && d >= since;
  return { trained, rest, train: trained || rest, mobility, weigh, food, needFood, perfect: (trained || rest) && mobility && weigh && (!needFood || food) };
}
function activeDays(state, t) {
  const set = new Set();
  for (const x of realSessions(state)) set.add(x.date);
  for (const k of Object.keys(state.mobility || {})) if (state.mobility[k]) set.add(k);
  for (const k of Object.keys(state.weights || {})) set.add(k);
  return [...set].filter((d) => d <= t).sort();
}
export function perfectDays(state, t = today()) {
  const dates = new Set(realSessions(state).map((x) => x.date));
  return activeDays(state, t).filter((d) => dayRings(state, d, dates).perfect);
}
// Consecutive perfect days ending today (or yesterday, if today isn't finished yet)
export function perfectStreak(state, t = today()) {
  const set = new Set(perfectDays(state, t));
  let d = set.has(t) ? t : addDays(t, -1);
  let n = 0;
  while (set.has(d)) { n++; d = addDays(d, -1); }
  return n;
}
export function bestPerfectStreak(state, t = today()) {
  let best = 0, run = 0, prev = null;
  for (const d of perfectDays(state, t)) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    best = Math.max(best, run); prev = d;
  }
  return best;
}

// ---------- XP ----------
export function sessionXp(rec) {
  if (rec.skipped) return 0;
  const base = rec.kind === 'pt' ? XP.pt : rec.kind === 'lift' ? XP.lift : XP.run;
  return base + (rec.chestOpened && rec.chest ? rec.chest.xp : 0);
}
export function computeXp(state, t = today()) {
  const b = { sessions: 0, chests: 0, mobility: 0, weighIns: 0, conditioning: 0, nutrition: 0, perfect: 0, badges: 0 };
  b.conditioning = (state.conditioning || []).filter((c) => c.date <= t).length * XP.conditioning;
  b.nutrition = Object.keys(state.nutrition || {}).filter((d) => d <= t && state.nutrition[d] === true).length * XP.nutrition;
  for (const x of realSessions(state)) {
    if (x.date > t) continue;
    b.sessions += sessionXp(x) - (x.chestOpened && x.chest ? x.chest.xp : 0);
    if (x.chestOpened && x.chest) b.chests += x.chest.xp;
  }
  const guided = new Set((state.mobilitySessions || []).filter((m) => m.checked).map((m) => m.date));
  for (const d of Object.keys(state.mobility || {})) {
    if (state.mobility[d] && d <= t) b.mobility += guided.has(d) ? XP.mobilityGuided : XP.mobilityQuick;
  }
  b.weighIns = Object.keys(state.weights || {}).filter((d) => d <= t).length * XP.weighIn;
  b.perfect = perfectDays(state, t).length * XP.perfectDay;
  b.badges = (state.badges || []).length * XP.badge;
  const total = Object.values(b).reduce((a, v) => a + v, 0);
  return { total, breakdown: b, ...levelFromXp(total) };
}

// ---------- Bonus chest (variable reward) ----------
export const CHEST_TIERS = [
  { name: 'Common', xp: 10, p: 0.50, icon: '📦' },
  { name: 'Uncommon', xp: 25, p: 0.28, icon: '🎁' },
  { name: 'Rare', xp: 50, p: 0.14, icon: '💎' },
  { name: 'Epic', xp: 100, p: 0.06, icon: '🔮' },
  { name: 'JACKPOT', xp: 250, p: 0.02, icon: '🎰' },
];
export function rollChest(rand = Math.random, minTier = 0) {
  let r = rand(), i = 0;
  for (; i < CHEST_TIERS.length - 1; i++) { if (r < CHEST_TIERS[i].p) break; r -= CHEST_TIERS[i].p; }
  i = Math.max(i, minTier);
  const c = CHEST_TIERS[i];
  return { tier: c.name, xp: c.xp, icon: c.icon };
}

// ---------- Comebacks ----------
export const COMEBACK_DAYS = 5;
// Days since the last logged session (null if none yet)
export function daysSinceLastSession(state, t = today()) {
  const ds = realSessions(state).map((x) => x.date).filter((d) => d <= t).sort();
  if (!ds.length) return null;
  return diffDays(ds[ds.length - 1], t);
}

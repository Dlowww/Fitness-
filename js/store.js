// All data lives in this one object, saved to the phone's local storage.
const KEY = 'workoutlog.v1';

export function defaultState() {
  return {
    version: 2,
    onboarded: false,
    settings: {
      tm: { bench: null, squat: null, press: null, deadlift: null },
      goal2mi: 16 * 60, // seconds
      restDay: 5, // Friday
      startWeight: 215,
      goal: { type: 'lose', target: 185 },
      swaps: {},
      sound: true,
      vibrate: true,
      stalled: {},
      nextTestDate: '2027-02-25',
      nutritionSince: null, // nutrition ring counts toward Perfect Days from this date on
      mobilityRoutine: null, // null = default routine (js/mobility-data.js)
      mobChoices: {}, // remembered picks, e.g. doorway stretch instead of dislocates
    },
    plan: {
      cal: null, // { blockStart, testDate, ongoingFrom, firstAnchor, baseline } — see plan.js
      weekStart: null, // the calendar week the plan was last synced to
      idx: 0, // which session in the week is next
      raised: [], // Anchor blocks whose TM raise has been applied
    },
    pending: { cycleTM: false },
    sessions: [],
    weights: {}, // 'YYYY-MM-DD': lb
    mobility: {}, // 'YYYY-MM-DD': true
    mobilitySessions: [], // guided sessions: {date, startedAt, finishedAt, activeSec, done, total, checked}
    mobDraft: null, // unfinished guided session (for resume)
    conditioning: [], // easy conditioning: {id, date, minutes, type}
    nutrition: {}, // 'YYYY-MM-DD': true (on plan) / false
    accTargets: {}, // assistance rep targets from workout feedback: slot -> {reps, date, why}
    maxTests: [], // {date, pushups, situps}
    ptResults: [], // {date, run2mi, pushups, situps, passed}
    badges: [], // {id, key, date, text}
    holds: [], // {from, to} days that don't count against streak (waiting for test day)
    tmHistory: [],
    draft: null,
    lastBackup: null,
    bestStreak: 0,
  };
}

function merge(base, data) {
  // shallow-deep merge so new fields added in later versions get defaults
  const out = { ...base, ...data };
  for (const k of ['settings', 'plan', 'pending']) out[k] = { ...base[k], ...(data[k] || {}) };
  out.settings.tm = { ...base.settings.tm, ...((data.settings || {}).tm || {}) };
  out.settings.goal = (data.settings && data.settings.goal) || base.settings.goal;
  return out;
}

export const BACKUP_KEY = 'workoutlog.backup.before-v2';
export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultState();
    const data = JSON.parse(raw);
    // Before upgrading old data to the new plan, keep an untouched copy on the phone
    if ((data.version || 1) < 2 && !localStorage.getItem(BACKUP_KEY)) {
      try { localStorage.setItem(BACKUP_KEY, raw); } catch (e) { /* storage full */ }
    }
    return merge(defaultState(), data);
  } catch (e) {
    console.error('load failed', e);
    return defaultState();
  }
}

export function save(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch (e) {
    console.error('save failed', e);
    alert('Could not save data on this phone (storage full or blocked). Please export a backup.');
    return false;
  }
}

export function validateImport(obj) {
  if (!obj || typeof obj !== 'object') throw new Error('Not a backup file');
  if (!obj.settings || !obj.plan || !Array.isArray(obj.sessions)) throw new Error('This file is not a workout backup');
  return merge(defaultState(), obj);
}

// Ask the browser to never auto-delete our data.
export async function requestPersist() {
  try {
    if (navigator.storage && navigator.storage.persist) await navigator.storage.persist();
  } catch (e) { /* ignore */ }
}

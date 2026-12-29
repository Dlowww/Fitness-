// Post-workout feedback for assistance work (push / pull / core).
// It only changes the rep target for assistance exercises. 5/3/1 main sets and TMs are never touched.

export const FB_QUESTIONS = {
  sore: { label: 'Soreness since last time', opts: [['early', 'Healed early'], ['ok', 'Healed on time'], ['still', 'Still sore']], before: true },
  pump: { label: 'Pump', opts: [['low', 'Low'], ['mod', 'Moderate'], ['great', 'Great']] },
  joint: { label: 'Joint pain', opts: [['none', 'None'], ['some', 'Some'], ['pain', 'A lot']] },
  work: { label: 'Workload', opts: [['easy', 'Easy'], ['good', 'Just right'], ['hard', 'Too much']] },
};

export const ACC_DEFAULT = 30; // reps per assistance exercise to start with
export const ACC_MIN = 10;
export const ACC_MAX = 50; // the plan's 0–50 cap

// Current rep target for a slot (before the phase cap is applied)
export function accTarget(state, slot) {
  const t = (state.accTargets || {})[slot];
  return t && t.reps ? t.reps : ACC_DEFAULT;
}

// The target to show for this session: never above the phase cap (e.g. 25 in a 7th Week)
export function sessionTarget(state, slot, cap) {
  return Math.min(accTarget(state, slot), cap || ACC_MAX);
}

// Decide the next target from one session's answers. Returns { reps, change, why }.
// Order matters: pain and fatigue always win over "felt easy".
export function nextTarget(cur, fb = {}, done = 0) {
  let change = 0;
  let why = 'Hold: right where you should be.';
  if (fb.joint === 'pain') { change = -10; why = 'Joint pain: fewer reps. If it keeps hurting, swap the exercise in Settings.'; }
  else if (fb.sore === 'still' && fb.work === 'hard') { change = -10; why = 'Still sore and the workload was too much: back off.'; }
  else if (fb.sore === 'still' || fb.work === 'hard') { change = -5; why = fb.work === 'hard' ? 'Workload was too much: a little less next time.' : 'Still sore: a little less next time.'; }
  else if (fb.joint === 'some') { change = 0; why = 'Some joint discomfort: holding reps steady.'; }
  else if (fb.work === 'easy' && fb.sore !== 'still') { change = fb.pump === 'low' ? 10 : 5; why = 'Felt easy: a few more reps next time.'; }
  else if (fb.sore === 'early' && fb.pump === 'low' && fb.work !== 'hard') { change = 5; why = 'Recovered early with a low pump: a few more reps.'; }
  // only progress if the work was actually done
  if (change > 0 && done < cur * 0.8) { change = 0; why = 'Hold: hit the current target first.'; }
  const reps = Math.max(ACC_MIN, Math.min(ACC_MAX, cur + change));
  return { reps, change: reps - cur, why };
}

// Apply a finished session's feedback. acc = [{ slot, name, sets:[{r}], fb }]. Returns change lines for the summary.
export function applyFeedback(state, acc, dateKey) {
  state.accTargets = state.accTargets || {};
  const lines = [];
  for (const a of acc) {
    if (!a.fb || !Object.keys(a.fb).length) continue;
    const cur = accTarget(state, a.slot);
    const done = a.sets.reduce((x, y) => x + (Number(y.r) || 0), 0);
    const nt = nextTarget(cur, a.fb, done);
    state.accTargets[a.slot] = { reps: nt.reps, date: dateKey, why: nt.why };
    lines.push({ slot: a.slot, name: a.name, from: cur, to: nt.reps, why: nt.why });
  }
  return lines;
}

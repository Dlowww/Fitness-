// Run with: node tests/feedback.test.js
import assert from 'node:assert/strict';
import { nextTarget, applyFeedback, accTarget, sessionTarget, ACC_DEFAULT } from '../js/feedback.js';

assert.equal(nextTarget(30, {}, 30).reps, 30, 'no answers: hold');
assert.equal(nextTarget(30, { work: 'easy' }, 30).reps, 35);
assert.equal(nextTarget(30, { work: 'easy', pump: 'low' }, 30).reps, 40);
assert.equal(nextTarget(30, { work: 'easy' }, 10).reps, 30, 'no progress if target not hit');
assert.equal(nextTarget(30, { work: 'hard' }, 30).reps, 25);
assert.equal(nextTarget(30, { sore: 'still' }, 30).reps, 25);
assert.equal(nextTarget(30, { sore: 'still', work: 'hard' }, 30).reps, 20);
assert.equal(nextTarget(30, { joint: 'pain', work: 'easy' }, 30).reps, 20, 'pain beats easy');
assert.equal(nextTarget(30, { joint: 'some', work: 'easy' }, 30).reps, 30, 'discomfort holds');
assert.equal(nextTarget(30, { sore: 'early', pump: 'low', work: 'good' }, 30).reps, 35);
assert.equal(nextTarget(50, { work: 'easy' }, 50).reps, 50, 'never above 50');
assert.equal(nextTarget(10, { joint: 'pain' }, 10).reps, 10, 'never below 10');

const s = {};
assert.equal(accTarget(s, 'A1'), ACC_DEFAULT);
const lines = applyFeedback(s, [
  { slot: 'A1', name: 'Push-ups', sets: [{ r: 15 }, { r: 15 }], fb: { work: 'easy' } },
  { slot: 'A2', name: 'DB row', sets: [{ r: 30 }], fb: {} },
], '2027-01-02');
assert.equal(lines.length, 1);
assert.equal(s.accTargets.A1.reps, 35);
assert.equal(accTarget(s, 'A2'), 30);
assert.equal(sessionTarget(s, 'A1', 25), 25, '7th Week cap still applies');
console.log('FEEDBACK TESTS PASSED');

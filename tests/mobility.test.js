// Run with: node tests/mobility.test.js
import assert from 'node:assert/strict';
import { DEFAULT_ROUTINE } from '../js/mobility-data.js';
import { subSteps, targetText, variant, sessionExercises } from '../js/mobility.js';
import { defaultState } from '../js/store.js';
import { mobilityStreak, bestMobilityStreak } from '../js/stats.js';
import { evaluate } from '../js/badges.js';

const by = (id) => DEFAULT_ROUTINE.find((e) => e.id === id);
assert.equal(sessionExercises(DEFAULT_ROUTINE, false).length, 14);
assert.equal(sessionExercises(DEFAULT_ROUTINE, true).length, 15);
// timed + each side -> hold, switch, hold
assert.deepEqual(subSteps(by('calf-straight')).map((s) => s.kind + ':' + (s.side || '')), ['hold:Left leg', 'switch:Right leg', 'hold:Right leg']);
assert.equal(targetText(by('calf-straight')), '45 s each leg');
assert.equal(targetText(by('couch')), '60 s each side');
// chin tucks -> timer per rep
assert.deepEqual(subSteps(by('chintuck')), [{ kind: 'holdReps', reps: 10, hold: 5, side: null, setLabel: null }]);
// wall slides 2 sets, YTW 3 named sets, WGS reps each side (no switch screen)
assert.equal(subSteps(by('wallslide')).length, 2);
assert.equal(subSteps(by('ytw'))[1].setLabel, 'T · Set 2 of 3');
assert.deepEqual(subSteps(by('wgs')).map((s) => s.kind), ['reps', 'reps']);
// pick doorway stretch instead of dislocates
const door = variant(by('shoulders'), 'alt');
assert.equal(door.name, 'Doorway pec stretch'); assert.equal(subSteps(door)[0].kind, 'hold');
assert.equal(targetText(by('foamroll')), '2:30');

// mobility streak + badges
const s = defaultState();
for (let d = 1; d <= 7; d++) s.mobility[`2026-12-0${d}`] = true;
assert.equal(mobilityStreak(s, '2026-12-07').days, 7);
assert.equal(mobilityStreak(s, '2026-12-08').days, 7); // today not done yet: still alive
assert.equal(mobilityStreak(s, '2026-12-09').days, 0);
assert.equal(bestMobilityStreak(s), 7);
s.mobilitySessions.push({ date: '2026-12-07', checked: true });
const ids = evaluate(s, '2026-12-07').map((b) => b.id);
assert.ok(ids.includes('mob_first') && ids.includes('mob7') && !ids.includes('mob30'));
console.log('MOBILITY TESTS PASSED');

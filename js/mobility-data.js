// The default mobility routine. Each exercise is plain data, so the routine can be
// edited from Settings (stored as settings.mobilityRoutine) without changing code.
//
// Fields:
//   id        unique id
//   name      exercise name
//   cue       one-line how-to
//   url       demo video link ('' = none)
//   type      'timed' (hold for `sec` seconds) or 'reps' (do `reps` reps)
//   sec       seconds per hold (timed)
//   reps      reps per set (reps)
//   hold      optional: seconds to hold EACH rep (reps type) -> runs a timer per rep with a counter
//   sets      number of sets (default 1)
//   setLabels optional names for each set, e.g. ['Y', 'T', 'W']
//   sides     true = do it on each side (timed: timer runs twice with a "switch sides" screen)
//   sideNames optional, e.g. ['Left leg', 'Right leg']
//   section   'Daily mobility' | 'Posture add-ons' | 'Run-day finisher'
//   runDayOnly true = only included on run days (optional finisher)
//   enabled   false = left out of the routine
//   alt       optional alternative version you can pick on the screen (same fields)

export const MOBILITY_SECTIONS = ['Daily mobility', 'Posture add-ons', 'Run-day finisher'];

const LEGS = ['Left leg', 'Right leg'];

export const DEFAULT_ROUTINE = [
  {
    id: 'calf-straight', section: 'Daily mobility', name: 'Calf stretch, knee straight',
    cue: 'Hands on the wall, back leg straight, back heel down.',
    url: 'https://spine-health.com/video/video-standing-calf-muscle-stretch',
    type: 'timed', sec: 45, sides: true, sideNames: LEGS,
  },
  {
    id: 'calf-bent', section: 'Daily mobility', name: 'Calf stretch, knee bent',
    cue: 'Same position — now bend the back knee, heel stays down.',
    url: 'https://spine-health.com/video/video-standing-calf-muscle-stretch',
    type: 'timed', sec: 45, sides: true, sideNames: LEGS,
  },
  {
    id: 'couch', section: 'Daily mobility', name: 'Couch stretch',
    cue: 'Back knee at the wall/couch, squeeze your glute, stay tall.',
    url: 'https://fitbod.me/exercises/couch-stretch',
    type: 'timed', sec: 60, sides: true,
  },
  {
    id: '9090', section: 'Daily mobility', name: '90/90 hip switches',
    cue: 'Sit with both knees at 90°, slowly rotate side to side.',
    url: 'https://library.theprehabguys.com/vimeo-video/90-90-hip-switch-stretch',
    type: 'reps', reps: 10,
  },
  {
    id: 'hamstring', section: 'Daily mobility', name: 'Lying hamstring stretch (strap)',
    cue: 'On your back, strap around the foot, raise the straight leg until you feel a stretch.',
    url: 'https://library.theprehabguys.com/vimeo-video/supine-hamstring-stretch-strap',
    type: 'timed', sec: 45, sides: true, sideNames: LEGS,
  },
  {
    id: 'wgs', section: 'Daily mobility', name: "World's greatest stretch",
    cue: 'Lunge, elbow to instep, then rotate and reach up.',
    url: 'https://www.tomsguide.com/wellness/fitness/the-worlds-greatest-stretch-is-an-essential-part-of-my-routine-heres-how-to-do-it',
    type: 'reps', reps: 5, sides: true,
  },
  {
    id: 'catcow', section: 'Daily mobility', name: 'Cat-cow',
    cue: 'On hands and knees, slowly round then arch your back with your breath.',
    url: 'https://fitbod.me/exercises/cat-cow',
    type: 'reps', reps: 10,
  },
  {
    id: 'openbook', section: 'Daily mobility', name: 'Open books (thoracic rotations)',
    cue: 'Lie on your side, knees bent, open the top arm across and follow it with your eyes.',
    url: 'https://fitbod.me/exercises/open-book-stretch',
    type: 'reps', reps: 10, sides: true,
  },
  {
    id: 'shoulders', section: 'Daily mobility', name: 'Band dislocates',
    cue: 'Wide grip on a band, arms straight, pass it over your head and behind you, then back.',
    url: 'https://nielasher.com/blogs/strength-and-conditioning/band-shoulder-dislocations',
    type: 'reps', reps: 10,
    alt: {
      name: 'Doorway pec stretch',
      cue: 'Forearms on the door frame, step through until you feel the chest stretch.',
      url: 'https://fitbod.me/exercises/chest-doorway-stretch',
      type: 'timed', sec: 45,
    },
  },
  {
    id: 'squat', section: 'Daily mobility', name: 'Deep squat hold (supported)',
    cue: 'Hold onto something, sink your hips low, heels down, chest up.',
    url: 'https://au.physitrack.com/home-exercise-video/deep-squat-with-support',
    type: 'timed', sec: 60,
  },
  {
    id: 'chintuck', section: 'Posture add-ons', name: 'Chin tucks against a wall',
    cue: 'Back of head on the wall, gently tuck your chin (make a double chin). Hold each rep.',
    url: 'https://library.theprehabguys.com/vimeo-video/standing-chin-tuck-wall',
    type: 'reps', reps: 10, hold: 5,
  },
  {
    id: 'wallslide', section: 'Posture add-ons', name: 'Wall slides',
    cue: 'Back, head and arms on the wall, goalpost arms, slide up and down.',
    url: 'https://us.physitrack.com/home-exercise-video/wall-angels',
    type: 'reps', reps: 10, sets: 2,
  },
  {
    id: 'ytw', section: 'Posture add-ons', name: 'Prone Y-T-W raises',
    cue: 'Face down, thumbs up, squeeze your shoulder blades, keep your neck neutral.',
    url: 'https://us.physitrack.com/home-exercise-video/prone-shoulder-extension%252c-t%252c-y%252c-w--combo',
    type: 'reps', reps: 8, sets: 3, setLabels: ['Y', 'T', 'W'],
  },
  {
    id: 'tspine', section: 'Posture add-ons', name: 'Thoracic extension over foam roller',
    cue: 'Roller across your upper back, hands behind your head, extend back over it.',
    url: 'https://us.physitrack.com/home-exercise-video/thoracic-foam-roll',
    type: 'reps', reps: 5, sets: 3, setLabels: ['Spot 1 (lower)', 'Spot 2 (middle)', 'Spot 3 (upper)'],
  },
  {
    id: 'foamroll', section: 'Run-day finisher', name: 'Foam roll: calves, quads, upper back',
    cue: 'About 50 seconds each: calves, then quads, then upper back. Slow and easy.',
    url: '',
    type: 'timed', sec: 150, runDayOnly: true,
  },
];

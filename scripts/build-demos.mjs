// Copies the 3D demos listed below out of a checkout of https://github.com/cihataykas/talktofit-3d-exercises
// into public/demos/v1, and writes src/lib/demo-catalog.json. Male body only.
//
//   node scripts/build-demos.mjs <path-to-checkout>
//
// Phones keep downloaded files forever. If a file changes under the same name, bump VERSION here, DEMO_PATH in
// src/lib/demos.ts and the pattern in vite.config.ts.
import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

const VERSION = 'v1';

/** Library id → names of our exercises it demonstrates. The library's own name always matches too. */
const DEMOS = {
  'barbell-bench-press': ['Bench Press', 'Flat Bench Press'],
  'barbell-incline-bench-press': ['Incline Bench Press'],
  'dumbbell-bench-press': ['Dumbbell Press'],
  'dumbbell-incline-bench-press': ['Incline Dumbbell Press'],
  'machine-pec-fly': ['Chest Fly (Machine)', 'Pec Deck', 'Pec Deck Slid Forward', 'Butterfly'],
  'cable-pec-fly': ['Cable Crossover', 'Cable Fly', 'Cable Chest Fly'],
  'push-up': ['Pushup'],
  'parallel-bar-dips': ['Dip'],
  'barbell-deadlift': ['Deadlift'],
  'back-extension': ['Hyperextension'],
  'barbell-bent-over-row': ['Barbell Row', 'Bent Over Row'],
  'dumbbell-single-arm-row': ['Dumbbell Row', 'One Arm Dumbbell Row'],
  'pull-ups': ['Pullup'],
  'chin-ups': ['Chinup'],
  'lat-pulldown': ['Lat Pull Down'],
  'machine-seated-cable-row': ['Seated Cable Row', 'Cable Row', 'Seated Row'],
  'machine-neutral-row': ['Machine Row'],
  'landmine-t-bar-rows': ['T-Bar Row'],
  'barbell-shrug': ['Shrug'],
  'barbell-squat': ['Squat', 'Back Squat'],
  'front-squat': [],
  'machine-leg-press': ['Leg Press'],
  'machine-horizontal-leg-press': ['Leg Press Double Swing', 'Double Swing Leg Press', 'Horizontal Leg Press'],
  'bulgarian-split-squat': [],
  'forward-lunge': ['Lunge'],
  'machine-leg-extension': ['Leg Extension'],
  'seated-leg-curl': ['Leg Curl', 'Hamstring Curl'],
  'barbell-romanian-deadlift': ['Romanian Deadlift', 'RDL'],
  'dumbbell-stiff-leg-deadlift': ['Dumbbell Romanian Deadlift', 'Dumbbell RDL'],
  'standing-calf-raise-machine': ['Calf Raise', 'Standing Calf Raise'],
  'barbell-hip-thrust': ['Hip Thrust'],
  'glute-bridge': [],
  'machine-hip-abduction': ['Hip Abduction'],
  'barbell-overhead-press': ['Overhead Press', 'Shoulder Press', 'Military Press'],
  'dumbbell-seated-overhead-press': ['Dumbbell Shoulder Press', 'Dumbbell Overhead Press'],
  'selectorized-overhead-press-machine': ['Machine Shoulder Press', 'Shoulder Press Machine'],
  'dumbbell-lateral-raise': ['Lateral Raise', 'Side Raise'],
  'dumbbell-rear-delt-fly': ['Rear Delt Fly', 'Reverse Fly'],
  'cable-rope-face-pulls': ['Face Pull'],
  'barbell-curl': [],
  'dumbbell-curl': ['Biceps Curl', 'Bicep Curl'],
  'dumbbell-hammer-curl': ['Hammer Curl'],
  'cable-bar-pushdown': ['Triceps Pushdown', 'Tricep Pushdown'],
  'cable-single-arm-rope-pushdown': ['Single Arm Tricep Pulldown', 'Single Arm Triceps Pulldown', 'Single Arm Tricep Pushdown', 'Single Arm Triceps Pushdown'],
  'cable-rope-overhead-tricep-extension': ['Overhead Triceps Extension', 'Overhead Tricep Extension'],
  'barbell-skullcrusher': ['Skull Crusher', 'Skullcrusher'],
  'barbell-close-grip-bench-press': ['Close-Grip Bench Press'],
  'machine-dips': ['Triceps Press Machine', 'Machine Dip'],
  'dumbbell-wrist-curl': ['Wrist Curl'],
  'dumbbell-farmer-carry': ["Farmer's Carry", "Farmer's Walk"],
  'front-plank-on-elbows': ['Plank'],
  'hanging-leg-raise': [],
  'kneeling-cable-crunch': ['Cable Crunch'],
  'long-run': ['Running', 'Run'],
  'treadmill-run': ['Treadmill'],
  'steady-state-ride': ['Cycling', 'Bike'],
  'steady-state-rowing-machine': ['Rowing Machine', 'Rowing'],
  'elliptical': [],
  'stair-climber': ['Stairmaster'],
};

const source = process.argv[2] && join(process.argv[2], 'data');
if (!source || !existsSync(source)) throw new Error('Usage: node scripts/build-demos.mjs <path-to-checkout>');
const root = join(import.meta.dirname, '..');
const target = join(root, 'public/demos', VERSION);

/** A clip starts with "TTF1", the payload offset and a JSON header that names the files it needs. */
function clipHeader(file) {
  const bytes = readFileSync(file);
  if (bytes.toString('latin1', 0, 4) !== 'TTF1') throw new Error(`Not a clip: ${file}`);
  return JSON.parse(bytes.toString('utf8', 8, bytes.readUInt32LE(4)));
}

const library = new Map(JSON.parse(readFileSync(join(source, 'catalog.json'), 'utf8')).map((e) => [e.id, e]));
const files = {};
const demos = Object.entries(DEMOS).map(([id, names]) => {
  const entry = library.get(id);
  if (!entry) throw new Error(`No such exercise in the library: ${id}`);
  const clip = `clips/${id}-male.bin`;
  const { rig, prop, stationary, pieces = [], rigid = [] } = clipHeader(join(source, clip));
  const equipment = new Set([prop, stationary, ...pieces.map(([name]) => name), ...rigid].filter(Boolean));
  const needed = [clip, 'skins/male.jpg', ...[`rigs/${rig}`, ...[...equipment].map((e) => `equipment/${e}`)].flatMap((p) => [`${p}.json`, `${p}.bin`])];
  for (const f of needed) files[f] = statSync(join(source, f)).size;
  return { id, name: entry.name, names, muscles: entry.muscles, mistakes: entry.mistakes, files: needed };
});

rmSync(target, { recursive: true, force: true });
for (const f of Object.keys(files)) {
  mkdirSync(dirname(join(target, f)), { recursive: true });
  copyFileSync(join(source, f), join(target, f));
}
// One demo per line keeps diffs readable.
writeFileSync(join(root, 'src/lib/demo-catalog.json'),
  `{\n"files": ${JSON.stringify(files)},\n"demos": [\n${demos.map((d) => JSON.stringify(d)).join(',\n')}\n]\n}\n`);
const total = Object.values(files).reduce((a, b) => a + b, 0);
console.log(`${demos.length} demos, ${Object.keys(files).length} files, ${(total / 1e6).toFixed(1)} MB`);

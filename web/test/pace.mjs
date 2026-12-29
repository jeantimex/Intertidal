/*
 * Tries src/core/pace.ts on imagined devices, without a browser: npm run pace
 *
 * A device is described by what a step, a surface and a picture cost it. The loop below behaves like that of the app, so
 * it shows whether the choices settle, how many pictures per second are left, and whether time runs at full speed.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transformWithOxc } from 'vite';

const file = new URL('../src/core/pace.ts', import.meta.url);
const { code } = await transformWithOxc(await readFile(file, 'utf8'), 'pace.ts');
const { MAX_STEPS, Pace, stepsDue, waterFrame } = await import(`data:text/javascript,${encodeURIComponent(code)}`);

const STEPS_PER_SECOND = 60;

// An early callback followed by a late one should produce two distinct pictures.
// Repeated callbacks must pay back the advance without speeding up the water.
function schedule(intervals, rate) {
  let balance = 0;
  return intervals.map((seconds) => {
    balance += seconds * rate;
    const steps = stepsDue(balance, rate);
    balance -= steps;
    return steps;
  });
}
assert.deepEqual(schedule([0.001, 1 / 60 - 0.001], 120), [1, 1]);
assert.deepEqual(schedule([0.001, 0.001, 1 / 60 - 0.002], 120), [1, 0, 1]);
assert.deepEqual(schedule([1 / 120, 1 / 120], 60), [0, 1]);
assert.deepEqual(schedule([1 / 60, 1 / 60], 120), [2, 2]);

// Every desktop preset should show 120 different positions per second at 120 Hz,
// while advancing the solver by exactly half a simulated second.
for (const hz of [60, 120, 240]) {
  for (const refresh of [60, 120, 240]) {
    let pending = 0,
      offset = 0,
      steps = 0,
      pictures = 0;
    for (let i = 0; i < refresh; i++) {
      const frame = waterFrame(pending + 0.5 / refresh, offset, 1 / hz, hz / 2, false);
      if (frame.steps || frame.offset !== offset) {
        pictures++;
      }
      pending = frame.pending;
      offset = frame.offset;
      steps += frame.steps;
    }
    assert.equal(steps, hz / 2);
    assert.equal(pictures, Math.min(refresh, 120));
  }
}
assert.equal(waterFrame(1 / 240, 0, 1 / 60, 30, true).offset, 0);

/** Costs in milliseconds; `picture` is for 75 % resolution. */
const DEVICES = [
  { name: 'fast desktop', step: 1.4, surface: 0.5, picture: 0.9, rate: 60, scale: 0.75, motion: 1 },
  { name: 'battery saver', step: 2, surface: 1, picture: 3, rate: 29, scale: 0.75, motion: 1, browserRate: 30 },
  { name: 'laptop', step: 5, surface: 2, picture: 14, rate: 55, motion: 1 },
  { name: 'weak laptop', step: 9, surface: 3, picture: 26, rate: 28, motion: 0.95 },
  { name: 'phone', step: 14, surface: 5, picture: 30, rate: 27, motion: 0.3 },
  { name: 'hopeless', step: 60, surface: 12, picture: 80, rate: 8, motion: 0.15 },
];

let failures = 0;

// Lite on a stationary phone. All four stages run together on water updates, so a
// 50 ms update should fit about 17.6 times a second at 88% utilisation.
const lite = new Pace();
const phoneLoad = { interval: 50, busy: 50, stepsPerSecond: 30, waterDriven: true };
const gpuCost = { step: 15, surface: 10, picture: 20, rock: 5 };
for (const rock of [5, 0]) {
  for (let i = 0; i < 100; i++) {
    lite.update({ ...phoneLoad, gpu: { ...gpuCost, rock } }, false);
  }
  const rate = lite.timeScale * phoneLoad.stepsPerSecond;
  if (Math.abs(rate - 880 / (45 + rock)) > 0.01) {
    console.error(`FAIL stationary Lite with ${rock} ms of rock work: ${rate} updates/s`);
    failures++;
  }
}

// Make rock timing deterministic even on machines that cannot run the GPU tests.
const rockPace = new Pace();
const observe = (count, saving, rock, other, expected) => {
  for (let i = 0; i < count; i++) {
    rockPace.observeRefinement(saving, rock, other);
  }
  if (rockPace.refinementSaving !== expected || rockPace.tileSaving !== 1) {
    console.error(`FAIL refinement after ${count} frames at ${rock} + ${other} ms, expected factor ${expected}`);
    failures++;
  }
};
observe(1, 1, 80, 7, 1); // Cold frame
observe(20, 1, 5, 4, 1); // Ample room
observe(6, 1, 9, 8, 2); // Tight at 60 Hz
observe(20, 1, 9, 8, 2); // Late results from the previous schedule
observe(6, 2, 7, 8, 2); // Within budget
observe(6, 2, 10, 9, 4); // Sustained overload
observe(15, 4, 2, 4, 4); // Wait before increasing work again
observe(1, 4, 2, 4, 2);
observe(16, 2, 3, 4, 1);
observe(6, 1, 9, 8, 2);
rockPace.reset();
observe(1, 1, 9, 8, 1);

for (const timed of [true, false]) {
  for (const device of DEVICES) {
    const pace = new Pace();
    let due = 0;
    let interval = 1000 / 60;
    let changes = 0;
    let lastScale = pace.scale;
    let simulated = 0;
    let pictures = 0;
    let clock = 0;
    while (clock < 60_000) {
      const measuring = clock > 30_000; // by then it should have settled
      due += (Math.min(interval, 100) / 1000) * STEPS_PER_SECOND * pace.timeScale;
      const steps = stepsDue(due, STEPS_PER_SECOND * pace.timeScale);
      due = steps === MAX_STEPS ? 0 : due - steps;
      const picture = device.picture * (0.15 + 0.85 * (pace.scale / 0.75) ** 2); // some of it does not depend on the size
      const busy = steps * device.step + device.surface + picture;
      interval = Math.max(busy * 1.05, 1000 / 60);
      const gpu = { step: device.step, surface: device.surface, picture, rock: 0 };
      if (device.browserRate) {
        interval = Math.max(interval, 1000 / device.browserRate);
      }
      clock += interval;
      pace.update({ interval, busy, gpu: timed ? gpu : undefined, stepsPerSecond: STEPS_PER_SECOND }, true);
      if (measuring) {
        pictures++;
        simulated += steps / STEPS_PER_SECOND;
        changes += pace.scale !== lastScale;
      }
      lastScale = pace.scale;
    }
    const rate = pictures / 30;
    const motion = simulated / 30;
    // Without timings the app has to feel its way, so only the picture rate is checked.
    const passed =
      rate >= device.rate * (timed ? 1 : 0.85) &&
      changes <= (timed ? 0 : 6) &&
      (!timed || motion >= device.motion * 0.97) &&
      (!device.scale || pace.scale === device.scale);
    failures += !passed;
    console.log(
      `${passed ? 'ok  ' : 'FAIL'} ${device.name}, ${timed ? 'with' : 'without'} timings: ${rate.toFixed(0)} fps, ` +
        `speed ${motion.toFixed(2)}, resolution ${pace.scale}, ${changes} late changes`,
    );
  }
}
process.exit(failures ? 1 : 0);

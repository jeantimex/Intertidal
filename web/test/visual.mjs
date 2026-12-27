/*
 * Screenshot test: has a change altered the picture or the water?
 *
 *   npm run visual                 compare the working copy with the baseline, for both solvers
 *   npm run visual -- --apic       only PIC/APIC; --sph only SPH
 *   npm run visual -- --detail=low another level of detail (default medium)
 *   npm run visual -- --self       compare the baseline with itself, to see how much is noise
 *   npm run visual -- --accept     make the last commit the new baseline, after an intended change
 *
 * No pictures are kept in git. They would only fit one graphics card and driver. Instead the baseline, a commit named
 * in baseline.json, is built and run next to the working copy on the same computer.
 *
 * Two tests, because the foam is a little different in every run:
 *
 *   drawing     The baseline runs the simulation, and both versions draw exactly that state. Any difference comes from
 *               the drawing, so the limits are strict.
 *   simulation  Both versions simulate by themselves. The liquid of PIC/APIC repeats bit by bit. Foam and SPH do not:
 *               for them amounts and strongly blurred pictures are compared, with limits a little above the noise.
 *
 * A page with all pictures side by side is written to node_modules/.visual, in a folder for each choice of solvers.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { acceptBaseline, start, webFolder } from './harness.mjs';

const has = (flag) => process.argv.includes(`--${flag}`);
if (has('accept')) {
  console.log(`Baseline is now ${acceptBaseline()}`);
  process.exit(0);
}
const detail = process.argv.find((argument) => argument.startsWith('--detail='))?.slice(9) ?? 'medium';
const solvers = has('sph') ? ['sph'] : has('apic') ? ['apic'] : ['apic', 'sph'];

const WIDTH = 1280;
const HEIGHT = 720;
const HOME = { yaw: 0, pitch: (28 * Math.PI) / 180, distance: 1.36 };

/** Pictures of one state. `view` is the number of the view, `light` changes the sun, `moving` turns the camera. */
const SHOTS = [
  { name: 'beauty', view: 0 },
  { name: 'clay', view: 1 },
  { name: 'particles', view: 2 },
  { name: 'wetness', view: 3 },
  { name: 'mesh', view: 4 },
  { name: 'close', view: 0, camera: { yaw: 0.2, pitch: 0.55, distance: 0.6 } },
  { name: 'low', view: 0, camera: { yaw: -0.55, pitch: 0.26, distance: 1.1 } },
  { name: 'above', view: 0, camera: { yaw: 0.4, pitch: 1.2, distance: 1.7 } },
  { name: 'sunset', view: 0, light: { direction: -70, height: 9 } },
  { name: 'turning', view: 0, moving: true },
];

/** Limits of the drawing test, for colours from 0 to 255. */
const DRAWING_LIMITS = { mean: 0.15, tile: 3 };
/** Simulated seconds after a restart at which the simulation test looks. */
const TIMES = [1, 3, 5.5];
/** Limits of the simulation test: relative change of amounts, and difference of blurred pictures. */
const SIMULATION_LIMITS = {
  apic: { amount: 0.04, speed: 0.02, blurred: 2.5 },
  sph: { amount: 0.12, speed: 0.05, blurred: 12 },
};

const folder = join(webFolder, 'node_modules', '.visual', solvers.join('-'));
rmSync(folder, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });

let failures = 0;
const rows = [];
const report = (passed, name, text) => {
  if (!passed) {
    failures++;
  }
  console.log(`${passed ? 'ok  ' : 'FAIL'} ${name}: ${text}`);
};

// ---------------------------------------------------------------------------------------------------------------------
// Pictures

/** Write a picture of four bytes per pixel as a PNG file. */
const writePng = (name, pixels) => {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const frame = Buffer.alloc(body.length + 8);
    frame.writeUInt32BE(data.length, 0);
    body.copy(frame, 4);
    frame.writeUInt32BE(crc32(body), body.length + 4);
    return frame;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(WIDTH, 0);
  header.writeUInt32BE(HEIGHT, 4);
  header.set([8, 6], 8); // 8 bits per channel, red green blue alpha
  const lines = Buffer.alloc((WIDTH * 4 + 1) * HEIGHT); // each line starts with a zero: no filter
  for (let y = 0; y < HEIGHT; y++) {
    pixels.copy(lines, y * (WIDTH * 4 + 1) + 1, y * WIDTH * 4, (y + 1) * WIDTH * 4);
  }
  writeFileSync(
    join(folder, name),
    Buffer.concat([
      Buffer.from('89504e470d0a1a0a', 'hex'),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(lines, { level: 3 })),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
};

/** Mean colour of each square of `size` pixels. */
const shrink = (pixels, size) => {
  const columns = Math.floor(WIDTH / size);
  const lines = Math.floor(HEIGHT / size);
  const sums = new Float64Array(columns * lines * 3);
  for (let y = 0; y < lines * size; y++) {
    for (let x = 0; x < columns * size; x++) {
      const tile = (Math.floor(y / size) * columns + Math.floor(x / size)) * 3;
      for (let channel = 0; channel < 3; channel++) {
        sums[tile + channel] += pixels[(y * WIDTH + x) * 4 + channel];
      }
    }
  }
  return sums.map((sum) => sum / (size * size));
};

/** Compare two pictures, and write both and their difference, eight times enhanced. */
const compare = (name, a, b) => {
  if (a?.length !== WIDTH * HEIGHT * 4 || b?.length !== a.length) {
    throw new Error(`Picture "${name}" is missing or has the wrong size.`);
  }
  const difference = Buffer.alloc(a.length, 255);
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    if (i % 4 < 3) {
      const change = Math.abs(a[i] - b[i]);
      sum += change;
      difference[i] = Math.min(change * 8, 255);
    }
  }
  const tilesOf = (size) => {
    const other = shrink(b, size);
    return shrink(a, size).map((value, i) => Math.abs(value - other[i]));
  };
  writePng(`${name}-old.png`, a);
  writePng(`${name}-new.png`, b);
  writePng(`${name}-difference.png`, difference);
  const blurred = tilesOf(80);
  return {
    mean: sum / (WIDTH * HEIGHT * 3),
    tile: tilesOf(16).reduce((most, value) => Math.max(most, value), 0),
    blurred: Math.sqrt(blurred.reduce((total, value) => total + value * value, 0) / blurred.length),
  };
};

const addRow = (name, passed, text) => rows.push({ name, passed, text });

// ---------------------------------------------------------------------------------------------------------------------
// In the page

/** Take all pictures of the drawing test from the state that is loaded. */
const takeShots = async (version, prefix, shots, home) => {
  const { light } = app.settings;
  const usualLight = { ...light };
  for (const { name, view, camera, light: otherLight, moving } of shots) {
    app.setMode(view);
    app.renderer.split = 0;
    Object.assign(light, usualLight, otherLight);
    placeCamera({ ...home, ...camera });
    // Start the rock picture over, or it would still hold samples from before.
    Object.assign(app.renderer, { previousCamera: null, restingFrames: 0, turn: 0 });
    await settle();
    if (moving) {
      // The kept picture of the rock is carried along. Count the frames, so that both versions do the same.
      app.renderer.turn = 0;
      for (let i = 1; i <= 24; i++) {
        placeCamera({ yaw: home.yaw + i * 0.008, pitch: home.pitch + i * 0.004 });
        if (i < 24) {
          await nextFrame();
        }
      }
    }
    await capture(`${prefix}-${name}-${version}`);
  }
  Object.assign(light, usualLight);
};

/** Simulate from calm water. At each time take a picture and count. */
const simulate = async (version, prefix, times, home) => {
  const { sim } = app;
  app.setMode(0);
  placeCamera(home);
  sim.reset();
  const results = [];
  for (const time of times) {
    await simulateTo(time);
    await settle();
    await capture(`${prefix}-${time}s-${version}`);

    const read = async (name) => readBuffer(sim.resources[name]);
    const positions = new Float32Array(await read('particles'));
    const motions = new Float32Array(await read('motions'));
    const whitewater = new Float32Array(await read('whitewater'));
    const bits = new Uint32Array(whitewater.buffer);
    // Velocities without any validity bit are never read, so they may differ.
    const faces = new Float32Array(await read('gridVelocity'));
    for (let i = 0; i < faces.length; i += 4) {
      if (faces[i + 3] === 0) {
        faces.fill(0, i, i + 3);
      }
    }
    const digest = new Uint32Array(await crypto.subtle.digest('SHA-256', faces));

    let liquid = 0;
    let speed = 0;
    for (let i = 0; i < positions.length / 4; i++) {
      if (positions[i * 4] > 0) {
        liquid++;
        speed += Math.hypot(motions[i * 12], motions[i * 12 + 1], motions[i * 12 + 2]);
      }
    }
    const kinds = [0, 0, 0];
    for (let i = 0; i < whitewater.length; i += 8) {
      if (whitewater[i + 3] > 0) {
        kinds[bits[i + 7] & 3]++;
      }
    }
    results.push({
      liquid,
      speed: speed / liquid,
      foam: kinds[1],
      bubbles: kinds[2],
      level: new Float32Array(await read('waterLevel'))[1],
      grid: digest.join(),
    });
  }
  return results;
};

// ---------------------------------------------------------------------------------------------------------------------

/** Both tests for one solver. */
async function testSolver(session, solver) {
  const query = `detail=${detail}&solver=${solver}`;
  const pages = {};
  // One after the other: two versions that compile shaders at once would only slow each other down.
  for (const version of ['old', 'new']) {
    pages[version] = await session.open(version, query, [WIDTH, HEIGHT]);
  }
  const both = (run) => Promise.all(['old', 'new'].map((version) => run(pages[version], version)));

  // Simulation
  const limits = SIMULATION_LIMITS[solver];
  const [before, after] = await both((page, version) => page.evaluate(simulate, version, solver, TIMES, HOME));
  TIMES.forEach((time, i) => {
    const name = `${solver}-${time}s`;
    const [a, b] = [before[i], after[i]];
    const picture = compare(name, session.blocks.get(`${name}-old`), session.blocks.get(`${name}-new`));
    const change = (key) => (b[key] - a[key]) / Math.max(a[key], 1e-6);
    // Small amounts scatter more, so a fixed number of particles is always allowed.
    const amountFits = (key) => Math.abs(b[key] - a[key]) <= limits.amount * a[key] + 3000;
    const passed =
      amountFits('foam') &&
      amountFits('bubbles') &&
      Math.abs(change('liquid')) < limits.speed &&
      Math.abs(change('speed')) < limits.speed &&
      Math.abs(b.level - a.level) < 0.006 &&
      picture.blurred < limits.blurred;
    const percent = (key) => `${key} ${(change(key) * 100).toFixed(1)}%`;
    const text = [
      a.grid === b.grid ? 'grid identical' : 'grid differs',
      ...['liquid', 'speed', 'foam', 'bubbles'].map(percent),
      `level ${((b.level - a.level) * 1000).toFixed(1)} mm`,
      `blurred picture ${picture.blurred.toFixed(2)}`,
    ].join(', ');
    report(passed, `Simulation ${name}`, text);
    addRow(name, passed, text);
  });

  // Drawing. The baseline is now at the last of these times, a busy moment.
  const state = await pages.old.evaluate((name) => saveState(name), solver);
  await both((page) => page.evaluate((name, moment) => loadState(name, moment), solver, state));
  await both((page, version) => page.evaluate(takeShots, version, solver, SHOTS, HOME));
  for (const { name: shot } of SHOTS) {
    const name = `${solver}-${shot}`;
    const { mean, tile } = compare(name, session.blocks.get(`${name}-old`), session.blocks.get(`${name}-new`));
    const passed = mean < DRAWING_LIMITS.mean && tile < DRAWING_LIMITS.tile;
    const text = `mean difference ${mean.toFixed(3)}, worst square ${tile.toFixed(2)}`;
    report(passed, `Drawing ${name}`, text);
    addRow(name, passed, text);
  }
}

const session = await start({ self: has('self') });
try {
  for (const solver of solvers) {
    await testSolver(session, solver);
  }
  report(session.errors.length === 0, 'Errors', session.errors[0] ?? 'none');
} finally {
  await session.close();
}

const cells = (name) =>
  ['old', 'new', 'difference'].map((kind) => `<a href="${name}-${kind}.png"><img src="${name}-${kind}.png"></a>`);
writeFileSync(
  join(folder, 'index.html'),
  `<!doctype html><meta charset="utf-8"><title>Screenshot test</title>
<style>body{background:#111;color:#ddd;font:14px system-ui;margin:20px}div{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
img{width:100%}h2{font-size:15px;margin:22px 0 6px}.bad{color:#ff7a5c}</style>
<h1>Baseline ${session.baseline.slice(0, 7)}, working copy, difference × 8</h1>
${rows.map(({ name, passed, text }) => `<h2 class="${passed ? '' : 'bad'}">${name}: ${text}</h2><div>${cells(name).join('')}</div>`).join('\n')}`,
);
console.log(`\nPictures: ${join(folder, 'index.html')}`);
console.log(failures ? `${failures} failed` : 'All good');
process.exit(failures ? 1 : 0);

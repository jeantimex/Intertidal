/** Snapshot the physical scene through the retreat of the wave. The foam moves differently on each GPU. */
import assert from 'node:assert/strict';
import { deserialize, serialize } from 'node:v8';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { start, webFolder } from './harness.mjs';

const folder = join(webFolder, 'node_modules', '.visual', 'cove');
mkdirSync(folder, { recursive: true });
const session = await start({ baseline: null });
const detail = process.argv.includes('--lite') ? 'lite' : process.argv.includes('--high') ? 'high' : 'medium';
// --locked restores one frame. --replay advances from that frame to compare
// foam dynamics from the same starting particles across solver edits. Use
// --refresh after changing the simulation or its buffer layout.
const replay = process.argv.includes('--replay');
// --close reuses the same particle state for a macro view of the bubble walls.
const closeUp = process.argv.includes('--close');
const locked = closeUp || replay || process.argv.includes('--locked') || process.argv.includes('--refresh');
const solver = ['sph', 'apic'].find((name) => process.argv.includes('--' + name));
const prefix = solver ? detail + '-' + solver : detail;
const width = closeUp ? 1888 : 1280;
const height = closeUp ? 918 : 720;

// Clear Clay water sits around 150, the foam sheet around 200. Look for broad highlights above the sheet.
// Sample eight directions at a radius of seven pixels at 720p.
function capCoverage(clay) {
  const reach = Math.round((7 * height) / 720);
  const neighbors = [4, -4, 4 * width, -4 * width];
  const diagonal = Math.round(reach / Math.SQRT2);
  const collar = [
    ...neighbors.map((offset) => offset * reach),
    ...[width + 1, width - 1, -width + 1, -width - 1].map((offset) => 4 * diagonal * offset),
  ];
  let cores = 0;
  let inside = 0;
  for (let y = reach; y < height - reach; y++) {
    for (let x = reach; x < width - reach; x++) {
      const i = 4 * (y * width + x);
      if (clay[i] > 212 && neighbors.every((offset) => clay[i + offset] > 212)) {
        cores++;
        // A thin gap in the foam can cross the ring. A cap on an exposed edge
        // will have clear water on at least three sides.
        if (collar.filter((offset) => clay[i + offset] > 165).length >= 6) {
          inside++;
        }
      }
    }
  }
  return { cores, inside };
}

// Count colours over the lower half of the image. The wave and individual
// bubbles need room to move, while clear water and foam must both be present.
function coverage(data, clay) {
  assert.equal(data.length, width * height * 4);
  let water = 0,
    foam = 0,
    relief = 0,
    gray = 0;
  for (let i = width * height * 2; i < data.length; i += 4) {
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2];
    if (g - r > 8 && b - g > 4 && b - r > 18 && r < 120) {
      water++;
      if (clay[i] > 110 && clay[i] < 180) {
        gray++;
      }
    }
    if (r > 125 && g > 140 && b > 155) {
      foam++;
      // On a bright patch of foam, look for small shadows in the same
      // position in Clay. A flat white overlay would pass colour alone.
      if (i % (4 * width) >= 16 && clay[i] > 185 && clay[i - 16] > 110 && clay[i] - clay[i - 16] > 20) {
        relief++;
      }
    }
  }
  return {
    ...capCoverage(clay),
    relief,
    gray: gray / water,
    water: (water * 2) / (width * height),
    foam: (foam * 2) / (width * height),
  };
}

try {
  const page = await session.open('new', 'scene=cove&detail=' + detail + (solver ? '&solver=' + solver : ''), [
    width,
    height,
  ]);
  if (solver === 'apic' && detail === 'high') {
    // At half speed the camera can only show 120 distinct water frames per second at 240 Hz.
    assert.equal(await page.evaluate(() => app.sim.quality.dt), 1 / 240);
  }
  if (locked) {
    const file = join(folder, prefix + '.state');
    let clock;
    if (!existsSync(file) || process.argv.includes('--refresh')) {
      clock = await page.evaluate(() => saveState('frame'));
      writeFileSync(file, serialize({ clock, buffers: session.blocks }));
    } else {
      const frame = deserialize(readFileSync(file));
      clock = frame.clock;
      for (const [key, data] of frame.buffers) {
        session.blocks.set(key, data);
      }
    }
    await page.evaluate((state) => loadState('frame', state), clock);
    session.blocks.clear();
  }
  if (closeUp) {
    await page.evaluate(() => placeCamera({ distance: 0.42, pitch: 0.54, yaw: 0, target: [1.07, 0.846, 0.34] }));
  }
  // Compare the same paused surface. Focusing redistributes light in both directions.
  if (!locked && !solver && detail === 'medium') {
    await page.evaluate(async () => {
      const buttons = document.querySelectorAll('[aria-label="Caustics"] button');
      if (buttons[1]?.getAttribute('aria-pressed') !== 'true') {
        throw new Error('Cove should open with caustics');
      }
      app.setMode(0);
      await settle();
      await capture('focused');
      buttons[0].click();
      await capture('unfocused');
      buttons[1].click();
    });
    const on = session.blocks.get('focused');
    const off = session.blocks.get('unfocused');
    let brighter = 0;
    let darker = 0;
    for (let i = 1; i < on.length; i += 4) {
      const change = on[i] - off[i];
      if (change > 10) {
        brighter++;
      }
      if (change < -10) {
        darker++;
      }
    }
    assert.ok(Math.min(brighter, darker) > width * height * 0.001, 'Missing focused or dispersed sunlight');
  }
  const metrics = [];
  const times = replay ? [0.5, 1, 1.5] : locked ? [0] : [0, 1, 2, 4];
  let previous = 0;
  for (const time of times) {
    const name = prefix + (closeUp ? '-close-' : '-') + (replay ? 'replay-' + time : locked ? 'locked' : time);
    await page.evaluate(
      async ([label, advance]) => {
        app.setMode(0);
        if (advance) {
          app.advance(advance);
        }
        await settle();
        await capture(label);
      },
      [name, time - previous],
    );
    if (solver === 'apic' && detail === 'high') {
      const lift = await page.evaluate(async () => new Float32Array(await readBuffer(app.sim.resources.waterLevel))[0]);
      assert.ok(Math.abs(lift) < 0.05, 'Sustained water level error exceeds 5 cm');
    }
    previous = time;
    await page.screenshot({ path: join(folder, name + '.png') });
    const clay = name + '-clay';
    await page.evaluate(async (label) => {
      app.setMode(1);
      app.renderer.split = 0;
      await settle();
      await capture(label);
    }, clay);
    await page.screenshot({ path: join(folder, clay + '.png') });
    metrics.push(coverage(session.blocks.get(name), session.blocks.get(clay)));
  }
  console.table(metrics);
  const cores = metrics.reduce((sum, m) => sum + m.cores, 0);
  const inside = metrics.reduce((sum, m) => sum + m.inside, 0);
  assert.ok(inside > 0.75 * cores, 'Large bubbles should sit inside the foam');
  console.log('Screenshots in ' + folder);
  assert.ok(
    metrics.every((sample) => sample.water > 0.08),
    'Missing cool blue-gray water',
  );
  assert.ok(
    metrics.some((sample) => sample.foam > 0.025),
    'Missing foam',
  );
  assert.ok(
    metrics.every((sample) => sample.foam < 0.65),
    'Foam obscures the pool',
  );
  assert.ok(
    metrics.every((sample) => sample.gray > 0.7),
    'Clear water should be gray in Cove Clay',
  );
  assert.ok(
    metrics.some((sample) => sample.relief > 100),
    'Missing bubble relief in Clay',
  );
  if (metrics.length > 1) {
    assert.ok(metrics[0].foam !== metrics.at(-1).foam, 'Frozen whitewater');
  }
  assert.deepEqual(session.errors, []);
} finally {
  await session.close();
}

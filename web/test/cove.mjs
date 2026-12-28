/** Snapshot the physical scene at three times. The foam moves differently on each GPU. */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { start, webFolder } from './harness.mjs';

const folder = join(webFolder, 'node_modules', '.visual', 'cove');
mkdirSync(folder, { recursive: true });
const session = await start({ baseline: null });
const detail = process.argv.includes('--lite') ? 'lite' : 'medium';
const width = 1280;
const height = 720;

// Count colours over the lower half of the image. The wave and individual
// bubbles need room to move, while clear water and foam must both be present.
function coverage(data) {
  assert.equal(data.length, width * height * 4);
  let water = 0,
    foam = 0;
  for (let i = width * height * 2; i < data.length; i += 4) {
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2];
    if (g - r > 27 && b - r > 24 && r < 80) {
      water++;
    }
    if (r > 125 && g > 140 && b > 155) {
      foam++;
    }
  }
  return { water: (water * 2) / (width * height), foam: (foam * 2) / (width * height) };
}

try {
  const page = await session.open('new', 'scene=cove&detail=' + detail, [width, height]);
  const metrics = [];
  for (const time of [0, 1, 2]) {
    const name = detail + '-' + time;
    await page.evaluate(
      async ([label, advance]) => {
        if (advance) {
          app.advance(1);
        }
        await settle();
        await capture(label);
      },
      [name, time > 0],
    );
    await page.screenshot({ path: join(folder, name + '.png') });
    metrics.push(coverage(session.blocks.get(name)));
  }
  console.table(metrics);
  console.log('Screenshots in ' + folder);
  assert.ok(
    metrics.every((sample) => sample.water > 0.08),
    'Missing clear teal water',
  );
  assert.ok(
    metrics.some((sample) => sample.foam > 0.025),
    'Missing foam',
  );
  assert.ok(
    metrics.every((sample) => sample.foam < 0.65),
    'Foam obscures the pool',
  );
  assert.ok(metrics[0].foam !== metrics[2].foam, 'Frozen whitewater');
  assert.deepEqual(session.errors, []);
} finally {
  await session.close();
}

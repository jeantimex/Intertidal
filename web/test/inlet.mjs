/** Check a fresh load, before any restart can hide missed whitewater during warmup. */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { start, webFolder } from './harness.mjs';

const folder = join(webFolder, 'node_modules', '.visual', 'inlet');
mkdirSync(folder, { recursive: true });
const session = await start({ baseline: null });
try {
  const page = await session.open('new', '', [1280, 720]);
  for (const name of ['opening', 'impact']) {
    const sample = await page.evaluate(async (impact) => {
      const { sim } = app;
      if (impact) {
        app.advance(1);
      }
      await settle();
      const counts = new Uint32Array(await readBuffer(sim.resources.whitewaterCounts));
      const split = sim.foamMapSize[0] * sim.foamMapSize[1];
      const sum = (a, b) => a + b;
      return {
        time: sim.time,
        foam: counts.subarray(0, split).reduce(sum, 0),
        bubbles: counts.subarray(split).reduce(sum, 0),
      };
    }, name === 'impact');
    await page.screenshot({ path: join(folder, name + '.png') });
    console.log(name, sample);
    if (name === 'opening') {
      assert.ok(sample.time < 0, 'Whitewater must be ready before the first visible surge');
    }
    assert.ok(sample.foam > 10000, 'Missing surface foam at ' + name);
    assert.ok(sample.bubbles > 5000, 'Missing submerged bubbles at ' + name);
  }
  assert.deepEqual(session.errors, []);
} finally {
  await session.close();
}

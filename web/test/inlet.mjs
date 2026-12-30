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
      const draw = new Uint32Array(await readBuffer(sim.resources.drawArgs));
      const split = sim.foamMapSize[0] * sim.foamMapSize[1];
      const sum = (a, b) => a + b;
      return {
        time: sim.time,
        foam: counts.subarray(0, split).reduce(sum, 0),
        bubbles: counts.subarray(split).reduce(sum, 0),
        caps: draw[13],
      };
    }, name === 'impact');
    await page.screenshot({ path: join(folder, name + '.png') });
    console.log(name, sample);
    if (name === 'opening') {
      assert.ok(sample.time < 0, 'Whitewater must be ready before the first visible surge');
    }
    assert.ok(sample.foam > 10000, 'Missing surface foam at ' + name);
    assert.ok(sample.bubbles > 5000, 'Missing submerged bubbles at ' + name);
    assert.ok(sample.caps > 0 && sample.caps < sample.foam, 'Expected fine foam and packed caps at ' + name);
  }
  const counts = await page.evaluate(async () => {
    const { sim, gpu, settings } = app;
    const { device } = gpu;
    const { resources } = sim;
    const layers = new Float32Array(resources.foamLayers.size / 4);
    const particles = new Float32Array(512 * 8);
    const bits = new Uint32Array(particles.buffer);

    async function trial(speed, spacing = 0.0023, density = 1, root = 24) {
      // 256 isolated pairs, each with two equal caps.
      for (let i = 0; i < 512; i++) {
        const x = 1.2 + Math.floor(i / 32) * 0.04 + (i % 2) * spacing;
        const y = 0.4 + (Math.floor(i / 2) % 16) * 0.04;
        particles.set([x, y, 0.3, 3, i % 2 ? -speed : speed, 0, 0, 0], i * 8);
        bits[i * 8 + 7] = (root << 26) | (i << 2) | 1;
      }
      device.queue.writeBuffer(resources.whitewater, 0, particles);
      device.queue.writeBuffer(resources.foamLayers, 0, layers.fill(density));
      const encoder = device.createCommandEncoder();
      encoder.clearBuffer(resources.pitSpots);
      const pass = encoder.beginComputePass();
      for (const name of ['claimSpots', 'packBubbles', 'mergeBubbles']) {
        gpu.run(pass, sim.kernels[name], resources, [512]);
      }
      pass.end();
      device.queue.submit([encoder.finish()]);
      const result = new Uint32Array(await readBuffer(resources.whitewater));
      let merged = 0;
      for (let i = 7; i < particles.length; i += 16) {
        const a = result[i] >>> 26;
        const b = result[i + 8] >>> 26;
        if (a && b && a <= root && b <= root) {
          continue;
        }
        // Doubling volume multiplies the encoded square root of radius by 2^(1/6).
        if ((a && b) || Math.abs(a + b - root * 2 ** (1 / 6)) >= 1) {
          throw new Error('Invalid merged pair');
        }
        merged++;
      }
      return merged;
    }

    async function growthTrial(growth, root = 34, spacing = 0.005) {
      settings.foam.largeGrowth = growth;
      sim.upload();
      return trial(0.06, spacing, 1, root);
    }

    return {
      still: await trial(0),
      gentle: await trial(0.06),
      fast: await trial(0.24),
      separating: await trial(-0.24),
      apart: await trial(0.24, 0.005),
      thin: await trial(0.24, 0.0023, 0.05),
      disabled: await growthTrial(0),
      normal: await growthTrial(1),
      boosted: await growthTrial(4),
      large: await growthTrial(5, 44, 0.0085),
      largeBoosted: await growthTrial(8, 44, 0.0085),
      largeStill: await trial(0, 0.0085, 1, 44),
      largeThin: await trial(0.06, 0.0085, 0.05, 44),
    };
  });
  console.log(counts);
  assert.equal(counts.still + counts.separating + counts.apart + counts.thin, 0);
  assert.ok(counts.fast > counts.gentle && counts.gentle > 0);
  assert.ok(counts.disabled === 0 && counts.boosted > counts.normal && counts.normal > 0);
  assert.ok(counts.largeBoosted > 2 * counts.large && counts.large > 0);
  assert.equal(counts.largeStill + counts.largeThin, 0);
  // Verify that particle indices above 18 bits survive the contact map.
  const index = await page.evaluate(async () => {
    const { sim, gpu } = app;
    const { resources } = sim;
    const slot = (1 << 18) + 13;
    const cap = new Float32Array([0.5, 0.5, 0.34, 1, 0, 0, 0, 0]);
    new Uint32Array(cap.buffer)[7] = (32 << 26) | 1;
    const encoder = gpu.device.createCommandEncoder();
    encoder.clearBuffer(resources.whitewater);
    encoder.clearBuffer(resources.pitSpots);
    gpu.device.queue.submit([encoder.finish()]);
    gpu.device.queue.writeBuffer(resources.whitewater, slot * cap.byteLength, cap);
    const commands = gpu.device.createCommandEncoder();
    const pass = commands.beginComputePass();
    gpu.run(pass, sim.kernels.claimSpots, resources, [65536, 5]);
    pass.end();
    gpu.device.queue.submit([commands.finish()]);
    const spots = new Uint32Array(await readBuffer(resources.pitSpots));
    return spots.find((spot) => spot !== 0) & 0x3fffff;
  });
  assert.equal(index, (1 << 18) + 13);
  assert.deepEqual(session.errors, []);
} finally {
  await session.close();
}

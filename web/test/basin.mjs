/** Hold foam density fixed while varying the speed of two approaching caps. */
import assert from 'node:assert/strict';
import { start } from './harness.mjs';

const session = await start({ baseline: null });
try {
  const page = await session.open('new', 'detail=lite', [640, 360], 'basin.html');
  const counts = await page.evaluate(async () => {
    const { tank, gpu } = app;
    const { device } = gpu;
    tank.reset();
    tank.upload();
    const resources = { ...tank.resources, params: tank.foamParams };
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
        gpu.run(pass, tank.kernels[name], resources, [512]);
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

    async function growthTrial(growth) {
      tank.foam.largeGrowth = growth;
      tank.updateFoam();
      return trial(0.06, 0.005, 1, 34);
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
    };
  });
  console.log(counts);
  assert.equal(counts.still + counts.separating + counts.apart + counts.thin, 0);
  assert.ok(counts.fast > counts.gentle && counts.gentle > 0);
  assert.ok(counts.disabled === 0 && counts.boosted > counts.normal && counts.normal > 0);
  assert.deepEqual(session.errors, []);
} finally {
  await session.close();
}

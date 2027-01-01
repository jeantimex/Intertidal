/*
 * Regression check: builds the app, runs it in headless Chrome and measures the things that have broken before.
 *
 *   npm run check              compare with the stored rock picture
 *   npm run check -- --update  store the current rock picture after an intended change
 *
 *   npm run check -- --preview delay one pipeline and check the interactive loading screen
 *   npm run check -- --tiles   compare fixed and changing rock tile schedules on the same water
 *   npm run check -- --packed  exercise the fallback without r16float storage support
 *   npm run check -- --sph     the same with the SPH solver; or --adaptive
 *
 * It looks at numbers, not at screenshots: is any rock floating, can rays pass through walls, does the sea keep its
 * level, does every view draw something of its own. It needs a computer with a graphics card and Chrome, and uses the
 * lowest level of detail. The app exposes itself as `window.app` in this build (see the end of src/main.ts).
 *
 * Functions given to `page.evaluate` run inside the browser. They cannot see variables of this file.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';
import { build, preview } from 'vite';

const chromePath = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((path) => path && existsSync(path));
if (!chromePath) {
  throw new Error('Chrome not found. Set CHROME to its path.');
}

const projectFolder = new URL('..', import.meta.url);
const storedPicture = new URL('rock.json', import.meta.url);
const solver = ['sph', 'adaptive'].find((name) => process.argv.includes(`--${name}`)) ?? 'apic';
const sph = solver === 'sph';
const outDir = mkdtempSync(join(tmpdir(), 'intertidal-check-'));

let server;
let browser;
let failures = 0;

/** Print one result and count it if it is bad. */
const report = (passed, name, detail) => {
  if (!passed) {
    failures++;
  }
  console.log(`${passed ? 'ok  ' : 'FAIL'} ${name}: ${detail}`);
};

try {
  // -------------------------------------------------------------------------------------------------------------------
  // Build into a temporary folder, serve it, and open it

  const config = {
    root: decodeURIComponent(projectFolder.pathname).replace(/^\/(\w:)/, '$1'), // Windows: /C:/x is C:/x
    mode: 'check',
    logLevel: 'error',
  };
  await build({ ...config, build: { outDir, emptyOutDir: true } });
  server = await preview({ ...config, build: { outDir }, preview: { port: 0, host: '127.0.0.1' } });
  browser = await puppeteer.launch({
    executablePath: chromePath,
    headless: true,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 960, height: 540 });

  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(message.text().slice(0, 300));
    }
  });
  page.on('pageerror', (error) => errors.push(String(error)));

  const packed = process.argv.includes('--packed');
  await page.evaluateOnNewDocument((forcePacked) => {
    if (forcePacked) {
      const request = GPUAdapter.prototype.requestDevice;
      GPUAdapter.prototype.requestDevice = function (descriptor) {
        const requiredFeatures = descriptor.requiredFeatures.filter((name) => name !== 'texture-formats-tier1');
        return request.call(this, { ...descriptor, requiredFeatures });
      };
    }
    // Allow the test to read the surface without changing production texture usage.
    const create = GPUDevice.prototype.createTexture;
    GPUDevice.prototype.createTexture = function (descriptor) {
      if (descriptor.label === 'surface') {
        descriptor.usage |= GPUTextureUsage.COPY_SRC;
      }
      return create.call(this, descriptor);
    };
  }, packed);

  const previewCheck = process.argv.includes('--preview');
  if (previewCheck) {
    // Hold a solver pipeline until the test releases it, even on a machine with cached shaders.
    await page.evaluateOnNewDocument(() => {
      const compile = GPUDevice.prototype.createComputePipelineAsync;
      GPUDevice.prototype.createComputePipelineAsync = async function (descriptor) {
        const pipeline = await compile.call(this, descriptor);
        if (descriptor.label === 'wipe.main') {
          await new Promise((resume) => {
            window.releaseSolver = resume;
          });
        }
        return pipeline;
      };
    });
  }

  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?detail=low&resolution=75&solver=${solver}`);
  if (previewCheck) {
    await page.waitForFunction(() => window.releaseSolver && document.querySelector('#status.previewing'), {
      timeout: 60000,
    });
    const startX = await page.evaluate(() => app.camera.eye[0]);
    await page.mouse.move(300, 250);
    await page.mouse.down();
    await page.mouse.move(420, 280, { steps: 8 });
    const held = await page.evaluate(() => Math.atan2(app.camera.right[1], app.camera.right[0]));
    report(Math.abs(held + 0.48) < 1e-6, 'Preview drag', 'yaw before release ' + held);
    await page.mouse.up();
    await page.waitForFunction((x) => Math.abs(app.camera.eye[0] - x) > 0.1, {}, startX);
    const yaw = await page.evaluate(() => {
      window.releaseSolver();
      return app.camera.goal.yaw;
    });
    await page.waitForFunction(
      () => !document.querySelector('#preview') && !document.body.classList.contains('loading'),
      {
        timeout: 60000,
      },
    );
    const finalYaw = await page.evaluate(() => app.camera.goal.yaw);
    report(yaw === finalYaw, 'Preview', 'camera yaw ' + yaw + ' to ' + finalYaw);
    await page.keyboard.press('c');
  }
  await page
    .waitForFunction(() => window.app?.ready, { timeout: 60000 })
    .catch(() => {
      throw new Error(`The app did not start. ${errors.join('\n')}`);
    });

  // Helpers inside the page, shared by the checks below
  await page.evaluate(() => {
    app.setPaused(true);

    // JavaScript cannot read half floats everywhere, so a table holds the value of all 65536 of them.
    const decodeHalf = (bits) => {
      const sign = bits & 32768 ? -1 : 1;
      const exponent = (bits >> 10) & 31;
      const mantissa = bits & 1023;
      return sign * (exponent ? 2 ** (exponent - 15) * (1 + mantissa / 1024) : 2 ** -24 * mantissa);
    };
    window.halfToFloat = Float32Array.from({ length: 65536 }, (_, bits) => decodeHalf(bits));

    /** Copy a texture out of the GPU. `rowBytes` is the length of a row including its padding. */
    window.readTexture = async (texture, bytesPerPixel) => {
      const { device } = app.gpu;
      const { width, height, depthOrArrayLayers } = texture;
      const rowBytes = Math.ceil((width * bytesPerPixel) / 256) * 256;
      const buffer = device.createBuffer({
        size: rowBytes * height * depthOrArrayLayers,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      const encoder = device.createCommandEncoder();
      encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow: rowBytes, rowsPerImage: height }, [
        width,
        height,
        depthOrArrayLayers,
      ]);
      device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(GPUMapMode.READ);
      return { bytes: buffer.getMappedRange(), rowBytes };
    };
  });

  if (process.argv.includes('--tiles')) {
    // In the preview test the camera is still easing home. Both runs must start from the same pose.
    await page.waitForFunction(() => !app.renderer.refiningRock, { timeout: 60000 });
    const comparison = await page.evaluate(async () => {
      const { renderer } = app;
      const frame = renderer.frame;
      const turns = new Set();
      const render = async (adaptive) => {
        Object.assign(renderer, { previousCamera: null, restingFrames: 0, turn: 0 });
        renderer.frame = function (...args) {
          // Request switches in the middle of a sample. Only the next sample should change.
          this.tileSaving = 1;
          this.refinementSaving = adaptive ? [1, 2, 4, 2][Math.floor(this.restingFrames / 45) % 4] : 1;
          const result = frame.apply(this, args);
          if (adaptive) {
            turns.add(this.tileTurns);
          }
          return result;
        };
        while (renderer.refiningRock) {
          if (renderer.restingFrames > 24 * 32) {
            throw new Error('Rock refinement never finished');
          }
          await new Promise(requestAnimationFrame);
        }
        const read = async (name, stride) =>
          new Uint8Array((await readTexture(renderer.targets[name].texture, stride)).bytes);
        return Promise.all([read('hdr', 8), read('distance', 4), read('normals', 8)]);
      };
      const fixed = await render(false);
      const adaptive = await render(true);
      renderer.frame = frame;
      const identical = fixed.every((bytes, i) => bytes.every((byte, j) => byte === adaptive[i][j]));
      return { identical, turns: [...turns] };
    });
    report(
      comparison.identical && comparison.turns.length === 3,
      'Rock refinement',
      `turns ${comparison.turns.join('/')}, identical colour, depth and normals: ${comparison.identical}`,
    );
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Shape of the rock

  const rock = await page.evaluate(async () => {
    const { texture, voxel } = app.renderer.rock;
    const { bytes, rowBytes } = await readTexture(texture, 2);
    const halves = new Uint16Array(bytes);
    const width = texture.width;
    const height = texture.height;
    const depth = texture.depthOrArrayLayers;
    const row = rowBytes / 2; // steps in the list to the next voxel along y
    const slice = row * height; // and along z
    const distance = (index) => halfToFloat[halves[index]];

    // Flood fill of the rock that can be reached from the sea bed. Any other rock floats.
    const reached = new Uint8Array(slice * depth);
    const stack = new Int32Array(slice * depth);
    let stackSize = 0;
    const visit = (index) => {
      if (!reached[index] && distance(index) < 0) {
        reached[index] = 1;
        stack[stackSize++] = index;
      }
    };
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        visit(y * row + x);
      }
    }
    while (stackSize) {
      const index = stack[--stackSize];
      const x = index % row;
      const y = Math.floor(index / row) % height;
      const z = Math.floor(index / slice);
      if (x > 0) {
        visit(index - 1);
      }
      if (x < width - 1) {
        visit(index + 1);
      }
      if (y > 0) {
        visit(index - row);
      }
      if (y < height - 1) {
        visit(index + row);
      }
      if (z > 0) {
        visit(index - slice);
      }
      if (z < depth - 1) {
        visit(index + slice);
      }
    }

    let solid = 0;
    let loose = 0;
    for (let z = 0; z < depth; z++) {
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const index = z * slice + y * row + x;
          if (distance(index) < 0) {
            solid++;
            if (!reached[index]) {
              loose++;
            }
          }
        }
      }
    }

    // A distance larger than the gap to rock lets rays step through walls. Look 4 and 12 voxels along each axis: if
    // there is rock, the distance stored here must not be much larger than that.
    let tooLarge = 0;
    let worst = 0;
    const margin = 12;
    const probes = [4, 12].flatMap((voxels) => [1, row, slice].map((step) => ({ voxels, offset: voxels * step })));
    for (let z = margin; z < depth - margin; z += 2) {
      for (let y = margin; y < height - margin; y += 2) {
        for (let x = margin; x < width - margin; x += 2) {
          const index = z * slice + y * row + x;
          const stored = distance(index);
          if (stored <= 0) {
            continue;
          }
          for (const { voxels, offset } of probes) {
            for (const neighbour of [index + offset, index - offset]) {
              if (distance(neighbour) < 0) {
                const excess = stored / voxel - voxels;
                worst = Math.max(worst, excess);
                if (excess > 4) {
                  tooLarge++;
                }
              }
            }
          }
        }
      }
    }
    return { solid, loose, tooLarge, worst };
  });
  report(rock.solid > 1e6 && rock.loose === 0, 'Floating rock', `${rock.loose} loose of ${rock.solid} solid voxels`);
  report(
    rock.tooLarge === 0,
    'Rock distances',
    `${rock.tooLarge} too large, worst ${rock.worst.toFixed(1)} voxels over (4 allowed)`,
  );

  // -------------------------------------------------------------------------------------------------------------------
  // Look of the rock. The clay shading of the bare rock does not depend on the water, so it can be compared with a
  // stored picture: 32 by 18 patches, each the mean brightness of its pixels.

  const picture = await page.evaluate(async () => {
    const target = [0.8, 0.86, 0.5];
    Object.assign(app.camera.goal, { target, yaw: 0, pitch: 0.9, distance: 1.4 });
    app.camera.current.target = target; // the target does not ease
    await new Promise((resolve) => setTimeout(resolve, 2500));

    const { texture } = app.renderer.targets[`rockMisc${app.renderer.latest}`];
    const { width, height } = texture;
    const { bytes, rowBytes } = await readTexture(texture, 8);
    const halves = new Uint16Array(bytes);
    const row = rowBytes / 2;
    const columns = 32;
    const rows = 18;

    const patches = [];
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < columns; i++) {
        let sum = 0;
        let count = 0;
        for (let y = Math.floor((j * height) / rows); y < Math.floor(((j + 1) * height) / rows); y++) {
          for (let x = Math.floor((i * width) / columns); x < Math.floor(((i + 1) * width) / columns); x++) {
            sum += halfToFloat[halves[y * row + x * 4]];
            count++;
          }
        }
        patches.push(Number((sum / count).toFixed(4)));
      }
    }
    return patches;
  });
  if (process.argv.includes('--update') || !existsSync(storedPicture)) {
    writeFileSync(storedPicture, `${JSON.stringify(picture)}\n`);
    console.log('     Rock picture stored');
  } else {
    const expected = JSON.parse(readFileSync(storedPicture, 'utf8'));
    const mean = expected.reduce((sum, value) => sum + value, 0) / expected.length;
    const change = Math.max(...expected.map((value, i) => Math.abs(value - picture[i]))) / mean;
    report(
      change < 0.12,
      'Rock picture',
      `largest change ${(change * 100).toFixed(1)}% of mean brightness (12% allowed)`,
    );
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Rock depth is carried from frame to frame while the view turns. It must end up the same as depth traced from
  // nothing, or water shows through.

  const stalePercent = await page.evaluate(async () => {
    const { renderer, camera } = app;
    const waitFrames = async (count) => {
      for (let i = 0; i < count; i++) {
        await new Promise(requestAnimationFrame);
      }
    };
    const readDepth = async () => {
      const { texture } = renderer.targets[`rockDistance${renderer.latest}`];
      const { bytes, rowBytes } = await readTexture(texture, 4);
      return { values: new Float32Array(bytes), row: rowBytes / 4, width: texture.width, height: texture.height };
    };

    app.setPaused(true);
    camera.home();
    camera.current.target = [...camera.goal.target];
    await waitFrames(60);

    // A slow move to the side, down and closer
    const start = { ...camera.goal };
    const end = { yaw: -0.7, pitch: 0.7, distance: 0.8 };
    for (let i = 1; i <= 90; i++) {
      for (const key in end) {
        camera.goal[key] = start[key] + ((end[key] - start[key]) * i) / 90;
      }
      await waitFrames(1);
    }
    await waitFrames(120);
    const carried = await readDepth();

    // Forget the kept picture and trace again
    renderer.previousCamera = null;
    renderer.restingFrames = 0;
    await waitFrames(40);
    const fresh = await readDepth();

    let wrong = 0;
    for (let y = 0; y < carried.height; y++) {
      for (let x = 0; x < carried.width; x++) {
        const a = carried.values[y * carried.row + x];
        const b = fresh.values[y * fresh.row + x];
        if (Math.abs(a - b) > 0.02 * Math.min(a, b)) {
          wrong++;
        }
      }
    }
    return (100 * wrong) / (carried.width * carried.height);
  });
  report(
    stalePercent < 0.2,
    'Rock after a turn',
    `${stalePercent.toFixed(3)}% of pixels at the wrong depth (0.2% allowed)`,
  );

  // -------------------------------------------------------------------------------------------------------------------
  // 8 simulated seconds. The sea must neither run dry nor flood, and bubbles must not pile up in one place: stuck
  // against the rock, thousands of them once showed as glowing squares in the water.

  const level = await page.evaluate(async () => {
    const { gpu, sim } = app;
    const readBuffer = async (buffer) => {
      const encoder = gpu.device.createCommandEncoder();
      const readback = gpu.device.createBuffer({
        size: buffer.size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      encoder.copyBufferToBuffer(buffer, 0, readback, 0, buffer.size);
      gpu.device.queue.submit([encoder.finish()]);
      await readback.mapAsync(GPUMapMode.READ);
      return readback.getMappedRange();
    };
    const mapCells = sim.foamMapSize[0] * sim.foamMapSize[1];
    const levels = [];
    let crowd = 0;
    for (let i = 0; i < 32; i++) {
      app.advance(0.25);
      levels.push(new Float32Array(await readBuffer(sim.resources.waterLevel))[1]); // the second number is the level
      // Bubbles per cell of the coarse volume come after the counts of the foam map.
      const bubbles = new Uint32Array(await readBuffer(sim.resources.whitewaterCounts)).subarray(mapCells);
      crowd = bubbles.reduce((most, count) => Math.max(most, count), crowd);
    }
    return {
      mean: levels.reduce((sum, value) => sum + value, 0) / levels.length,
      low: Math.min(...levels),
      high: Math.max(...levels),
      crowd,
    };
  });
  // The grid solver settles a little below the 0.34 m it aims for, and SPH a little above. The highest reading depends on
  // how close to a crest it was taken: with SPH it varies between 0.40 and 0.421 m.
  const [lowest, highest] = sph ? [0.325, 0.365] : [0.305, 0.34];
  report(
    level.mean > lowest && level.mean < highest && level.low > 0.25 && level.high < 0.43,
    'Water level',
    `mean ${level.mean.toFixed(3)} m, range ${level.low.toFixed(3)} to ${level.high.toFixed(3)}`,
  );

  report(level.crowd < 6000, 'Bubble crowding', `at most ${level.crowd} bubbles in one cell (6000 allowed)`);

  // -------------------------------------------------------------------------------------------------------------------
  // Every view must draw, and none may be a copy of another. Infinite and negative colours count as bad.

  await page.evaluate(() => {
    app.camera.home();
    app.renderer.split = 0;
  });
  const views = [];
  for (const mode of [0, 1, 2, 3, 4]) {
    const view = await page.evaluate(async (index) => {
      app.setMode(index);
      await new Promise((resolve) => setTimeout(resolve, index ? 250 : 1500));

      const { texture } = app.renderer.targets.hdr;
      const { width, height } = texture;
      const { bytes, rowBytes } = await readTexture(texture, 8);
      const halves = new Uint16Array(bytes);
      const row = rowBytes / 2;
      const sums = [0, 0, 0];
      let bad = 0;
      for (let y = 0; y < height; y += 2) {
        for (let x = 0; x < width; x += 2) {
          for (let channel = 0; channel < 3; channel++) {
            const value = halfToFloat[halves[y * row + x * 4 + channel]];
            if (value >= 0 && value < 1e3) {
              sums[channel] += value;
            } else {
              bad++;
            }
          }
        }
      }
      return { bad, mean: sums.map((sum) => sum / ((width * height) / 4)) };
    }, mode);
    views.push(view);
  }
  const looksLike = (a, b) => a.mean.every((value, channel) => Math.abs(value - b.mean[channel]) < 1e-3);
  const anyCopy = views.some((a, i) => views.slice(i + 1).some((b) => looksLike(a, b)));
  report(
    !anyCopy && views.every((view) => view.bad === 0 && Math.max(...view.mean) > 0.005),
    'Views',
    views.map((view) => view.mean.map((value) => value.toFixed(3)).join('/')).join('  '),
  );

  // With the camera settled and playback paused, only a visible change should submit a picture.
  await page.waitForFunction(() => !app.renderer.refiningRock, { timeout: 60000 });
  const draws = await page.evaluate(async () => {
    const { renderer, settings } = app;
    const frame = renderer.frame;
    let pictures = 0;
    renderer.frame = function (...args) {
      pictures++;
      return frame.apply(this, args);
    };
    const tick = () => new Promise(requestAnimationFrame);
    const sample = async (change) => {
      pictures = 0;
      change?.();
      await tick();
      await tick();
      return pictures;
    };
    const results = [
      await sample(),
      await sample(() => app.setMode(0)),
      await sample(() => (settings.water.transparency = 0.5)),
      await sample(() => app.setMode(1)),
      await sample(() => (renderer.split = 0.45)),
      await sample(() => app.advance(0)),
      await sample(),
    ];
    renderer.frame = frame;
    return results;
  });
  report(draws.join() === '0,1,1,1,1,1,0', 'Paused redraws', draws.join(', '));
  // Both outputs must use the same block list. A second call to sim.surface() would drop the
  // newly dry blocks, which are visited just once to clear the previous picture.
  const surface = await page.evaluate(async () => {
    const { sim, gpu } = app;
    const { resources, surfaceTexture, surfaceSize } = sim;
    if (!gpu.directSurface) {
      return { direct: false, matches: !!resources.packedSurface };
    }
    const pack = await gpu.compute(['common', 'records', 'grid', 'block', 'surfpack', 'surfblur'], 'blur_and_store');
    const [width, height, depth] = surfaceSize;
    const packedSurface = gpu.buffer('reference surface', width * height * depth * 2);
    const reference = gpu.device.createTexture({
      size: surfaceSize,
      dimension: '3d',
      format: 'r16float',
      usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC,
    });
    const encoder = gpu.device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    gpu.runIndirect(
      pass,
      pack,
      {
        ...resources,
        packedSurface,
        densityIn: resources.surfaceScratch,
        densityOut: resources.surfaceDensity,
      },
      resources.blockArgs,
    );
    pass.end();
    encoder.copyBufferToTexture(
      { buffer: packedSurface, bytesPerRow: width * 2, rowsPerImage: height },
      { texture: reference },
      [Math.min(sim.gridSize[0] * 2 + 8, width), height, depth],
    );
    gpu.device.queue.submit([encoder.finish()]);
    const actual = new Uint32Array((await readTexture(surfaceTexture, 2)).bytes);
    const expected = new Uint32Array((await readTexture(reference, 2)).bytes);
    packedSurface.destroy();
    reference.destroy();
    return { direct: true, matches: !resources.packedSurface && actual.every((word, i) => word === expected[i]) };
  });
  report(
    surface.matches && !(packed && surface.direct),
    'Surface',
    surface.direct ? 'direct vs packed' : 'packed fallback',
  );
  if (sph) {
    // A short final group of four, with the only moving neighbour at the first overflow slot.
    const crowded = await page.evaluate(async () => {
      const { gpu, sim } = app;
      const { device } = gpu;
      const count = 35;
      const cell = 10;
      const [nx, , nz] = sim.gridSize;
      const coordinate = (cell + 0.2) * sim.quality.dx;
      const positions = new Float32Array(4 * count);
      for (let i = 0; i < count; i++) {
        positions.set([coordinate, coordinate, coordinate], 4 * i);
      }
      const bins = new Uint32Array(sim.resources.sphBins.size / 4);
      bins.fill(count, (cell * nx + cell) * nz + cell);
      const buffers = {};
      for (const name of [
        'sortedParticles',
        'sphSortedVelocities',
        'sphDensities',
        'sphNeighbours',
        'particles',
        'sphVelocities',
      ]) {
        buffers[name] = gpu.buffer(name, 128 * (name === 'sphNeighbours' ? 36 : 16));
      }
      buffers.sphBins = gpu.buffer('bins', bins.byteLength);
      buffers.solidDistance = gpu.buffer('empty box', sim.resources.solidDistance.size);
      device.queue.writeBuffer(buffers.solidDistance, 0, new Float32Array(buffers.solidDistance.size / 4).fill(1));
      device.queue.writeBuffer(buffers.sphBins, 0, bins);
      device.queue.writeBuffer(buffers.sortedParticles, 0, positions);
      // The (+1, +1) column is out of reach. Its previous mask must not survive this substep.
      device.queue.writeBuffer(buffers.sphNeighbours, 8 * 4, new Uint32Array([1]));
      device.queue.writeBuffer(buffers.sphSortedVelocities, 30 * 16, new Float32Array([1]));
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      for (const kernel of [sim.kernels.sphDensity, sim.kernels.sphPressure]) {
        gpu.run(pass, kernel, { ...sim.resources, ...buffers }, [128]);
      }
      pass.end();
      const result = device.createBuffer({ size: 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      encoder.copyBufferToBuffer(buffers.sphNeighbours, 4 * 4, result, 0, 4);
      encoder.copyBufferToBuffer(buffers.sphDensities, 0, result, 4, 4);
      encoder.copyBufferToBuffer(buffers.sphVelocities, 0, result, 8, 4);
      encoder.copyBufferToBuffer(buffers.sphNeighbours, 8 * 4, result, 12, 4);
      device.queue.submit([encoder.finish()]);
      await result.mapAsync(GPUMapMode.READ);
      const bytes = result.getMappedRange();
      const [mask, , , outside] = new Uint32Array(bytes);
      const [, density, speed] = new Float32Array(bytes);
      result.destroy();
      Object.values(buffers).forEach((buffer) => buffer.destroy());
      const expected = (count * 2.3873 * 0.125) / (0.8575 ** 3 * 1.06);
      return mask === 0xfffffffe && outside === 0 && Math.abs(density - expected) < 1e-4 && speed > 0;
    });
    report(crowded, 'SPH neighbours', 'cached start, stale mask, self density, short group and overflow viscosity');
  }
  // Fixed event times keep release behaviour independent of the speed of the test machine.
  const drag = await page.evaluate(() => {
    const { camera } = app;
    camera.home();
    camera.update(10);
    camera.beginDrag();
    camera.drag(40, 0, 100);
    const direct = Math.abs(camera.right[1] - Math.sin(-0.16)) < 1e-6;
    const redraw = camera.update(1 / 60) && !camera.update(1 / 60);
    camera.releaseDrag(110);
    const glide = camera.update(1 / 60) && camera.right[1] < Math.sin(-0.16);
    camera.beginDrag();
    const stopped = !camera.update(1 / 60);
    camera.drag(-20, 0, 200);
    camera.update(1 / 60);
    camera.releaseDrag(400);
    return { direct, redraw, glide, stopped, held: !camera.update(1 / 60) };
  });
  report(Object.values(drag).every(Boolean), 'Camera drag', JSON.stringify(drag));
  report(errors.length === 0, 'Errors', errors[0] ?? 'none');
} finally {
  await browser?.close();
  await server?.close();
  rmSync(outDir, { recursive: true, force: true });
}

console.log(failures ? `${failures} failed` : 'All good');
process.exit(failures ? 1 : 0);

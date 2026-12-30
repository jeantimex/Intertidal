/*
 * What visual.mjs and bench.mjs share: building two versions of the app and running them in headless Chrome.
 *
 * The baseline is a commit named in baseline.json. It is taken out of git and built once; the build is kept in
 * node_modules/.baseline, which git ignores. The other version is the working copy as it is now.
 *
 * Pages hand over large blocks of data, such as the state of a simulation, through a small server in this process.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { build, preview } from 'vite';

export const webFolder = fileURLToPath(new URL('..', import.meta.url));
const baselineFile = join(webFolder, 'test', 'baseline.json');

const chromePath = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((path) => path && existsSync(path));

const git = (...args) => execFileSync('git', args, { cwd: webFolder, encoding: 'utf8' }).trim();

export const readBaseline = () => JSON.parse(readFileSync(baselineFile, 'utf8')).commit;

/** Make the last commit the new baseline. */
export function acceptBaseline() {
  if (git('status', '--porcelain', '--', 'src', 'index.html')) {
    throw new Error('Commit the changes in web/src first: a baseline is always a commit.');
  }
  const commit = git('rev-parse', 'HEAD');
  writeFileSync(baselineFile, `{ "commit": "${commit}" }\n`);
  return commit;
}

const config = (root) => ({ root, mode: 'check', logLevel: 'error' });

/** Build a commit, unless that was done before. Returns the folder of the build. */
async function buildCommit(commit) {
  const folder = join(webFolder, 'node_modules', '.baseline', commit);
  const dist = join(folder, 'dist');
  if (!existsSync(join(dist, 'index.html'))) {
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder, { recursive: true });
    // Below node_modules, the old sources still find the packages they import.
    execFileSync('git', ['archive', '--output', join(folder, 'web.tar'), `${commit}:web`], {
      cwd: git('rev-parse', '--show-toplevel'),
    });
    execFileSync('tar', ['-xf', 'web.tar'], { cwd: folder });
    await build({ ...config(folder), build: { outDir: dist, emptyOutDir: true } });
  }
  return dist;
}

/** A place where pages can PUT and GET blocks of data by name. */
async function createStore() {
  const blocks = new Map();
  const server = createServer((request, response) => {
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Access-Control-Allow-Methods', 'GET, PUT');
    if (request.method === 'PUT') {
      const parts = [];
      request.on('data', (part) => parts.push(part));
      request.on('end', () => {
        blocks.set(request.url.slice(1), Buffer.concat(parts));
        response.end();
      });
    } else if (request.method === 'GET') {
      const block = blocks.get(request.url.slice(1));
      response.statusCode = block ? 200 : 404;
      response.end(block);
    } else {
      response.end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { blocks, url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() };
}

/** Helpers inside the page. They run in the browser and cannot see variables of this file. */
function installHelpers(storeUrl) {
  document.head.insertAdjacentHTML('beforeend', '<style>body > :not(#view) { display: none !important }</style>');
  app.setPaused(true);

  // Everything that drawing needs. The rest is worked out from these.
  const stateBuffers = [
    'particles',
    'motions',
    'cellCounts',
    'fillLevels',
    'gridVelocity',
    'waterLevel',
    'whitewater',
    'whitewaterCounts',
    'foamLayers',
    'wetness',
    'mist',
    'mistHead',
    'calmSea',
  ];
  const { device } = app.gpu;
  const queue = device.queue;

  window.put = (name, data) => fetch(storeUrl + name, { method: 'PUT', body: data });
  window.readBuffer = async (buffer) => {
    const readback = device.createBuffer({
      size: buffer.size,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const encoder = device.createCommandEncoder();
    encoder.copyBufferToBuffer(buffer, 0, readback, 0, buffer.size);
    queue.submit([encoder.finish()]);
    await readback.mapAsync(GPUMapMode.READ);
    const copy = readback.getMappedRange().slice(0);
    readback.destroy();
    return copy;
  };

  // Basin has its own solver and film camera. Only share the GPU readback.
  if (app.tank) {
    return;
  }
  app.renderer.split = 0;

  /** Run the simulation until this many seconds after a restart, a few steps at a time. */
  window.simulateTo = async (seconds) => {
    const { sim } = app;
    const steps = Math.round(seconds / sim.quality.dt);
    while (sim.steps < steps) {
      for (let i = 0; i < 12 && sim.steps < steps; i++) {
        sim.step();
      }
      await queue.onSubmittedWorkDone();
    }
    app.advance(0); // the surface must be built again
  };

  window.saveState = async (name) => {
    const { sim } = app;
    for (const buffer of stateBuffers) {
      if (!sim.resources[buffer]) {
        continue; // Older baselines have no calm sea.
      }
      await put(`${name}-${buffer}`, await readBuffer(sim.resources[buffer]));
    }
    const { waveSize, calmShare } = sim;
    return { time: sim.time, steps: sim.steps, waveSize, calmShare };
  };

  window.loadState = async (name, { time, steps, ...calm }) => {
    const { sim, gpu } = app;
    for (const label of stateBuffers) {
      if (label === 'calmSea' && calm.calmShare === undefined) {
        continue;
      }
      const data = await (await fetch(`${storeUrl}${name}-${label}`)).arrayBuffer();
      const buffer = sim.resources[label];
      if (buffer?.size !== data.byteLength) {
        throw new Error(`The layout of "${label}" has changed, so a state of the baseline cannot be drawn.`);
      }
      queue.writeBuffer(buffer, 0, data);
    }
    // The volume texture is only written by a step, so run that one kernel.
    sim.time = time;
    sim.steps = steps;
    if (calm.calmShare !== undefined) {
      Object.assign(sim, calm);
    }
    sim.upload();
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    gpu.run(pass, sim.kernels.volume, { ...sim.resources, outputTexture: sim.view(sim.volumeTexture) }, sim.volumeSize);
    pass.end();
    queue.submit([encoder.finish()]);
    app.advance(0);
  };

  const nextFrame = () => new Promise(requestAnimationFrame);

  // The camera obeys the test and not the clock.
  const { camera, renderer } = app;
  let cameraMoved = false;
  camera.update = () => {
    const moved = cameraMoved;
    cameraMoved = false;
    return moved;
  };
  window.placeCamera = (place) => {
    Object.assign(camera.current, place);
    camera.updateAxes();
    cameraMoved = true;
  };

  /** Wait until the picture of the resting rock has all its samples. */
  window.settle = async () => {
    let still = 0;
    let last = -1;
    while (still < 4) {
      await nextFrame();
      still = renderer.restingFrames === last ? still + 1 : 0;
      last = renderer.restingFrames;
    }
  };

  /** Store the picture on the canvas, four bytes per pixel. Must run right after a frame was drawn. */
  window.capture = async (name) => {
    app.requestDraw?.(); // Older baselines draw on every animation frame.
    await nextFrame();
    const canvas = document.getElementById('view');
    const copy = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d');
    copy.drawImage(canvas, 0, 0);
    await put(name, copy.getImageData(0, 0, canvas.width, canvas.height).data);
  };
  window.nextFrame = nextFrame;
}

/** Build both versions and get ready to open them. Give `close` a chance to run, or Chrome stays open. */
export async function start({ baseline = readBaseline(), self = false } = {}) {
  if (!chromePath) {
    throw new Error('Chrome not found. Set CHROME to its path.');
  }
  const store = await createStore();
  const temporary = mkdtempSync(join(tmpdir(), 'intertidal-visual-'));
  const cleanUps = [() => store.close(), () => rmSync(temporary, { recursive: true, force: true })];
  const close = async () => {
    for (const cleanUp of cleanUps.toReversed()) {
      await cleanUp();
    }
  };

  try {
    // A single-scene check only needs the working copy.
    const oldBuild = baseline ? await buildCommit(baseline) : temporary;
    if (!self) {
      await build({ ...config(webFolder), build: { outDir: temporary, emptyOutDir: true } });
    }
    const builds = { old: oldBuild, new: self ? oldBuild : temporary };
    const errors = [];

    /** Open one version, `old` or `new`, in a browser of its own, so that no window hides another. */
    const open = async (version, query, size = [1280, 720], entry = '') => {
      const server = await preview({
        ...config(webFolder),
        build: { outDir: builds[version] },
        preview: { port: 0, host: '127.0.0.1' },
      });
      cleanUps.push(() => server.close());
      const browser = await puppeteer.launch({
        executablePath: chromePath,
        headless: true,
        protocolTimeout: 300_000,
        args: [
          '--enable-unsafe-webgpu',
          '--ignore-gpu-blocklist',
          '--disable-frame-rate-limit',
          '--disable-gpu-vsync',
          '--force-color-profile=srgb',
        ],
      });
      cleanUps.push(() => browser.close());
      const page = await browser.newPage();
      let fail;
      const failed = new Promise((_, reject) => (fail = reject));
      failed.catch(() => {}); // only of interest while the page starts
      page.on('console', (message) => {
        if (message.type() === 'error') {
          errors.push(`${version}: ${message.text().slice(0, 300)}`);
          fail();
        }
      });
      page.on('pageerror', (error) => errors.push(`${version}: ${error}`));
      await page.setViewport({ width: size[0], height: size[1] });
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/${entry}?resolution=100&${query}`);
      const ready = page.waitForFunction(() => window.app?.ready, { timeout: 90_000 });
      ready.catch(() => {});
      await Promise.race([ready, failed]).catch(() => {
        throw new Error(`The ${version} version did not start. ${errors.join('\n')}`);
      });
      await page.evaluate(installHelpers, store.url);
      return page;
    };
    return { open, close, errors, blocks: store.blocks, baseline };
  } catch (error) {
    await close();
    throw error;
  }
}

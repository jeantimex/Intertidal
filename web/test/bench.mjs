/*
 * Speed test: how long does the GPU take, compared with the baseline?
 *
 *   npm run bench                    both solvers on High
 *   npm run bench -- --detail=medium another level of detail
 *   npm run bench -- --apic          one solver only; or --sph
 *   npm run bench -- --self          the baseline against itself, to see how much is noise
 *
 * The versions take turns in short rounds, so that a graphics card that gets warm or changes its clock treats both the
 * same. The median of the rounds counts. Nothing else should use the graphics card meanwhile.
 */
import { start } from './harness.mjs';

const has = (flag) => process.argv.includes(`--${flag}`);
const detail = process.argv.find((argument) => argument.startsWith('--detail='))?.slice(9) ?? 'high';
const solvers = has('sph') ? ['sph'] : has('apic') ? ['apic'] : ['apic', 'sph'];
const ROUNDS = 7;

/** One round in the page. Returns milliseconds per step, per surface and per picture. */
const measure = async (steps) => {
  const { sim, gpu, renderer, camera } = app;
  const { queue } = gpu.device;
  const time = async (count, work) => {
    await queue.onSubmittedWorkDone();
    const begun = performance.now();
    for (let i = 0; i < count; i++) {
      work(i);
    }
    await queue.onSubmittedWorkDone();
    return (performance.now() - begun) / count;
  };
  const encode = (record) => {
    const encoder = gpu.device.createCommandEncoder();
    record(encoder);
    queue.submit([encoder.finish()]);
  };

  // Always the same stretch of time, 2 s after a restart and later: a wave breaks and there is plenty of foam.
  sim.reset();
  await simulateTo(2);
  const step = await time(steps, () => sim.step());
  const surface = await time(40, () => encode((encoder) => sim.surface(encoder)));

  window.benchTarget ??= gpu.device.createTexture({
    size: [renderer.width, renderer.height],
    format: navigator.gpu.getPreferredCanvasFormat(),
    usage: GPUTextureUsage.RENDER_ATTACHMENT,
  });
  const view = benchTarget.createView();
  const draw = (moved) =>
    encode((encoder) => renderer.frame(encoder, sim, camera, moved, view, [renderer.width, renderer.height]));
  await time(200, () => draw(false)); // until the rock is finished
  const resting = await time(60, () => draw(false));
  const moving = await time(60, () => draw(true));
  return { step, surface, resting, moving };
};

const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];

const session = await start({ self: has('self') });
try {
  for (const solver of solvers) {
    const pages = {};
    for (const version of ['old', 'new']) {
      pages[version] = await session.open(version, `detail=${detail}&solver=${solver}`, [1920, 1080]);
      // The app must not draw by itself while it is measured.
      await pages[version].evaluate(() => {
        window.requestAnimationFrame = () => 0;
      });
    }
    const rounds = { old: [], new: [] };
    for (let i = 0; i < ROUNDS; i++) {
      for (const version of i % 2 ? ['new', 'old'] : ['old', 'new']) {
        rounds[version].push(await pages[version].evaluate(measure, solver === 'sph' ? 60 : 180));
      }
    }
    console.log(`\n${solver}, ${detail}, 1920 × 1080    baseline     now   change`);
    for (const part of ['step', 'surface', 'resting', 'moving']) {
      const [before, after] = ['old', 'new'].map((version) => median(rounds[version].map((round) => round[part])));
      const label = { step: 'Simulation step', surface: 'Surface', resting: 'Picture', moving: 'Picture, turning' }[
        part
      ];
      const change = `${(((after - before) / before) * 100).toFixed(1)}%`;
      console.log(
        `${label.padEnd(24)} ${before.toFixed(3).padStart(8)} ms ${after.toFixed(3)} ms ${change.padStart(7)}`,
      );
    }
    for (const page of Object.values(pages)) {
      await page.browser().close();
    }
  }
  if (session.errors.length) {
    console.log(`Errors: ${session.errors[0]}`);
  }
} finally {
  await session.close();
}
process.exit(0);

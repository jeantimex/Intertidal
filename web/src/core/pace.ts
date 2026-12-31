/*
 * Keeps the app smooth on slow graphics chips.
 *
 * The app needs the GPU for two things: simulation steps, whose number follows from the time that has passed, and
 * pictures. When there is too much of both, simply carrying on makes it worse: pictures take longer, so each one has to
 * catch up with more steps, and takes longer still. This class looks at what each part has cost lately and gives way in
 * this order:
 *
 *   1. a smaller picture, which is scaled up to the screen
 *   2. fewer pictures per second, down to 30
 *   3. slow motion
 *
 * Nothing changes while pictures arrive on time. Independent of that, `tileSaving` spreads the shading of the rock over
 * more frames when it is expensive.
 *
 * It only calculates and touches neither the page nor the GPU, so test/pace.mjs can try it on imagined devices.
 */

/** Limit catch-up work after a long frame. */
export const MAX_STEPS = 4;

/** The caller carries the fractional balance, including any advance, into the next frame. */
export function stepsDue(balance: number, stepsPerSecond: number, limit = MAX_STEPS): number {
  // At high refresh rates a skipped draw can delay the next callback by a full
  // refresh. Start one step early instead of showing only the second of two.
  if (stepsPerSecond >= 120 && balance > 0 && balance < 1) {
    return 1;
  }
  // Ignore small timestamp rounding errors near a whole step.
  return Math.max(0, Math.min(Math.floor(balance + 0.02), limit));
}

/** Advance the presentation clock in fractions of a solver step. The 60, 120 and
 * 240 Hz solvers use 4, 2 and 1 pictures per step at normal half-speed playback.
 * Phones keep their existing power-saving cadence. */
export function waterFrame(pending: number, previousOffset: number, dt: number, rate: number, phone: boolean) {
  const slices = phone ? 1 : Math.max(1, Math.round(240 * dt));
  const tick = dt / slices;
  const limit = MAX_STEPS * slices;
  const ticks = stepsDue(pending / tick, rate * slices, limit);
  const phase = Math.round(previousOffset / tick) + ticks;
  return {
    steps: Math.floor(phase / slices),
    offset: (phase % slices) * tick,
    pending: ticks === limit ? 0 : pending - ticks * tick,
  };
}

/** What the last frames have cost, in milliseconds. */
export interface Load {
  /** Time between two pictures. */
  interval: number;
  /** How long the GPU was busy with the last picture and its steps, as seen from outside. */
  busy: number;
  /**
   * GPU time of one step, one surface, one picture without its rock, and the rock. Undefined where the GPU cannot
   * measure time.
   */
  gpu?: { step: number; surface: number; picture: number; rock: number };
  /** Steps per second at the chosen speed. */
  stepsPerSecond: number;
  /** Stationary playback where each new water state needs one surface and one picture. */
  waterDriven?: boolean;
}

/** Sizes of the picture to choose from, relative to the screen. The first is the usual one. */
export const AUTO_SCALES = [0.75, 0.65, 0.55, 0.47, 0.4, 0.34] as const;

/**
 * The same for the miniature. Its lighthouse is only a few dozen pixels wide, so it starts with every pixel of the screen, and
 * goes beyond that to smooth edges where the GPU has plenty of time left.
 */
export const FINE_SCALES = [1.5, 1.25, 1, 0.87, ...AUTO_SCALES] as const;

/** Share of the time that the GPU may be busy. The rest is for the browser and for surprises. */
const BUSY_LIMIT = 0.88;
/** A larger picture is only tried when it leaves this much room, or the size would keep changing. */
const BUSY_COMFORTABLE = 0.7;
/**
 * Share of the time that pictures may always take, even if the steps alone are too much for the GPU. A blurred picture
 * would hardly make the water faster then. Again, a larger picture has to leave more room.
 */
const PICTURE_SHARE = 0.25;
const PICTURE_COMFORTABLE = 0.2;
const FULL_RATE = 60;
const LOWEST_RATE = 30;
const SLOWEST_MOTION = 0.2;
/** Longest time for the rock in one picture, in milliseconds. */
const ROCK_LIMIT = 4;
const MOST_TILE_SAVING = 4;

/** Milliseconds between two decisions. Averages need some time to follow a change. */
const DECIDE_EVERY = 700;
/** Without GPU timings: how long all has to go well before a larger picture is tried. */
const TRY_AGAIN_AFTER = 8000;

export class Pace {
  /** Simulated time per real time, 1 unless the GPU cannot keep up. */
  timeScale = 1;
  /** Factor by which fewer rock tiles are shaded per frame: 1, 2 or 4. */
  tileSaving = 1;
  /** Extra spreading allowed only for refinement with a stationary camera. */
  refinementSaving = 1;
  private expensive = 0;
  private comfortable = 0;

  /** Index into `scales`. */
  private size: number;
  private interval = 1000 / FULL_RATE;
  private busy = 0;
  private sinceDecision = 0;
  private goodFor = 0;
  /** The largest picture that has not been too slow, as an index. Only used without GPU timings. */
  private largestGood: number;

  /**
   * @param scales sizes to choose from, largest first
   * @param start  index of the usual one. Larger ones are a luxury, for GPUs that can draw them 120 times a second.
   */
  constructor(
    private readonly scales: readonly number[] = AUTO_SCALES,
    private readonly start = 0,
  ) {
    this.size = this.largestGood = start;
  }

  /** Size of the picture relative to the screen. */
  get scale(): number {
    return this.scales[this.size]!;
  }

  /** Forget the past, for instance after another level of detail was loaded. Keeps the size of the picture. */
  reset(): void {
    this.timeScale = 1;
    this.refinementSaving = 1;
    this.expensive = this.comfortable = 0;
    this.sinceDecision = 0;
    this.goodFor = 0;
    this.largestGood = this.start;
    this.interval = 1000 / FULL_RATE;
    this.busy = 0;
  }

  /** Only stationary rock passes provide feedback. Ignore measurements from a previous tile schedule.
   * React after several expensive frames, never to a single cold frame. Restore detail more slowly,
   * and only if even twice the rock cost would fit. All times are milliseconds. */
  observeRefinement(saving: number, rock: number, other: number): void {
    if (saving !== this.refinementSaving || !(rock > 0 && other > 0)) {
      return;
    }
    const budget = 1000 / FULL_RATE;
    const over = rock > ROCK_LIMIT && rock + other > budget * (saving === 1 ? BUSY_LIMIT : 1);
    const spare = 2 * rock + other < budget * BUSY_LIMIT || rock < ROCK_LIMIT * 0.4;
    this.expensive = over ? this.expensive + 1 : 0;
    this.comfortable = spare ? this.comfortable + 1 : 0;
    if (this.expensive >= 6 && saving < MOST_TILE_SAVING) {
      this.refinementSaving *= 2;
      this.expensive = 0;
    } else if (this.comfortable >= 16 && saving > 1) {
      this.refinementSaving /= 2;
      this.comfortable = 0;
    }
  }

  /**
   * Call once per picture.
   * @param resizable whether the size of the picture may be changed
   */
  update(load: Load, resizable: boolean): void {
    this.interval += (Math.min(load.interval, 250) - this.interval) * 0.1;
    this.busy += (Math.min(load.busy, 250) - this.busy) * 0.1;
    this.sinceDecision += load.interval;
    if (this.sinceDecision < DECIDE_EVERY) {
      return;
    }
    const waited = this.sinceDecision;
    this.sinceDecision = 0;

    // Pictures are late, and it is the GPU that holds them up. A battery saver also lowers the picture rate, and an idle
    // GPU slows its clock until all work seems expensive. Neither is a reason to change anything.
    const late = this.interval > 1.15 * (1000 / FULL_RATE) && this.busy > 0.6 * this.interval;
    if (load.gpu && load.gpu.step > 0 && load.gpu.picture > 0) {
      this.decide(load.gpu, load.stepsPerSecond, late, resizable, !!load.waterDriven);
    } else {
      this.guess(waited, late, resizable);
    }
  }

  private decide(
    gpu: NonNullable<Load['gpu']>,
    stepsPerSecond: number,
    late: boolean,
    resizable: boolean,
    waterDriven: boolean,
  ): void {
    // Half the saving costs at most twice as much, so there is no going back and forth.
    if (late && gpu.rock > ROCK_LIMIT && this.tileSaving < MOST_TILE_SAVING) {
      this.tileSaving *= 2;
    } else if (gpu.rock > 0 && gpu.rock < 0.4 * ROCK_LIMIT && this.tileSaving > 1) {
      this.tileSaving /= 2;
    }

    /** Share of the time spent on steps in real time. */
    const steps = (gpu.step * stepsPerSecond) / 1000;
    /** Share of the time the GPU would be busy with pictures of a size, at a rate per second. */
    const pictures = (size: number, rate: number) => {
      const growth = (this.scales[size]! / this.scale) ** 2;
      // The surface is only built anew after a step.
      return (Math.min(rate, stepsPerSecond) * gpu.surface + rate * gpu.picture * growth) / 1000;
    };

    if (resizable) {
      let size = 0;
      /** What is left for pictures of a size next to the steps. */
      const room = (candidate: number) =>
        candidate < this.size
          ? Math.max(BUSY_COMFORTABLE - steps, PICTURE_COMFORTABLE)
          : Math.max(BUSY_LIMIT - steps, PICTURE_SHARE);
      const rate = waterDriven ? Math.min(FULL_RATE, stepsPerSecond) : FULL_RATE;
      while (size < this.scales.length - 1 && pictures(size, size < this.start ? 2 * FULL_RATE : rate) > room(size)) {
        size++;
      }
      // Slow motion follows from the present size, so take care of that in the next round.
      if (size < this.size || (size > this.size && late)) {
        this.size = size;
        return;
      }
    }

    // When redraws follow the water, slowing playback also reduces surface and picture work.
    const budget = waterDriven ? BUSY_LIMIT : BUSY_LIMIT - pictures(this.size, LOWEST_RATE);
    const work = waterDriven ? steps + pictures(this.size, stepsPerSecond) + (gpu.rock * stepsPerSecond) / 1000 : steps;
    const timeScale = Math.min(1, Math.max(budget / Math.max(work, 1e-6), SLOWEST_MOTION));
    if (late || timeScale > this.timeScale) {
      this.timeScale = timeScale;
    }
  }

  /** Without GPU timings it is not known what costs how much, so this feels its way. */
  private guess(waited: number, late: boolean, resizable: boolean): void {
    if (late) {
      this.goodFor = 0;
      this.tileSaving = MOST_TILE_SAVING;
      if (resizable && this.size < this.scales.length - 1) {
        this.size++;
        this.largestGood = this.size;
      } else if (this.interval > 1.1 * (1000 / LOWEST_RATE)) {
        this.timeScale = Math.max(this.timeScale * 0.8, SLOWEST_MOTION);
      }
      return;
    }
    this.goodFor += waited;
    if (this.goodFor < TRY_AGAIN_AFTER) {
      return;
    }
    this.goodFor = 0;
    if (this.timeScale < 1) {
      this.timeScale = Math.min(this.timeScale * 1.25, 1);
    } else if (resizable && this.size > this.largestGood) {
      this.size--;
    }
  }
}

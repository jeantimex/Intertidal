import GUI from 'lil-gui';
import type { Tank } from './tank';

/** Shading can be compared on a paused frame. Growth needs moving water. */
export function foamPanel(foam: Tank['foam'], update: () => void, pause: () => void): void {
  const gui = new GUI({ title: 'Basin foam', width: 278 });
  const look = gui.addFolder('Appearance');
  look.addColor(foam, 'color').name('Bubble color');
  look.add(foam, 'opacity', 0, 1.3, 0.01).name('Film opacity');
  look.add(foam, 'backing', 0, 2, 0.01).name('Foam around bubbles');
  look.add(foam, 'capHeight', 0.12, 0.4, 0.01).name('Large bubble height');
  look.add(foam, 'upperLight', 0, 2, 0.01).name('Upper highlight');
  look.add(foam, 'arcWidth', 0.3, 2, 0.01).name('Highlight width');
  look.add(foam, 'lowerLight', 0, 1, 0.01).name('Lower rim');
  look.add(foam, 'detail', 0, 1.5, 0.01).name('Fine bubbles');

  const growth = gui.addFolder('Growth during playback');
  growth.add(foam, 'stirFoam', 0, 3, 0.05).name('Stir foam');
  growth.add(foam, 'birthRate', 0, 3, 0.05).name('New bubbles');
  growth.add(foam, 'mergeRate', 0, 3, 0.05).name('Merge rate');
  growth.add(foam, 'largeGrowth', 0, 5, 0.05).name('Large bubble growth');
  growth.add(foam, 'wallSpacing', 0.2, 1.5, 0.01).name('Gap (mm)');
  gui.onChange(update);
  gui.add({ pause }, 'pause').name('Pause / resume');
  gui.add({ reset: () => gui.reset() }, 'reset').name('Reset foam settings');
  gui.close();
}

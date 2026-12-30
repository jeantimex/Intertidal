// Basin-only settings, in the order uploaded by Tank.updateFoam.
struct FoamControls {
  birthRate: f32,
  mergeRate: f32,
  largeGrowth: f32,
  wallSpacing: f32,
  opacity: f32,
  upperLight: f32,
  lowerLight: f32,
  detail: f32,
  arcWidth: f32,
  backing: f32,
}

@group(0) @binding(7) var<uniform> controls: FoamControls;

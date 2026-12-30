// In the order uploaded by Sim.upload.
struct FoamControls {
  birthRate: f32,
  mergeRate: f32,
  largeGrowth: f32,
  seedDensity: f32,
}

@group(0) @binding(6) var<uniform> controls: FoamControls;

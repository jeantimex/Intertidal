/*
 * What the earlier passes found out about each pixel, gathered in one place for all views.
 *
 * This file holds the inputs of the final shading, the `Surf` record that shade.wgsl fills in, and two helpers. It
 * has no entry point. A view (beauty.wgsl, clay.wgsl and so on) is a function that turns a `Surf` into a colour.
 */

/// From rock.wgsl: colour of the rock when dry.
@group(0) @binding(1) var dryTexture: texture_2d<f32>;

/// From rock.wgsl: colour of the rock when wet; alpha shifts the wetness at which it shows.
@group(0) @binding(2) var wetTexture: texture_2d<f32>;

/// From rock.wgsl: x grey shade for the Clay view, y ambient occlusion, z 1 where there is rock.
@group(0) @binding(3) var miscTexture: texture_2d<f32>;

/// From rock.wgsl: distance from the eye to the rock along the ray, in metres.
@group(0) @binding(4) var rockDepthTexture: texture_2d<f32>;

/// From waterg.wgsl: normal of the water surface; w is 1 where water is in front, 0 elsewhere.
@group(0) @binding(5) var normalTexture: texture_2d<f32>;

/// From waterg.wgsl: distance to the nearest surface, water or rock, along the ray, in metres.
@group(0) @binding(6) var depthTexture: texture_2d<f32>;

/// From foam.wgsl: r is the coverage of all foam specks added up, alpha the height of the highest tiny bubble.
@group(0) @binding(7) var foamTexture: texture_2d<f32>;

/// The coverage in `foamTexture` at a quarter of the size and blurred: how much foam lies around a pixel.
@group(0) @binding(8) var foamWideTexture: texture_2d<f32>;

/// From domes.wgsl: normal scaled by 1 + collar weight. w is radius in pixels, negative for fine bubbles, 0 for none.
@group(0) @binding(10) var domeTexture: texture_2d<f32>;

/// From volume.wgsl, a coarse 3D grid: r is the amount of bubbles in the water, g how wet the rock is (0 to 1).
@group(0) @binding(9) var volumeTexture: texture_3d<f32>;

/// Amount of bubbles (x) and wetness (y) at a point. A cell of this grid is two solver cells wide.
fn volume_at(p: vec3f) -> vec2f {
  return
    textureSampleLevel(
      volumeTexture,
      linearSampler,
      p / (vec3f(textureDimensions(volumeTexture)) * 2.0 * params.dx),
      0.0,
    ).rg;
}

/// Everything a view needs to know about the visible surface at one pixel. shade.wgsl fills it in.
struct Surf {
  /// The visible point in space, in metres.
  position: vec3f,
  /// Distance from the eye to that point, in metres.
  distance: f32,
  /// Direction of the ray, from the eye into the scene.
  rayDirection: vec3f,
  /// How much of the pixel foam covers, from 0 to 1, visible bubbles included.
  foamOpacity: f32,
  /// Normal of the water surface. Only meaningful where `isWater` is set.
  normal: vec3f,
  /// Amount of foam around the pixel, blurred. It tells thick rafts from single specks.
  foamWide: f32,
  /// Normal of the foam, visible bubbles included. Without foam, the same as `normal`.
  foamNormal: vec3f,
  /// Ambient occlusion of the rock: 0 in crevices, 1 in the open.
  occlusion: f32,
  /// Coordinates of the pixel, for reading the textures of earlier passes.
  pixel: vec2i,
  /// Whether water is the front-most surface.
  isWater: bool,
  /// Whether the point is closer than 30 m. Details are skipped beyond that.
  isNear: bool,
  /// Grey shade of the rock in the Clay view.
  clayShade: f32,
  /// 1 where the ray hits rock, 0 where it does not. Blended at edges.
  hasRock: f32,
  /// Position of the pixel's centre in the picture, in pixels.
  fragCoord: vec2f,
  /// 1 where a larger bubble covers the pixel, less for tiny ones, 0 without one.
  dome: f32,
  /// Opacity of the fine foam alone, without visible bubbles.
  sheetOpacity: f32,
  /// Normal of the fine foam alone.
  sheetNormal: vec3f,
  /// Coverage of the fine bubbles packed against a larger cap.
  collar: f32,
  /// Foam piled up along the ray: the coverage of all specks added up. It can exceed 1.
  foamDensity: f32,
  /// Radius of that larger bubble in metres, 0 without one.
  bubbleRadius: f32,
  /// How far foam is drawn as a film of bubbles, from 0 to 1. 1 where single bubbles can
  /// be told apart. In Inlet never below FAR_FILM where foam is simulated.
  resolved: f32,
  /// 1 where a fine bubble covers the pixel, 0 where water shows between them.
  isCell: f32,
  /// Of that bubble: above 0 on its lit side, below 0 on the other, 0 on top and without one.
  bump: f32,
  /// Of that bubble: 0 on top, growing towards 1 where its wall stands upright.
  rim: f32,
  /// Of that bubble: 0 for the finest ones, which are only seen as white foam, to 1 for one wide enough to look into.
  clear: f32,
  /// Close up: 1 on the closed film of a raft, falling to 0 across its edge.
  film: f32,
  /// Height of the tiny bubble of fine foam at this pixel, 0 in the gaps between them.
  cellHeight: f32,
}

/// Height of the foam above the water at a pixel, in metres. The slope of this height gives foam its normals.
///
/// Three parts add up: the specks at the pixel (up to 1.3 mm), the round top of a single tiny bubble (1.1 mm), and
/// the thickness of the raft around it (up to 7.5 mm). The exponentials level off, so deep piles do not grow without
/// limit. The numbers were tuned by eye.
fn foam_height(pixel: vec2i) -> f32 {
  let clamped = clamp(pixel, vec2i(0), vec2i(view.resolution) - 1);
  let foam = textureLoad(foamTexture, clamped, 0);
  let uv = (vec2f(clamped) + 0.5) / view.resolution;
  return
    0.0013 * (1.0 - exp(-foam.r * 0.55))
      + 0.0011 * foam.a
      + 0.0075 * (1.0 - exp(-textureSampleLevel(foamWideTexture, linearSampler, uv, 0.0).r * 0.30));
}

// How much light is lost where a raised cap meets the film. Four nearby
// samples look for a higher neighbour. The footprint is in millimetres.
fn foam_contact(s: Surf) -> f32 {
  if (!s.isWater || s.foamWide < 0.04 || !s.isNear) {
    return 1.0;
  }
  let offset = clamp(i32(0.0016 / (view.pixelSize * s.distance)), 1, 5);
  let dx = vec2i(offset, 0);
  let steps = array(dx, -dx, dx.yx, -dx.yx);
  var shade = 0.0;
  for (var i = 0; i < 4; i++) {
    let q = clamp(s.pixel + steps[i], vec2i(0), vec2i(view.resolution) - 1);
    let cap = textureLoad(domeTexture, q, 0);
    let height = max(0.0, dot(cap.xyz, s.normal) - dome_sink()) * max(cap.w, 0.0);
    shade += smooth_ramp(0.0, 1.4 * f32(offset), height);
  }
  let lip = s.dome * smooth_ramp(0.78, dome_sink(), dot(s.normal, s.foamNormal));
  return (1.0 - 0.12 * shade * (1.0 - s.dome)) * (1.0 - 0.45 * lip);
}

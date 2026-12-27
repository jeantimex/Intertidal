(function(){let e=document.createElement(`link`).relList;if(e&&e.supports&&e.supports(`modulepreload`))return;for(let e of document.querySelectorAll(`link[rel="modulepreload"]`))t(e);new MutationObserver(e=>{for(let n of e)if(n.type===`childList`)for(let e of n.addedNodes)e.tagName===`LINK`&&e.rel===`modulepreload`&&t(e)}).observe(document,{childList:!0,subtree:!0});function t(e){var t;if(e.ep)return;e.ep=!0;let n=(t={},e.integrity&&(t.integrity=e.integrity),e.referrerPolicy&&(t.referrerPolicy=e.referrerPolicy),t.credentials=e.crossOrigin===`use-credentials`?`include`:e.crossOrigin===`anonymous`?`omit`:`same-origin`,t);fetch(e.href,n).catch(()=>{})}})();var ri=(e,t,n=1)=>[e[0]+t[0]*n,e[1]+t[1]*n,e[2]+t[2]*n],t=(e,t,n)=>Math.min(Math.max(e,t),n),n=Math.PI/180,r=.004,i=12,a=.75,o=[.24,1.35],s=[.55,1.75],c=class e{static HOME={yaw:0,pitch:28*n,distance:1.36,target:[.95,.851,.3615]};goal=structuredClone(e.HOME);current=structuredClone(e.HOME);fov=25*n;eye;forward;right;up;constructor(){this.updateAxes()}home(){this.goal=structuredClone(e.HOME)}orbit(e,n){this.goal.yaw=t(this.goal.yaw-e*r,-.75,a),this.goal.pitch=t(this.goal.pitch+n*r,...o)}zoom(e){this.goal.distance=t(this.goal.distance*e,...s)}update(e){let{goal:t,current:n}=this,r=Math.abs(t.yaw-n.yaw)+Math.abs(t.pitch-n.pitch)+Math.abs(t.distance-n.distance);if(r===0)return!1;let a=r<2e-4,o=a?1:1-Math.exp(-e*i);return n.yaw+=(t.yaw-n.yaw)*o,n.pitch+=(t.pitch-n.pitch)*o,n.distance+=(t.distance-n.distance)*o,a&&(this.current=structuredClone(t)),this.updateAxes(),!0}updateAxes(){let{yaw:e,pitch:t,distance:n,target:r}=this.current,i=Math.cos(t);this.forward=[-Math.sin(e)*i,Math.cos(e)*i,-Math.sin(t)],this.right=[Math.cos(e),Math.sin(e),0],this.up=((e,t)=>[e[1]*t[2]-e[2]*t[1],e[2]*t[0]-e[0]*t[2],e[0]*t[1]-e[1]*t[0]])(this.right,this.forward),this.eye=ri(r,this.forward,-n)}hit(e,t,n,r){let i=Math.tan(this.fov/2),a=ri(ri(this.forward,this.right,e*i*n),this.up,t*i);return a[2]>-.02?null:ri(this.eye,a,(r-this.eye[2])/a[2])}},l=class{readback;busy=!1;constructor(e){this.readback=e.device.createBuffer({label:`census`,size:64,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})}take(e,t,n){if(this.busy)return;this.busy=!0;let{maxParticles:r}=t;return e.copyBufferToBuffer(t.resources.freeSlots,0,this.readback,0,4),e.copyBufferToBuffer(t.resources.drawArgs,0,this.readback,16,48),()=>{this.readback.mapAsync(GPUMapMode.READ).then(()=>{let e=new Uint32Array(this.readback.getMappedRange()),t={water:r-e[0],foam:e[9],spray:e[13]};this.readback.unmap(),this.busy=!1,n(t)},()=>{this.busy=!1})}}},u={};for(let[e,t]of Object.entries(Object.assign({"../shaders/post/blur.wgsl":`override AXIS: u32 = 0u;
override BRIGHT: bool = false;
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var linearSampler: sampler;
@fragment
fn main(@builtin(position) fragCoord: vec4f) -> @location(0) vec4f {
let sourceSize = vec2f(textureDimensions(src));
let pixelStep = select(vec2f(0, 1), vec2f(1, 0), AXIS == 0u) / sourceSize;
var sum = vec4f(0);
var totalWeight = 0.0;
for (var i = -4; i <= 4; i++) {
let weight = exp(-f32(i * i) / 7.0);
sum += textureSampleLevel(src, linearSampler, fragCoord.xy / sourceSize + pixelStep * f32(i), 0.0) * weight;
totalWeight += weight;
}
return sum / totalWeight;
}
@fragment
fn down(@builtin(position) fragCoord: vec4f) -> @location(0) vec4f {
let sourceSize = vec2f(textureDimensions(src));
var sum = vec4f(0);
for (var i = 0; i < 4; i++) {
let average =
textureSampleLevel(
src,
linearSampler,
(fragCoord.xy * 4.0 - 2.0 + vec2f(f32(i & 1), f32(i >> 1)) * 2.0 + 1.0) / sourceSize,
0.0,
);
sum += select(average, max(average - 1.0, vec4f(0)), BRIGHT);
}
return sum * 0.25;
}`,"../shaders/post/post.wgsl":`@group(0) @binding(0) var hdr: texture_2d<f32>;
@group(0) @binding(1) var bloom: texture_2d<f32>;
@group(0) @binding(2) var linearSampler: sampler;
struct Post {
resolution: vec2f,
mode: f32,
split: f32,
slope: f32,
}
@group(0) @binding(3) var<uniform> post: Post;
fn beauty(uv: vec2f) -> bool {
return post.mode == 0.0 || uv.x < post.split + (0.5 - uv.y) * post.slope * post.resolution.y / post.resolution.x;
}
fn tone(linearColor: vec3f, uv: vec2f) -> vec3f {
var color = linearColor;
if (beauty(uv)) {
color *= 1.02;
color = (color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14);
}
return pow(clamp(color, vec3f(0), vec3f(1)), vec3f(1.0 / 2.2));
}
fn screen_color(uv: vec2f) -> vec3f {
return tone(textureSampleLevel(hdr, linearSampler, uv, 0.0).rgb, uv);
}
fn foam_at(uv: vec2f) -> f32 {
return select(0.0, textureSampleLevel(hdr, linearSampler, uv, 0.0).a, beauty(uv));
}
fn luminance(color: vec3f) -> f32 {
return dot(color, vec3f(0.299, 0.587, 0.114));
}
@fragment
fn main(@builtin(position) fragCoord: vec4f) -> @location(0) vec4f {
let uv = fragCoord.xy / post.resolution;
let texel = 1.0 / vec2f(textureDimensions(hdr));
let center = screen_color(uv);
let lumaTopLeft = luminance(screen_color(uv + texel * vec2f(-1, -1)));
let lumaTopRight = luminance(screen_color(uv + texel * vec2f(1, -1)));
let lumaBottomLeft = luminance(screen_color(uv + texel * vec2f(-1, 1)));
let lumaBottomRight = luminance(screen_color(uv + texel * vec2f(1, 1)));
let lumaCenter = luminance(center);
let darkest = min(lumaCenter, min(min(lumaTopLeft, lumaTopRight), min(lumaBottomLeft, lumaBottomRight)));
let brightest = max(lumaCenter, max(max(lumaTopLeft, lumaTopRight), max(lumaBottomLeft, lumaBottomRight)));
var color = center;
if (brightest - darkest > max(0.04, brightest * 0.12)) {
var edgeDirection =
vec2f(
-((lumaTopLeft + lumaTopRight) - (lumaBottomLeft + lumaBottomRight)),
(lumaTopLeft + lumaBottomLeft) - (lumaTopRight + lumaBottomRight),
);
edgeDirection =
clamp(edgeDirection / (min(abs(edgeDirection.x), abs(edgeDirection.y)) + 0.03), vec2f(-6), vec2f(6)) * texel;
let shortBlur =
0.5 * (screen_color(uv + edgeDirection * (1.0 / 3.0 - 0.5)) + screen_color(
uv + edgeDirection * (2.0 / 3.0 - 0.5),
));
let longBlur =
shortBlur * 0.5 + 0.25 * (screen_color(uv - edgeDirection * 0.5) + screen_color(uv + edgeDirection * 0.5));
let lumaLong = luminance(longBlur);
color = mix(center, select(longBlur, shortBlur, lumaLong < darkest || lumaLong > brightest), 0.8);
}
let foam = foam_at(uv);
if (foam > 0.0) {
let surroundings =
0.25 * (screen_color(uv + texel * vec2f(-0.8, 0))
+ screen_color(uv + texel * vec2f(0.8, 0))
+ screen_color(uv + texel * vec2f(0, -0.8))
+ screen_color(uv + texel * vec2f(0, 0.8)));
let upscaling = clamp((post.resolution.x * texel.x - 1.0) * 3.0, 0.0, 1.0);
color =
clamp(
mix(color, center, 0.45 * foam * upscaling) + (center - surroundings) * (mix(0.35, 1.0, upscaling) * foam),
vec3f(0),
vec3f(1),
);
}
if (beauty(uv)) {
color = 1.0 - (1.0 - color) * (1.0 - min(textureSampleLevel(bloom, linearSampler, uv, 0.0).rgb * 0.12, vec3f(1)));
}
let fromCenter = uv - 0.5;
color *= 1.0 - 0.28 * dot(fromCenter, fromCenter);
let dither = fract(sin(dot(fragCoord.xy, vec2f(12.9898, 78.233))) * 43758.5453) - 0.5;
return vec4f(color + dither / 255.0, 1);
}`,"../shaders/rock/bake.wgsl":`struct Slab {
origin: vec3f,
voxel: f32,
size: vec3u,
firstSlice: u32,
}
@group(0) @binding(0) var<uniform> slab: Slab;
@group(0) @binding(1) var<storage, read_write> raw: array<f32>;
@group(0) @binding(2) var<storage, read_write> below: array<f32>;
@group(0) @binding(3) var<storage, read_write> packed: array<u32>;
@compute @workgroup_size(8, 8, 1)
fn rock(@builtin(global_invocation_id) voxelIndex: vec3u) {
raw[(voxelIndex.z * slab.size.y + voxelIndex.y) * slab.size.x + voxelIndex.x] =
rock_field(slab.origin + (vec3f(vec3u(voxelIndex.xy, voxelIndex.z + slab.firstSlice)) + 0.5) * slab.voxel);
}
@compute @workgroup_size(8, 8, 1)
fn settle(@builtin(global_invocation_id) columnPair: vec3u) {
let column = columnPair.y * slab.size.x + columnPair.x * 2u;
let sliceSize = slab.size.x * slab.size.y;
var settled = vec2f(-1.0);
if (slab.firstSlice > 0u) {
settled = vec2f(below[column], below[column + 1u]);
}
for (var slice = 0u; slice < 8u; slice++) {
let index = slice * sliceSize + column;
let shape = vec2f(raw[index], raw[index + 1u]);
settled = select(shape, max(shape, settled), settled > vec2f(0));
packed[index / 2u] = pack2x16float(settled);
}
below[column] = settled.x;
below[column + 1u] = settled.y;
}`,"../shaders/rock/clearance.wgsl":`struct Slab {
origin: vec3f,
voxel: f32,
size: vec3u,
firstSlice: u32,
}
@group(0) @binding(0) var<uniform> slab: Slab;
@group(0) @binding(1) var rockTexture: texture_3d<f32>;
@group(0) @binding(2) var<storage, read_write> src: array<f32>;
@group(0) @binding(3) var<storage, read_write> dst: array<f32>;
@group(0) @binding(4) var<storage, read_write> packed: array<u32>;
override STRIDE: i32 = 1;
override SIDE: f32 = 1.0;
fn cell_index(cell: vec3i, gridSize: vec3i) -> u32 {
return u32((cell.z * gridSize.y + cell.y) * gridSize.x + cell.x);
}
@compute @workgroup_size(4, 4, 4)
fn seed(@builtin(global_invocation_id) id: vec3u) {
let cell = vec3i(id);
let gridSize = vec3i(slab.size / 2u);
if (any(cell >= gridSize)) {
return;
}
var closest = 1e3;
for (var i = 0; i < 8; i++) {
closest = min(closest, SIDE * textureLoad(rockTexture, cell * 2 + vec3i(i & 1, (i >> 1u) & 1, i >> 2u), 0).r);
}
dst[cell_index(cell, gridSize)] = max(closest, 0.0);
}
@compute @workgroup_size(4, 4, 4)
fn spread(@builtin(global_invocation_id) id: vec3u) {
let cell = vec3i(id);
let gridSize = vec3i(slab.size / 2u);
if (any(cell >= gridSize)) {
return;
}
var closest = src[cell_index(cell, gridSize)];
for (var i = 0; i < 27; i++) {
let offset = (vec3i(i % 3, (i / 3) % 3, i / 9) - 1) * STRIDE;
let neighbour = cell + offset;
if (any(neighbour < vec3i(0)) || any(neighbour >= gridSize)) {
continue;
}
closest = min(closest, src[cell_index(neighbour, gridSize)] + length(vec3f(offset)) * 2.0 * slab.voxel);
}
dst[cell_index(cell, gridSize)] = closest;
}
fn capped(voxelIndex: vec3i, gridSize: vec3i) -> f32 {
let baked = SIDE * textureLoad(rockTexture, voxelIndex, 0).r;
return SIDE * min(baked, src[cell_index(voxelIndex / 2, gridSize)] + 3.5 * slab.voxel);
}
@compute @workgroup_size(8, 8, 1)
fn limit(@builtin(global_invocation_id) id: vec3u) {
let voxelIndex = vec3i(i32(id.x) * 2, i32(id.y), i32(id.z + slab.firstSlice));
let gridSize = vec3i(slab.size / 2u);
packed[(id.z * slab.size.y + id.y) * (slab.size.x / 2u) + id.x] =
pack2x16float(vec2f(capped(voxelIndex, gridSize), capped(voxelIndex + vec3i(1, 0, 0), gridSize)));
}`,"../shaders/rock/rock.wgsl":`@group(0) @binding(0) var previousDry: texture_2d<f32>;
@group(0) @binding(1) var previousWet: texture_2d<f32>;
@group(0) @binding(2) var previousMisc: texture_2d<f32>;
@group(0) @binding(3) var previousDepth: texture_2d<f32>;
@group(0) @binding(4) var previousNormals: texture_2d<f32>;
struct Out {
@location(0) dry: vec4f,
@location(1) wet: vec4f,
@location(2) misc: vec4f,
@location(3) rayDistance: vec4f,
}
const TETRAHEDRON = array(vec3f(1, -1, -1), vec3f(-1, -1, 1), vec3f(-1, 1, -1), vec3f(1, 1, 1));
const AXES = array(vec3f(1, 0, 0), vec3f(0, 1, 0), vec3f(0, 0, 1));
fn rock_grain(p: vec3f) -> f32 {
return 0.6 * noise(p * 700.0) + 0.55 * noise(p * 1500.0);
}
fn sample_sharp(source: texture_2d<f32>, pixelPosition: vec2f) -> vec4f {
let center = floor(pixelPosition - 0.5) + 0.5;
let f = pixelPosition - center;
let w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
let w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
let w2 = f * (0.5 + f * (2.0 - 1.5 * f));
let w3 = f * f * (-0.5 + 0.5 * f);
let middleWeight = w1 + w2;
let first = (center - 1.0) / view.resolution;
let middle = (center + w2 / middleWeight) / view.resolution;
let last = (center + 2.0) / view.resolution;
let sum =
textureSampleLevel(source, linearSampler, middle, 0.0) * middleWeight.x * middleWeight.y
+ textureSampleLevel(source, linearSampler, vec2f(first.x, middle.y), 0.0) * w0.x * middleWeight.y
+ textureSampleLevel(source, linearSampler, vec2f(last.x, middle.y), 0.0) * w3.x * middleWeight.y
+ textureSampleLevel(source, linearSampler, vec2f(middle.x, first.y), 0.0) * middleWeight.x * w0.y
+ textureSampleLevel(source, linearSampler, vec2f(middle.x, last.y), 0.0) * middleWeight.x * w3.y;
return sum / (middleWeight.x * middleWeight.y + (w0.x + w3.x) * middleWeight.y + middleWeight.x * (w0.y + w3.y));
}
fn my_turn(pixel: vec2i) -> bool {
let tile = vec2u(pixel) / 16u;
let turn = (tile.x & 1u) + 2u * ((tile.x + tile.y) & 1u) + 4u * (((tile.x >> 1u) + (tile.y >> 1u)) & 1u);
return turn == u32(view.tilePhase);
}
fn carried_t(pixel: vec2i, direction: vec3f) -> f32 {
var guess = textureLoad(previousDepth, pixel, 0).r;
if (guess > 1e3) {
return 0.0;
}
for (var i = 0; i < 6; i++) {
let fromPreviousEye = view.eye + direction * guess - view.prevEye;
let depth = dot(fromPreviousEye, view.prevForward);
if (depth < 0.05) {
return 0.0;
}
let previousPixel =
vec2f(dot(fromPreviousEye, view.prevRight), -dot(fromPreviousEye, view.prevUp)) / (depth * view.pixelSize)
+ view.resolution * 0.5
- 0.5;
if (any(previousPixel < vec2f(1)) || any(previousPixel > view.resolution - 3.0)) {
return 0.0;
}
let corner = vec2i(previousPixel);
let f = fract(previousPixel);
let around =
vec4f(
textureLoad(previousDepth, corner, 0).r,
textureLoad(previousDepth, corner + vec2i(1, 0), 0).r,
textureLoad(previousDepth, corner + vec2i(0, 1), 0).r,
textureLoad(previousDepth, corner + 1, 0).r,
);
let nearest = min(min(around.x, around.y), min(around.z, around.w));
let farthest = max(max(around.x, around.y), max(around.z, around.w));
var stored = mix(mix(around.x, around.y, f.x), mix(around.z, around.w, f.x), f.y);
var samplePixel = previousPixel;
if (farthest - nearest > 0.015 * nearest) {
let offset = select(vec2i(0), vec2i(1), f > vec2f(0.5));
stored = around[offset.x + 2 * offset.y];
if (stored > 1e3) {
return 0.0;
}
samplePixel = vec2f(corner + offset);
}
let screenPosition = (samplePixel + 0.5 - view.resolution * 0.5) * view.pixelSize;
let surfacePoint =
view.prevEye + normalize(
view.prevForward + view.prevRight * screenPosition.x - view.prevUp * screenPosition.y,
) * stored;
let along = dot(surfacePoint - view.eye, direction);
let miss = length(surfacePoint - view.eye - direction * along);
guess = along;
if (miss < 0.75 * view.pixelSize * along) {
return guess;
}
}
return 0.0;
}
fn in_sight(direction: vec3f, startDistance: f32, targetDistance: f32) -> bool {
var travelled = startDistance;
let end = targetDistance - 0.02;
for (var i = 0; i < 48; i++) {
if (travelled >= end) {
return true;
}
let gap = rock_distance(view.eye + direction * travelled);
if (gap < -0.002) {
return false;
}
travelled += max(gap, 0.004);
}
return false;
}
@fragment
fn main(@builtin(position) fragCoord: vec4f) -> Out {
let pixel = vec2i(fragCoord.xy);
let rayDirection = pixel_ray(fragCoord.xy + view.jitter);
var out: Out;
let samples = view.samples;
let isMyTurn = my_turn(pixel) && (samples > 0.0 || textureLoad(previousNormals, pixel, 0).w < 0.5);
if (samples > 0.0 && !isMyTurn) {
return
Out(
textureLoad(previousDry, pixel, 0),
textureLoad(previousWet, pixel, 0),
textureLoad(previousMisc, pixel, 0),
textureLoad(previousDepth, pixel, 0),
);
}
var rayDistance = 1e4;
var roughness = 0.0;
let boxRange = ray_box(view.eye, safe_inverse(rayDirection), ROCK_ORIGIN + 0.004, ROCK_ORIGIN + ROCK_SIZE - 0.004);
if (samples == 0.0 && !isMyTurn && view.history > 0.0) {
let carried = carried_t(pixel, rayDirection);
if (carried > 0.0 && in_sight(rayDirection, max(boxRange.x, 0.05), carried)) {
rayDistance = carried;
}
}
if (rayDistance > 1e3 && boxRange.y > max(boxRange.x, 0.0)) {
var travelled = max(boxRange.x, 0.05);
var hasRoughness = false;
var i = 0;
for (; i < 190 && travelled < boxRange.y; i++) {
let p = view.eye + rayDirection * travelled;
let coarseDistance = rock_distance(p);
if (coarseDistance > 0.015) {
travelled += (coarseDistance - 0.012) * 0.75;
continue;
}
if (!hasRoughness) {
roughness = rough_mask(p);
hasRoughness = true;
}
let fineDistance = coarseDistance - rock_detail(p, roughness);
if (fineDistance < 0.35 * view.pixelSize * travelled) {
rayDistance = travelled;
break;
}
travelled += max(fineDistance * 0.5, 0.0004);
}
if (i == 190) {
rayDistance = travelled;
}
}
var hasPrevious = false;
var previous: Out;
if (samples == 0.0 && view.history > 0.0 && rayDistance < 1e3) {
let fromPreviousEye = view.eye + rayDirection * rayDistance - view.prevEye;
let depth = dot(fromPreviousEye, view.prevForward);
let previousPixel =
vec2f(
dot(fromPreviousEye, view.prevRight),
-dot(fromPreviousEye, view.prevUp),
) / (depth * view.pixelSize) + view.resolution * 0.5;
if (depth > 0.05 && all(previousPixel > vec2f(1)) && all(previousPixel < view.resolution - 1.0)) {
let previousDistance = length(fromPreviousEye);
if (abs(textureLoad(previousDepth, vec2i(previousPixel), 0).r - previousDistance) < 0.025 * previousDistance) {
hasPrevious = true;
previous =
Out(
max(sample_sharp(previousDry, previousPixel), vec4f(0)),
sample_sharp(previousWet, previousPixel),
textureSampleLevel(previousMisc, linearSampler, previousPixel / view.resolution, 0.0),
vec4f(rayDistance, 0, 0, 1),
);
previous.wet = vec4f(max(previous.wet.rgb, vec3f(0)), previous.wet.a);
if (!isMyTurn) {
return previous;
}
}
}
}
var dry = vec3f(0);
var wet = vec3f(0);
var wetnessOffset = 0.0;
var clayShade = 0.13;
var occlusion = 1.0;
if (rayDistance < 1e3) {
let p = view.eye + rayDirection * rayDistance;
let spacing = max(0.0006, view.pixelSize * rayDistance * 0.8);
roughness = rough_mask(p);
var gradient = vec3f(0);
var normal = vec3f(0);
var cavity = 1.0;
var reliefShadow = 1.0;
var reliefOcclusion = 0.0;
for (var i = 0; i < 19; i++) {
var samplePoint = p;
var reach = 0.0;
if (i < 4) {
samplePoint = p + TETRAHEDRON[i] * spacing;
} else if (i == 4) {
normal = normalize(gradient);
} else if (i < 15) {
let nth = i - 4;
reach = 0.0003 * f32(nth * nth) + 0.0012;
samplePoint = p + normal * 0.0012 + view.sunDirection * reach;
} else {
let nth = i - 14;
reach = 0.0035 * f32(nth * nth) * 0.5 + 0.001;
samplePoint = p + normal * reach;
}
let relief = rock_detail(samplePoint, roughness);
if (i < 4) {
gradient += TETRAHEDRON[i] * (rock_distance_smooth(samplePoint) - relief);
} else if (i == 4) {
cavity = clamp(0.80 + 55.0 * relief, 0.25, 1.0);
} else if (i < 15) {
reliefShadow = min(reliefShadow, 0.55 + 9.0 * (rock_distance(samplePoint) - relief) / reach);
} else {
reliefOcclusion += max(reach - (rock_distance(samplePoint) - relief), 0.0) / reach;
}
}
let coarseNormal = rock_normal(p, 0.007);
let grainSpacing = max(view.pixelSize * rayDistance, 0.0003);
let grainHere = rock_grain(p);
var grainSlope = vec3f(0);
for (var i = 0; i < 3; i++) {
grainSlope += AXES[i] * (rock_grain(p + AXES[i] * grainSpacing) - grainHere);
}
let grainNormal =
normalize(
normal - (grainSlope - normal * dot(grainSlope, normal)) * (0.0009 / grainSpacing) * mix(0.6, 0.85, roughness),
);
let toEye = -rayDirection;
occlusion =
rock_ao(p + coarseNormal * 0.004, coarseNormal) * cavity * clamp(1.12 - 0.36 * reliefOcclusion, 0.12, 1.0);
let sunVisibility = rock_shadow(p + coarseNormal * 0.010) * clamp(reliefShadow, 0.0, 1.0);
let albedo = rock_albedo(p, roughness) * (1.0 + 0.3 * noise(p * 800.0));
let diffuseLight =
ambient_light(grainNormal) * occlusion + view.sunColor * (max(
dot(grainNormal, view.sunDirection),
0.0,
) * sunVisibility);
dry =
albedo * 0.52 * diffuseLight + view.sunColor * (sunVisibility
* ggx(grainNormal, toEye, view.sunDirection, 0.55)
* 0.035);
let filmNormal = normalize(normal * 0.2 + grainNormal * 0.8);
let reflected = reflect(rayDirection, filmNormal);
wet =
albedo * 0.22 * diffuseLight + sky_color(reflected) * (schlick(dot(filmNormal, toEye), 0.022)
* occlusion
* smooth_ramp(-0.25, 0.35, dot(reflected, normal))
* 0.6);
let facetPosition = p * 430.0 + vec3f(noise(p * 300.0), noise(p * 300.0 + 9.0), noise(p * 300.0 + 19.0)) * 0.9;
let facetCell = vec3i(floor(facetPosition));
let facetHash = hash3(facetCell.x, facetCell.y, facetCell.z);
let facetTilt =
vec3f(vec3u(facetHash & 1023u, (facetHash >> 10u) & 1023u, (facetHash >> 20u) & 1023u)) / 511.5 - 1.0;
let facetNormal = normalize(normal * 0.8 + grainNormal * 0.2 + facetTilt * 0.45);
let fresnel = schlick(dot(normalize(toEye + view.sunDirection), toEye), 0.025);
wet +=
min(
view.sunColor * (max(sunVisibility, 0.55)
* smooth_ramp(-0.25, 0.35, noise(p * 21.0))
* (ggx(facetNormal, toEye, view.sunDirection, 0.05) * 0.9 + ggx(
filmNormal,
toEye,
view.sunDirection,
0.25,
) * 0.14)
* fresnel),
vec3f(9),
);
wetnessOffset = 0.22 * noise(p * 38.0) + 0.10 * noise(p * 120.0);
let clayNormal = normalize(normal * 0.7 + grainNormal * 0.3);
clayShade =
mix(0.165, 0.085, roughness)
* occlusion
* (0.50 + 0.22 * clayNormal.z + 0.62 * max(dot(clayNormal, normalize(vec3f(-0.55, -0.25, 0.80))), 0.0));
} else {
dry = backdrop(rayDirection);
wet = dry;
}
out.dry = vec4f(dry, 1);
out.wet = vec4f(wet, wetnessOffset);
out.misc = vec4f(clayShade, occlusion, select(0.0, 1.0, rayDistance < 1e3), 1);
out.rayDistance = vec4f(rayDistance, 0, 0, 1);
if (hasPrevious) {
let newWeight = 0.5;
out.dry = mix(previous.dry, out.dry, newWeight);
out.wet = mix(previous.wet, vec4f(min(out.wet.rgb, vec3f(3)), out.wet.a), newWeight);
out.misc = mix(previous.misc, out.misc, newWeight);
}
let oldDistance = textureLoad(previousDepth, pixel, 0).r;
if (samples == 1.0 && abs(oldDistance - rayDistance) > 0.02 * min(oldDistance, rayDistance)) {
return out;
}
if (samples > 0.0) {
let newWeight = 1.0 / (samples + 1.0 + view.history);
out.dry = mix(textureLoad(previousDry, pixel, 0), out.dry, newWeight);
out.wet = mix(textureLoad(previousWet, pixel, 0), out.wet, newWeight);
out.misc = mix(textureLoad(previousMisc, pixel, 0), out.misc, newWeight);
out.rayDistance = textureLoad(previousDepth, pixel, 0);
}
return out;
}`,"../shaders/rock/rockbox.wgsl":`const ROCK_ORIGIN = vec3f(-0.92, -0.30, 0.0);
const ROCK_SIZE = vec3f(3.84, 3.60, 0.96);`,"../shaders/rock/rockfield.wgsl":`@group(1) @binding(2) var rockTexture: texture_3d<f32>;
fn rock_distance(p: vec3f) -> f32 {
return textureSampleLevel(rockTexture, linearSampler, (p - ROCK_ORIGIN) / ROCK_SIZE, 0.0).r;
}
fn rock_distance_smooth(p: vec3f) -> f32 {
let textureSize = vec3f(textureDimensions(rockTexture));
let voxelPosition = (p - ROCK_ORIGIN) / ROCK_SIZE * textureSize - 0.5;
let voxelIndex = floor(voxelPosition);
let f = voxelPosition - voxelIndex;
let f2 = f * f;
let f3 = f2 * f;
let u = 1.0 - f;
let w0 = u * u * u / 6.0;
let w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
let w3 = f3 / 6.0;
let lowerWeight = w0 + w1;
let upperWeight = 1.0 - lowerWeight;
let lowerCoord = (voxelIndex - 0.5 + w1 / lowerWeight) / textureSize;
let upperCoord = (voxelIndex + 1.5 + w3 / upperWeight) / textureSize;
var sum = 0.0;
for (var corner = 0u; corner < 8u; corner++) {
let isUpper = vec3<bool>((corner & 1u) != 0u, (corner & 2u) != 0u, (corner & 4u) != 0u);
let weight = select(lowerWeight, upperWeight, isUpper);
sum +=
weight.x
* weight.y
* weight.z
* textureSampleLevel(rockTexture, linearSampler, select(lowerCoord, upperCoord, isUpper), 0.0).r;
}
return sum;
}
fn rock_normal(p: vec3f, spacing: f32) -> vec3f {
let e = vec2f(1, -1);
return
normalize(
e.xyy * rock_distance(p + e.xyy * spacing)
+ e.yyx * rock_distance(p + e.yyx * spacing)
+ e.yxy * rock_distance(p + e.yxy * spacing)
+ e.xxx * rock_distance(p + e.xxx * spacing),
);
}
fn rock_hit_coarse(origin: vec3f, direction: vec3f, minDistance: f32, maxDistance: f32) -> f32 {
let boxRange = ray_box(origin, safe_inverse(direction), ROCK_ORIGIN + 0.004, ROCK_ORIGIN + ROCK_SIZE - 0.004);
var t = max(minDistance, boxRange.x);
let end = min(maxDistance, boxRange.y);
for (var i = 0; i < 56 && t < end; i++) {
let gap = rock_distance(origin + direction * t);
if (gap < 0.0004) {
return t;
}
t += max(gap * 0.8, 0.0025);
}
return maxDistance;
}
fn rock_shadow(p: vec3f) -> f32 {
var t = 0.008;
var light = 1.0;
for (var i = 0; i < 40 && t < 1.0; i++) {
let position = p + view.sunDirection * t;
if (position.z > 0.95) {
break;
}
let gap = rock_distance(position);
light = min(light, gap * 26.0 / t);
if (light < 0.01) {
return 0.0;
}
t += clamp(gap * 0.8, 0.004, 0.06);
}
return clamp(light, 0.0, 1.0);
}
fn rock_ao(p: vec3f, normal: vec3f) -> f32 {
var occlusion = 0.0;
var weight = 1.0;
for (var i = 1; i < 6; i++) {
let height = 0.012 * f32(i * i) * 0.45;
occlusion += weight * max(height - rock_distance(p + normal * height), 0.0) / height;
weight *= 0.75;
}
return clamp(1.0 - 0.33 * occlusion, 0.0, 1.0);
}
fn rock_albedo(p: vec3f, roughness: f32) -> vec3f {
let patches = fbm(p * 11.0 + 2.0, 3);
let grain = fbm(p * 60.0, 2);
let slabColor =
mix(vec3f(0.050, 0.056, 0.072), vec3f(0.096, 0.103, 0.122), smooth_ramp(-0.3, 0.4, patches + 0.5 * grain));
let crustColor =
mix(vec3f(0.020, 0.021, 0.023), vec3f(0.052, 0.050, 0.043), smooth_ramp(-0.1, 0.5, grain + 0.4 * patches));
return
mix(
mix(slabColor, crustColor, roughness),
vec3f(0.095, 0.068, 0.045),
0.35 * smooth_ramp(0.25, 0.5, fbm(p * 7.0 + 30.0, 2)),
);
}
fn rock_color_coarse(p: vec3f) -> vec3f {
let normal = rock_normal(p, 0.006);
let roughness = smooth_ramp(-0.12, 0.16, fbm(p * vec3f(3.2, 4.6, 6.0) + vec3f(7, 1, 3), 3));
let albedo = rock_albedo(p, roughness) * (0.75 + 0.35 * noise(p * 95.0));
return
albedo * 0.75 * (ambient_light(normal) * 0.55 + view.sunColor * (max(dot(normal, view.sunDirection), 0.0) * 0.25));
}`,"../shaders/rock/terrain.wgsl":`var<private> LEFT_ROCK: array<vec2f, 13> =
array(
vec2f(-1.5, -1.5),
vec2f(0.56, -1.5),
vec2f(0.62, 0.15),
vec2f(0.70, 0.40),
vec2f(0.84, 0.50),
vec2f(0.905, 0.69),
vec2f(0.87, 0.88),
vec2f(0.77, 1.04),
vec2f(0.63, 1.24),
vec2f(0.46, 1.5),
vec2f(0.3, 2.0),
vec2f(0.2, 3.6),
vec2f(-1.5, 3.6),
);
var<private> MIDDLE_ROCK: array<vec2f, 10> =
array(
vec2f(1.05, 0.81),
vec2f(1.16, 0.92),
vec2f(1.215, 1.15),
vec2f(1.28, 1.5),
vec2f(1.4, 3.6),
vec2f(0.4, 3.6),
vec2f(0.48, 1.85),
vec2f(0.70, 1.42),
vec2f(0.86, 1.13),
vec2f(0.95, 0.95),
);
var<private> BACK_ROCK: array<vec2f, 8> =
array(
vec2f(1.1, 1.22),
vec2f(1.3, 1.13),
vec2f(1.45, 1.17),
vec2f(1.62, 1.11),
vec2f(1.85, 1.18),
vec2f(3.5, 1.10),
vec2f(3.5, 3.6),
vec2f(1.1, 3.6),
);
fn polygon_edge(p: vec2f, start: vec2f, end: vec2f, accumulator: ptr<function, vec2f>) {
let along = end - start;
let toPoint = p - start;
let nearest = toPoint - along * clamp(dot(toPoint, along) / dot(along, along), 0.0, 1.0);
(*accumulator).x = min((*accumulator).x, dot(nearest, nearest));
if ((start.y > p.y) != (end.y > p.y) && p.x < along.x * toPoint.y / along.y + start.x) {
(*accumulator).y = -(*accumulator).y;
}
}
fn left_rock_distance(p: vec2f) -> f32 {
var accumulator = vec2f(1e9, -1.0);
for (var i = 0; i < 13; i++) {
polygon_edge(p, LEFT_ROCK[i], LEFT_ROCK[(i + 12) % 13], &accumulator);
}
return accumulator.y * sqrt(accumulator.x);
}
fn middle_rock_distance(p: vec2f) -> f32 {
var accumulator = vec2f(1e9, -1.0);
for (var i = 0; i < 10; i++) {
polygon_edge(p, MIDDLE_ROCK[i], MIDDLE_ROCK[(i + 9) % 10], &accumulator);
}
return accumulator.y * sqrt(accumulator.x);
}
fn back_rock_distance(p: vec2f) -> f32 {
var accumulator = vec2f(1e9, -1.0);
for (var i = 0; i < 8; i++) {
polygon_edge(p, BACK_ROCK[i], BACK_ROCK[(i + 7) % 8], &accumulator);
}
return accumulator.y * sqrt(accumulator.x);
}
fn smooth_max(a: f32, b: f32, radius: f32) -> f32 {
let blend = max(radius - abs(a - b), 0.0) / radius;
return max(a, b) + blend * blend * radius * 0.25;
}
fn terrain_height(p0: vec2f) -> f32 {
let noisePosition = vec3f(p0 * 4.5, 3.7);
let p = p0 + 0.035 * vec2f(noise(noisePosition), noise(noisePosition + vec3f(31, 7, 0)));
let leftInside = left_rock_distance(p);
let middleInside = middle_rock_distance(p);
let backInside = back_rock_distance(p);
var bed = 0.06 + 0.13 * smooth_ramp(-0.7, 0.0, max(max(leftInside, middleInside), backInside));
bed +=
0.34 * smooth_ramp(1.0, 1.75, p.y + (0.9 - p.x) * 0.35) * smooth_ramp(1.3, 1.0, p.x) + 0.03 * noise(
vec3f(p * 6.0, 1.0),
);
let leftTop =
0.525
+ 0.03 * smooth_ramp(0.75, 0.35, p.y)
+ 0.22 * smooth_ramp(0.0, 0.75, leftInside)
+ 0.05 * noise(vec3f(p.x * 3.0, p.y * 5.0, 9.0));
let middleTop = 0.50 + 0.20 * smooth_ramp(0.0, 0.55, middleInside) + 0.05 * smooth_ramp(1.0, 2.2, p.y);
let backTop =
0.450
+ 0.05 * smooth_ramp(0.05, 0.12, backInside)
+ 0.12 * smooth_ramp(0.2, 0.75, backInside)
+ 0.03 * noise(vec3f(p * 5.0, 4.0));
let leftHeight = mix(bed, leftTop, smooth_ramp(-0.085, 0.085 * 0.55, leftInside));
let middleHeight = mix(bed, middleTop, smooth_ramp(-0.060, 0.033, middleInside));
let backHeight = mix(bed, backTop, smooth_ramp(-0.055, 0.03, backInside));
return smooth_max(smooth_max(leftHeight, middleHeight, 0.03), backHeight, 0.03);
}
fn rough_mask(p: vec3f) -> f32 {
return smooth_ramp(-0.12, 0.16, fbm(p * vec3f(3.2, 4.6, 6.0) + vec3f(7, 1, 3), 4));
}
fn strata(q: vec3f, thickness: f32, amplitude: f32, seed: i32) -> f32 {
let layerPosition = dot(q, vec3f(0.27, -0.33, 0.905)) / thickness + 0.9 * noise(q * 3.5 + f32(seed));
let layer = floor(layerPosition);
let fraction = layerPosition - layer;
let thisLayer = f32(hash3(i32(layer), seed, 5) >> 8u) / 16777216.0 - 0.5;
let nextLayer = f32(hash3(i32(layer) + 1, seed, 5) >> 8u) / 16777216.0 - 0.5;
return
amplitude * mix(thisLayer, nextLayer, smooth_ramp(0.80, 1.0, fraction)) - amplitude
* 0.35
* smooth_ramp(0.12, 0.0, min(fraction, 1.0 - fraction));
}
fn ledges(q: vec3f) -> f32 {
let layerPosition =
dot(q, vec3f(0.27, -0.33, 0.905)) / 0.055 + 1.6 * noise(q * 4.0 + 3.0) + 0.5 * noise(q * 11.0 + 8.0);
let layer = floor(layerPosition);
let thisLayer = f32(hash3(i32(layer), 3, 5) >> 8u) / 16777216.0 - 0.5;
let nextLayer = f32(hash3(i32(layer) + 1, 3, 5) >> 8u) / 16777216.0 - 0.5;
return
0.024
* mix(thisLayer, nextLayer, smooth_ramp(0.35, 1.0, layerPosition - layer))
* smooth_ramp(-0.35, 0.25, noise(q * 6.0 + 21.0));
}
fn warp(p: vec3f) -> vec3f {
return p + vec3f(noise(p * 9.0), noise(p * 9.0 + 40.0), noise(p * 9.0 + 80.0)) * 0.018;
}
fn rock_field(p: vec3f) -> f32 {
let spacing = 0.004;
let height = terrain_height(p.xy);
let slope =
vec2f(
terrain_height(p.xy + vec2f(spacing, 0)) - height,
terrain_height(p.xy + vec2f(0, spacing)) - height,
) / spacing;
let groundDistance = (p.z - height) / sqrt(1.0 + dot(slope, slope));
if (abs(groundDistance) > 0.09) {
return groundDistance - 0.045 * sign(groundDistance);
}
let q = warp(p);
return groundDistance - 0.050 * fbm(p * 5.0, 3) - ledges(q) - 0.014 * (ridged(q * vec3f(14, 17, 26), 3) - 0.35);
}
fn rock_detail(p: vec3f, roughness: f32) -> f32 {
let q = warp(p);
let layerMask = smooth_ramp(0.0, 0.45, noise(p * 8.0 + 60.0));
var relief = strata(q + 0.006 * noise(p * 45.0), 0.0105, 0.0060, 11) * 0.5 * layerMask + 0.0040 * fbm(p * 42.0, 3);
relief += mix(0.0034, 0.0110, roughness) * (ridged(q * vec3f(58, 66, 90), 3) - 0.32);
relief += mix(0.0022, 0.0042, roughness) * (ridged(p * vec3f(170, 190, 240), 2) - 0.3) + 0.0018 * fbm(p * 110.0, 3);
let crack = abs(noise(q * vec3f(3.5, 6.0, 21.0) + 11.0));
let crackMask = smooth_ramp(-0.05, 0.25, noise(p * 13.0 + 4.0));
return relief - 0.0025 * crackMask * smooth_ramp(0.030, 0.0, crack);
}`,"../shaders/shared/common.wgsl":`struct Params {
gridSize: vec3u,
maxParticles: u32,
surfaceSize: vec3u,
maxWhitewater: u32,
volumeSize: vec3u,
stepIndex: u32,
foamMapSize: vec2u,
foamMapCell: f32,
dx: f32,
dt: f32,
invDx: f32,
voxel: f32,
time: f32,
swell: vec4f,
pointer: vec4f,
push: vec4f,
surge: array<vec4f, 8>,
chopWaves: array<vec4f, 12>,
chopState: array<vec4f, 12>,
seaFoam: f32,
sprayShare: f32,
shearLimit: f32,
speedLimit: f32,
foamLife: f32,
foamSpread: f32,
bubbleLife: f32,
bubbleRise: f32,
sprayDrag: f32,
apic: f32,
cohesion: f32,
calm: f32,
bubbleSize: f32,
}
const DOMAIN = vec3f(2.076, 1.74, 0.876);
const SEA_LEVEL = 0.34;
const PARTICLES_PER_CELL = 8.0;
fn hash3(x: i32, y: i32, z: i32) -> u32 {
var h = (bitcast<u32>(x) * 0x8da6b343u) ^ (bitcast<u32>(y) * 0xd8163841u) ^ (bitcast<u32>(z) * 0xcb1ab31fu);
h ^= h >> 15u;
h *= 0x2c1b3c6du;
h ^= h >> 12u;
h *= 0x297a2d39u;
return h ^ (h >> 15u);
}
fn hash1(x: u32) -> f32 {
return f32(hash3(bitcast<i32>(x), 71, 13) >> 8u) / 16777216.0;
}
fn lattice_gradient(hash: u32, offset: vec3f) -> f32 {
return dot(vec3f(vec3u(hash & 1023u, (hash >> 10u) & 1023u, (hash >> 20u) & 1023u)) * (2.0 / 1023.0) - 1.0, offset);
}
fn noise(p: vec3f) -> f32 {
let base = floor(p);
let corner = vec3i(base);
let f = p - base;
let fade = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
let y0z0 =
mix(
lattice_gradient(hash3(corner.x, corner.y, corner.z), f),
lattice_gradient(hash3(corner.x + 1, corner.y, corner.z), f - vec3f(1, 0, 0)),
fade.x,
);
let y1z0 =
mix(
lattice_gradient(hash3(corner.x, corner.y + 1, corner.z), f - vec3f(0, 1, 0)),
lattice_gradient(hash3(corner.x + 1, corner.y + 1, corner.z), f - vec3f(1, 1, 0)),
fade.x,
);
let y0z1 =
mix(
lattice_gradient(hash3(corner.x, corner.y, corner.z + 1), f - vec3f(0, 0, 1)),
lattice_gradient(hash3(corner.x + 1, corner.y, corner.z + 1), f - vec3f(1, 0, 1)),
fade.x,
);
let y1z1 =
mix(
lattice_gradient(hash3(corner.x, corner.y + 1, corner.z + 1), f - vec3f(0, 1, 1)),
lattice_gradient(hash3(corner.x + 1, corner.y + 1, corner.z + 1), f - vec3f(1, 1, 1)),
fade.x,
);
return 1.5 * mix(mix(y0z0, y1z0, fade.y), mix(y0z1, y1z1, fade.y), fade.z);
}
fn fbm(p0: vec3f, octaves: i32) -> f32 {
var p = p0;
var amplitude = 0.5;
var sum = 0.0;
for (var i = 0; i < octaves; i++) {
sum += amplitude * noise(p);
p = p * 2.03 + vec3f(17.3, 5.1, 9.7);
amplitude *= 0.5;
}
return sum;
}
fn ridged(p0: vec3f, octaves: i32) -> f32 {
var p = p0;
var amplitude = 0.5;
var sum = 0.0;
var previous = 1.0;
for (var i = 0; i < octaves; i++) {
var ridge = 1.0 - min(abs(noise(p) * 1.4), 1.0);
ridge *= ridge;
sum += amplitude * ridge * previous;
previous = ridge;
p = p * 2.11 + vec3f(3.3, 15.1, 7.7);
amplitude *= 0.55;
}
return sum;
}
fn smooth_ramp(a: f32, b: f32, x: f32) -> f32 {
let t = clamp((x - a) / (b - a), 0.0, 1.0);
return t * t * (3.0 - 2.0 * t);
}`,"../shaders/shared/fullscreen.wgsl":`@vertex
fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
return vec4f(f32((i << 1u) & 2u) * 2.0 - 1.0, f32(i & 2u) * 2.0 - 1.0, 0, 1);
}`,"../shaders/shared/view.wgsl":`struct View {
eye: vec3f,
time: f32,
forward: vec3f,
mode: f32,
right: vec3f,
pixelSize: f32,
up: vec3f,
samples: f32,
resolution: vec2f,
jitter: vec2f,
foamRadius: f32,
dropScale: f32,
split: f32,
splitSlope: f32,
prevEye: vec3f,
history: f32,
prevForward: vec3f,
tilePhase: f32,
prevRight: vec3f,
pad1: f32,
prevUp: vec3f,
pad2: f32,
scatter: vec3f,
rippleStrength: f32,
absorb: vec3f,
reflectivity: f32,
foamTint: vec3f,
foamCover: f32,
paleTint: vec3f,
bubbleBrightness: f32,
sunDirection: vec3f,
pad3: f32,
sunColor: vec3f,
pad4: f32,
skyLight: vec3f,
pad5: f32,
sunInWater: vec3f,
pad6: f32,
duskGlow: vec3f,
pad7: f32,
}
@group(1) @binding(0) var<uniform> view: View;
@group(1) @binding(1) var linearSampler: sampler;
fn view_mode_at(pixel: vec2f) -> f32 {
return select(view.mode, 0.0, pixel.x < view.split + (0.5 * view.resolution.y - pixel.y) * view.splitSlope);
}
fn pixel_ray(pixel: vec2f) -> vec3f {
let offset = (pixel - view.resolution * 0.5) * view.pixelSize;
return normalize(view.forward + view.right * offset.x - view.up * offset.y);
}
fn project_point(p: vec3f) -> vec3f {
let fromEye = p - view.eye;
let depth = dot(fromEye, view.forward);
return
vec3f(
vec2f(dot(fromEye, view.right), -dot(fromEye, view.up)) / (depth * view.pixelSize) + view.resolution * 0.5,
depth,
);
}
fn sky_color(d: vec3f) -> vec3f {
let height = max(d.z, 0.0);
let base = mix(vec3f(0.42, 0.52, 0.62), vec3f(0.13, 0.22, 0.36), smooth_ramp(0.0, 0.7, height));
let cloud = smooth_ramp(-0.12, 0.38, fbm(vec3f(d.xy / (height + 0.25), 0.0) * 1.3 + 4.0, 3));
let towardsSun = max(dot(d, view.sunDirection), 0.0);
let light =
mix(base, vec3f(0.86, 0.90, 0.95), 0.75 * cloud) + vec3f(1.0, 0.92, 0.8)
* (0.5 * pow(towardsSun, 24.0))
* view.sunInWater;
return
(light * view.skyLight + view.duskGlow * (pow(towardsSun, 5.0) * exp(-4.0 * height))) * select(
1.0,
max(1.0 + d.z * 3.0, 0.12),
d.z < 0.0,
);
}
fn haze_color(d: vec3f) -> vec3f {
let sunSide = 0.5 + 0.5 * dot(normalize(d.xy + 1e-5), normalize(view.sunDirection.xy));
return
mix(vec3f(0.52, 0.60, 0.67), vec3f(0.66, 0.70, 0.73), sunSide) * view.skyLight + view.duskGlow * (sunSide
* sunSide
* sunSide
* 0.7);
}
fn backdrop(d: vec3f) -> vec3f {
return mix(haze_color(d), sky_color(vec3f(d.xy, max(d.z, 0.0))), smooth_ramp(0.0, 0.22, d.z));
}
fn ambient_light(n: vec3f) -> vec3f {
return view.skyLight * mix(vec3f(0.10, 0.12, 0.13), vec3f(0.44, 0.51, 0.60), 0.5 + 0.5 * n.z);
}
fn ggx(n: vec3f, v: vec3f, l: vec3f, alpha: f32) -> f32 {
let h = normalize(v + l);
let nDotH = max(dot(n, h), 0.0);
let nDotL = max(dot(n, l), 0.0);
let nDotV = max(dot(n, v), 0.02);
let alpha2 = alpha * alpha;
let d = nDotH * nDotH * (alpha2 - 1.0) + 1.0;
let k = alpha * 0.5;
return alpha2 / (3.1416 * d * d) * nDotL / (4.0 * (nDotL * (1.0 - k) + k) * (nDotV * (1.0 - k) + k));
}
fn schlick(cosine: f32, f0: f32) -> f32 {
let x = 1.0 - clamp(cosine, 0.0, 1.0);
let x2 = x * x;
return f0 + (1.0 - f0) * x2 * x2 * x;
}
fn ray_box(origin: vec3f, invDir: vec3f, boxMin: vec3f, boxMax: vec3f) -> vec2f {
let toMin = (boxMin - origin) * invDir;
let toMax = (boxMax - origin) * invDir;
let nearest = min(toMin, toMax);
let farthest = max(toMin, toMax);
return vec2f(max(nearest.x, max(nearest.y, nearest.z)), min(farthest.x, min(farthest.y, farthest.z)));
}
fn safe_inverse(d: vec3f) -> vec3f {
return 1.0 / select(d, vec3f(1e-6), abs(d) < vec3f(1e-6));
}`,"../shaders/shared/waves.wgsl":`const WAVE_DIRECTION = vec2f(-0.42, 0.907);
const WAVE_DEPTH = 0.28;
fn wave_band(p: vec2f) -> f32 {
return max(smooth_ramp(0.24, 0.05, p.y), smooth_ramp(DOMAIN.x - 0.20, DOMAIN.x - 0.05, p.x));
}
fn long_wave(p: vec2f) -> vec2f {
let waveSpeed = sqrt(9.81 * WAVE_DEPTH);
let delay = dot(p - vec2f(1.5, 0.15), WAVE_DIRECTION) / waveSpeed;
let phaseA = params.swell.x - delay * 5.1;
let phaseB = params.swell.y - delay * 8.3;
var result =
vec2f(
0.016 * sin(phaseA) + 0.009 * sin(phaseB),
0.016 * 5.1 * cos(phaseA) + 0.009 * 8.3 * cos(phaseB),
) * params.swell.z;
for (var i = 0; i < 8; i++) {
let surge = params.surge[i];
if (surge.y == 0.0) {
continue;
}
let since = surge.x - delay;
let scaled =
vec3f(since / surge.z, (since + 2.6 * surge.z) / (1.5 * surge.z), (since - 3.0 * surge.z) / (1.6 * surge.z));
let sech = 1.0 / cosh(clamp(scaled, vec3f(-20), vec3f(20)));
let heights = vec3f(1.0, -0.30, -0.15) * surge.y;
result +=
vec2f(
dot(heights, sech * sech),
dot(
heights * vec3f(1.0, 1.0 / 1.5, 1.0 / 1.6) / surge.z,
-2.0 * sech * sech * tanh(clamp(scaled, vec3f(-20), vec3f(20))),
),
);
}
return result;
}
fn wave_height(p: vec2f) -> f32 {
var height = SEA_LEVEL + long_wave(p).x;
for (var i = 0; i < 12; i++) {
height += params.chopState[i].x * cos(dot(params.chopWaves[i].xy, p) + params.chopState[i].y);
}
return height;
}
fn wave_velocity(p: vec3f) -> vec3f {
let wave = long_wave(p.xy);
let speed = sqrt(9.81 * WAVE_DEPTH) * wave.x / (WAVE_DEPTH + wave.x);
let relativeHeight = clamp((p.z - (SEA_LEVEL - WAVE_DEPTH)) / (WAVE_DEPTH + wave.x), 0.0, 1.1);
var result = vec3f(WAVE_DIRECTION * speed, wave.y * relativeHeight);
let depth = min(p.z - SEA_LEVEL - wave.x, 0.0);
for (var i = 0; i < 12; i++) {
let chop = params.chopWaves[i];
let phase = dot(chop.xy, p.xy) + params.chopState[i].y;
let orbitSpeed = params.chopState[i].x * chop.w * exp(chop.z * depth);
result += vec3f(chop.xy / chop.z * orbitSpeed * cos(phase), orbitSpeed * sin(phase));
}
return result;
}`,"../shaders/solver/args.wgsl":`@group(0) @binding(0) var<storage, read> rowCounts: array<u32, 4>;
@group(0) @binding(1) var<storage, read_write> sweepArgs: array<u32, 8>;
@compute @workgroup_size(1)
fn main() {
for (var color = 0u; color < 2u; color++) {
sweepArgs[color * 4u] = min((rowCounts[color] + 63u) / 64u, 65535u);
sweepArgs[color * 4u + 1u] = 1u;
sweepArgs[color * 4u + 2u] = 1u;
}
}`,"../shaders/solver/fill.wgsl":`@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> cellCounts: array<u32>;
@group(0) @binding(2) var<storage, read> openFractions: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> fillLevels: array<f32>;
fn raw_fill(cell: vec3i) -> f32 {
let inside = vec3u(clamp(cell, vec3i(0), vec3i(params.gridSize) - 1));
let index = (inside.y * params.gridSize.x + inside.x) * params.gridSize.z + inside.z;
let open = openFractions[index].w;
return min(f32(cellCounts[index]) / PARTICLES_PER_CELL, 2.0) + select(0.0, 0.5 * (1.0 - open), open < 0.5);
}
@compute @workgroup_size(4, 4, 8)
fn main(@builtin(global_invocation_id) cell: vec3u) {
if (any(cell >= params.gridSize)) {
return;
}
var sum = 0.0;
for (var i = 0; i < 27; i++) {
let offset = vec3i(i % 3, i / 3 % 3, i / 9) - 1;
let weight = 2 - abs(offset);
sum += raw_fill(vec3i(cell) + offset) * f32(weight.x * weight.y * weight.z);
}
fillLevels[(cell.y * params.gridSize.x + cell.x) * params.gridSize.z + cell.z] = sum / 64.0;
}`,"../shaders/solver/g2p.wgsl":`struct Particle {
position: vec3f,
id: u32,
}
struct Motion {
velocity: vec3f,
vxDx: f32,
vxDyz: vec2f,
vyDxy: vec2f,
vyDz: f32,
vzDx: f32,
vzDyz: vec2f,
}
struct FreeSlots {
count: atomic<i32>,
slots: array<u32>,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> particles: array<Particle>;
@group(0) @binding(2) var<storage, read> gridVelocity: array<vec4f>;
@group(0) @binding(3) var<storage, read> solidDistance: array<f32>;
@group(0) @binding(4) var<storage, read> openFractions: array<vec4f>;
@group(0) @binding(5) var<storage, read> cellCounts: array<u32>;
@group(0) @binding(6) var<storage, read_write> freeSlots: FreeSlots;
@group(0) @binding(7) var<storage, read_write> motions: array<Motion>;
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) id: vec3u) {
let i = id.x + id.y * 65536u;
if (i >= params.maxParticles) {
return;
}
var particle = particles[i];
if (particle.position.x <= 0.0) {
return;
}
var newVelocity = motions[i].velocity;
var gradientX = vec3f(0);
var gradientY = vec3f(0);
var gradientZ = vec3f(0);
let position = particle.position;
let sampleX = sample_face_velocity(position, 0u);
let sampleY = sample_face_velocity(position, 1u);
let sampleZ = sample_face_velocity(position, 2u);
if (sampleX.w < 1e8) {
newVelocity.x = sampleX.w;
gradientX = sampleX.xyz;
}
if (sampleY.w < 1e8) {
newVelocity.y = sampleY.w;
gradientY = sampleY.xyz;
}
if (sampleZ.w < 1e8) {
newVelocity.z = sampleZ.w;
gradientZ = sampleZ.xyz;
} else {
newVelocity.z -= 9.81 * params.dt;
}
let speed = length(newVelocity);
if (speed > 6.0) {
newVelocity *= 6.0 / speed;
}
var stepVelocity = sample_velocity(position + newVelocity * (0.5 * params.dt), newVelocity);
if (length(stepVelocity - newVelocity) > 1.0 + 0.5 * speed) {
stepVelocity = newVelocity;
}
var newPosition = position + stepVelocity * params.dt;
let distance = sample_solid(newPosition) - 0.12 * params.dx;
let cell = vec3u(position * params.invDx);
let cellIndex = (cell.y * params.gridSize.x + cell.x) * params.gridSize.z + cell.z;
let crowd = f32(cellCounts[cellIndex]);
let random = hash1(particle.id ^ (params.stepIndex * 7919u));
if (distance < 0.0) {
let normal = solid_normal(newPosition);
newPosition += normal * min(-distance, 1.5 * params.dx);
let normalSpeed = dot(newVelocity, normal);
if (normalSpeed < 0.0) {
newVelocity -= normal * normalSpeed;
}
} else if (distance < 2.0 * params.dx) {
let capacity = PARTICLES_PER_CELL * (0.15 + openFractions[cellIndex].w);
if (crowd > capacity * 1.15 && random < 0.8 * (crowd - capacity) / crowd) {
newPosition += solid_normal(newPosition) * params.dx * (0.4 + 0.6 * hash1(particle.id));
}
}
newPosition = clamp(newPosition, vec3f(1.05 * params.dx), DOMAIN - 1.6 * params.dx);
let band = wave_band(newPosition.xy);
var remove = distance < -1.6 * params.dx;
if (band > 0.55 && newPosition.z > SEA_LEVEL - 0.2) {
remove = remove || newPosition.z > wave_height(newPosition.xy) + 0.4 * params.dx;
}
let limit = 10.0 + 3.0 * params.calm;
if (band > 0.3 && crowd > limit) {
remove = remove || random < 0.5 * (crowd - limit) / crowd;
}
if (remove) {
newPosition = vec3f(-1);
let top = atomicAdd(&freeSlots.count, 1);
freeSlots.slots[top] = i;
}
particle.position = newPosition;
particles[i] = particle;
motions[i] = Motion(newVelocity, gradientX.x, gradientX.yz, gradientY.xy, gradientY.z, gradientZ.x, gradientZ.yz);
}`,"../shaders/solver/gather.wgsl":`fn sample_face_velocity(position: vec3f, axis: u32) -> vec4f {
var shift = vec3f(0.5);
shift[axis] = 0.0;
let gridPosition = clamp(position * params.invDx - shift, vec3f(0), vec3f(params.gridSize) - 1.01);
let base = vec3u(gridPosition);
let fraction = gridPosition - vec3f(base);
let index = (base.y * params.gridSize.x + base.x) * params.gridSize.z + base.z;
let strideX = params.gridSize.z;
let strideY = params.gridSize.x * params.gridSize.z;
var columns = array(index, index + strideX, index + strideY, index + strideY + strideX);
var values: array<f32, 8>;
var ratings: array<u32, 8>;
var best = 0u;
var allFinal = true;
for (var i = 0u; i < 8u; i++) {
let face = gridVelocity[columns[i & 3u] + (i >> 2u)];
let bits = u32(face.w);
let rating = select(select(0u, 1u, (bits & (1u << axis)) != 0u), 2u, (bits & (8u << axis)) != 0u);
values[i] = face[axis];
ratings[i] = rating;
best = max(best, rating);
allFinal = allFinal && rating == 2u;
}
if (best == 0u) {
return vec4f(0, 0, 0, 1e9);
}
if (!allFinal) {
var mean = 0.0;
var count = 0.0;
for (var i = 0u; i < 8u; i++) {
if (ratings[i] == best) {
mean += values[i];
count += 1.0;
}
}
mean /= count;
for (var i = 0u; i < 8u; i++) {
if (ratings[i] != best) {
values[i] = mean;
}
}
}
let bottom = vec4f(values[0], values[1], values[2], values[3]);
let top = vec4f(values[4], values[5], values[6], values[7]);
let alongZ = mix(bottom, top, fraction.z);
let differenceZ = top - bottom;
let alongX = mix(alongZ.xz, alongZ.yw, fraction.x);
return
vec4f(
mix(alongZ.y - alongZ.x, alongZ.w - alongZ.z, fraction.y) * params.invDx,
(alongX.y - alongX.x) * params.invDx,
mix(
mix(differenceZ.x, differenceZ.y, fraction.x),
mix(differenceZ.z, differenceZ.w, fraction.x),
fraction.y,
) * params.invDx,
mix(alongX.x, alongX.y, fraction.y),
);
}
fn sample_velocity(position: vec3f, fallback: vec3f) -> vec3f {
let vx = sample_face_velocity(position, 0u).w;
let vy = sample_face_velocity(position, 1u).w;
let vz = sample_face_velocity(position, 2u).w;
return select(vec3f(vx, vy, vz), fallback, max(vx, max(vy, vz)) > 1e8);
}
fn sample_solid(position: vec3f) -> f32 {
let gridPosition = clamp(position * params.invDx, vec3f(0), vec3f(params.gridSize) - 1.01);
let base = vec3u(gridPosition);
let fraction = gridPosition - vec3f(base);
let index = (base.y * params.gridSize.x + base.x) * params.gridSize.z + base.z;
let strideX = params.gridSize.z;
let strideY = params.gridSize.x * params.gridSize.z;
let alongZ =
mix(
vec4f(
solidDistance[index],
solidDistance[index + strideX],
solidDistance[index + strideY],
solidDistance[index + strideY + strideX],
),
vec4f(
solidDistance[index + 1u],
solidDistance[index + strideX + 1u],
solidDistance[index + strideY + 1u],
solidDistance[index + strideY + strideX + 1u],
),
fraction.z,
);
let alongX = mix(alongZ.xz, alongZ.yw, fraction.x);
return mix(alongX.x, alongX.y, fraction.y);
}
fn solid_normal(position: vec3f) -> vec3f {
let reach = params.dx * 0.7;
let e = vec2f(reach, 0);
return
normalize(
vec3f(
sample_solid(position + e.xyy) - sample_solid(position - e.xyy),
sample_solid(position + e.yxy) - sample_solid(position - e.yxy),
sample_solid(position + e.yyx) - sample_solid(position - e.yyx),
) + vec3f(0, 0, 1e-6),
);
}`,"../shaders/solver/gridupdate.wgsl":`struct WaterLevel {
lift: f32,
level: f32,
pad0: f32,
pad1: f32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> gridSums: array<i32>;
@group(0) @binding(2) var<storage, read_write> gridVelocity: array<vec4f>;
@group(0) @binding(3) var<storage, read> waterLevel: WaterLevel;
@compute @workgroup_size(4, 4, 8)
fn main(@builtin(global_invocation_id) cell: vec3u) {
if (any(cell >= params.gridSize)) {
return;
}
let index = (cell.y * params.gridSize.x + cell.x) * params.gridSize.z + cell.z;
let mass = vec3f(vec3i(gridSums[index * 6u], gridSums[index * 6u + 1u], gridSums[index * 6u + 2u]));
let momentum = vec3f(vec3i(gridSums[index * 6u + 3u], gridSums[index * 6u + 4u], gridSums[index * 6u + 5u]));
let touched = mass > vec3f(8.0);
var v = select(vec3f(0), momentum / max(mass, vec3f(1)), touched);
v *= 1.0 - 3.0 * params.calm * params.dt;
if (touched.z) {
v.z -= 9.81 * params.dt;
}
let corner = vec3f(cell) * params.dx;
let half = 0.5 * params.dx;
let band = wave_band(corner.xy + half);
if (band > 0.0 && (any(touched) || band > 0.9)) {
let current = clamp(waterLevel.lift * 8.0, -0.4, 0.6);
let blend = max(band * min(params.dt * 60.0, 1.0), smooth_ramp(0.9, 1.0, band));
let wave =
vec3f(
wave_velocity(corner + vec3f(0, half, half)).x + WAVE_DIRECTION.x * current,
wave_velocity(corner + vec3f(half, 0, half)).y + WAVE_DIRECTION.y * current,
wave_velocity(corner + vec3f(half, half, 0)).z,
);
v = select(select(v, wave, band > 0.9), mix(v, wave, blend), touched);
}
if (params.push.w > 0.0) {
let offset = corner + half - params.pointer.xyz;
let strength = params.push.w * exp(-dot(offset, offset) / (params.pointer.w * params.pointer.w));
v = select(v, mix(v, params.push.xyz, min(strength, 1.0)), touched);
}
gridVelocity[index] = vec4f(v, f32(u32(touched.x) + 2u * u32(touched.y) + 4u * u32(touched.z)));
}`,"../shaders/solver/level.wgsl":`struct WaterLevel {
lift: f32,
level: f32,
pad0: f32,
pad1: f32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> fillLevels: array<f32>;
@group(0) @binding(2) var<storage, read> solidDistance: array<f32>;
@group(0) @binding(3) var<storage, read_write> waterLevel: WaterLevel;
var<workgroup> tops: array<f32, 60>;
fn column(probe: u32) {
let p = vec2f(1.0 + f32(probe % 10u) * 0.08, 0.32 + f32(probe / 10u) * 0.09);
let cell = vec2u(p * params.invDx);
let bottom = (cell.y * params.gridSize.x + cell.x) * params.gridSize.z;
if (wave_band(p) > 0.0 || solidDistance[bottom + u32(0.27 * params.invDx)] < 0.0) {
return;
}
var k = u32(0.70 * params.invDx);
while (k > 2u && fillLevels[bottom + k] < 0.5) {
k--;
}
tops[probe] = (f32(k) + 1.0) * params.dx;
}
@compute @workgroup_size(60)
fn main(@builtin(local_invocation_index) probe: u32) {
tops[probe] = 0.0;
column(probe);
workgroupBarrier();
if (probe != 0u) {
return;
}
var sum = 0.0;
var open = 0.0;
for (var j = 0u; j < 60u; j++) {
if (tops[j] > 0.0) {
sum += tops[j];
open += 1.0;
}
}
let level = sum / max(open, 1.0);
waterLevel.level = level;
waterLevel.lift =
clamp(waterLevel.lift + (SEA_LEVEL - level - waterLevel.lift) * min(params.dt / 0.45, 1.0), -0.2, 0.2);
}`,"../shaders/solver/matrix.wgsl":`struct Row {
cell: u32,
rhs: f32,
inverseDiagonal: f32,
weights: array<f32, 6>,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> gridVelocity: array<vec4f>;
@group(0) @binding(2) var<storage, read> openFractions: array<vec4f>;
@group(0) @binding(3) var<storage, read> fillLevels: array<f32>;
@group(0) @binding(4) var<storage, read> cellCounts: array<u32>;
@group(0) @binding(5) var<storage, read_write> activeCells: array<u32>;
@group(0) @binding(6) var<storage, read_write> pressure: array<f32>;
@group(0) @binding(7) var<storage, read_write> matrixRows: array<Row>;
@group(0) @binding(8) var<storage, read_write> rowCounts: array<atomic<u32>, 4>;
fn open_face_sum(index: u32, strides: vec3u) -> f32 {
return
dot(openFractions[index].xyz, vec3f(1))
+ openFractions[index + strides.x].x
+ openFractions[index + strides.y].y
+ openFractions[index + strides.z].z;
}
fn is_inner_cell(cell: vec3u) -> bool {
return all(cell >= vec3u(1)) && all(cell < params.gridSize - 1u);
}
fn cell_kind(cell: vec3u, index: u32, strides: vec3u) -> u32 {
if (!is_inner_cell(cell)) {
return 2u;
}
if (open_face_sum(index, strides) == 0.0) {
return 2u;
}
return select(0u, 1u, cellCounts[index] > 0u || fillLevels[index] > 0.85);
}
var<private> row: Row;
fn build_row(cell: vec3u) -> bool {
if (any(cell >= params.gridSize)) {
return false;
}
let strides = vec3u(params.gridSize.z, params.gridSize.x * params.gridSize.z, 1u);
let index = (cell.y * params.gridSize.x + cell.x) * params.gridSize.z + cell.z;
activeCells[index] = 0u;
let lastPressure = pressure[index];
pressure[index] = 0.0;
if ((cellCounts[index] == 0u && fillLevels[index] <= 0.85) || cell_kind(cell, index, strides) != 1u) {
return false;
}
var lowerWeights = vec3f(0);
var upperWeights = vec3f(0);
var diagonal = 0.0;
var divergence = 0.0;
var inside = true;
let fill = max(fillLevels[index], 0.52);
for (var axis = 0u; axis < 3u; axis++) {
var unit = vec3u(0);
unit[axis] = 1u;
let stride = strides[axis];
let lowerOpen = openFractions[index][axis];
let upperOpen = openFractions[index + stride][axis];
divergence += upperOpen * gridVelocity[index + stride][axis] - lowerOpen * gridVelocity[index][axis];
let lowerKind = cell_kind(cell - unit, index - stride, strides);
let upperKind = cell_kind(cell + unit, index + stride, strides);
if (lowerKind == 1u) {
diagonal += lowerOpen;
lowerWeights[axis] = lowerOpen;
} else if (lowerKind == 0u) {
inside = false;
diagonal += lowerOpen / clamp((fill - 0.5) / (fill - min(fillLevels[index - stride], 0.48)), 0.15, 1.0);
}
if (upperKind == 1u) {
diagonal += upperOpen;
upperWeights[axis] = upperOpen;
} else if (upperKind == 0u) {
inside = false;
diagonal += upperOpen / clamp((fill - 0.5) / (fill - min(fillLevels[index + stride], 0.48)), 0.15, 1.0);
}
}
if (diagonal < 1e-4) {
return false;
}
var rhs = -divergence;
if (inside) {
let open = openFractions[index].w;
let excess =
select(
max(f32(cellCounts[index]) / (PARTICLES_PER_CELL * max(open, 0.3)) - 1.35, 0.0),
fillLevels[index] - 1.0,
open > 0.99,
);
rhs += clamp(0.35 * excess, -0.03, 0.20) * params.dx / params.dt;
}
activeCells[index] = 1u;
pressure[index] = lastPressure;
row =
Row(
index,
rhs,
1.0 / diagonal,
array(lowerWeights.x, lowerWeights.y, lowerWeights.z, upperWeights.x, upperWeights.y, upperWeights.z),
);
return true;
}
var<workgroup> found: array<atomic<u32>, 2>;
var<workgroup> first: vec2u;
@compute @workgroup_size(4, 4, 8)
fn main(@builtin(global_invocation_id) cell: vec3u, @builtin(local_invocation_index) localIndex: u32) {
let isActive = build_row(cell);
let color = (cell.x + cell.y + cell.z) & 1u;
var slot = 0u;
if (isActive) {
slot = atomicAdd(&found[color], 1u);
}
workgroupBarrier();
if (localIndex == 0u) {
first = vec2u(atomicAdd(&rowCounts[0], atomicLoad(&found[0])), atomicAdd(&rowCounts[1], atomicLoad(&found[1])));
}
let base = workgroupUniformLoad(&first);
let listLength = arrayLength(&matrixRows) / 2u;
let i = base[color] + slot;
if (isActive && i < listLength) {
matrixRows[color * listLength + i] = row;
}
}`,"../shaders/solver/p2g.wgsl":`struct Particle {
position: vec3f,
id: u32,
}
struct Motion {
velocity: vec3f,
vxDx: f32,
vxDyz: vec2f,
vyDxy: vec2f,
vyDz: f32,
vzDx: f32,
vzDyz: vec2f,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;
@group(0) @binding(2) var<storage, read_write> gridSums: array<atomic<i32>>;
@group(0) @binding(3) var<storage, read_write> cellCounts: array<atomic<u32>>;
@group(0) @binding(4) var<storage, read> motions: array<Motion>;
const FIXED_POINT = 65536.0;
const SIZE = 8u;
var<workgroup> window: array<atomic<i32>, 3072>;
var<workgroup> windowStart: vec3i;
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) localIndex: u32) {
let i = id.x + id.y * 65536u;
var particle = Particle(vec3f(-1), 0u);
if (i < params.maxParticles) {
particle = particles[i];
}
if (localIndex == 128u) {
windowStart = vec3i(vec3u(max(particle.position, vec3f(0)) * params.invDx * 0.25) * 4u) - 2;
}
let origin = workgroupUniformLoad(&windowStart);
if (particle.position.x > 0.0) {
let motion = motions[i];
let cell = vec3u(particle.position * params.invDx);
atomicAdd(&cellCounts[(cell.y * params.gridSize.x + cell.x) * params.gridSize.z + cell.z], 1u);
let gradient =
array(vec3f(motion.vxDx, motion.vxDyz), vec3f(motion.vyDxy, motion.vyDz), vec3f(motion.vzDx, motion.vzDyz));
for (var axis = 0u; axis < 3u; axis++) {
var shift = vec3f(0.5);
shift[axis] = 0.0;
let gridPosition = particle.position * params.invDx - shift;
let base = vec3u(gridPosition);
let fraction = gridPosition - vec3f(base);
let inWindow = vec3i(base) - origin;
let fits = all(inWindow >= vec3i(0)) && all(inWindow < vec3i(i32(SIZE) - 1));
for (var n = 0u; n < 8u; n++) {
let offset = vec3u(n & 1u, (n >> 1u) & 1u, n >> 2u);
let weights = mix(1.0 - fraction, fraction, vec3f(offset));
let weight = weights.x * weights.y * weights.z;
let faceVelocity =
motion.velocity[axis] + dot(gradient[axis], (vec3f(offset) - fraction) * params.dx) * params.apic;
let mass = i32(weight * FIXED_POINT);
let momentum = i32(weight * faceVelocity * FIXED_POINT);
if (fits) {
let node = vec3u(inWindow) + offset;
let slot = ((node.y * SIZE + node.x) * SIZE + node.z) * 6u + axis;
atomicAdd(&window[slot], mass);
atomicAdd(&window[slot + 3u], momentum);
} else {
let slot =
(((base.y + offset.y) * params.gridSize.x + base.x + offset.x) * params.gridSize.z
+ base.z
+ offset.z) * 6u + axis;
atomicAdd(&gridSums[slot], mass);
atomicAdd(&gridSums[slot + 3u], momentum);
}
}
}
}
workgroupBarrier();
for (var k = localIndex; k < SIZE * SIZE * SIZE; k += 256u) {
let node = vec3i(vec3u((k / SIZE) % SIZE, k / (SIZE * SIZE), k % SIZE)) + origin;
if (any(node < vec3i(0)) || any(node >= vec3i(params.gridSize))) {
continue;
}
let slot = ((u32(node.y) * params.gridSize.x + u32(node.x)) * params.gridSize.z + u32(node.z)) * 6u;
for (var n = 0u; n < 6u; n++) {
let value = atomicLoad(&window[k * 6u + n]);
if (value != 0) {
atomicAdd(&gridSums[slot + n], value);
}
}
}
}`,"../shaders/solver/project.wgsl":`@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> gridVelocity: array<vec4f>;
@group(0) @binding(2) var<storage, read> openFractions: array<vec4f>;
@group(0) @binding(3) var<storage, read> fillLevels: array<f32>;
@group(0) @binding(4) var<storage, read> activeCells: array<u32>;
@group(0) @binding(5) var<storage, read> pressure: array<f32>;
@compute @workgroup_size(4, 4, 8)
fn main(@builtin(global_invocation_id) cell: vec3u) {
if (any(cell >= params.gridSize)) {
return;
}
let strides = vec3u(params.gridSize.z, params.gridSize.x * params.gridSize.z, 1u);
let index = (cell.y * params.gridSize.x + cell.x) * params.gridSize.z + cell.z;
var v = gridVelocity[index];
var bits = u32(v.w);
if (all(cell >= vec3u(1))) {
let upperIsWater = activeCells[index] != 0u;
for (var axis = 0u; axis < 3u; axis++) {
let below = index - strides[axis];
let lowerIsWater = activeCells[below] != 0u;
let open = openFractions[index][axis];
if (open == 0.0) {
v[axis] = 0.0;
bits &= ~(1u << axis);
if (upperIsWater || lowerIsWater) {
bits |= 8u << axis;
}
continue;
}
if (!upperIsWater && !lowerIsWater) {
continue;
}
var difference = 0.0;
let atWall = cell[axis] == 1u || cell[axis] == params.gridSize[axis] - 1u;
if (upperIsWater && lowerIsWater) {
difference = pressure[index] - pressure[below];
} else if (atWall) {
difference = 0.0;
} else if (upperIsWater) {
let fill = max(fillLevels[index], 0.52);
difference = pressure[index] / clamp((fill - 0.5) / (fill - min(fillLevels[below], 0.48)), 0.15, 1.0);
} else {
let fill = max(fillLevels[below], 0.52);
difference = -pressure[below] / clamp((fill - 0.5) / (fill - min(fillLevels[index], 0.48)), 0.15, 1.0);
}
v[axis] -= difference;
bits |= 8u << axis;
}
}
gridVelocity[index] = vec4f(v.xyz, f32(bits));
}`,"../shaders/solver/seed.wgsl":`struct Particle {
position: vec3f,
id: u32,
}
struct Motion {
velocity: vec3f,
vxDx: f32,
vxDyz: vec2f,
vyDxy: vec2f,
vyDz: f32,
vzDx: f32,
vzDyz: vec2f,
}
struct FreeSlots {
count: atomic<i32>,
slots: array<u32>,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> particles: array<Particle>;
@group(0) @binding(2) var<storage, read> solidDistance: array<f32>;
@group(0) @binding(3) var<storage, read> openFractions: array<vec4f>;
@group(0) @binding(4) var<storage, read> cellCounts: array<u32>;
@group(0) @binding(5) var<storage, read_write> freeSlots: FreeSlots;
@group(0) @binding(6) var<storage, read_write> motions: array<Motion>;
override INIT: bool = false;
fn spawn(cell: vec3u, cellIndex: u32, count: u32, waveShare: f32) {
for (var n = 0u; n < count; n++) {
let hash = hash3(i32(cellIndex), i32(n), i32(params.stepIndex));
let random = vec3f(vec3u(hash & 1023u, (hash >> 10u) & 1023u, hash >> 22u)) / 1024.0;
let position = (vec3f(cell) + (vec3f(vec3u(n & 1u, (n >> 1u) & 1u, n >> 2u)) + random) * 0.5) * params.dx;
let corner = vec3u(position * params.invDx + 0.5);
if (solidDistance[(corner.y * params.gridSize.x + corner.x) * params.gridSize.z + corner.z] < 0.1 * params.dx) {
continue;
}
let top = atomicSub(&freeSlots.count, 1) - 1;
if (top < 0) {
atomicAdd(&freeSlots.count, 1);
return;
}
let slot = freeSlots.slots[top];
particles[slot] = Particle(position, hash);
motions[slot] = Motion(wave_velocity(position) * waveShare, 0.0, vec2f(0), vec2f(0), 0.0, 0.0, vec2f(0));
}
}
@compute @workgroup_size(4, 4, 8)
fn main(@builtin(global_invocation_id) cell: vec3u) {
if (any(cell >= params.gridSize - 1u) || any(cell < vec3u(1))) {
return;
}
let index = (cell.y * params.gridSize.x + cell.x) * params.gridSize.z + cell.z;
let center = (vec2f(cell.xy) + 0.5) * params.dx;
let band = wave_band(center);
let top = f32(cell.z + 1u) * params.dx;
if (INIT) {
if (openFractions[index].w > 0.0 && top < mix(SEA_LEVEL, wave_height(center), band)) {
spawn(cell, index, 8u, band);
}
return;
}
if (band < 0.55 || top > SEA_LEVEL + 0.25 || openFractions[index].w < 0.5) {
return;
}
let count = cellCounts[index];
if (f32(count) >= 5.0 + params.calm || top > wave_height(center)) {
return;
}
spawn(cell, index, 8u - count, 1.0);
}
@compute @workgroup_size(256)
fn reset(@builtin(global_invocation_id) id: vec3u) {
let i = id.x + id.y * 65536u;
if (i >= params.maxParticles) {
return;
}
particles[i].position = vec3f(-1);
freeSlots.slots[i] = i;
if (i == 0u) {
atomicStore(&freeSlots.count, i32(params.maxParticles));
}
}`,"../shaders/solver/solidblur.wgsl":`@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> solidIn: array<f32>;
@group(0) @binding(2) var<storage, read_write> solidOut: array<f32>;
fn distance_at(point: vec3i) -> f32 {
let inside = vec3u(clamp(point, vec3i(0), vec3i(params.gridSize) - 1));
return solidIn[(inside.y * params.gridSize.x + inside.x) * params.gridSize.z + inside.z];
}
@compute @workgroup_size(4, 4, 8)
fn blur(@builtin(global_invocation_id) cell: vec3u) {
if (any(cell >= params.gridSize)) {
return;
}
var sum = 0.0;
for (var i = 0; i < 27; i++) {
let offset = vec3i(i % 3, i / 3 % 3, i / 9) - 1;
let weight = 2 - abs(offset);
sum += distance_at(vec3i(cell) + offset) * f32(weight.x * weight.y * weight.z);
}
solidOut[(cell.y * params.gridSize.x + cell.x) * params.gridSize.z + cell.z] = sum / 64.0;
}`,"../shaders/solver/solidface.wgsl":`@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> solidIn: array<f32>;
@group(0) @binding(2) var<storage, read_write> openFractions: array<vec4f>;
fn distance_at(point: vec3u) -> f32 {
let inside = min(point, params.gridSize - 1u);
return solidIn[(inside.y * params.gridSize.x + inside.x) * params.gridSize.z + inside.z];
}
fn open_edge_share(a: f32, b: f32) -> f32 {
if (a >= 0.0 && b >= 0.0) {
return 1.0;
}
if (a < 0.0 && b < 0.0) {
return 0.0;
}
return max(a, b) / abs(a - b);
}
fn open_face_share(a: f32, b: f32, c: f32, d: f32) -> f32 {
let open = 0.25 * (open_edge_share(a, b) + open_edge_share(b, c) + open_edge_share(c, d) + open_edge_share(d, a));
return select(open, 0.0, open < 0.06);
}
@compute @workgroup_size(4, 4, 8)
fn faces(@builtin(global_invocation_id) cell: vec3u) {
if (any(cell >= params.gridSize)) {
return;
}
let stepX = vec3u(1, 0, 0);
let stepY = vec3u(0, 1, 0);
let stepZ = vec3u(0, 0, 1);
let corner = distance_at(cell);
let cornerX = distance_at(cell + stepX);
let cornerY = distance_at(cell + stepY);
let cornerZ = distance_at(cell + stepZ);
let cornerXY = distance_at(cell + stepX + stepY);
let cornerYZ = distance_at(cell + stepY + stepZ);
let cornerXZ = distance_at(cell + stepX + stepZ);
let middle = (corner + cornerX + cornerY + cornerZ + cornerXY + cornerYZ + cornerXZ + distance_at(cell + 1u)) / 8.0;
openFractions[(cell.y * params.gridSize.x + cell.x) * params.gridSize.z + cell.z] =
vec4f(
open_face_share(corner, cornerY, cornerYZ, cornerZ),
open_face_share(corner, cornerX, cornerXZ, cornerZ),
open_face_share(corner, cornerX, cornerXY, cornerY),
smooth_ramp(-0.5, 0.5, middle / params.dx),
);
}`,"../shaders/solver/solidgrid.wgsl":`@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> solidIn: array<f32>;
@group(0) @binding(2) var rockTexture: texture_3d<f32>;
@group(0) @binding(3) var linearSampler: sampler;
@compute @workgroup_size(4, 4, 8)
fn sample_field(@builtin(global_invocation_id) cell: vec3u) {
if (any(cell >= params.gridSize)) {
return;
}
solidIn[(cell.y * params.gridSize.x + cell.x) * params.gridSize.z + cell.z] =
textureSampleLevel(rockTexture, linearSampler, (vec3f(cell) * params.dx - ROCK_ORIGIN) / ROCK_SIZE, 0.0).r - 0.001;
}`,"../shaders/solver/sor.wgsl":`struct Row {
cell: u32,
rhs: f32,
inverseDiagonal: f32,
weights: array<f32, 6>,
}
struct Sweep {
omega: f32,
color: u32,
pad0: f32,
pad1: f32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> matrixRows: array<Row>;
@group(0) @binding(2) var<storage, read_write> pressure: array<f32>;
@group(0) @binding(3) var<storage, read> rowCounts: array<u32, 4>;
@group(0) @binding(4) var<uniform> sweep: Sweep;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
if (id.x >= rowCounts[sweep.color]) {
return;
}
let row = matrixRows[sweep.color * (arrayLength(&matrixRows) / 2u) + id.x];
let index = row.cell;
let strideX = params.gridSize.z;
let strideY = params.gridSize.x * params.gridSize.z;
let old = pressure[index];
let neighbours =
row.weights[0] * pressure[index - strideX]
+ row.weights[1] * pressure[index - strideY]
+ row.weights[2] * pressure[index - 1u]
+ row.weights[3] * pressure[index + strideX]
+ row.weights[4] * pressure[index + strideY]
+ row.weights[5] * pressure[index + 1u];
pressure[index] = old + sweep.omega * ((row.rhs + neighbours) * row.inverseDiagonal - old);
}`,"../shaders/solver/sort.wgsl":`struct Particle {
position: vec3f,
id: u32,
}
struct Motion {
velocity: vec3f,
vxDx: f32,
vxDyz: vec2f,
vyDxy: vec2f,
vyDz: f32,
vzDx: f32,
vzDyz: vec2f,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;
@group(0) @binding(2) var<storage, read_write> sortedParticles: array<Particle>;
@group(0) @binding(3) var<storage, read_write> binCounts: array<atomic<u32>>;
@group(0) @binding(4) var<storage, read_write> binSums: array<u32>;
@group(0) @binding(5) var<storage, read_write> freeSlots: array<u32>;
@group(0) @binding(6) var<storage, read> motions: array<Motion>;
@group(0) @binding(7) var<storage, read_write> sortedMotions: array<Motion>;
fn blocks() -> vec3u {
return (params.gridSize + 3u) / 4u;
}
fn dead_bin() -> u32 {
let size = blocks();
return size.x * size.y * size.z;
}
fn bin_of(position: vec3f) -> u32 {
if (position.x <= 0.0) {
return dead_bin();
}
let size = blocks();
let block = vec3u(position * params.invDx * 0.25);
return (block.y * size.x + block.x) * size.z + block.z;
}
@compute @workgroup_size(256)
fn tally(@builtin(global_invocation_id) id: vec3u) {
let i = id.x + id.y * 65536u;
if (i < params.maxParticles) {
atomicAdd(&binCounts[bin_of(particles[i].position)], 1u);
}
}
@compute @workgroup_size(64)
fn block_sum(@builtin(global_invocation_id) id: vec3u) {
if (id.x >= arrayLength(&binSums)) {
return;
}
var sum = 0u;
for (var i = 0u; i < 256u; i++) {
sum += atomicLoad(&binCounts[id.x * 256u + i]);
}
binSums[id.x] = sum;
}
@compute @workgroup_size(1)
fn scan() {
var total = 0u;
for (var i = 0u; i < arrayLength(&binSums); i++) {
let count = binSums[i];
binSums[i] = total;
total += count;
}
}
@compute @workgroup_size(64)
fn spread(@builtin(global_invocation_id) id: vec3u) {
if (id.x >= arrayLength(&binSums)) {
return;
}
var total = binSums[id.x];
for (var i = 0u; i < 256u; i++) {
let count = atomicLoad(&binCounts[id.x * 256u + i]);
atomicStore(&binCounts[id.x * 256u + i], total);
total += count;
}
}
@compute @workgroup_size(1)
fn free_count() {
freeSlots[0] = params.maxParticles - atomicLoad(&binCounts[dead_bin()]);
}
@compute @workgroup_size(256)
fn place(@builtin(global_invocation_id) id: vec3u) {
let i = id.x + id.y * 65536u;
if (i >= params.maxParticles) {
return;
}
let particle = particles[i];
let destination = atomicAdd(&binCounts[bin_of(particle.position)], 1u);
sortedParticles[destination] = particle;
if (particle.position.x > 0.0) {
sortedMotions[destination] = motions[i];
}
freeSlots[i + 1u] = params.maxParticles - 1u - i;
}`,"../shaders/solver/volume.wgsl":`@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> whitewaterCounts: array<u32>;
@group(0) @binding(2) var<storage, read> cellCounts: array<u32>;
@group(0) @binding(3) var<storage, read_write> wetness: array<f32>;
@group(0) @binding(4) var outputTexture: texture_storage_3d<rgba16float, write>;
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) cell: vec3u) {
if (any(cell >= params.volumeSize)) {
return;
}
let index = (cell.y * params.volumeSize.x + cell.x) * params.volumeSize.z + cell.z;
let foamCells = params.foamMapSize.x * params.foamMapSize.y;
var wet = wetness[index] * exp(-params.dt / 9.0);
if (params.stepIndex == 0u) {
let position = vec3f(cell) * 2.0 * params.dx;
wet = 0.95 * smooth_ramp(0.27, 0.10, position.z - SEA_LEVEL + 0.12 * fbm(position * 5.0, 3));
}
var liquid = 0u;
for (var i = 0u; i < 8u; i++) {
let solverCell = cell * 2u + vec3u(i & 1u, (i >> 1u) & 1u, i >> 2u);
if (all(solverCell < params.gridSize)) {
liquid += cellCounts[(solverCell.y * params.gridSize.x + solverCell.x) * params.gridSize.z + solverCell.z];
}
}
if (liquid > 1u) {
wet = 1.0;
}
wetness[index] = wet;
let edge = params.dx * 200.0;
textureStore(
outputTexture,
cell,
vec4f(
f32(whitewaterCounts[foamCells + index]) / (edge * edge * edge) * 1.6e6 / f32(params.maxWhitewater),
wet,
0.0,
0.0,
),
);
}`,"../shaders/surface/block.wgsl":`@group(0) @binding(9) var<storage, read> blockList: array<u32>;
fn block_origin(workgroup: vec3u) -> vec3u {
let packed = blockList[workgroup.x];
return vec3u(packed & 1023u, (packed >> 10u) & 1023u, packed >> 20u) * 8u + vec3u(0, 0, workgroup.y * 4u);
}`,"../shaders/surface/blocks.wgsl":`@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> cellCounts: array<u32>;
@group(0) @binding(2) var<storage, read_write> blocksNow: array<u32>;
@group(0) @binding(3) var<storage, read_write> blocksBefore: array<u32>;
@group(0) @binding(4) var<storage, read_write> blockList: array<u32>;
@group(0) @binding(5) var<storage, read_write> blockArgs: array<atomic<u32>, 4>;
fn block_grid_size() -> vec3u {
return (params.surfaceSize + 7u) / 8u;
}
fn block_index(block: vec3u) -> u32 {
return (block.z * block_grid_size().y + block.y) * block_grid_size().x + block.x;
}
@compute @workgroup_size(4, 4, 4)
fn mark(@builtin(global_invocation_id) block: vec3u) {
if (any(block >= block_grid_size())) {
return;
}
let low = block * 4u;
let high = min(low + 4u, params.gridSize);
var found = 0u;
for (var y = low.y; y < high.y; y++) {
for (var x = low.x; x < high.x; x++) {
for (var z = low.z; z < high.z; z++) {
found |= cellCounts[(y * params.gridSize.x + x) * params.gridSize.z + z];
}
}
}
blocksNow[block_index(block)] = min(found, 1u);
}
@compute @workgroup_size(4, 4, 4)
fn list(@builtin(global_invocation_id) block: vec3u) {
let blockCount = block_grid_size();
if (any(block >= blockCount)) {
return;
}
let low = max(block, vec3u(1)) - 1u;
let high = min(block + 2u, blockCount);
var found = 0u;
for (var z = low.z; z < high.z; z++) {
for (var y = low.y; y < high.y; y++) {
for (var x = low.x; x < high.x; x++) {
found |= blocksNow[block_index(vec3u(x, y, z))];
}
}
}
let index = block_index(block);
if ((found | blocksBefore[index]) != 0u) {
blockList[atomicAdd(&blockArgs[0], 1u)] = block.x | (block.y << 10u) | (block.z << 20u);
}
blocksBefore[index] = found;
}`,"../shaders/surface/occupancy.wgsl":`@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> densityIn: array<f32>;
@group(0) @binding(3) var<storage, read> blocksBefore: array<u32>;
@group(0) @binding(2) var outputTexture: texture_storage_3d<rgba16float, write>;
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) block: vec3u) {
if (any(block * 8u >= params.surfaceSize)) {
return;
}
let blockCount = (params.surfaceSize + 7u) / 8u;
if (blocksBefore[(block.z * blockCount.y + block.y) * blockCount.x + block.x] == 0u) {
textureStore(outputTexture, block, vec4f(0));
return;
}
var highest = 0.0;
var lowest = 1.0;
let gridSize = vec3i(params.surfaceSize);
for (var z = -1; z < 9; z++) {
for (var y = -1; y < 9; y++) {
let voxel = clamp(vec3i(block * 8u) + vec3i(0, y, z), vec3i(0), gridSize - 1);
let rowStart = (voxel.z * gridSize.y + voxel.y) * gridSize.x;
for (var x = -1; x < 9; x++) {
let density = densityIn[rowStart + clamp(i32(block.x * 8u) + x, 0, gridSize.x - 1)];
highest = max(highest, density);
lowest = min(lowest, density);
}
}
}
textureStore(outputTexture, block, vec4f(highest, lowest, 0, 0));
}`,"../shaders/surface/resolve.wgsl":`@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> densitySums: array<u32>;
@group(0) @binding(2) var<storage, read> fillLevels: array<f32>;
@group(0) @binding(3) var<storage, read> solidDistance: array<f32>;
@group(0) @binding(4) var<storage, read_write> surfaceDensity: array<f32>;
fn sample_trilinear(field: u32, position: vec3f) -> f32 {
let gridPosition = clamp(position, vec3f(0), vec3f(params.gridSize) - 1.01);
let corner = vec3u(gridPosition);
let fraction = gridPosition - vec3f(corner);
let base = (corner.y * params.gridSize.x + corner.x) * params.gridSize.z + corner.z;
let strideX = params.gridSize.z;
let strideY = params.gridSize.x * params.gridSize.z;
var values: array<f32, 8>;
for (var i = 0u; i < 8u; i++) {
let index = base + (i & 1u) * strideX + ((i >> 1u) & 1u) * strideY + (i >> 2u);
if (field == 0u) {
values[i] = fillLevels[index];
} else {
values[i] = solidDistance[index];
}
}
let alongZ =
mix(
vec4f(values[0], values[1], values[2], values[3]),
vec4f(values[4], values[5], values[6], values[7]),
fraction.z,
);
let alongX = mix(alongZ.xz, alongZ.yw, fraction.x);
return mix(alongX.x, alongX.y, fraction.y);
}
@compute @workgroup_size(8, 8, 4)
fn main(@builtin(workgroup_id) workgroup: vec3u, @builtin(local_invocation_id) local: vec3u) {
let voxel = block_origin(workgroup) + local;
if (any(voxel >= params.surfaceSize)) {
return;
}
let index = (voxel.z * params.surfaceSize.y + voxel.y) * params.surfaceSize.x + voxel.x;
let cellPosition = (vec3f(voxel) + 0.5) * 0.5;
var density = f32(densitySums[index]) / 4096.0 / 9.97;
let fill = sample_trilinear(0u, cellPosition - 0.5);
if (density > 0.02) {
density /= max(smooth_ramp(-0.9, 0.9, sample_trilinear(1u, cellPosition) * params.invDx), 0.45);
}
surfaceDensity[index] = clamp(max(density, smooth_ramp(0.84, 0.95, fill)), 0.0, 1.0);
}`,"../shaders/surface/ripples.wgsl":`fn ripples(position: vec2f, time: f32) -> vec2f {
let gust = 0.22 + 0.95 * smooth_ramp(-0.30, 0.50, noise(vec3f(position * 5.0 + vec2f(-0.5, 0.7) * time, 3.0)));
var slope = vec2f(0);
var wavelength = 0.0040;
var amplitude = 0.21;
for (var octave = 0; octave < 7; octave++) {
let fade = smooth_ramp(0.35, 0.15, view.pixelSize * 1.3 / wavelength);
if (fade > 0.0) {
let waveNumber = 6.2832 / wavelength;
let cellSize = wavelength * 1.5;
let frequency = sqrt(9.81 * waveNumber + 7.3e-5 * waveNumber * waveNumber * waveNumber);
let groupSpeed = 0.5 * (9.81 + 2.19e-4 * waveNumber * waveNumber) / frequency;
let angle = f32(octave) * 2.4;
let rotation = mat2x2f(cos(angle), sin(angle), -sin(angle), cos(angle));
let cellPosition = rotation * (position - vec2f(-0.18, 0.98) * groupSpeed * time) / cellSize;
let cell = floor(cellPosition);
let fraction = cellPosition - cell;
for (var i = 0; i < 9; i++) {
let neighbour = vec2f(f32(i % 3), f32(i / 3)) - 1.0;
let hashA = hash3(i32(cell.x + neighbour.x), i32(cell.y + neighbour.y), octave);
let hashB = hash3(bitcast<i32>(hashA), octave, 7);
let random = vec4f(vec4u(hashA & 255u, (hashA >> 8u) & 255u, (hashA >> 16u) & 255u, hashA >> 24u)) / 255.0;
let offset = (fraction - neighbour - random.xy) * cellSize;
let envelope = 1.0 - dot(offset, offset) / (cellSize * cellSize);
if (envelope <= 0.0) {
continue;
}
let deviation = random.z + f32(hashB & 255u) / 255.0 - 1.0;
let heading = 1.75 + 2.1 * deviation;
let direction = vec2f(cos(heading), sin(heading));
let packetWaveNumber = waveNumber * (0.6 + 0.9 * random.w);
let along = dot(offset * rotation, direction);
let relativeFrequency =
sqrt(
9.81 * packetWaveNumber + 7.3e-5 * packetWaveNumber * packetWaveNumber * packetWaveNumber,
) - packetWaveNumber * groupSpeed * dot(direction, vec2f(-0.18, 0.98));
slope +=
direction * (amplitude
* fade
* envelope
* envelope
* envelope
* cos(along * packetWaveNumber - relativeFrequency * time + f32(hashB >> 8u) * 3.7451e-7));
}
}
wavelength *= 1.55;
amplitude *= 0.80;
}
return slope * gust;
}`,"../shaders/surface/splat.wgsl":`struct Particle {
position: vec3f,
id: u32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;
@group(0) @binding(2) var<storage, read> fillLevels: array<f32>;
@group(0) @binding(3) var<storage, read_write> densitySums: array<atomic<u32>>;
const SIZE = 16;
var<workgroup> windowSums: array<atomic<u32>, 3840>;
var<workgroup> windowStart: vec3i;
var<workgroup> windowUsed: atomic<u32>;
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) invocation: vec3u, @builtin(local_invocation_index) localIndex: u32) {
let index = invocation.x + invocation.y * 65536u;
var position = vec3f(-1);
if (index < params.maxParticles) {
position = particles[index].position;
}
if (localIndex == 128u) {
windowStart = vec3i(vec3u(max(position, vec3f(0)) * params.invDx * 0.25) * 8u) - 4;
}
let windowOrigin = workgroupUniformLoad(&windowStart);
var needed = position.x > 0.0;
if (needed) {
let cell = vec3u(position * params.invDx);
needed = fillLevels[(cell.y * params.gridSize.x + cell.x) * params.gridSize.z + cell.z] <= 0.985;
}
if (needed) {
let voxelPosition = position / params.voxel - 0.5;
let firstVoxel = vec3i(ceil(voxelPosition - 2.5));
let invRadiusSquared = 1.0 / 6.25;
let inWindow = firstVoxel - windowOrigin;
let fits = all(inWindow >= vec3i(0)) && all(inWindow < vec3i(SIZE - 4, SIZE - 4, SIZE - 5));
if (fits) {
atomicStore(&windowUsed, 1u);
}
for (var z = 0; z < 5; z++) {
let dz = f32(firstVoxel.z + z) - voxelPosition.z;
for (var y = 0; y < 5; y++) {
let dy = f32(firstVoxel.y + y) - voxelPosition.y;
if (1.0 - (dy * dy + dz * dz) * invRadiusSquared <= 0.0) {
continue;
}
let rowYZ = firstVoxel.yz + vec2i(y, z);
if (any(rowYZ < vec2i(0)) || any(rowYZ >= vec2i(params.surfaceSize.yz))) {
continue;
}
let gridRow = (u32(rowYZ.y) * params.surfaceSize.y + u32(rowYZ.x)) * params.surfaceSize.x;
let windowRow = ((inWindow.z + z) * SIZE + inWindow.y + y) * SIZE + inWindow.x;
for (var x = 0; x < 5; x++) {
let voxelX = firstVoxel.x + x;
let offset = vec3f(f32(voxelX) - voxelPosition.x, dy, dz);
let falloff = 1.0 - dot(offset, offset) * invRadiusSquared;
if (falloff <= 0.0 || voxelX < 0 || voxelX >= i32(params.surfaceSize.x)) {
continue;
}
let amount = u32(falloff * falloff * falloff * 4096.0);
if (fits) {
atomicAdd(&windowSums[windowRow + x], amount);
} else {
atomicAdd(&densitySums[gridRow + u32(voxelX)], amount);
}
}
}
}
}
workgroupBarrier();
if (atomicLoad(&windowUsed) == 0u) {
return;
}
for (var entry = i32(localIndex); entry < SIZE * SIZE * (SIZE - 1); entry += 256) {
let amount = atomicLoad(&windowSums[entry]);
if (amount == 0u) {
continue;
}
let voxel = vec3u(vec3i(entry % SIZE, (entry / SIZE) % SIZE, entry / (SIZE * SIZE)) + windowOrigin);
atomicAdd(&densitySums[(voxel.z * params.surfaceSize.y + voxel.y) * params.surfaceSize.x + voxel.x], amount);
}
}`,"../shaders/surface/surfblur.wgsl":`@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> densityIn: array<f32>;
@group(0) @binding(2) var<storage, read_write> densityOut: array<f32>;
@compute @workgroup_size(8, 8, 4)
fn main(@builtin(workgroup_id) workgroup: vec3u, @builtin(local_invocation_id) local: vec3u) {
let voxel = block_origin(workgroup) + local;
if (any(voxel >= params.surfaceSize)) {
return;
}
let strideY = params.surfaceSize.x;
let strideZ = params.surfaceSize.x * params.surfaceSize.y;
let index = voxel.z * strideZ + voxel.y * strideY + voxel.x;
let own = densityIn[index];
if (any(voxel == vec3u(0)) || any(voxel == params.surfaceSize - 1u)) {
densityOut[index] = own;
return;
}
densityOut[index] =
mix(
own,
(densityIn[index - 1u]
+ densityIn[index + 1u]
+ densityIn[index - strideY]
+ densityIn[index + strideY]
+ densityIn[index - strideZ]
+ densityIn[index + strideZ]) / 6.0,
0.6,
);
}`,"../shaders/surface/surfpack.wgsl":`@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> densityIn: array<f32>;
@group(0) @binding(2) var<storage, read_write> densityOut: array<f32>;
@group(0) @binding(3) var<storage, read_write> packedSurface: array<u32>;
fn smooth_at(voxel: vec3u, index: u32) -> f32 {
let strideY = params.surfaceSize.x;
let strideZ = params.surfaceSize.x * params.surfaceSize.y;
let own = densityIn[index];
if (any(voxel == vec3u(0)) || any(voxel == params.surfaceSize - 1u)) {
return own;
}
return
mix(
own,
(densityIn[index - 1u]
+ densityIn[index + 1u]
+ densityIn[index - strideY]
+ densityIn[index + strideY]
+ densityIn[index - strideZ]
+ densityIn[index + strideZ]) / 6.0,
0.6,
);
}
@compute @workgroup_size(4, 8, 4)
fn main(@builtin(workgroup_id) workgroup: vec3u, @builtin(local_invocation_id) local: vec3u) {
let voxel = block_origin(workgroup) + vec3u(local.x * 2u, local.yz);
let x = voxel.x;
if (x >= params.surfaceSize.x || voxel.y >= params.surfaceSize.y || voxel.z >= params.surfaceSize.z) {
return;
}
let index = (voxel.z * params.surfaceSize.y + voxel.y) * params.surfaceSize.x + x;
let pair = vec2f(smooth_at(vec3u(x, voxel.yz), index), smooth_at(vec3u(x + 1u, voxel.yz), index + 1u));
densityOut[index] = pair.x;
densityOut[index + 1u] = pair.y;
packedSurface[index / 2u] = pack2x16float(pair);
}`,"../shaders/surface/water.wgsl":`@group(1) @binding(3) var surfaceTexture: texture_3d<f32>;
@group(1) @binding(4) var occupancyTexture: texture_3d<f32>;
const WATER_LEVEL_SET = 0.36;
fn water_field(position: vec3f) -> f32 {
return
WATER_LEVEL_SET - textureSampleLevel(
surfaceTexture,
linearSampler,
position / (vec3f(params.surfaceSize) * params.voxel),
0.0,
).r;
}
fn inside_box(position: vec2f) -> bool {
let farCorner = ROCK_ORIGIN.xy + ROCK_SIZE.xy;
return
position.y > 3.0 * params.dx
&& position.x < DOMAIN.x - 3.0 * params.dx
&& position.x > ROCK_ORIGIN.x
&& position.y < farCorner.y;
}
fn water_march(origin: vec3f, direction: vec3f, minDistance: f32, maxDistance: f32, side: f32) -> f32 {
let inverse = safe_inverse(direction);
let range =
ray_box(origin, inverse, vec3f(params.dx, 3.0 * params.dx, params.dx), DOMAIN - vec3f(3.0, 1.0, 1.0) * params.dx);
var t = max(minDistance, range.x + 1e-4);
let end = min(maxDistance, range.y - 1e-4);
let blockSize = 8.0 * params.voxel;
var previousT = -1.0;
var previousValue = 0.0;
for (var i = 0; i < 260 && t < end; i++) {
let position = origin + direction * t;
let block = floor(position / blockSize);
let extremes = textureLoad(occupancyTexture, vec3i(block), 0).rg;
if ((side > 0.0 && extremes.r < WATER_LEVEL_SET) || (side < 0.0 && extremes.g > WATER_LEVEL_SET)) {
let exits = max((block * blockSize - origin) * inverse, ((block + 1.0) * blockSize - origin) * inverse);
t = max(min(exits.x, min(exits.y, exits.z)), t) + 1e-4;
previousT = -1.0;
continue;
}
let value = water_field(position) * side;
if (value <= 0.0) {
if (previousT < 0.0) {
return t;
}
var nearT = previousT;
var nearValue = previousValue;
var farT = t;
var farValue = value;
for (var k = 0; k < 4; k++) {
let middleT = mix(nearT, farT, clamp(nearValue / (nearValue - farValue), 0.1, 0.9));
let middleValue = water_field(origin + direction * middleT) * side;
if (middleValue > 0.0) {
nearT = middleT;
nearValue = middleValue;
} else {
farT = middleT;
farValue = middleValue;
}
}
return mix(nearT, farT, nearValue / (nearValue - farValue));
}
previousT = t;
previousValue = value;
t += params.voxel * clamp(value * 3.0, 0.45, 1.0);
}
return maxDistance;
}
fn water_normal(position: vec3f) -> vec3f {
if (!inside_box(position.xy)) {
let h = 0.004;
let height = wave_height(position.xy);
return
normalize(
vec3f(height - wave_height(position.xy + vec2f(h, 0)), height - wave_height(position.xy + vec2f(0, h)), h),
);
}
let corner = vec2f(1, -1);
var gradient = vec3f(0);
for (var i = 0; i < 2; i++) {
let h = params.voxel * select(2.6, 1.3, i == 0);
gradient +=
corner.xyy * water_field(position + corner.xyy * h)
+ corner.yyx * water_field(position + corner.yyx * h)
+ corner.yxy * water_field(position + corner.yxy * h)
+ corner.xxx * water_field(position + corner.xxx * h);
}
return normalize(gradient + vec3f(0, 0, 1e-6));
}
fn open_sea_hit(origin: vec3f, direction: vec3f, maxDistance: f32) -> f32 {
if (direction.z > -0.01) {
return maxDistance;
}
var t = max((SEA_LEVEL + 0.16 - origin.z) / direction.z, 0.0);
let end = min((SEA_LEVEL - 0.12 - origin.z) / direction.z, maxDistance);
let stepLength = (end - t) / 14.0;
if (stepLength <= 0.0) {
return maxDistance;
}
for (var i = 0; i < 15; i++) {
let position = origin + direction * t;
if (position.z < wave_height(position.xy)) {
var low = t - stepLength;
var high = t;
for (var k = 0; k < 5; k++) {
let middle = 0.5 * (low + high);
let sample = origin + direction * middle;
if (sample.z < wave_height(sample.xy)) {
high = middle;
} else {
low = middle;
}
}
return select(high, maxDistance, inside_box((origin + direction * high).xy));
}
t += stepLength;
}
return maxDistance;
}`,"../shaders/surface/waterg.wgsl":`@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var rockDepthTexture: texture_2d<f32>;
struct Out {
@location(0) n: vec4f,
@location(1) t: vec4f,
}
@fragment
fn main(@builtin(position) pixel: vec4f) -> Out {
let rayDir = pixel_ray(pixel.xy);
let rockDistance = textureLoad(rockDepthTexture, vec2i(pixel.xy), 0).r;
let limit = min(rockDistance, 40.0);
var t = water_march(view.eye, rayDir, 0.03, limit, 1.0);
t = min(t, open_sea_hit(view.eye, rayDir, limit));
if (t >= limit) {
return Out(vec4f(0), vec4f(rockDistance, 0, 0, 1));
}
let n = water_normal(view.eye + rayDir * t);
return Out(vec4f(normalize(mix(n, vec3f(0, 0, 1), smooth_ramp(2.5, 9.0, t))), 1), vec4f(t, 0, 0, 1));
}`,"../shaders/views/beauty.wgsl":`fn foam_tint(thickness: f32) -> vec3f {
return
view.foamTint * mix(
mix(
max(vec3f(0.13, 0.33, 0.37) + view.paleTint, vec3f(0.03)),
vec3f(0.42, 0.57, 0.63) + view.paleTint * 0.4,
smooth_ramp(0.0, 0.5, thickness),
),
vec3f(0.68, 0.73, 0.77),
smooth_ramp(0.4, 1.0, thickness),
);
}
fn foam_light(normal: vec3f, sunVisibility: f32) -> vec3f {
return
ambient_light(normal) * 0.95 + view.sunColor * (max(dot(normal, view.sunDirection) * 1.0 + 0.02, 0.0)
* 0.185
* sunVisibility);
}
fn view_beauty(s: Surf) -> vec3f {
var color = vec3f(0);
let grain = mix(0.55 + 0.75 * s.cellHeight, 1.0, 0.5 * smooth_ramp(0.4, 1.4, s.foamWide));
let thickness =
(1.0 - exp(-(0.65 * s.foamDensity + 0.7 * s.foamWide) * 0.26 * grain)) * (0.35 + 0.65 * (1.0 - exp(
-s.foamWide * 0.9,
)));
let foamAlpha =
s.sheetOpacity
* mix(0.22, 1.0, smooth_ramp(0.0, 0.62, thickness))
* mix(0.25 + 0.75 * smooth_ramp(0.45, 1.3, s.foamWide), 1.0, smooth_ramp(0.0, 0.22, s.cellHeight));
if (s.isWater) {
if (foamAlpha < 0.98) {
color =
shade_water(
s.position,
s.normal,
s.rayDirection,
s.distance,
fract(52.98 * fract(dot(s.fragCoord, vec2f(0.0671, 0.00584)))),
);
}
} else {
let dry = textureLoad(dryTexture, s.pixel, 0).rgb;
let wet = textureLoad(wetTexture, s.pixel, 0);
var wetness = 0.0;
if (s.isNear) {
wetness = smooth_ramp(0.12, 0.55, volume_at(s.position - s.rayDirection * 0.008).g + wet.a);
}
color = mix(dry, wet.rgb, wetness);
}
if (s.foamOpacity > 0.0) {
let sunVisibility =
select(
1.0,
mix(0.18, 1.0, rock_shadow(s.position + select(vec3f(0, 0, 1), s.normal, s.isWater) * 0.008)),
s.isNear,
);
let cavity = clamp(0.45 + 0.80 * (foam_height(s.pixel) - 0.0022) / 0.0060, 0.40, 1.0);
color =
mix(
color,
foam_tint(thickness)
* foam_light(s.sheetNormal, sunVisibility)
* cavity
* mix(mix(0.62, 0.84, smooth_ramp(0.3, 1.5, s.foamWide)), 1.06, s.cellHeight),
foamAlpha,
);
if (s.milk > 0.0) {
let toEye = -s.rayDirection;
let facing = max(dot(s.foamNormal, toEye), 0.0);
let rim = 1.0 - facing;
let crowd = smooth_ramp(0.05, 0.85, 1.0 - exp(-s.foamWide * 0.8));
let filmOpacity =
clamp(
mix(
0.03 + 0.10 * s.milk * s.milk + 0.30 * rim * rim * rim,
0.10 + 0.40 * s.milk * s.milk + 0.55 * rim * rim * rim,
crowd,
),
0.0,
0.92,
);
let upward = smooth_ramp(-0.35, 0.75, s.foamNormal.z);
let whiteness = 0.22 + mix(0.15, 0.40, crowd) * s.milk + 0.38 * crowd;
color =
mix(
color * mix(1.0, mix(mix(0.72, 0.40, crowd), 1.0, upward), s.dome),
foam_tint(whiteness) * foam_light(s.foamNormal, sunVisibility) * mix(0.30, 1.0, upward),
filmOpacity,
);
let innerGlow = pow(max(dot(normalize(s.foamNormal - 1.6 * toEye * facing), -view.sunDirection), 0.0), 6.0);
color +=
(sky_color(reflect(s.rayDirection, s.foamNormal)) * (1.3 * schlick(facing, 0.05))
+ min(view.sunColor * (sunVisibility * 0.05 * ggx(s.foamNormal, toEye, view.sunDirection, 0.09)), vec3f(4.0))
+ view.sunColor * view.foamTint * vec3f(0.55, 0.8, 0.85) * (0.03 * sunVisibility * innerGlow)) * s.dome;
}
}
if (s.isWater && !inside_box(s.position.xy)) {
color = mix(color, haze_color(s.rayDirection), 1.0 - exp(-max(s.distance - 3.0, 0.0) * 0.16));
}
return color;
}`,"../shaders/views/clay.wgsl":`fn view_clay(s: Surf) -> vec3f {
if (!s.isWater) {
return vec3f(mix(s.clayShade, 0.5 * (0.6 + 0.4 * s.occlusion), s.foamOpacity));
}
let occlusion =
select(
1.0,
clamp(
0.45 + 0.55 * smooth_ramp(-0.05, WATER_LEVEL_SET, water_field(s.position + s.normal * 1.7 * params.voxel)),
0.3,
1.0,
),
inside_box(s.position.xy),
);
return
vec3f(
mix(0.30, 0.56, max(s.foamOpacity, s.dome))
* occlusion
* (0.50 + 0.22 * s.foamNormal.z + 0.62 * max(dot(s.foamNormal, normalize(vec3f(-0.55, -0.25, 0.80))), 0.0)),
);
}`,"../shaders/views/mesh.wgsl":`fn mesh_field(p: vec3f, isWater: bool) -> f32 {
if (!isWater) {
return rock_distance(p);
}
if (inside_box(p.xy)) {
return water_field(p);
}
return p.z - wave_height(p.xy);
}
fn view_mesh(s: Surf) -> vec3f {
if (s.hasRock == 0.0 && !s.isWater) {
return vec3f(0.012, 0.016, 0.022);
}
let cellSize = params.dx;
var gridPosition = s.position / cellSize;
let cell = floor(gridPosition);
let f = gridPosition - cell;
var firstAxis = vec3f(1, 0, 0);
if (f.y > f.x && f.y >= f.z) {
firstAxis = vec3f(0, 1, 0);
} else if (f.z > f.x && f.z > f.y) {
firstAxis = vec3f(0, 0, 1);
}
var lastAxis = vec3f(0, 0, 1);
if (f.x < f.y && f.x < f.z) {
lastAxis = vec3f(1, 0, 0);
} else if (f.y <= f.x && f.y < f.z) {
lastAxis = vec3f(0, 1, 0);
}
if (all(firstAxis == lastAxis)) {
lastAxis = firstAxis.yzx;
}
let middleAxis = vec3f(1) - firstAxis - lastAxis;
let value0 = mesh_field(cell * cellSize, s.isWater);
let value1 = mesh_field((cell + firstAxis) * cellSize, s.isWater);
let value2 = mesh_field((cell + firstAxis + middleAxis) * cellSize, s.isWater);
let value3 = mesh_field((cell + 1.0) * cellSize, s.isWater);
let gradient = firstAxis * (value1 - value0) + middleAxis * (value2 - value1) + lastAxis * (value3 - value2);
var faceNormal = s.normal;
if (dot(gradient, gradient) > 1e-12) {
faceNormal = normalize(gradient);
}
if (dot(faceNormal, s.rayDirection) > 0.0) {
faceNormal = normalize(faceNormal - s.rayDirection * (dot(faceNormal, s.rayDirection) + 0.02));
}
let planeOffset = (value0 + dot(gradient, f)) / max(dot(gradient, gradient), 1e-12);
gridPosition -= clamp(planeOffset * length(gradient), -0.6, 0.6) * gradient / max(length(gradient), 1e-6);
let pixelInCells = view.pixelSize * s.distance / max(-dot(faceNormal, s.rayDirection), 0.3) / cellSize;
var edgeDistance = 1e3;
let e = vec3f(1, -1, 0);
let planes = array<vec3f, 6>(e.xzz, e.zxz, e.zzx, e.xyz, e.zxy, e.xzy);
for (var i = 0; i < 6; i++) {
let plane = planes[i];
let coordinate = dot(gridPosition, plane);
let slope = length(plane - faceNormal * dot(plane, faceNormal));
edgeDistance = min(edgeDistance, abs(coordinate - round(coordinate)) / max(slope, 0.08));
}
let line = (1.0 - smooth_ramp(0.0, 0.62, edgeDistance / pixelInCells)) * smooth_ramp(0.34, 0.08, pixelInCells);
let light = 0.35 + 0.25 * faceNormal.z + 0.55 * max(dot(faceNormal, normalize(vec3f(-0.55, -0.25, 0.80))), 0.0);
let faceColor = select(vec3f(0.150, 0.140, 0.130), vec3f(0.030, 0.200, 0.250), s.isWater);
let lineColor = select(vec3f(0.62, 0.50, 0.36), vec3f(0.45, 0.92, 0.95), s.isWater);
return mix(faceColor * light, lineColor * (0.35 + 0.65 * light), line * 0.7);
}`,"../shaders/views/particles.wgsl":`fn view_particles(s: Surf) -> vec3f {
return
select(
vec3f(0.010) * s.occlusion * s.hasRock,
vec3f(0.004, 0.018, 0.035) * (0.6 + 0.8 * max(s.normal.z, 0.0)),
s.isWater,
);
}`,"../shaders/views/shade.wgsl":`@fragment
fn main(@builtin(position) fragCoord: vec4f) -> @location(0) vec4f {
let pixel = vec2i(fragCoord.xy);
let rayDirection = pixel_ray(fragCoord.xy);
let waterNormal = textureLoad(normalTexture, pixel, 0);
let isWater = waterNormal.w > 0.5;
let rockDistance = textureLoad(rockDepthTexture, pixel, 0).r;
let misc = textureLoad(miscTexture, pixel, 0);
var surfaceDistance = rockDistance;
if (isWater) {
surfaceDistance = textureLoad(depthTexture, pixel, 0).r;
}
let position = view.eye + rayDirection * surfaceDistance;
let normal = waterNormal.xyz;
let isNear = surfaceDistance < 30.0;
let foam = textureLoad(foamTexture, pixel, 0);
let foamDensity = foam.r;
let foamWide = textureSampleLevel(foamWideTexture, linearSampler, fragCoord.xy / view.resolution, 0.0).r;
var opacity = 0.0;
var foamNormal = normal;
if (isNear && foamDensity > 0.02) {
let edgeNoise = 1.0 + 0.22 * noise(position * 210.0) + 0.12 * noise(position * 520.0);
let sheet = smooth_ramp(0.45, 1.30, foamWide);
let specks = smooth_ramp(0.28, 0.72, foamDensity * edgeNoise);
opacity = mix(specks, 1.0, sheet) * select(0.6, 1.0, isWater);
}
if (isWater && !inside_box(position.xy)) {
let p = vec3f(position.xy - WAVE_DIRECTION * 0.45 * view.time, view.time * 0.05) * 5.0;
let warped = p + noise(p * 1.3) * 0.7;
opacity =
max(
opacity,
smooth_ramp(
0.55,
1.0,
(1.0 - abs(noise(warped * 1.7) * 2.2)) * 0.65 + (1.0 - abs(noise(warped * 4.3 + 3.0) * 2.2)) * 0.45,
)
* smooth_ramp(-0.05, 0.35, fbm(p * 0.6 + 20.0, 3))
* smooth_ramp(-0.3, 0.3, noise(position * 180.0))
* 0.9,
);
}
if (opacity > 0.0) {
let spacing = view.pixelSize * surfaceDistance * 2.0;
let heightSlope =
vec2f(
foam_height(pixel + vec2i(1, 0)) - foam_height(pixel - vec2i(1, 0)),
foam_height(pixel - vec2i(0, 1)) - foam_height(pixel + vec2i(0, 1)),
) / spacing;
let bumpHere = noise(position * 330.0) + 0.6 * noise(position * 800.0);
let toRight = position + view.right * 5e-4;
let above = position + view.up * 5e-4;
let bumpSlope =
vec2f(
noise(toRight * 330.0) + 0.6 * noise(toRight * 800.0) - bumpHere,
noise(above * 330.0) + 0.6 * noise(above * 800.0) - bumpHere,
) * 0.6;
let tilt = clamp(heightSlope + bumpSlope, vec2f(-1.6), vec2f(1.6));
foamNormal = normalize(select(vec3f(0, 0, 1), normal, isWater) - view.right * tilt.x - view.up * tilt.y);
}
let sheetOpacity = opacity;
let sheetNormal = foamNormal;
let bubble = textureLoad(domeTexture, pixel, 0);
let dome = smooth_ramp(0.6, 4.0, (floor(bubble.w) - 1.0) * 0.5);
if (bubble.w > 0.0) {
let rim = 1.0 - max(dot(bubble.xyz, -rayDirection), 0.0);
opacity = max(opacity * 0.92, 0.10 + 0.75 * rim * rim + 0.35 * smooth_ramp(0.05, 0.5, foamWide));
opacity = min(opacity, 1.0);
foamNormal = normalize(mix(foamNormal, bubble.xyz, 0.35 + 0.65 * dome));
}
let surf =
Surf(
position,
surfaceDistance,
rayDirection,
opacity,
normal,
foamWide,
foamNormal,
misc.g,
pixel,
isWater,
isNear,
misc.r,
misc.b,
fragCoord.xy,
dome,
sheetOpacity,
sheetNormal,
foamDensity,
fract(bubble.w) / 0.9,
foam.a,
);
var color: vec3f;
switch (i32(view_mode_at(fragCoord.xy))) {
case 1: {
color = view_clay(surf);
}
case 2: {
color = view_particles(surf);
}
case 3: {
color = view_wetness(surf);
}
case 4: {
color = view_mesh(surf);
}
default: {
color = view_beauty(surf);
}
}
return vec4f(min(color, vec3f(14)), min(surf.foamOpacity, 1.0));
}`,"../shaders/views/surf.wgsl":`@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var dryTexture: texture_2d<f32>;
@group(0) @binding(2) var wetTexture: texture_2d<f32>;
@group(0) @binding(3) var miscTexture: texture_2d<f32>;
@group(0) @binding(4) var rockDepthTexture: texture_2d<f32>;
@group(0) @binding(5) var normalTexture: texture_2d<f32>;
@group(0) @binding(6) var depthTexture: texture_2d<f32>;
@group(0) @binding(7) var foamTexture: texture_2d<f32>;
@group(0) @binding(8) var foamWideTexture: texture_2d<f32>;
@group(0) @binding(10) var domeTexture: texture_2d<f32>;
@group(0) @binding(9) var volumeTexture: texture_3d<f32>;
fn volume_at(p: vec3f) -> vec2f {
return
textureSampleLevel(
volumeTexture,
linearSampler,
p / (vec3f(textureDimensions(volumeTexture)) * 2.0 * params.dx),
0.0,
).rg;
}
struct Surf {
position: vec3f,
distance: f32,
rayDirection: vec3f,
foamOpacity: f32,
normal: vec3f,
foamWide: f32,
foamNormal: vec3f,
occlusion: f32,
pixel: vec2i,
isWater: bool,
isNear: bool,
clayShade: f32,
hasRock: f32,
fragCoord: vec2f,
dome: f32,
sheetOpacity: f32,
sheetNormal: vec3f,
foamDensity: f32,
milk: f32,
cellHeight: f32,
}
fn foam_height(pixel: vec2i) -> f32 {
let clamped = clamp(pixel, vec2i(0), vec2i(view.resolution) - 1);
let foam = textureLoad(foamTexture, clamped, 0);
let uv = (vec2f(clamped) + 0.5) / view.resolution;
return
0.0013 * (1.0 - exp(-foam.r * 0.55))
+ 0.0011 * foam.a
+ 0.0075 * (1.0 - exp(-textureSampleLevel(foamWideTexture, linearSampler, uv, 0.0).r * 0.30));
}`,"../shaders/views/waterlook.wgsl":`fn bubble_density(p: vec3f) -> f32 {
let density = volume_at(p).r * 1.1 * view.bubbleBrightness;
return density / (1.0 + 0.012 * density);
}
fn shade_water(
surfacePoint: vec3f,
surfaceNormal: vec3f,
rayDirection: vec3f,
surfaceDistance: f32,
seed: f32,
) -> vec3f {
let rippleSlope = ripples(surfacePoint.xy, view.time) * view.rippleStrength;
var normal = normalize(surfaceNormal - vec3f(rippleSlope, 0) * max(surfaceNormal.z, 0.0));
let facing = dot(normal, rayDirection);
if (facing > -0.03) {
normal = normalize(normal - rayDirection * (facing + 0.03));
}
let toEye = -rayDirection;
let cosView = dot(normal, toEye);
let fresnel = min(schlick(cosView, 0.02) * view.reflectivity, 1.0);
let reflectedRay = reflect(rayDirection, normal);
let reflectionStart = surfacePoint + normal * 0.006;
let reflectionHit = rock_hit_coarse(reflectionStart, reflectedRay, 0.004, 1.2);
var reflection: vec3f;
if (reflectionHit < 1.2) {
reflection = rock_color_coarse(reflectionStart + reflectedRay * reflectionHit);
} else {
reflection = sky_color(reflectedRay);
}
let refractedRay = refract(rayDirection, normal, 0.75);
let refractionStart = surfacePoint - normal * 0.004;
var rockHit = rock_hit_coarse(refractionStart, refractedRay, 0.0, 1.5);
if (rockHit >= 1.5 && refractedRay.z < 0.0) {
rockHit = min(refractionStart.z / -refractedRay.z, 1.5);
}
var exitDistance = 1e3;
if (inside_box(surfacePoint.xy)) {
exitDistance = water_march(refractionStart, refractedRay, 0.010, rockHit, -1.0);
if
(exitDistance < rockHit && water_march(
refractionStart,
refractedRay,
exitDistance + 0.004,
min(exitDistance + 0.035, rockHit),
1.0,
) < min(exitDistance + 0.035, rockHit))
{
exitDistance = rockHit;
}
}
let isThin = exitDistance < rockHit;
let pathLength = min(exitDistance, rockHit);
let pathEnd = refractionStart + refractedRay * pathLength;
var behind = vec3f(0);
if (isThin) {
let backPoint = refractionStart + refractedRay * (exitDistance + 0.005);
let farRock = rock_hit_coarse(backPoint, rayDirection, 0.0, 1.5);
let farWater = water_march(backPoint, rayDirection, 0.005, farRock, 1.0);
if (farWater < farRock) {
let farPoint = backPoint + rayDirection * farWater;
let farSurfaceNormal = water_normal(farPoint);
let farRipples = ripples(farPoint.xy, view.time) * view.rippleStrength;
let farNormal = normalize(farSurfaceNormal - vec3f(farRipples, 0) * max(farSurfaceNormal.z, 0.0));
let farDepth = rock_hit_coarse(farPoint, normalize(rayDirection * 0.75 - farNormal * 0.35), 0.004, 0.5);
let farBubbles = bubble_density(farPoint - farNormal * 0.01);
behind =
sky_color(reflect(rayDirection, farNormal)) * schlick(-dot(farNormal, rayDirection), 0.02)
+ max(
mix(
vec3f(0.030, 0.050, 0.045) + view.paleTint * 0.12,
vec3f(0.008, 0.045, 0.058) + view.paleTint * 0.2,
smooth_ramp(0.0, 0.25, farDepth),
),
vec3f(0.002),
) * (0.3 * view.skyLight + 0.7 * view.sunInWater)
+ (vec3f(0.16, 0.26, 0.28) + view.paleTint * 0.3)
* (farBubbles / (farBubbles + 40.0))
* (0.25 * view.skyLight + 0.9 * max(dot(farNormal, view.sunDirection), 0.0) * view.sunInWater);
} else if (farRock < 1.5) {
behind = rock_color_coarse(backPoint + rayDirection * farRock);
} else {
behind = sky_color(rayDirection) * 0.4;
}
} else if (rockHit < 1.49) {
let causticRipples = ripples(pathEnd.xy * 0.8 + vec2f(3, 1), view.time);
behind =
rock_color_coarse(pathEnd)
* 0.85
* exp(-view.absorb * max(surfacePoint.z - pathEnd.z, 0.0) * 0.8)
* (1.0 + 3.5 * max(0.10 - abs(causticRipples.x + causticRipples.y), -0.1));
}
let sunlit = mix(0.30, 1.0, rock_shadow(surfacePoint + surfaceNormal * 0.006));
var scattered = vec3f(0);
var transmittance = vec3f(1);
let marchLength = min(pathLength, 0.45);
for (var i = 0; i < 6; i++) {
let fraction = (f32(i) + seed) / 6.0;
let p = refractionStart + refractedRay * (marchLength * fraction * fraction);
let stepLength = marchLength * (2.0 * fraction + 0.05) / 6.0;
let bubbles = bubble_density(p);
let arriving =
exp(-view.absorb * max(surfacePoint.z - p.z, 0.0) * 0.9) * (0.42 * view.skyLight + 0.95
* sunlit
* view.sunInWater);
let extinction = view.absorb + bubbles;
let stepTransmittance = exp(-extinction * stepLength);
scattered +=
transmittance
* (view.scatter * 0.55 + (vec3f(0.62, 0.90, 0.95) + view.paleTint) * (bubbles * 0.24))
* arriving
/ extinction
* (1.0 - stepTransmittance);
transmittance *= stepTransmittance;
}
transmittance *= exp(-view.absorb * max(pathLength - marchLength, 0.0));
return
reflection * fresnel
+ (scattered + behind * transmittance) * (1.0 - fresnel)
+ min(
view.sunColor * (sunlit
* 0.62
* ggx(normal, toEye, view.sunDirection, 0.020 + 9.0 * view.pixelSize * surfaceDistance)
* schlick(dot(normalize(toEye + view.sunDirection), toEye), 0.02)
* 0.23),
vec3f(8),
);
}`,"../shaders/views/wetness.wgsl":`fn view_wetness(s: Surf) -> vec3f {
if (!s.isWater) {
return
mix(
vec3f(0.10, 0.085, 0.075),
vec3f(0.95, 0.36, 0.05),
smooth_ramp(0.05, 0.95, volume_at(s.position - s.rayDirection * 0.008).g),
)
* (0.35 + 0.65 * s.occlusion)
* s.hasRock;
}
let downDirection = normalize(s.rayDirection * 0.75 - s.normal * 0.35);
let depth = clamp(rock_hit_coarse(s.position, downDirection, 0.004, 0.8) * -downDirection.z / 0.30, 0.0, 1.0);
return
mix(
mix(vec3f(0.75, 0.95, 0.75), vec3f(0.02, 0.42, 0.50), smooth_ramp(0.0, 0.45, depth)),
vec3f(0.015, 0.04, 0.16),
smooth_ramp(0.35, 1.0, depth),
) * (0.6 + 0.4 * max(dot(s.normal, view.sunDirection), 0.0));
}`,"../shaders/whitewater/cohere.wgsl":`@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> foamLayers: array<f32>;
@group(0) @binding(2) var<storage, read_write> foamLayersBlurred: array<f32>;
@group(0) @binding(3) var<storage, read_write> foamPotential: array<f32>;
const REACH = 8;
fn weight(i: i32) -> f32 {
return exp(-f32(i * i) / 18.0) / 7.47;
}
@compute @workgroup_size(8, 8)
fn across(@builtin(global_invocation_id) invocation: vec3u) {
if (any(invocation.xy >= params.foamMapSize)) {
return;
}
let mapSize = vec2i(params.foamMapSize);
let cell = vec2i(invocation.xy);
var sum = 0.0;
for (var i = -REACH; i <= REACH; i++) {
sum += min(foamLayers[cell.y * mapSize.x + clamp(cell.x + i, 0, mapSize.x - 1)], 1.6) * weight(i);
}
foamLayersBlurred[cell.y * mapSize.x + cell.x] = sum;
}
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) invocation: vec3u) {
if (any(invocation.xy >= params.foamMapSize)) {
return;
}
let mapSize = vec2i(params.foamMapSize);
let cell = vec2i(invocation.xy);
var blurred = 0.0;
for (var i = -REACH; i <= REACH; i++) {
blurred += foamLayersBlurred[clamp(cell.y + i, 0, mapSize.y - 1) * mapSize.x + cell.x] * weight(i);
}
let layers = foamLayers[cell.y * mapSize.x + cell.x];
let crowding = clamp(layers - 0.35, 0.0, 8.0);
foamPotential[cell.y * mapSize.x + cell.x] =
mix(7.5e-4 * crowding, 1.3e-3 * min(layers * layers, 9.0), min(0.12 * params.cohesion, 1.0)) - 4.0e-4
* params.cohesion
* blurred;
}`,"../shaders/whitewater/compact.wgsl":`struct Particle {
position: vec3f,
id: u32,
}
struct Motion {
velocity: vec3f,
vxDx: f32,
vxDyz: vec2f,
vyDxy: vec2f,
vyDz: f32,
vzDx: f32,
vzDyz: vec2f,
}
struct Whitewater {
position: vec3f,
life: f32,
velocity: vec3f,
bits: u32,
}
struct Drop {
position: vec3f,
radius: f32,
velocity: vec3f,
id: u32,
}
struct Draw {
vertexCount: u32,
instanceCount: atomic<u32>,
firstVertex: u32,
firstInstance: u32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;
@group(0) @binding(2) var<storage, read> whitewater: array<Whitewater>;
@group(0) @binding(3) var<storage, read> surfaceDensity: array<f32>;
@group(0) @binding(4) var<storage, read_write> dropList: array<Drop>;
@group(0) @binding(5) var<storage, read_write> foamList: array<u32>;
@group(0) @binding(6) var<storage, read_write> drawArgs: array<Draw, 4>;
@group(0) @binding(7) var<storage, read> motions: array<Motion>;
@group(0) @binding(8) var<storage, read_write> domeList: array<u32>;
fn density_at(position: vec3f) -> f32 {
let voxel = min(vec3u(position / params.voxel), params.surfaceSize - 1u);
return surfaceDensity[(voxel.z * params.surfaceSize.y + voxel.y) * params.surfaceSize.x + voxel.x];
}
fn add_drop(drop: Drop) {
let slot = atomicAdd(&drawArgs[0].instanceCount, 1u);
if (slot < arrayLength(&dropList)) {
dropList[slot] = drop;
} else {
atomicSub(&drawArgs[0].instanceCount, 1u);
}
}
@compute @workgroup_size(256)
fn liquid(@builtin(global_invocation_id) invocation: vec3u) {
let index = invocation.x + invocation.y * 65536u;
if (index >= params.maxParticles) {
return;
}
let particle = particles[index];
if (particle.position.x <= 0.0 || wave_band(particle.position.xy) > 0.5) {
return;
}
let offset = 2.5 * params.voxel;
var nearby = max(density_at(particle.position), density_at(particle.position - vec3f(0, 0, offset)));
if (nearby > 0.2) {
return;
}
nearby =
max(
nearby,
max(
max(density_at(particle.position + vec3f(offset, 0, 0)), density_at(particle.position - vec3f(offset, 0, 0))),
max(density_at(particle.position + vec3f(0, offset, 0)), density_at(particle.position - vec3f(0, offset, 0))),
),
);
let clearance = 1.0 - smooth_ramp(0.05, 0.20, nearby);
if (clearance <= 0.02) {
return;
}
let random = hash1(particle.id);
add_drop(
Drop(
particle.position,
(0.5 + 2.2 * random * random * random) * 1e-3 * clearance,
motions[index].velocity,
particle.id,
),
);
}
@compute @workgroup_size(256)
fn white(@builtin(global_invocation_id) invocation: vec3u) {
let index = invocation.x + invocation.y * 65536u;
if (index >= params.maxWhitewater) {
return;
}
let particle = whitewater[index];
if (particle.life <= 0.0) {
return;
}
if ((particle.bits & 3u) == 0u) {
atomicAdd(&drawArgs[2].instanceCount, 1u);
let random = hash1(particle.bits >> 2u);
add_drop(
Drop(particle.position, (0.4 + 1.2 * random * random * random) * 1e-3, particle.velocity, particle.bits >> 2u),
);
} else {
foamList[atomicAdd(&drawArgs[1].instanceCount, 1u)] = index;
if (dome_radius(particle.bits >> 2u, particle.life) > 0.0) {
let slot = atomicAdd(&drawArgs[3].instanceCount, 1u);
if (slot < arrayLength(&domeList)) {
domeList[slot] = index;
} else {
atomicSub(&drawArgs[3].instanceCount, 1u);
}
}
}
}`,"../shaders/whitewater/diffuse.wgsl":`struct Whitewater {
position: vec3f,
life: f32,
velocity: vec3f,
bits: u32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> whitewater: array<Whitewater>;
@group(0) @binding(2) var<storage, read> gridVelocity: array<vec4f>;
@group(0) @binding(3) var<storage, read> solidDistance: array<f32>;
@group(0) @binding(4) var<storage, read> fillLevels: array<f32>;
@group(0) @binding(5) var<storage, read> foamLayers: array<f32>;
@group(0) @binding(6) var<storage, read> foamPotential: array<f32>;
@group(0) @binding(7) var<storage, read> bubbleSpots: array<vec4f>;
@group(0) @binding(8) var<storage, read> whitewaterCounts: array<u32>;
fn bubble_crowd(position: vec3f) -> f32 {
let cell = min(vec3u(max(position, vec3f(0)) * params.invDx * 0.5), params.volumeSize - 1u);
let foamCells = params.foamMapSize.x * params.foamMapSize.y;
let count = whitewaterCounts[foamCells + (cell.y * params.volumeSize.x + cell.x) * params.volumeSize.z + cell.z];
let edge = params.dx * 200.0;
return f32(count) / (edge * edge * edge) * 1.6e6 / f32(params.maxWhitewater);
}
fn sample_fill(position: vec3f) -> f32 {
let gridPosition = clamp(position * params.invDx - 0.5, vec3f(0), vec3f(params.gridSize) - 1.01);
let corner = vec3u(gridPosition);
let fraction = gridPosition - vec3f(corner);
let base = (corner.y * params.gridSize.x + corner.x) * params.gridSize.z + corner.z;
let strideX = params.gridSize.z;
let strideY = params.gridSize.x * params.gridSize.z;
let alongZ =
mix(
vec4f(
fillLevels[base],
fillLevels[base + strideX],
fillLevels[base + strideY],
fillLevels[base + strideY + strideX],
),
vec4f(
fillLevels[base + 1u],
fillLevels[base + strideX + 1u],
fillLevels[base + strideY + 1u],
fillLevels[base + strideY + strideX + 1u],
),
fraction.z,
);
let alongX = mix(alongZ.xz, alongZ.yw, fraction.x);
return mix(alongX.x, alongX.y, fraction.y);
}
fn pull_at(position: vec2f) -> f32 {
let mapPosition = clamp(position / params.foamMapCell - 0.5, vec2f(0), vec2f(params.foamMapSize) - 1.01);
let corner = vec2u(mapPosition);
let fraction = mapPosition - vec2f(corner);
let base = corner.y * params.foamMapSize.x + corner.x;
return
mix(
mix(foamPotential[base], foamPotential[base + 1u], fraction.x),
mix(foamPotential[base + params.foamMapSize.x], foamPotential[base + params.foamMapSize.x + 1u], fraction.x),
fraction.y,
);
}
fn elbow(position: vec3f, radius: f32) -> vec2f {
var shift = vec2f(0);
let centre = vec2i(position.xy / params.foamMapCell);
let mapSize = vec2i(params.foamMapSize);
for (var i = 0; i < 25; i++) {
let cell = centre + vec2i(i % 5, i / 5) - 2;
if (any(cell < vec2i(0)) || any(cell >= mapSize)) {
continue;
}
let other = bubbleSpots[cell.y * mapSize.x + cell.x];
if (other.w == 0.0) {
continue;
}
let offset = position - other.xyz;
let separation = length(offset);
let overlap = (radius + other.w) * 0.92 - separation;
if (overlap > 0.0 && separation > 1e-5) {
shift += offset.xy / separation * overlap * (other.w / (radius + other.w));
}
}
return shift;
}
fn swirl(position: vec3f, frequency: f32, phase: f32) -> vec2f {
let p = vec3f(position.xy * frequency, phase);
let n = noise(p);
return vec2f(noise(p + vec3f(0, 0.08, 0)) - n, n - noise(p + vec3f(0.08, 0, 0))) / 0.08;
}
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) invocation: vec3u) {
let index = invocation.x + invocation.y * 65536u;
if (index >= params.maxWhitewater) {
return;
}
var particle = whitewater[index];
if (particle.life <= 0.0) {
return;
}
if ((particle.bits & 3u) != 0u && (((index >> 8u) ^ params.stepIndex) & 1u) == 1u) {
whitewater[index].position = particle.position + particle.velocity * params.dt;
return;
}
let longDt = 2.0 * params.dt;
let previousKind = particle.bits & 3u;
let id = particle.bits >> 2u;
let fill = sample_fill(particle.position);
let dt = params.dt;
let buried = fill >= 0.80 || (fill > 0.55 && sample_fill(particle.position + vec3f(0, 0, 2.0 * params.dx)) > 0.6);
let airborne =
fill < 0.10 && (previousKind == 0u || (fill < 0.05 && sample_fill(
particle.position - vec3f(0, 0, 1.4 * params.dx),
) < 0.05));
let kind = select(select(1u, 2u, buried), 0u, airborne);
if (kind == 0u) {
particle.velocity *= 1.0 - (0.9 / (0.35 + hash1(id))) * dt * 0.6 * params.sprayDrag;
particle.velocity.z -= 9.81 * dt;
particle.position += particle.velocity * dt;
particle.life -= dt * 0.3;
if (previousKind != 0u) {
particle.life = min(particle.life, 1.0);
}
} else if (kind == 1u) {
let flow = sample_velocity(particle.position, particle.velocity);
if (previousKind == 0u) {
particle.life = min(particle.life, 0.35);
}
let probe = vec2f(0.7 * params.dx, 0);
let fillGradient =
vec3f(
sample_fill(particle.position + probe.xyy) - sample_fill(particle.position - probe.xyy),
sample_fill(particle.position + probe.yxy) - sample_fill(particle.position - probe.yxy),
sample_fill(particle.position + probe.yyx) - sample_fill(particle.position - probe.yyx),
) / (1.4 * params.dx);
let gradientLength = length(fillGradient);
var drift = flow;
if (gradientLength > 6.0) {
drift +=
fillGradient
/ gradientLength
* clamp((0.45 - fill) / gradientLength, -0.6 * params.dx, 0.6 * params.dx)
* min(12.0, 1.0 / longDt);
}
let eddySpeed = 0.040 + 0.065 * min(length(flow), 2.0);
let probeStep = 0.005;
let jitter = vec2f(hash1(id ^ (params.stepIndex * 31u)), hash1(id ^ (params.stepIndex * 57u))) * 2.0 - 1.0;
var push =
vec2f(
pull_at(particle.position.xy + vec2f(probeStep, 0)) - pull_at(particle.position.xy - vec2f(probeStep, 0)),
pull_at(particle.position.xy + vec2f(0, probeStep)) - pull_at(particle.position.xy - vec2f(0, probeStep)),
) / (-2.0 * probeStep);
let mapCell = min(vec2u(max(particle.position.xy, vec2f(0)) / params.foamMapCell), params.foamMapSize - 1u);
let held = smooth_ramp(0.10, 0.9, foamLayers[mapCell.y * params.foamMapSize.x + mapCell.x]);
push *= 0.32 / max(length(push), 0.32);
var curl = vec2f(0);
if ((((params.stepIndex >> 1u) ^ id) & 1u) == 0u) {
curl = swirl(particle.position, 24.0, params.time * 1.6) * 2.0;
} else {
curl = swirl(particle.position + 3.0, 62.0, params.time * 3.0) * 1.5;
}
drift +=
vec3f(
curl * (eddySpeed * params.foamSpread * (1.0 - 0.6 * held))
+ push
+ jitter * 1.7 * sqrt(1.2e-4 / longDt) * (1.0 - 0.75 * held),
0.0,
);
let bubbleRadius = dome_radius(id, particle.life);
if (bubbleRadius > 0.0) {
let away = elbow(particle.position, bubbleRadius) * 10.0;
drift += vec3f(away * min(1.0, 0.15 / max(length(away), 1e-6)), 0.0);
}
if (bubbleRadius > 0.0) {
drift += vec3f(push * 0.8 * params.cohesion, 0.0);
}
particle.velocity = flow;
particle.position += flow * dt + (drift - flow) * longDt;
particle.life -= longDt / params.foamLife * mix(select(1.5, 9.0, dome_radius(id, 1.0) > 0.0), 0.65, held);
} else {
particle.velocity =
sample_velocity(particle.position, particle.velocity) + vec3f(
0,
0,
(0.06 + 0.32 * pow(hash1(id), 2.0)) * params.bubbleRise,
);
if (sample_solid(particle.position) < params.dx) {
let away = solid_normal(particle.position);
particle.velocity -= away * min(dot(particle.velocity, away), 0.0);
}
particle.position += particle.velocity * dt;
let crowd = bubble_crowd(particle.position);
let random = hash3(i32(id), i32(params.stepIndex), 5);
let jitter = vec3f(hash1(random), hash1(random + 1u), hash1(random + 2u)) * 2.0 - 1.0;
particle.position += jitter * 1.7 * sqrt(2.0 * 0.002 * smooth_ramp(3.0, 40.0, crowd) * longDt);
particle.life -= longDt * 0.12 / params.bubbleLife;
}
let rockDistance = sample_solid(particle.position);
if (rockDistance < 0.0) {
if (kind == 0u) {
particle.life = -1.0;
} else {
particle.position += solid_normal(particle.position) * min(-rockDistance, params.dx);
}
}
if (any(particle.position < vec3f(1.5 * params.dx)) || any(particle.position > DOMAIN - 1.6 * params.dx)) {
particle.life = -1.0;
}
particle.bits = kind | (id << 2u);
whitewater[index] = particle;
}`,"../shaders/whitewater/domes.wgsl":`struct Whitewater {
position: vec3f,
life: f32,
velocity: vec3f,
bits: u32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> whitewater: array<Whitewater>;
@group(0) @binding(2) var<storage, read> domeList: array<u32>;
@group(0) @binding(3) var depthTexture: texture_2d<f32>;
struct VertexOut {
@builtin(position) position: vec4f,
@location(0) @interpolate(flat) sphere: vec4f,
@location(1) @interpolate(flat) milkiness: f32,
}
@vertex
fn vs(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> VertexOut {
var out: VertexOut;
out.position = vec4f(2, 2, 2, 1);
let particle = whitewater[domeList[instance]];
var radius = dome_radius(particle.bits >> 2u, particle.life);
let projected = project_point(particle.position);
if (projected.z < 0.1 || any(projected.xy < vec2f(0)) || any(projected.xy >= view.resolution)) {
return out;
}
let rayDir = pixel_ray(projected.xy);
let surfaceDistance = textureLoad(depthTexture, vec2i(projected.xy), 0).r;
let surfacePoint = view.eye + rayDir * surfaceDistance;
radius *=
(1.0 - smooth_ramp(
0.6 * params.dx,
1.8 * params.dx,
abs(surfacePoint.z - particle.position.z),
)) * (1.0 - smooth_ramp(0.03, 0.06, distance(surfacePoint, particle.position)));
let radiusPixels = radius / (projected.z * view.pixelSize);
if (radiusPixels < 0.7) {
return out;
}
let probe = vec2f(max(radiusPixels, 2.0), 0);
let lastPixel = vec2f(view.resolution) - 1.0;
let pixelRight = clamp(projected.xy + probe.xy, vec2f(0), lastPixel);
let pixelBelow = clamp(projected.xy + probe.yx, vec2f(0), lastPixel);
let edgeRight = pixel_ray(pixelRight) * textureLoad(depthTexture, vec2i(pixelRight), 0).r - rayDir * surfaceDistance;
let edgeBelow = pixel_ray(pixelBelow) * textureLoad(depthTexture, vec2i(pixelBelow), 0).r - rayDir * surfaceDistance;
var up = vec3f(0, 0, 1);
if (max(length(edgeRight), length(edgeBelow)) < 6.0 * radius) {
let normal = cross(edgeRight, edgeBelow);
up = normalize(normal * -sign(dot(normal, rayDir)) + 1e-12);
}
let centre = surfacePoint - up * (0.22 * radius);
let projectedCentre = project_point(centre);
let uv = vec2f(f32(vertex & 1u), f32(vertex >> 1u)) * 2.0 - 1.0;
out.sphere = vec4f(centre - view.eye, radius);
out.milkiness = hash1((particle.bits >> 2u) ^ 0x77a1u);
out.position =
vec4f(
(projectedCentre.xy + uv * (radiusPixels * 1.08 + 1.0)) / view.resolution * vec2f(2, -2) + vec2f(-1, 1),
0.5,
1.0,
);
return out;
}
struct Out {
@location(0) n: vec4f,
@builtin(frag_depth) z: f32,
}
@fragment
fn fs(in: VertexOut) -> Out {
let rayDir = pixel_ray(in.position.xy);
let centre = in.sphere.xyz;
let radius = in.sphere.w;
let along = dot(centre, rayDir);
let halfChordSquared = radius * radius - (dot(centre, centre) - along * along);
if (halfChordSquared <= 0.0) {
discard;
}
let hitDistance = along - sqrt(halfChordSquared);
let surfaceDistance = textureLoad(depthTexture, vec2i(in.position.xy), 0).r;
if (hitDistance > surfaceDistance) {
discard;
}
return
Out(
vec4f(
(rayDir * hitDistance - centre) / radius,
1.0 + floor(min(2.0 * radius / (hitDistance * view.pixelSize), 100.0)) + 0.9 * in.milkiness,
),
hitDistance / 60.0,
);
}`,"../shaders/whitewater/domesize.wgsl":`fn dome_radius(id: u32, life: f32) -> f32 {
let coarse = (id >> 29u) == 1u;
let share = select(0.03, 0.30, coarse) * 2.0e6 / f32(params.maxWhitewater);
let pick = hash1(id ^ 0x5bd1u);
if (pick >= share) {
return 0.0;
}
let u = pick / share;
let u2 = u * u;
return
params.bubbleSize
* select(0.5e-3 + 1.2e-3 * u2, 0.6e-3 + 1.3e-3 * u2 + 1.8e-3 * u2 * u2 * u2 * u2, coarse)
* clamp(0.15 + 0.7 * life, 0.0, 1.0);
}`,"../shaders/whitewater/drops.wgsl":`struct Drop {
position: vec3f,
radius: f32,
velocity: vec3f,
id: u32,
}
@group(0) @binding(0) var<storage, read> dropList: array<Drop>;
@group(0) @binding(1) var depthTexture: texture_2d<f32>;
struct VertexOut {
@builtin(position) position: vec4f,
@location(0) offset: vec2f,
@location(1) @interpolate(flat) axis: vec2f,
@location(2) @interpolate(flat) shape: vec4f,
@location(3) @interpolate(flat) id: u32,
@location(4) @interpolate(flat) dim: f32,
}
@vertex
fn vs(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> VertexOut {
let drop = dropList[instance];
let projected = project_point(drop.position);
let pixelsPerMetre = 1.0 / (projected.z * view.pixelSize);
let random = hash1(drop.id ^ 77u);
let trueRadius = drop.radius * view.dropScale * pixelsPerMetre * (0.45 + 0.75 * random * random);
let radius = max(trueRadius, 0.5);
let motion = vec2f(dot(drop.velocity, view.right), -dot(drop.velocity, view.up)) * 0.0014 * pixelsPerMetre;
let streak = length(motion);
let axis = select(vec2f(1, 0), motion / streak, streak > 1e-3);
let halfStreak = streak * 0.5;
let uv = vec2f(f32(vertex & 1u), f32(vertex >> 1u)) * 2.0 - 1.0;
let offset = uv * vec2f(radius + halfStreak + 1.0, radius + 1.0);
var out: VertexOut;
out.offset = offset;
out.axis = axis;
out.shape = vec4f(radius, halfStreak, projected.z, length(drop.velocity));
out.dim = min(trueRadius * 2.0, 1.0);
out.id = drop.id;
out.position =
vec4f(
(projected.xy + axis * offset.x + vec2f(-axis.y, axis.x) * offset.y) / view.resolution * vec2f(2, -2) + vec2f(
-1,
1,
),
0.5,
1,
);
if (projected.z < 0.1) {
out.position = vec4f(2, 2, 2, 1);
}
return out;
}
@fragment
fn fs(in: VertexOut) -> @location(0) vec4f {
let radius = in.shape.x;
let halfStreak = in.shape.y;
let halfWidth = sqrt(max((radius + 0.4) * (radius + 0.4) - in.offset.y * in.offset.y, 0.0));
let halfExposure = max(halfStreak, 0.5);
let blur =
clamp(
(min(in.offset.x + halfWidth, halfExposure) - max(in.offset.x - halfWidth, -halfExposure)) / (2.0 * halfExposure),
0.0,
1.0,
);
let toAxis = vec2f(in.offset.x - clamp(in.offset.x, -halfStreak, halfStreak), in.offset.y);
let coverage = clamp(radius - length(toAxis) + 0.5, 0.0, 1.0);
let rayDir = pixel_ray(in.position.xy);
if
(coverage <= 0.0 || in.shape.z > textureLoad(depthTexture, vec2i(in.position.xy), 0).r * dot(
rayDir,
view.forward,
) + 0.002)
{
discard;
}
let touch =
0.25 + 0.75 * smooth_ramp(
-0.001,
0.008,
textureLoad(depthTexture, vec2i(in.position.xy), 0).r * dot(rayDir, view.forward) - in.shape.z,
);
let local = toAxis / radius;
let facing = sqrt(max(1.0 - dot(local, local), 0.0));
let onScreen = in.axis * local.x + vec2f(-in.axis.y, in.axis.x) * local.y;
let n = normalize(view.right * onScreen.x - view.up * onScreen.y - view.forward * facing);
let mode = view_mode_at(in.position.xy);
if (mode >= 3.0) {
discard;
}
if (mode == 1.0) {
return
vec4f(
vec3f(0.62 * (0.50 + 0.22 * n.z + 0.62 * max(dot(n, normalize(vec3f(-0.55, -0.25, 0.80))), 0.0))),
coverage,
);
}
if (mode == 2.0) {
return
vec4f(
mix(vec3f(1.0, 0.30, 0.04), vec3f(1.0, 0.92, 0.55), clamp(in.shape.w / 3.0, 0.0, 1.0)) * (0.35 + 0.65 * facing),
coverage,
);
}
let skyShare = smooth_ramp(-0.2, 0.9, -n.z);
let sparkle = hash1(in.id ^ 9u);
let glint = min(ggx(n, -rayDir, view.sunDirection, 0.2) * 0.10 + 0.05 * pow(hash1(in.id ^ 5u), 6.0), 1.5);
let color =
vec3f(0.62, 0.72, 0.78)
* (0.34 + 0.42 * skyShare * skyShare + 0.35 * sparkle * sparkle * sparkle)
* (0.4 * view.skyLight + 0.6 * view.sunInWater)
+ view.sunColor * glint
+ vec3f(0.5, 0.58, 0.66) * schlick(facing, 0.03) * 0.25 * view.skyLight;
return vec4f(color, coverage * blur * in.dim * touch * (0.55 - 0.25 * facing));
}`,"../shaders/whitewater/emit.wgsl":`struct Particle {
position: vec3f,
id: u32,
}
struct Motion {
velocity: vec3f,
vxDx: f32,
vxDyz: vec2f,
vyDxy: vec2f,
vyDz: f32,
vzDx: f32,
vzDyz: vec2f,
}
struct Whitewater {
position: vec3f,
life: f32,
velocity: vec3f,
bits: u32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;
@group(0) @binding(2) var<storage, read> fillLevels: array<f32>;
@group(0) @binding(3) var<storage, read_write> whitewater: array<Whitewater>;
@group(0) @binding(4) var<storage, read_write> whitewaterHead: atomic<u32>;
@group(0) @binding(6) var<storage, read> motions: array<Motion>;
fn create_whitewater(position: vec3f, life: f32, velocity: vec3f, kind: u32, random: u32) {
let tries = u32(6.0 * clamp(params.swell.w - 1.0, 0.0, 1.0) + hash1(random));
var slot = atomicAdd(&whitewaterHead, 1u) % params.maxWhitewater;
for (var attempt = 0u; attempt < tries && whitewater[slot].life > 0.0; attempt++) {
slot = atomicAdd(&whitewaterHead, 1u) % params.maxWhitewater;
}
let coarse =
noise(vec3f(position.xy * 11.0, params.time * 0.8)) + 0.5 * noise(
vec3f(position.xy * 27.0, params.time * 1.5 + 9.0),
) > 0.20;
whitewater[slot] =
Whitewater(position, life, velocity, kind | (((random & 0x1fffffffu) | select(0u, 0x20000000u, coarse)) << 2u));
}
fn lace(position: vec2f, random: f32) -> bool {
let p = vec3f(position, params.time * 0.05) * 5.0;
let bent = p + vec3f(noise(p * 1.3 + 5.0), noise(p * 1.3 + 9.0), 0.0) * 0.7;
let wideThreads = 1.0 - abs(noise(bent * 1.7) * 2.2);
let fineThreads = 1.0 - abs(noise(bent * 4.3 + 3.0) * 2.2);
return
random < smooth_ramp(0.55, 1.0, wideThreads * 0.65 + fineThreads * 0.45) * smooth_ramp(
-0.05,
0.35,
fbm(p * 0.6 + 20.0, 3),
);
}
fn patches(position: vec2f, random: f32) -> bool {
let p = vec3f(position, params.time * 0.03);
let bent = p + vec3f(noise(p * 9.0 + 5.0), noise(p * 9.0 + 9.0), 0.0) * 0.035;
let region = noise(p * 2.2 + 31.0);
let blobs =
max(
smooth_ramp(0.30, 0.40, noise(bent * 9.0) + 0.35 * region),
smooth_ramp(0.38, 0.48, noise(bent * 21.0 + 7.0) + 0.3 * region),
);
let threads = smooth_ramp(0.93, 0.98, 1.0 - abs(noise(bent * 7.0 + 17.0))) * smooth_ramp(-0.05, 0.15, region);
return random < max(blobs, threads * 0.6);
}
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) invocation: vec3u) {
let index = invocation.x + invocation.y * 65536u;
if (index >= params.maxParticles) {
return;
}
let particle = particles[index];
if (particle.position.x <= 0.0) {
return;
}
if (any(particle.position < vec3f(4.0 * params.dx)) || any(particle.position > DOMAIN - 4.0 * params.dx)) {
return;
}
let cell = vec3u(particle.position * params.invDx);
let cellIndex = (cell.y * params.gridSize.x + cell.x) * params.gridSize.z + cell.z;
let fill = fillLevels[cellIndex];
if (fill < 0.06 || fill > 0.93) {
return;
}
let strideX = params.gridSize.z;
let strideY = params.gridSize.x * params.gridSize.z;
if
(min(
fillLevels[cellIndex + 2u],
min(
min(fillLevels[cellIndex + 2u * strideX], fillLevels[cellIndex - 2u * strideX]),
min(fillLevels[cellIndex + 2u * strideY], fillLevels[cellIndex - 2u * strideY]),
),
) > 0.40)
{
return;
}
let motion = motions[index];
let random = hash3(i32(index), i32(params.stepIndex), 17);
let r = vec4f(hash1(random), hash1(random + 1u), hash1(random + 2u), hash1(random + 3u));
let edge = wave_band(particle.position.xy);
let perParticle = f32(params.maxWhitewater) / 1.0e6 * 1.3e6 / f32(params.maxParticles);
if (edge > 0.05) {
if
(edge < 0.7
&& r.x < 14.0 * params.dt * perParticle * params.swell.w * params.seaFoam
&& lace(particle.position.xy - WAVE_DIRECTION * 0.45 * params.time, r.y))
{
create_whitewater(particle.position, 0.4 + 2.6 * r.z, motion.velocity, 1u, random);
}
return;
}
if
(params.calm > 0.0
&& fill < 0.6
&& r.x < 9.0 * params.calm * params.dt * perParticle * params.swell.w * params.seaFoam
&& patches(particle.position.xy - WAVE_DIRECTION * 0.04 * params.time, r.y))
{
create_whitewater(particle.position, 3.0 + 6.0 * r.z, motion.velocity, 1u, random);
}
let squeeze = min(vec3f(motion.vxDx, motion.vyDxy.y, motion.vzDyz.y), vec3f(0));
let shear = vec3f(motion.vxDyz.x + motion.vyDxy.x, motion.vxDyz.y + motion.vzDx, motion.vyDz + motion.vzDyz.x) * 0.5;
let spin = vec3f(motion.vxDyz.x - motion.vyDxy.x, motion.vxDyz.y - motion.vzDx, motion.vyDz - motion.vzDyz.x) * 0.5;
let trapping =
0.42
* params.dx
* sqrt(2.6 * dot(squeeze, squeeze) + 0.8 * dot(shear, shear) + 0.5 * dot(spin, spin))
* sqrt(0.012 / params.dx);
let speed = length(motion.velocity);
let rate =
115.0
* perParticle
* params.swell.w
* smooth_ramp(0.06 * params.shearLimit, 0.40 * params.shearLimit, trapping)
* smooth_ramp(0.15 * params.speedLimit, 1.2 * params.speedLimit, speed);
let force = smooth_ramp(0.10 * params.shearLimit, 0.60 * params.shearLimit, trapping) * smooth_ramp(0.3, 2.0, speed);
var remaining = i32(rate * params.dt + r.x);
while (remaining > 0) {
let birthRandom = hash3(i32(random), remaining, 3);
let e = vec3f(hash1(birthRandom), hash1(birthRandom + 1u), hash1(birthRandom + 2u));
let jitter = e * 2.0 - 1.0;
let choice = hash1(birthRandom + 3u);
if (fill < 0.36 && speed > 0.9 && choice < 0.46 * params.sprayShare) {
create_whitewater(
particle.position + jitter * 0.35 * params.dx,
3.0,
motion.velocity * (1.0 + 0.25 * e.x) + jitter.yzx * 0.22 * speed,
0u,
birthRandom,
);
} else {
create_whitewater(
particle.position + jitter * 0.35 * params.dx - vec3f(0, 0, 0.09 * force * e.z * e.z),
(1.4 + 5.0 * force) * -log(max(1.0 - 0.95 * e.y, 1e-3)) + 0.25,
motion.velocity,
1u,
birthRandom,
);
}
remaining--;
}
}`,"../shaders/whitewater/foam.wgsl":`struct Whitewater {
position: vec3f,
life: f32,
velocity: vec3f,
bits: u32,
}
@group(0) @binding(0) var<storage, read> whitewater: array<Whitewater>;
@group(0) @binding(1) var<storage, read> foamList: array<u32>;
@group(0) @binding(2) var depthTexture: texture_2d<f32>;
const SOFT = 2.6;
struct VertexOut {
@builtin(position) position: vec4f,
@location(0) uv: vec2f,
@location(1) @interpolate(flat) depthAlphaHeight: vec3f,
@location(2) @interpolate(flat) color: vec3f,
}
fn sprite(vertex: u32, instance: u32, points: bool) -> VertexOut {
let particle = whitewater[foamList[instance]];
let projected = project_point(particle.position);
let uv = vec2f(f32(vertex & 1u), f32(vertex >> 1u)) * 2.0 - 1.0;
let isBubble = (particle.bits & 3u) == 2u;
var out: VertexOut;
let random = hash1(particle.bits >> 2u);
out.position = vec4f(2, 2, 2, 1);
if (projected.z < 0.1 || any(projected.xy < vec2f(-40)) || any(projected.xy > view.resolution + 40.0)) {
return out;
}
if (!points && all(projected.xy >= vec2f(0)) && all(projected.xy < view.resolution)) {
let margin = view.foamRadius * SOFT;
if
(projected.z - textureLoad(depthTexture, vec2i(projected.xy), 0).r * dot(
pixel_ray(projected.xy),
view.forward,
) > 4.0 * view.foamRadius + 0.03 + margin)
{
return out;
}
}
let softRadius = max(view.foamRadius * SOFT * (0.7 + 0.6 * random) / (projected.z * view.pixelSize), 1.0);
let radius = select(softRadius, max(softRadius * 0.35 / SOFT, 0.8), points);
out.uv = uv;
out.position = vec4f((projected.xy + uv * radius) / view.resolution * vec2f(2, -2) + vec2f(-1, 1), 0.5, 1.0);
let alpha = 0.62 * view.foamCover * min(particle.life * 2.1, 1.0) * select(1.0, 0.55, isBubble);
out.depthAlphaHeight = vec3f(projected.z, alpha, 0.45 + 0.55 * fract(random * 57.0));
out.color =
select(
mix(vec3f(0.02, 0.55, 0.60), vec3f(0.75, 1.0, 0.95), min(particle.life * 0.5, 1.0)),
vec3f(0.016, 0.18, 0.68),
isBubble,
) * 0.30;
return out;
}
@vertex
fn vs(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> VertexOut {
return sprite(vertex, instance, false);
}
@vertex
fn vs_points(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> VertexOut {
return sprite(vertex, instance, true);
}
@fragment
fn fs(in: VertexOut) -> @location(0) vec4f {
let falloff = 1.0 - dot(in.uv, in.uv);
if (falloff <= 0.0) {
discard;
}
let surfaceDepth =
textureLoad(depthTexture, vec2i(in.position.xy), 0).r * dot(pixel_ray(in.position.xy), view.forward);
let behind = in.depthAlphaHeight.x - surfaceDepth;
let seen =
select(
select(1.0, 0.0, behind < -0.03),
exp(-(behind - view.foamRadius * 4.0) * 150.0),
behind > view.foamRadius * 4.0,
);
let core = 1.0 - dot(in.uv, in.uv) * (SOFT / 1.15) * (SOFT / 1.15);
return
vec4f(
0.58 * falloff * falloff * in.depthAlphaHeight.y * seen,
0,
0,
sqrt(max(core, 0.0)) * in.depthAlphaHeight.z * min(in.depthAlphaHeight.y * 1.8, 1.0) * seen,
);
}
@fragment
fn points(in: VertexOut) -> @location(0) vec4f {
if (view_mode_at(in.position.xy) != 2.0) {
discard;
}
let surfaceDepth =
textureLoad(depthTexture, vec2i(in.position.xy), 0).r * dot(pixel_ray(in.position.xy), view.forward);
if (dot(in.uv, in.uv) > 1.0 || in.depthAlphaHeight.x > surfaceDepth + 0.25) {
discard;
}
return vec4f(in.color, 0);
}`,"../shaders/whitewater/raft.wgsl":`@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> whitewaterCounts: array<u32>;
@group(0) @binding(2) var<storage, read_write> foamLayers: array<f32>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) invocation: vec3u) {
if (any(invocation.xy >= params.foamMapSize)) {
return;
}
var sum = 0.0;
let weights = array(1.0, 4.0, 6.0, 4.0, 1.0);
for (var i = 0; i < 25; i++) {
let offset = vec2i(i % 5, i / 5);
let cell = vec2u(clamp(vec2i(invocation.xy) + offset - 2, vec2i(0), vec2i(params.foamMapSize) - 1));
sum += f32(whitewaterCounts[cell.y * params.foamMapSize.x + cell.x]) * weights[offset.x] * weights[offset.y];
}
let closedLayer =
26.0 * (params.foamMapCell / 0.006) * (params.foamMapCell / 0.006) * f32(params.maxWhitewater) / 2.5e6;
foamLayers[invocation.y * params.foamMapSize.x + invocation.x] = sum / 256.0 / closedLayer;
}`,"../shaders/whitewater/scatter.wgsl":`struct Whitewater {
position: vec3f,
life: f32,
velocity: vec3f,
bits: u32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> whitewater: array<Whitewater>;
@group(0) @binding(2) var<storage, read_write> whitewaterCounts: array<atomic<u32>>;
@group(0) @binding(3) var<storage, read_write> bubbleSpots: array<vec4f>;
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) invocation: vec3u) {
let index = invocation.x + invocation.y * 65536u;
if (index >= params.maxWhitewater) {
return;
}
let particle = whitewater[index];
if (particle.life <= 0.0) {
return;
}
let kind = particle.bits & 3u;
if (kind == 1u) {
let cell = vec2u(particle.position.xy / params.foamMapCell);
atomicAdd(&whitewaterCounts[cell.y * params.foamMapSize.x + cell.x], 1u);
let radius = dome_radius(particle.bits >> 2u, particle.life);
if (radius > 0.0) {
bubbleSpots[cell.y * params.foamMapSize.x + cell.x] = vec4f(particle.position, radius);
}
}
if (kind == 2u) {
let cell = vec3u(particle.position * params.invDx * 0.5);
atomicAdd(
&whitewaterCounts[params.foamMapSize.x * params.foamMapSize.y
+ (cell.y * params.volumeSize.x + cell.x) * params.volumeSize.z
+ cell.z],
1u,
);
}
}`}))){let n=e.split(`/`).at(-1).replace(`.wgsl`,``);if(n in u)throw Error(`Two shaders are called ${n}.wgsl`);u[n]=t}var d=new Set([`previousDepth`,`rockDepthTexture`,`depthTexture`]),f=/@group\((\d)\)\s+@binding\((\d+)\)\s+var(?:<([^>]+)>)?\s+(\w+):\s+([^;]+);/g,p=class e{device;timestamps;resourceIds=new WeakMap;nextId=1;bindGroups=new WeakMap;modules=new Map;constructor(e){this.device=e,this.timestamps=e.features.has(`timestamp-query`)}static async create(){if(!navigator.gpu)throw Error(`This browser does not support WebGPU. Try a current version of Chrome, Edge or Safari.`);let t=await navigator.gpu.requestAdapter({powerPreference:`high-performance`});if(!t)throw Error(`WebGPU is available, but no graphics adapter was found. Check that hardware acceleration is switched on.`);let{maxBufferSize:n,maxStorageBufferBindingSize:r}=t.limits;return new e(await t.requestDevice({requiredFeatures:t.features.has(`timestamp-query`)?[`timestamp-query`]:[],requiredLimits:{maxBufferSize:n,maxStorageBufferBindingSize:r}}))}buffer(e,t,n=0){return this.device.createBuffer({label:e,size:Math.ceil(t/16)*16,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC|n})}uniform(e,t){return this.device.createBuffer({label:e,size:t,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})}program(e,t){let n=e.at(-1),r=e.map(e=>{let t=u[e];if(t===void 0)throw Error(`Missing shader ${e}.wgsl`);return t}).join(`
`),i=this.modules.get(r);i||(i=this.device.createShaderModule({label:n,code:r}),this.modules.set(r,i));let a=[],o=[];for(let[,e,n,i,s,c]of r.matchAll(f)){let r=Number(e),l=Number(n),u={binding:l,visibility:t};i===`uniform`?u.buffer={type:`uniform`}:i?.startsWith(`storage`)?u.buffer={type:i.includes(`read_write`)?`storage`:`read-only-storage`}:c===`sampler`?u.sampler={}:c.startsWith(`texture_storage_3d`)?u.storageTexture={format:`rgba16float`,viewDimension:`3d`}:u.texture={sampleType:d.has(s)?`unfilterable-float`:`float`,viewDimension:c.startsWith(`texture_3d`)?`3d`:`2d`},(a[r]??=[]).push({group:r,binding:l,name:s}),(o[r]??=[]).push(u)}let s=Array.from(o,(e,t)=>this.device.createBindGroupLayout({label:`${n}:${t}`,entries:e??[]}));return{module:i,slots:a,layouts:s,layout:this.device.createPipelineLayout({bindGroupLayouts:s}),code:r}}async compute(e,t=`main`,n){let r=this.program(e,GPUShaderStage.COMPUTE),i=RegExp(`@workgroup_size\\(([^)]+)\\)\\s+fn ${t}\\b`).exec(r.code)[1].split(`,`).map(Number);return{pipeline:await this.device.createComputePipelineAsync({label:`${e.at(-1)}.${t}`,layout:r.layout,compute:{module:r.module,entryPoint:t,constants:n}}),slots:r.slots,layouts:r.layouts,size:[i[0],i[1]??1,i[2]??1]}}async render(e,t,n={}){let{vs:r,fs:i,constants:a,strip:o,depth:s}=n,c=this.program(r?e:[`fullscreen`,...e],GPUShaderStage.FRAGMENT|(r?GPUShaderStage.VERTEX:0));return{pipeline:await this.device.createRenderPipelineAsync({label:e.at(-1),layout:c.layout,vertex:{module:c.module,entryPoint:r??`vs`},fragment:{module:c.module,entryPoint:i??`main`,constants:a,targets:t},primitive:{topology:o?`triangle-strip`:`triangle-list`},depthStencil:s?{format:`depth32float`,depthWriteEnabled:!0,depthCompare:`less`}:void 0}),slots:c.slots,layouts:c.layouts}}idOf(e){let t=this.resourceIds.get(e);return t||(t=this.nextId++,this.resourceIds.set(e,t)),t}bind(e,t,n){let r=this.bindGroups.get(t);r||(r=new Map,this.bindGroups.set(t,r)),t.slots.forEach((i,a)=>{let o=i.map(({name:e})=>{let t=n[e];if(!t)throw Error(`No resource bound for "${e}"`);return t}),s=`${a}:${o.map(e=>this.idOf(e)).join()}`,c=r.get(s);c||(c=this.device.createBindGroup({layout:t.layouts[a],entries:i.map(({binding:e},t)=>({binding:e,resource:o[t]instanceof GPUBuffer?{buffer:o[t]}:o[t]}))}),r.set(s,c)),e.setBindGroup(a,c)})}forgetBindGroups(){this.bindGroups=new WeakMap}run(e,t,n,r){e.setPipeline(t.pipeline),this.bind(e,t,n),e.dispatchWorkgroups(Math.ceil(r[0]/t.size[0]),Math.ceil((r[1]??1)/t.size[1]),Math.ceil((r[2]??1)/t.size[2]))}},m=e=>[Math.min(e,65536),Math.ceil(e/65536)],h={water:{color:`#1a8d9a`,clarity:1,ripples:1,reflections:1},light:{direction:-25.8,height:51.3,sun:1,sky:1},motion:{waves:1,apic:1},emission:{amount:1,openSea:1,shear:1,speed:1},foam:{color:`#e2e9ee`,coverage:1,size:1,bubbles:1,cohesion:1,lifetime:1,spread:1},bubbles:{brightness:1,rise:1,lifetime:1},spray:{amount:1,size:1,drag:1}},g=structuredClone(h),_=Math.PI/180,v=(e,t,n)=>Math.min(Math.max(e,t),n),y=(e,t,n)=>{let r=v((n-e)/(t-e),0,1);return r*r*(3-2*r)},b=e=>[1,3,5].map(t=>{let n=parseInt(e.slice(t,t+2),16)/255;return n<=.04045?n/12.92:((n+.055)/1.055)**2.4}),x=(e,t)=>{let n=b(t);return b(e).map((e,t)=>e/n[t])},S=[.03,.31,.335],C=[17,7,6.2];function w({water:e,foam:t,bubbles:n}){let r=x(e.color,h.water.color),i=Math.max((r[0]+r[1]+r[2])/3,.001),a=C.map((t,n)=>t*v(Math.max(r[n]/i,.001)**-.5,.4,2.5)/e.clarity),o=S.map((e,t)=>e*r[t]*(a[t]/C[t])),s=r.map((e,t)=>v(5*S[t]*.75/C[t]*(e-1),-.3,.35));return[...o,e.ripples,...a,e.reflections,...x(t.color,h.foam.color),t.coverage,...s,n.brightness]}var T=[4.95,4.75,4.4],E=[.045,.105,.21],D=[.3,.34,.46],O=[.1,-.04,-.12],k=[1.5,.62,.22],A=e=>1/(Math.sin(e*_)+.50572*(e+6.07995)**-1.6364),j=e=>.45*y(-6,32,e)+.55*y(0,5,e)*Math.exp(-.105*A(e))*Math.sin(Math.max(e,0)*_);function ee({light:e}){let{height:t}=e,n=h.light.height,r=e.direction*_,i=Math.cos(t*_),a=y(0,5,t),o=A(t)-A(n),s=E.map(t=>Math.exp(-t*o)*a*e.sun),c=y(-6,32,t)/y(-6,32,n),l=1-y(4,30,t),u=D.map((t,n)=>(t+(1-t)*c)*(1+l*c*O[n])*e.sky),d=.35+.65*Math.sin(t*_)/Math.sin(n*_),f=Math.min((j(n)/Math.max(j(t),.001))**.45,2.2),p=s.map(e=>e*f),m=u.map(e=>e*f);return[Math.sin(r)*i,Math.cos(r)*i,Math.sin(t*_),0,...p.map((e,t)=>e*T[t]),0,...m,0,...p.map(e=>e*d),0,...k.map(n=>n*l*y(-1,6,t)*e.sun),0]}var te=-110,ne=55;function M({motion:e,emission:t,foam:n,bubbles:r,spray:i}){let a=1-Math.min(e.waves,1);return[t.openSea,i.amount,t.shear,t.speed,n.lifetime,n.spread,r.lifetime,r.rise,i.drag,e.apic,n.cohesion,a,n.bubbles,0,0,0]}var N=[-.92,-.3,0],P=[3.84,3.6,.96],F=8,re=[16,8,4,2,1,1],I=.8,ie=class e{gpu;texture;view;voxel=0;version=0;kernels;constructor(t){this.gpu=t,this.kernels=e.compile(t)}static async compile(e){let t=[`common`,`terrain`,`bake`],n=(t,n)=>e.compute([`clearance`],t,n),[r,i,a,o,s,c,l]=await Promise.all([e.compute(t,`rock`),e.compute(t,`settle`),n(`seed`,{SIDE:1}),n(`limit`,{SIDE:1}),n(`seed`,{SIDE:-1}),n(`limit`,{SIDE:-1}),Promise.all(re.map(e=>n(`spread`,{STRIDE:e})))]);return{field:r,settle:i,seedOutside:a,limitOutside:o,seedInside:s,limitInside:c,jumps:l}}async bake(e,t){if(e===this.voxel)return;let{gpu:n}=this,{queue:r}=n.device,[i,a,o]=P.map(t=>Math.round(t/e)),{field:s,settle:c,seedOutside:l,limitOutside:u,seedInside:d,limitInside:f,jumps:p}=await this.kernels,m=i*a,h=[i/2,a/2,o/2],g=n.uniform(`slab`,32),_=n.buffer(`slab`,m*F*2),v=n.buffer(`raw`,m*F*4),y=n.buffer(`below`,m*4),b=[0,1].map(e=>n.buffer(`clearance${e}`,m*o/2)),x=n.device.createTexture({label:`rock`,size:[i,a,o],dimension:`3d`,format:`r16float`,usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|GPUTextureUsage.COPY_SRC}),S=x.createView(),C=new ArrayBuffer(32);new Float32Array(C).set([...N,e]);let w=new Uint32Array(C);w.set([i,a,o],4);let T=async(e,s)=>{for(let c=0;c<o;c+=F){w[7]=c,r.writeBuffer(g,0,C);let l=n.device.createCommandEncoder(),u=l.beginComputePass();s(u),u.end(),l.copyBufferToTexture({buffer:_,bytesPerRow:i*2,rowsPerImage:a},{texture:x,origin:[0,0,c]},[i,a,F]),r.submit([l.finish()]),c%32==0&&(await r.onSubmittedWorkDone(),t(e+c/o*(e?.09999999999999998:I)))}};await T(0,e=>{let t={slab:g,raw:v,below:y,packed:_};n.run(e,s,t,[i,a,F]),n.run(e,c,t,[i/2,a,1])});let E=e=>({slab:g,rockTexture:S,packed:_,src:b[e%2],dst:b[(e+1)%2]}),D=[[l,u,I],[d,f,.9]];for(let[e,t,o]of D){let s=n.device.createCommandEncoder(),c=s.beginComputePass();n.run(c,e,E(1),h),p.forEach((e,t)=>n.run(c,e,E(t),h)),c.end(),r.submit([s.finish()]),await T(o,e=>n.run(e,t,E(p.length),[i/2,a,F]))}await r.onSubmittedWorkDone();for(let e of[_,v,y,g,...b])e.destroy();this.texture?.destroy(),this.texture=x,this.view=S,this.voxel=e,this.version++}},ae=[`Beauty`,`Clay`,`Particles`,`Wetness`,`Mesh`],L=2,R=24,z=6,oe=8,se=Math.tan(17*Math.PI/180),B=`rgba16float`,V=`r32float`,ce=304,le=32,ue=0,H=16,U=48,de=(e,t)=>{let n=1,r=0;for(;e>0;)n/=t,r+=e%t*n,e=Math.floor(e/t);return r},et=e=>[...e.eye,0,...e.forward,0,...e.right,0,...e.up,0],tt=class e{gpu;mode=0;split=.36;drifting=!1;width=0;height=0;rock;linearSampler;compiled;pipelines;targets={};viewUniform;postUniform;latest=0;restingFrames=0;previousCamera=null;history=0;turn=0;seenRockVersion=0;seenLight=``;constructor(t,n){this.gpu=t,this.compiled=e.compile(t,n).then(e=>{this.pipelines=e}),this.rock=new ie(t),this.viewUniform=t.uniform(`view`,ce),this.postUniform=t.uniform(`post`,le),this.linearSampler=t.device.createSampler({magFilter:`linear`,minFilter:`linear`,addressModeU:`clamp-to-edge`,addressModeV:`clamp-to-edge`,addressModeW:`clamp-to-edge`})}static async compile(e,t){let n=(...e)=>e.map(e=>({format:e})),r={srcFactor:`zero`,dstFactor:`one`},i={color:{srcFactor:`one`,dstFactor:`one`},alpha:r},a={color:{srcFactor:`src-alpha`,dstFactor:`one-minus-src-alpha`},alpha:r},o={color:i.color,alpha:{operation:`max`,srcFactor:`one`,dstFactor:`one`}},s=[`common`,`view`],c=[`rockbox`,`rockfield`],l=[...s,`waves`,...c,`water`],u=[`beauty`,`clay`,`particles`,`wetness`,`mesh`],d={vs:`vs`,fs:`fs`,strip:!0},f={rock:e.render([...s,...c,`terrain`,`rock`],n(B,B,B,V)),water:e.render([...l,`waterg`],n(B,V)),foam:e.render([...s,`foam`],[{format:B,blend:o}],d),points:e.render([...s,`foam`],[{format:B,blend:i}],{vs:`vs_points`,fs:`points`,strip:!0}),domes:e.render([...s,`domesize`,`domes`],n(B),{...d,depth:!0}),drops:e.render([...s,`drops`],[{format:B,blend:a}],d),shade:e.render([...l,`ripples`,`surf`,`waterlook`,...u,`shade`],n(B)),shrinkFoam:e.render([`blur`],n(`r16float`),{fs:`down`}),blurFoamX:e.render([`blur`],n(`r16float`),{constants:{AXIS:0}}),blurFoamY:e.render([`blur`],n(`r16float`),{constants:{AXIS:1}}),shrinkBright:e.render([`blur`],n(B),{fs:`down`,constants:{BRIGHT:1}}),blurBrightX:e.render([`blur`],n(B),{constants:{AXIS:0}}),blurBrightY:e.render([`blur`],n(B),{constants:{AXIS:1}}),post:e.render([`post`],n(t))},p=await Promise.all(Object.entries(f).map(async([e,t])=>[e,await t]));return Object.fromEntries(p)}slope(e){let t=2*e*Math.min(this.split,1-this.split),n=se*Math.sin(2*Math.PI*this.split);return Math.max(-t,Math.min(t,n))}resize(e,t){if(e===this.width&&t===this.height)return;this.width=e,this.height=t,this.restingFrames=0,this.previousCamera=null,Object.values(this.targets).forEach(({texture:e})=>e.destroy()),this.targets={};let n=(n,r,i=1)=>{let a=this.gpu.device.createTexture({label:n,size:[Math.ceil(e/i),Math.ceil(t/i)],format:r,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_SRC});this.targets[n]={texture:a,view:a.createView()}};for(let e of[0,1])n(`rockDry${e}`,B),n(`rockWet${e}`,B),n(`rockMisc${e}`,B),n(`rockDistance${e}`,V),n(`foamWide${e}`,`r16float`,4),n(`bloom${e}`,B,4);n(`normals`,B),n(`distance`,V),n(`foam`,B),n(`domes`,B),n(`domesDepth`,`depth32float`),n(`hdr`,B)}pass(e,t,n,r,i={}){let{depth:a,keep:o,indirect:s,timestampWrites:c}=i,l=e.beginRenderPass({timestampWrites:c,colorAttachments:r.map(e=>({view:typeof e==`string`?this.targets[e].view:e,loadOp:o?`load`:`clear`,storeOp:`store`,clearValue:[0,0,0,0]})),depthStencilAttachment:a?{view:this.targets[a].view,depthClearValue:1,depthLoadOp:`clear`,depthStoreOp:`discard`}:void 0});l.setPipeline(t.pipeline),this.gpu.bind(l,t,n),s?l.drawIndirect(...s):l.draw(3),l.end()}checkRockPicture(e,t){this.seenRockVersion!==this.rock.version&&(this.seenRockVersion=this.rock.version,this.restingFrames=0,this.previousCamera=null),this.seenLight!==t&&(this.seenLight=t,this.restingFrames=0,this.drifting||(this.previousCamera=null)),e&&(this.restingFrames=0),this.restingFrames===0&&(this.history=this.previousCamera?z:0)}uploadView(e,t,n,r,i){let a=2*Math.tan(t.fov/2)/this.height,o=r?[de(r,2)-.5,de(r,3)-.5]:[0,0],s=Math.sqrt(25e5/e.maxWhitewater),c=this.previousCamera??et(t),l=new Float32Array([...t.eye,e.time,...t.forward,this.mode,...t.right,a,...t.up,r,this.width,this.height,...o,95e-5*s*g.foam.size,.85*g.spray.size,this.split*this.width,this.slope(this.width/this.height),...c.with(3,this.history).with(7,i),...w(g),...n]);this.gpu.device.queue.writeBuffer(this.viewUniform,0,l)}frame(e,t,n,r,i,a,o){let{pipelines:s}=this,c=e=>this.targets[e].view,l=ee(g);this.checkRockPicture(r,l.join());let u=this.restingFrames,d=u?1+Math.floor((u-1)/oe):0,f=u?(u-1)%oe:this.turn++%oe;this.uploadView(t,n,l,d,f),this.gpu.device.queue.writeBuffer(this.postUniform,0,new Float32Array([...a,this.mode,this.split,this.slope(a[0]/a[1]),0,0,0]));let p={...t.resources,view:this.viewUniform,linearSampler:this.linearSampler,rockTexture:this.rock.view,surfaceTexture:t.view(t.surfaceTexture),occupancyTexture:t.view(t.occupancyTexture),volumeTexture:t.view(t.volumeTexture)};if(d<R){let t=this.latest,r=1-t;this.pass(e,s.rock,{...p,previousDry:c(`rockDry${t}`),previousWet:c(`rockWet${t}`),previousMisc:c(`rockMisc${t}`),previousDepth:c(`rockDistance${t}`),previousNormals:c(`normals`)},[`rockDry${r}`,`rockWet${r}`,`rockMisc${r}`,`rockDistance${r}`]),this.latest=r,this.restingFrames++,this.previousCamera=et(n)}let m=c(`rockDistance${this.latest}`);this.pass(e,s.water,{...p,rockDepthTexture:m},[`normals`,`distance`],{timestampWrites:o?.first});let h=t.resources.drawArgs,_={...p,depthTexture:c(`distance`)};this.pass(e,s.foam,_,[`foam`],{indirect:[h,H]}),this.pass(e,s.domes,_,[`domes`],{depth:`domesDepth`,indirect:[h,U]}),this.pass(e,s.shrinkFoam,{...p,src:c(`foam`)},[`foamWide0`]),this.pass(e,s.blurFoamX,{...p,src:c(`foamWide0`)},[`foamWide1`]),this.pass(e,s.blurFoamY,{...p,src:c(`foamWide1`)},[`foamWide0`]),this.pass(e,s.shade,{...p,dryTexture:c(`rockDry${this.latest}`),wetTexture:c(`rockWet${this.latest}`),miscTexture:c(`rockMisc${this.latest}`),rockDepthTexture:m,normalTexture:c(`normals`),depthTexture:c(`distance`),foamTexture:c(`foam`),foamWideTexture:c(`foamWide0`),domeTexture:c(`domes`)},[`hdr`]),this.mode===L&&this.pass(e,s.points,_,[`hdr`],{keep:!0,indirect:[h,H]}),this.pass(e,s.drops,_,[`hdr`],{keep:!0,indirect:[h,ue]}),this.pass(e,s.shrinkBright,{...p,src:c(`hdr`)},[`bloom0`]),this.pass(e,s.blurBrightX,{...p,src:c(`bloom0`)},[`bloom1`]),this.pass(e,s.blurBrightY,{...p,src:c(`bloom1`)},[`bloom0`]),this.pass(e,s.post,{hdr:c(`hdr`),bloom:c(`bloom0`),linearSampler:this.linearSampler,post:this.postUniform},[i],{timestampWrites:o?.last})}},W=[-.42,.907],nt=[[-1.15,.035,.17],[-.02,.052,.16],[1.52,.066,.17],[3.05,.024,.16],[4.42,.055,.17],[5.75,.03,.16],[6.85,.034,.16]],rt=9.4,it=9.81,at=8,ot=20,st=32,ct=64,lt=112,ut=77,dt=()=>(ut=Math.imul(ut,1664525)+0x3c6ef35f>>>0)/2**32,en=Array.from({length:12},(e,t)=>{let n=.1*(1+4.5*(t/11)**1.5)*(.9+.2*dt()),r=2*Math.PI/n,i=1.15*(dt()*2-1),a=Math.cos(i),o=Math.sin(i);return{kx:(W[0]*a-W[1]*o)*r,ky:(W[0]*o+W[1]*a)*r,wavenumber:r,frequency:Math.sqrt(it*r*Math.tanh(r*.3)),amplitude:.0105*n,phase:dt()*6.283}}),tn=[2.076,1.74,.876],nn={low:{dx:.016,dt:1/120,particles:8e5,whitewater:7e5,sweeps:22,rockVoxel:.0075},medium:{dx:.012,dt:1/120,particles:19e5,whitewater:14e5,sweeps:28,rockVoxel:.005},high:{dx:.0095,dt:1/240,particles:37e5,whitewater:2e6,sweeps:36,rockVoxel:.005},ultra:{dx:.008,dt:1/240,particles:6e6,whitewater:26e5,sweeps:44,rockVoxel:.005}},rn=1.25,an=12,on=1.8,sn=.006,cn=.07,G=65536,ln=704,un=16,dn=48,er=36,tr=32,nr=32,rr=4e5,ir=3e5,ar=11,or=14,sr=19,cr=24,lr=160,K=e=>e.reduce((e,t)=>e*t,1),ur=class e{gpu;kernels;quality;gridSize;surfaceSize;volumeSize;foamMapSize;voxel;maxParticles;maxWhitewater;resources={};surfaceTexture;occupancyTexture;volumeTexture;time=-2;steps=0;stir={position:[0,0,0],velocity:[0,0,0],strength:0};binCount;halfSweeps;paramBytes=new ArrayBuffer(ln);paramFloats=new Float32Array(this.paramBytes);paramInts=new Uint32Array(this.paramBytes);owned=[];textureViews=new WeakMap;constructor(e,t,n){this.gpu=e,this.kernels=t,this.quality=n;let{dx:r,dt:i}=n;this.gridSize=tn.map(e=>Math.ceil(e/r-.001)),this.voxel=r/2,this.surfaceSize=this.gridSize.map(e=>e*2),this.surfaceSize[0]=Math.ceil(this.surfaceSize[0]/128)*128,this.volumeSize=this.gridSize.map(e=>Math.ceil(e/2)),this.foamMapSize=[Math.ceil(tn[0]/sn),Math.ceil(tn[1]/sn)],this.maxParticles=Math.ceil(n.particles/G)*G,this.maxWhitewater=Math.ceil(n.whitewater/G)*G,this.paramInts.set([...this.gridSize,this.maxParticles,...this.surfaceSize,this.maxWhitewater,...this.volumeSize,0,...this.foamMapSize]),this.paramFloats.set([sn,r,i,1/r,this.voxel,0],or),this.createParticleBuffers(),this.binCount=K(this.gridSize.map(e=>Math.ceil(e/4)))+1,this.createSortBuffers(),this.createGridBuffers(),this.createWhitewaterBuffers(),this.createSurfaceBuffers(),this.halfSweeps=this.createHalfSweeps(),this.surfaceTexture=this.createVolume(`surface`,this.surfaceSize,`r16float`,GPUTextureUsage.COPY_DST),this.occupancyTexture=this.createVolume(`occupancy`,this.surfaceSize.map(e=>Math.ceil(e/8)),`rgba16float`,GPUTextureUsage.STORAGE_BINDING),this.volumeTexture=this.createVolume(`volume`,this.volumeSize,`rgba16float`,GPUTextureUsage.STORAGE_BINDING)}createBuffer(e,t,n=0){let r=this.gpu.buffer(e,t,n);this.owned.push(r),this.resources[e]=r}createParticleBuffers(){let e=this.gpu.uniform(`params`,ln);this.owned.push(e),this.resources.params=e,this.createBuffer(`particles`,this.maxParticles*un),this.createBuffer(`motions`,this.maxParticles*dn),this.createBuffer(`freeSlots`,(this.maxParticles+4)*4)}createSortBuffers(){this.createBuffer(`sortedParticles`,this.maxParticles*un),this.createBuffer(`sortedMotions`,this.maxParticles*dn);let e=Math.ceil(this.binCount/256);this.createBuffer(`binCounts`,Math.ceil(e/4)*4096),this.createBuffer(`binSums`,Math.ceil(e/4)*16)}createGridBuffers(){let e=K(this.gridSize);this.createBuffer(`gridSums`,e*24),this.createBuffer(`cellCounts`,e*4),this.createBuffer(`fillLevels`,e*4),this.createBuffer(`solidDistance`,e*4),this.createBuffer(`openFractions`,e*16),this.createBuffer(`gridVelocity`,e*16),this.createBuffer(`activeCells`,e*4),this.createBuffer(`pressure`,e*4),this.createBuffer(`matrixRows`,Math.ceil(e/4)*2*er),this.createBuffer(`rowCounts`,16),this.createBuffer(`sweepArgs`,32,GPUBufferUsage.INDIRECT),this.createBuffer(`waterLevel`,16)}createWhitewaterBuffers(){let e=K(this.foamMapSize),t=K(this.volumeSize);this.createBuffer(`whitewater`,this.maxWhitewater*tr),this.createBuffer(`whitewaterHead`,16),this.createBuffer(`whitewaterCounts`,(e+t)*4),this.createBuffer(`foamLayers`,e*4),this.createBuffer(`foamLayersBlurred`,e*4),this.createBuffer(`foamPotential`,e*4),this.createBuffer(`bubbleSpots`,e*16),this.createBuffer(`wetness`,t*4)}createSurfaceBuffers(){let e=K(this.surfaceSize),t=K(this.surfaceSize.map(e=>Math.ceil(e/8)));this.createBuffer(`densitySums`,e*4),this.createBuffer(`surfaceDensity`,e*4),this.createBuffer(`surfaceScratch`,e*4),this.createBuffer(`packedSurface`,e*2),this.createBuffer(`blocksNow`,t*4),this.createBuffer(`blocksBefore`,t*4),this.createBuffer(`blockList`,t*4),this.createBuffer(`blockArgs`,16,GPUBufferUsage.INDIRECT),this.createBuffer(`dropList`,rr*nr),this.createBuffer(`foamList`,this.maxWhitewater*4),this.createBuffer(`domeList`,ir*4),this.createBuffer(`drawArgs`,64,GPUBufferUsage.INDIRECT)}createVolume(e,t,n,r){let i=this.gpu.device.createTexture({label:e,size:t,dimension:`3d`,format:n,usage:r|GPUTextureUsage.TEXTURE_BINDING});return this.owned.push(i),i}createHalfSweeps(){return Array.from({length:this.quality.sweeps*2},(e,t)=>{let n=this.gpu.uniform(`sweep`,16),r=new DataView(new ArrayBuffer(16));return r.setFloat32(0,on,!0),r.setUint32(4,t%2,!0),this.gpu.device.queue.writeBuffer(n,0,r.buffer),this.owned.push(n),n})}static create(t,n,r,i,a){if(Math.ceil(r.particles/G)*G*dn>t.device.limits.maxStorageBufferBindingSize)throw Error(`This graphics card does not allow buffers large enough for this quality level. Choose a lower one.`);let o=new e(t,n,r);return o.upload(),o.readRock(i,a),o.reset(),o}static async compile(e){let t=(t,n,r)=>e.compute([`common`,...t],n,r),n={sampleRock:t([`rockbox`,`solidgrid`],`sample_field`),smoothRock:t([`solidblur`],`blur`),openFaces:t([`solidface`],`faces`),clearParticles:t([`waves`,`seed`],`reset`),fillBasin:t([`waves`,`seed`],`main`,{INIT:1}),topUp:t([`waves`,`seed`]),sortTally:t([`sort`],`tally`),sortGroupSums:t([`sort`],`block_sum`),sortScan:t([`sort`],`scan`),sortSpread:t([`sort`],`spread`),sortFreeCount:t([`sort`],`free_count`),sortPlace:t([`sort`],`place`),particlesToGrid:t([`p2g`]),fillLevels:t([`fill`]),waterLevel:t([`waves`,`level`]),gridForces:t([`waves`,`gridupdate`]),pressureRows:t([`matrix`]),sweepArgs:t([`args`]),pressureSweep:t([`sor`]),applyPressure:t([`project`]),gridToParticles:t([`waves`,`gather`,`g2p`]),emit:t([`waves`,`emit`]),countWhitewater:t([`domesize`,`scatter`]),foamLayers:t([`raft`]),foamBlur:t([`cohere`],`across`),foamPotential:t([`cohere`]),moveWhitewater:t([`gather`,`domesize`,`diffuse`]),volume:t([`volume`]),splat:t([`splat`]),markBlocks:t([`blocks`],`mark`),listBlocks:t([`blocks`],`list`),resolve:t([`block`,`resolve`]),smoothSurface:t([`block`,`surfblur`]),packSurface:t([`block`,`surfpack`]),occupancy:t([`occupancy`]),listDrops:t([`waves`,`domesize`,`compact`],`liquid`),listWhitewater:t([`waves`,`domesize`,`compact`],`white`)},r=await Promise.all(Object.entries(n).map(async([e,t])=>[e,await t]));return Object.fromEntries(r)}readRock(e,t){let{gpu:n,kernels:r,resources:i,gridSize:a}=this,{solidDistance:o,fillLevels:s}=i,c=n.device.createCommandEncoder(),l=c.beginComputePass();n.run(l,r.sampleRock,{...i,solidIn:o,rockTexture:e,linearSampler:t},a),n.run(l,r.smoothRock,{...i,solidIn:o,solidOut:s},a),n.run(l,r.smoothRock,{...i,solidIn:s,solidOut:o},a),n.run(l,r.openFaces,{...i,solidIn:o},a),l.end(),n.device.queue.submit([c.finish()])}upload(){let{position:e,velocity:t,strength:n}=this.stir;(function(e,t,n,r){let i=2*Math.PI;e.set([(t*5.1+.6)%i,t*8.3%i,n,r],ot),e.fill(0,st,64);let a=0,o=Math.floor((t-9)/rt),s=Math.ceil((t+3)/rt);for(let r=o;r<=s&&a<at;r++)r<0||nt.forEach(([i,o,s],c)=>{let l=t-(i+r*rt);if(l<-2.6||l>2.6||a>=at)return;let u=r?.88+.24*Math.abs(Math.sin(r*12.9+c*4.1)):1;e.set([l,o*n*u,s,0],st+4*a++)});en.forEach((r,a)=>{e.set([r.kx,r.ky,r.wavenumber,r.frequency],ct+4*a);let o=(r.phase-r.frequency*t)%i;e.set([r.amplitude*n,o,0,0],lt+4*a)})})(this.paramFloats,this.time,g.motion.waves*rn,g.emission.amount),this.paramFloats.set(M(g),lr),this.paramInts[ar]=this.steps,this.paramFloats[sr]=this.time,this.paramFloats.set([...e,cn,...t,n],cr),this.gpu.device.queue.writeBuffer(this.resources.params,0,this.paramBytes)}reset(){this.time=-2,this.steps=0,this.upload();let e=this.gpu.device.createCommandEncoder();for(let t of[`whitewater`,`pressure`,`waterLevel`,`foamLayers`,`wetness`,`whitewaterHead`,`cellCounts`])e.clearBuffer(this.resources[t]);let t=e.beginComputePass();this.gpu.run(t,this.kernels.clearParticles,this.resources,m(this.maxParticles)),this.gpu.run(t,this.kernels.fillBasin,this.resources,this.gridSize),t.end(),this.gpu.device.queue.submit([e.finish()])}sort(e){let{gpu:t,kernels:n,resources:r}=this,i=m(this.maxParticles),a=[Math.ceil(this.binCount/1024)*4];e.clearBuffer(r.binCounts);let o=e.beginComputePass();t.run(o,n.sortTally,r,i),t.run(o,n.sortGroupSums,r,a),t.run(o,n.sortScan,r,[1]),t.run(o,n.sortSpread,r,a),t.run(o,n.sortFreeCount,r,[1]),t.run(o,n.sortPlace,r,i),o.end(),[r.particles,r.sortedParticles]=[r.sortedParticles,r.particles],[r.motions,r.sortedMotions]=[r.sortedMotions,r.motions]}step(e){let{gpu:t,kernels:n,resources:r,gridSize:i,foamMapSize:a}=this,o=m(this.maxParticles),s=m(this.maxWhitewater);this.upload();let c=t.device.createCommandEncoder();this.steps%an===0&&this.sort(c);for(let e of[`gridSums`,`cellCounts`,`rowCounts`,`whitewaterCounts`,`bubbleSpots`])c.clearBuffer(r[e]);let l=c.beginComputePass({timestampWrites:e}),u=(e,i)=>t.run(l,n[e],r,i);u(`particlesToGrid`,o),u(`fillLevels`,i),u(`waterLevel`,[60]),u(`gridForces`,i),u(`pressureRows`,i),u(`sweepArgs`,[1]);let d=n.pressureSweep;l.setPipeline(d.pipeline),this.halfSweeps.forEach((e,n)=>{t.bind(l,d,{...r,sweep:e}),l.dispatchWorkgroupsIndirect(r.sweepArgs,n%2*16)}),u(`applyPressure`,i),u(`gridToParticles`,o),u(`topUp`,i),u(`emit`,o),u(`countWhitewater`,s),u(`foamLayers`,a),u(`foamBlur`,a),u(`foamPotential`,a),u(`moveWhitewater`,s),t.run(l,n.volume,{...r,outputTexture:this.view(this.volumeTexture)},this.volumeSize),l.end(),t.device.queue.submit([c.finish()]),this.steps++,this.time+=this.quality.dt}surface(e,t){let{gpu:n,kernels:r,resources:i,gridSize:a,surfaceSize:o}=this,{queue:s}=n.device,c=m(this.maxParticles),{width:l,height:u,depthOrArrayLayers:d}=this.occupancyTexture,f=[l,u,d];this.upload(),e.clearBuffer(i.densitySums);let p=new Uint32Array([4,0,0,0,4,0,0,0,0,0,0,0,4,0,0,0]);s.writeBuffer(i.drawArgs,0,p),s.writeBuffer(i.blockArgs,0,new Uint32Array([0,2,1,0]));let h=e.beginComputePass({timestampWrites:t}),g=(e,t)=>{h.setPipeline(e.pipeline),n.bind(h,e,t),h.dispatchWorkgroupsIndirect(i.blockArgs,0)};n.run(h,r.splat,i,c),n.run(h,r.markBlocks,i,f),n.run(h,r.listBlocks,i,f);let{surfaceDensity:_,surfaceScratch:v}=i;g(r.resolve,i),g(r.smoothSurface,{...i,densityIn:_,densityOut:v}),g(r.packSurface,{...i,densityIn:v,densityOut:_}),n.run(h,r.occupancy,{...i,densityIn:_,outputTexture:this.view(this.occupancyTexture)},f),n.run(h,r.listDrops,i,c),n.run(h,r.listWhitewater,i,m(this.maxWhitewater)),h.end(),e.copyBufferToTexture({buffer:i.packedSurface,bytesPerRow:o[0]*2,rowsPerImage:o[1]},{texture:this.surfaceTexture},[Math.min(a[0]*2+8,o[0]),o[1],o[2]])}view(e){let t=this.textureViews.get(e);return t||(t=e.createView(),this.textureViews.set(e,t)),t}destroy(){this.owned.forEach(e=>e.destroy()),this.gpu.forgetBindGroups()}},dr=8,q=2,ei=class{pairs;ms;querySet;resolveBuffer;readback;busy=!1;recorded=!1;constructor(e,t){if(this.pairs=t,this.ms=Array.from({length:t},()=>0),!e.timestamps)return;let n=t*q;this.querySet=e.device.createQuerySet({type:`timestamp`,count:n}),this.resolveBuffer=e.device.createBuffer({size:n*dr,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC}),this.readback=e.device.createBuffer({size:n*dr,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})}writes(e,t=`both`){if(!this.querySet)return;let n={querySet:this.querySet};return t!==`end`&&(n.beginningOfPassWriteIndex=e*q),t!==`begin`&&(n.endOfPassWriteIndex=e*q+1),n}resolve(e){if(!this.querySet||this.busy)return;let t=this.pairs*q;e.resolveQuerySet(this.querySet,0,t,this.resolveBuffer,0),e.copyBufferToBuffer(this.resolveBuffer,0,this.readback,0,t*dr),this.recorded=!0}collect(){this.recorded&&!this.busy&&(this.busy=!0,this.recorded=!1,this.readback.mapAsync(GPUMapMode.READ).then(()=>{let e=new BigUint64Array(this.readback.getMappedRange());for(let t=0;t<this.pairs;t++){let n=Number(e[t*q+1]-e[t*q])/1e6;n>=0&&n<1e3&&(this.ms[t]=this.ms[t]?this.ms[t]*.9+n*.1:n)}this.readback.unmap(),this.busy=!1},()=>{this.busy=!1}))}},J=class e{constructor(t,n,r,i,a=`div`){this.parent=t,this.object=n,this.property=r,this._disabled=!1,this._hidden=!1,this.initialValue=this.getValue(),this.domElement=document.createElement(a),this.domElement.classList.add(`lil-controller`),this.domElement.classList.add(i),this.$name=document.createElement(`div`),this.$name.classList.add(`lil-name`),e.nextNameID=e.nextNameID||0,this.$name.id=`lil-gui-name-${++e.nextNameID}`,this.$widget=document.createElement(`div`),this.$widget.classList.add(`lil-widget`),this.$disable=this.$widget,this.domElement.appendChild(this.$name),this.domElement.appendChild(this.$widget),this.domElement.addEventListener(`keydown`,e=>e.stopPropagation()),this.domElement.addEventListener(`keyup`,e=>e.stopPropagation()),this.parent.children.push(this),this.parent.controllers.push(this),this.parent.$children.appendChild(this.domElement),this._listenCallback=this._listenCallback.bind(this),this.name(r)}name(e){return this._name=e,this.$name.textContent=e,this}onChange(e){return this._onChange=e,this}_callOnChange(){this.parent._callOnChange(this),this._onChange!==void 0&&this._onChange.call(this,this.getValue()),this._changed=!0}onFinishChange(e){return this._onFinishChange=e,this}_callOnFinishChange(){this._changed&&(this.parent._callOnFinishChange(this),this._onFinishChange!==void 0&&this._onFinishChange.call(this,this.getValue())),this._changed=!1}reset(){return this.setValue(this.initialValue),this._callOnFinishChange(),this}enable(e=!0){return this.disable(!e)}disable(e=!0){return e===this._disabled||(this._disabled=e,this.domElement.classList.toggle(`lil-disabled`,e),this.$disable.toggleAttribute(`disabled`,e)),this}show(e=!0){return this._hidden=!e,this.domElement.style.display=this._hidden?`none`:``,this}hide(){return this.show(!1)}options(e){let t=this.parent.add(this.object,this.property,e);return t.name(this._name),this.destroy(),t}min(e){return this}max(e){return this}step(e){return this}decimals(e){return this}listen(e=!0){return this._listening=e,this._listenCallbackID!==void 0&&(cancelAnimationFrame(this._listenCallbackID),this._listenCallbackID=void 0),this._listening&&this._listenCallback(),this}_listenCallback(){this._listenCallbackID=requestAnimationFrame(this._listenCallback);let e=this.save();e!==this._listenPrevValue&&this.updateDisplay(),this._listenPrevValue=e}getValue(){return this.object[this.property]}setValue(e){return this.getValue()!==e&&(this.object[this.property]=e,this._callOnChange(),this.updateDisplay()),this}updateDisplay(){return this}load(e){return this.setValue(e),this._callOnFinishChange(),this}save(){return this.getValue()}destroy(){this.listen(!1),this.parent.children.splice(this.parent.children.indexOf(this),1),this.parent.controllers.splice(this.parent.controllers.indexOf(this),1),this.parent.$children.removeChild(this.domElement)}},ti=class extends J{constructor(e,t,n){super(e,t,n,`lil-boolean`,`label`),this.$input=document.createElement(`input`),this.$input.setAttribute(`type`,`checkbox`),this.$input.setAttribute(`aria-labelledby`,this.$name.id),this.$widget.appendChild(this.$input),this.$input.addEventListener(`change`,()=>{this.setValue(this.$input.checked),this._callOnFinishChange()}),this.$disable=this.$input,this.updateDisplay()}updateDisplay(){return this.$input.checked=this.getValue(),this}};function ni(e){let t,n;return(t=e.match(/(#|0x)?([a-f0-9]{6})/i))?n=t[2]:(t=e.match(/rgb\(\s*(\d*)\s*,\s*(\d*)\s*,\s*(\d*)\s*\)/))?n=parseInt(t[1]).toString(16).padStart(2,0)+parseInt(t[2]).toString(16).padStart(2,0)+parseInt(t[3]).toString(16).padStart(2,0):(t=e.match(/^#?([a-f0-9])([a-f0-9])([a-f0-9])$/i))&&(n=t[1]+t[1]+t[2]+t[2]+t[3]+t[3]),n?`#`+n:!1}var e={isPrimitive:!0,match:e=>typeof e==`string`,fromHexString:ni,toHexString:ni},Y={isPrimitive:!0,match:e=>typeof e==`number`,fromHexString:e=>parseInt(e.substring(1),16),toHexString:e=>`#`+e.toString(16).padStart(6,0)},ii=[e,Y,{isPrimitive:!1,match:e=>Array.isArray(e)||ArrayBuffer.isView(e),fromHexString(e,t,n=1){let r=Y.fromHexString(e);t[0]=(r>>16&255)/255*n,t[1]=(r>>8&255)/255*n,t[2]=(r&255)/255*n},toHexString([e,t,n],r=1){r=255/r;let i=e*r<<16^t*r<<8^n*r;return Y.toHexString(i)}},{isPrimitive:!1,match:e=>Object(e)===e,fromHexString(e,t,n=1){let r=Y.fromHexString(e);t.r=(r>>16&255)/255*n,t.g=(r>>8&255)/255*n,t.b=(r&255)/255*n},toHexString({r:e,g:t,b:n},r=1){r=255/r;let i=e*r<<16^t*r<<8^n*r;return Y.toHexString(i)}}],ai=class extends J{constructor(e,t,n,r){super(e,t,n,`lil-color`),this.$input=document.createElement(`input`),this.$input.setAttribute(`type`,`color`),this.$input.setAttribute(`tabindex`,-1),this.$input.setAttribute(`aria-labelledby`,this.$name.id),this.$text=document.createElement(`input`),this.$text.setAttribute(`type`,`text`),this.$text.setAttribute(`spellcheck`,`false`),this.$text.setAttribute(`aria-labelledby`,this.$name.id),this.$display=document.createElement(`div`),this.$display.classList.add(`lil-display`),this.$display.appendChild(this.$input),this.$widget.appendChild(this.$display),this.$widget.appendChild(this.$text),this._format=function(e){return ii.find(t=>t.match(e))}(this.initialValue),this._rgbScale=r,this._initialValueHexString=this.save(),this._textFocused=!1,this.$input.addEventListener(`input`,()=>{this._setValueFromHexString(this.$input.value)}),this.$input.addEventListener(`blur`,()=>{this._callOnFinishChange()}),this.$text.addEventListener(`input`,()=>{let e=ni(this.$text.value);e&&this._setValueFromHexString(e)}),this.$text.addEventListener(`focus`,()=>{this._textFocused=!0,this.$text.select()}),this.$text.addEventListener(`blur`,()=>{this._textFocused=!1,this.updateDisplay(),this._callOnFinishChange()}),this.$disable=this.$text,this.updateDisplay()}reset(){return this._setValueFromHexString(this._initialValueHexString),this}_setValueFromHexString(e){if(this._format.isPrimitive){let t=this._format.fromHexString(e);this.setValue(t)}else this._format.fromHexString(e,this.getValue(),this._rgbScale),this._callOnChange(),this.updateDisplay()}save(){return this._format.toHexString(this.getValue(),this._rgbScale)}load(e){return this._setValueFromHexString(e),this._callOnFinishChange(),this}updateDisplay(){return this.$input.value=this._format.toHexString(this.getValue(),this._rgbScale),this._textFocused||(this.$text.value=this.$input.value.substring(1)),this.$display.style.backgroundColor=this.$input.value,this}},oi=class extends J{constructor(e,t,n){super(e,t,n,`lil-function`),this.$button=document.createElement(`button`),this.$button.appendChild(this.$name),this.$widget.appendChild(this.$button),this.$button.addEventListener(`click`,e=>{e.preventDefault(),this.getValue().call(this.object),this._callOnChange()}),this.$button.addEventListener(`touchstart`,()=>{},{passive:!0}),this.$disable=this.$button}},si=class extends J{constructor(e,t,n,r,i,a){super(e,t,n,`lil-number`),this._initInput(),this.min(r),this.max(i);let o=a!==void 0;this.step(o?a:this._getImplicitStep(),o),this.updateDisplay()}decimals(e){return this._decimals=e,this.updateDisplay(),this}min(e){return this._min=e,this._onUpdateMinMax(),this}max(e){return this._max=e,this._onUpdateMinMax(),this}step(e,t=!0){return this._step=e,this._stepExplicit=t,this}updateDisplay(){let e=this.getValue();if(this._hasSlider){let t=(e-this._min)/(this._max-this._min);t=Math.max(0,Math.min(t,1)),this.$fill.style.width=t*100+`%`}return this._inputFocused||(this.$input.value=this._decimals===void 0?e:e.toFixed(this._decimals)),this}_initInput(){this.$input=document.createElement(`input`),this.$input.setAttribute(`type`,`text`),this.$input.setAttribute(`aria-labelledby`,this.$name.id),window.matchMedia(`(pointer: coarse)`).matches&&(this.$input.setAttribute(`type`,`number`),this.$input.setAttribute(`step`,`any`)),this.$widget.appendChild(this.$input),this.$disable=this.$input;let e=()=>{let e=parseFloat(this.$input.value);isNaN(e)||(this._stepExplicit&&(e=this._snap(e)),this.setValue(this._clamp(e)))},t=e=>{let t=parseFloat(this.$input.value);isNaN(t)||(this._snapClampSetValue(t+e),this.$input.value=this.getValue())},n=e=>{e.key===`Enter`&&this.$input.blur(),e.code===`ArrowUp`&&(e.preventDefault(),t(this._step*this._arrowKeyMultiplier(e))),e.code===`ArrowDown`&&(e.preventDefault(),t(this._step*this._arrowKeyMultiplier(e)*-1))},r=e=>{this._inputFocused&&(e.preventDefault(),t(this._step*this._normalizeMouseWheel(e)))},i=!1,a,o,s,c,l,u=e=>{a=e.clientX,o=s=e.clientY,i=!0,c=this.getValue(),l=0,window.addEventListener(`mousemove`,d),window.addEventListener(`mouseup`,f)},d=e=>{if(i){let t=e.clientX-a,n=e.clientY-o;Math.abs(n)>5?(e.preventDefault(),this.$input.blur(),i=!1,this._setDraggingStyle(!0,`vertical`)):Math.abs(t)>5&&f()}if(!i){let t=e.clientY-s;l-=t*this._step*this._arrowKeyMultiplier(e),c+l>this._max?l=this._max-c:c+l<this._min&&(l=this._min-c),this._snapClampSetValue(c+l)}s=e.clientY},f=()=>{this._setDraggingStyle(!1,`vertical`),this._callOnFinishChange(),window.removeEventListener(`mousemove`,d),window.removeEventListener(`mouseup`,f)};this.$input.addEventListener(`input`,e),this.$input.addEventListener(`keydown`,n),this.$input.addEventListener(`wheel`,r,{passive:!1}),this.$input.addEventListener(`mousedown`,u),this.$input.addEventListener(`focus`,()=>{this._inputFocused=!0}),this.$input.addEventListener(`blur`,()=>{this._inputFocused=!1,this.updateDisplay(),this._callOnFinishChange()})}_initSlider(){this._hasSlider=!0,this.$slider=document.createElement(`div`),this.$slider.classList.add(`lil-slider`),this.$fill=document.createElement(`div`),this.$fill.classList.add(`lil-fill`),this.$slider.appendChild(this.$fill),this.$widget.insertBefore(this.$slider,this.$input),this.domElement.classList.add(`lil-has-slider`);let e=e=>{let t=this.$slider.getBoundingClientRect(),n=((e,t,n,r,i)=>(e-t)/(n-t)*(i-r)+r)(e,t.left,t.right,this._min,this._max);this._snapClampSetValue(n)},t=t=>{this._setDraggingStyle(!0),e(t.clientX),window.addEventListener(`mousemove`,n),window.addEventListener(`mouseup`,r)},n=t=>{e(t.clientX)},r=()=>{this._callOnFinishChange(),this._setDraggingStyle(!1),window.removeEventListener(`mousemove`,n),window.removeEventListener(`mouseup`,r)},i=!1,a,o,s=t=>{t.preventDefault(),this._setDraggingStyle(!0),e(t.touches[0].clientX),i=!1},c=e=>{e.touches.length>1||(this._hasScrollBar?(a=e.touches[0].clientX,o=e.touches[0].clientY,i=!0):s(e),window.addEventListener(`touchmove`,l,{passive:!1}),window.addEventListener(`touchend`,u))},l=t=>{if(i){let e=t.touches[0].clientX-a,n=t.touches[0].clientY-o;Math.abs(e)>Math.abs(n)?s(t):(window.removeEventListener(`touchmove`,l),window.removeEventListener(`touchend`,u))}else t.preventDefault(),e(t.touches[0].clientX)},u=()=>{this._callOnFinishChange(),this._setDraggingStyle(!1),window.removeEventListener(`touchmove`,l),window.removeEventListener(`touchend`,u)},d=this._callOnFinishChange.bind(this),f;this.$slider.addEventListener(`mousedown`,t),this.$slider.addEventListener(`touchstart`,c,{passive:!1}),this.$slider.addEventListener(`wheel`,e=>{if(Math.abs(e.deltaX)<Math.abs(e.deltaY)&&this._hasScrollBar)return;e.preventDefault();let t=this._normalizeMouseWheel(e)*this._step;this._snapClampSetValue(this.getValue()+t),this.$input.value=this.getValue(),clearTimeout(f),f=setTimeout(d,400)},{passive:!1})}_setDraggingStyle(e,t=`horizontal`){this.$slider&&this.$slider.classList.toggle(`lil-active`,e),document.body.classList.toggle(`lil-dragging`,e),document.body.classList.toggle(`lil-${t}`,e)}_getImplicitStep(){return this._hasMin&&this._hasMax?(this._max-this._min)/1e3:.1}_onUpdateMinMax(){!this._hasSlider&&this._hasMin&&this._hasMax&&(this._stepExplicit||this.step(this._getImplicitStep(),!1),this._initSlider(),this.updateDisplay())}_normalizeMouseWheel(e){let{deltaX:t,deltaY:n}=e;return Math.floor(e.deltaY)!==e.deltaY&&e.wheelDelta&&(t=0,n=-e.wheelDelta/120,n*=this._stepExplicit?1:10),t+-n}_arrowKeyMultiplier(e){let t=this._stepExplicit?1:10;return e.shiftKey?t*=10:e.altKey&&(t/=10),t}_snap(e){let t=0;return this._hasMin?t=this._min:this._hasMax&&(t=this._max),e-=t,e=Math.round(e/this._step)*this._step,e+=t,e=parseFloat(e.toPrecision(15))}_clamp(e){return e<this._min&&(e=this._min),e>this._max&&(e=this._max),e}_snapClampSetValue(e){this.setValue(this._clamp(this._snap(e)))}get _hasScrollBar(){let e=this.parent.root.$children;return e.scrollHeight>e.clientHeight}get _hasMin(){return this._min!==void 0}get _hasMax(){return this._max!==void 0}},ci=class extends J{constructor(e,t,n,r){super(e,t,n,`lil-option`),this.$select=document.createElement(`select`),this.$select.setAttribute(`aria-labelledby`,this.$name.id),this.$display=document.createElement(`div`),this.$display.classList.add(`lil-display`),this.$select.addEventListener(`change`,()=>{this.setValue(this._values[this.$select.selectedIndex]),this._callOnFinishChange()}),this.$select.addEventListener(`focus`,()=>{this.$display.classList.add(`lil-focus`)}),this.$select.addEventListener(`blur`,()=>{this.$display.classList.remove(`lil-focus`)}),this.$widget.appendChild(this.$select),this.$widget.appendChild(this.$display),this.$disable=this.$select,this.options(r)}options(e){return this._values=Array.isArray(e)?e:Object.values(e),this._names=Array.isArray(e)?e:Object.keys(e),this.$select.replaceChildren(),this._names.forEach(e=>{let t=document.createElement(`option`);t.textContent=e,this.$select.appendChild(t)}),this.updateDisplay(),this}updateDisplay(){let e=this.getValue(),t=this._values.indexOf(e);return this.$select.selectedIndex=t,this.$display.textContent=t===-1?e:this._names[t],this}},li=class extends J{constructor(e,t,n){super(e,t,n,`lil-string`),this.$input=document.createElement(`input`),this.$input.setAttribute(`type`,`text`),this.$input.setAttribute(`spellcheck`,`false`),this.$input.setAttribute(`aria-labelledby`,this.$name.id),this.$input.addEventListener(`input`,()=>{this.setValue(this.$input.value)}),this.$input.addEventListener(`keydown`,e=>{e.code===`Enter`&&this.$input.blur()}),this.$input.addEventListener(`blur`,()=>{this._callOnFinishChange()}),this.$widget.appendChild(this.$input),this.$disable=this.$input,this.updateDisplay()}updateDisplay(){return this.$input.value=this.getValue(),this}},ui=`.lil-gui {
  font-family: var(--font-family);
  font-size: var(--font-size);
  line-height: 1;
  font-weight: normal;
  font-style: normal;
  text-align: left;
  color: var(--text-color);
  user-select: none;
  -webkit-user-select: none;
  touch-action: manipulation;
  --background-color: #1f1f1f;
  --text-color: #ebebeb;
  --title-background-color: #111111;
  --title-text-color: #ebebeb;
  --widget-color: #424242;
  --hover-color: #4f4f4f;
  --focus-color: #595959;
  --number-color: #2cc9ff;
  --string-color: #a2db3c;
  --font-size: 11px;
  --input-font-size: 11px;
  --font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
  --font-family-mono: Menlo, Monaco, Consolas, "Droid Sans Mono", monospace;
  --padding: 4px;
  --spacing: 4px;
  --widget-height: 20px;
  --title-height: calc(var(--widget-height) + var(--spacing) * 1.25);
  --name-width: 45%;
  --slider-knob-width: 2px;
  --slider-input-width: 27%;
  --color-input-width: 27%;
  --slider-input-min-width: 45px;
  --color-input-min-width: 45px;
  --folder-indent: 7px;
  --widget-padding: 0 0 0 3px;
  --widget-border-radius: 2px;
  --checkbox-size: calc(0.75 * var(--widget-height));
  --scrollbar-width: 5px;
}
.lil-gui, .lil-gui * {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}
.lil-gui.lil-root {
  width: var(--width, 245px);
  display: flex;
  flex-direction: column;
  background: var(--background-color);
}
.lil-gui.lil-root > .lil-title {
  background: var(--title-background-color);
  color: var(--title-text-color);
}
.lil-gui.lil-root > .lil-children {
  overflow-x: hidden;
  overflow-y: auto;
}
.lil-gui.lil-root > .lil-children::-webkit-scrollbar {
  width: var(--scrollbar-width);
  height: var(--scrollbar-width);
  background: var(--background-color);
}
.lil-gui.lil-root > .lil-children::-webkit-scrollbar-thumb {
  border-radius: var(--scrollbar-width);
  background: var(--focus-color);
}
@media (pointer: coarse) {
  .lil-gui.lil-allow-touch-styles, .lil-gui.lil-allow-touch-styles .lil-gui {
    --widget-height: 28px;
    --padding: 6px;
    --spacing: 6px;
    --font-size: 13px;
    --input-font-size: 16px;
    --folder-indent: 10px;
    --scrollbar-width: 7px;
    --slider-input-min-width: 50px;
    --color-input-min-width: 65px;
  }
}
.lil-gui.lil-force-touch-styles, .lil-gui.lil-force-touch-styles .lil-gui {
  --widget-height: 28px;
  --padding: 6px;
  --spacing: 6px;
  --font-size: 13px;
  --input-font-size: 16px;
  --folder-indent: 10px;
  --scrollbar-width: 7px;
  --slider-input-min-width: 50px;
  --color-input-min-width: 65px;
}
.lil-gui.lil-auto-place, .lil-gui.autoPlace {
  max-height: 100%;
  position: fixed;
  top: 0;
  right: 15px;
  z-index: 1001;
}

.lil-controller {
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
  margin: var(--spacing) 0;
}
.lil-controller.lil-disabled {
  opacity: 0.5;
}
.lil-controller.lil-disabled, .lil-controller.lil-disabled * {
  pointer-events: none !important;
}
.lil-controller > .lil-name {
  min-width: var(--name-width);
  flex-shrink: 0;
  white-space: pre;
  padding-right: var(--spacing);
  line-height: var(--widget-height);
}
.lil-controller .lil-widget {
  position: relative;
  display: flex;
  align-items: center;
  width: 100%;
  min-height: var(--widget-height);
}
.lil-controller.lil-string input {
  color: var(--string-color);
}
.lil-controller.lil-boolean {
  cursor: pointer;
}
.lil-controller.lil-color .lil-display {
  width: 100%;
  height: var(--widget-height);
  border-radius: var(--widget-border-radius);
  position: relative;
}
@media (hover: hover) {
  .lil-controller.lil-color .lil-display:hover:before {
    content: " ";
    display: block;
    position: absolute;
    border-radius: var(--widget-border-radius);
    border: 1px solid #fff9;
    top: 0;
    right: 0;
    bottom: 0;
    left: 0;
  }
}
.lil-controller.lil-color input[type=color] {
  opacity: 0;
  width: 100%;
  height: 100%;
  cursor: pointer;
}
.lil-controller.lil-color input[type=text] {
  margin-left: var(--spacing);
  font-family: var(--font-family-mono);
  min-width: var(--color-input-min-width);
  width: var(--color-input-width);
  flex-shrink: 0;
}
.lil-controller.lil-option select {
  opacity: 0;
  position: absolute;
  width: 100%;
  max-width: 100%;
}
.lil-controller.lil-option .lil-display {
  position: relative;
  pointer-events: none;
  border-radius: var(--widget-border-radius);
  height: var(--widget-height);
  line-height: var(--widget-height);
  max-width: 100%;
  overflow: hidden;
  word-break: break-all;
  padding-left: 0.55em;
  padding-right: 1.75em;
  background: var(--widget-color);
}
@media (hover: hover) {
  .lil-controller.lil-option .lil-display.lil-focus {
    background: var(--focus-color);
  }
}
.lil-controller.lil-option .lil-display.lil-active {
  background: var(--focus-color);
}
.lil-controller.lil-option .lil-display:after {
  font-family: "lil-gui";
  content: "↕";
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  padding-right: 0.375em;
}
.lil-controller.lil-option .lil-widget,
.lil-controller.lil-option select {
  cursor: pointer;
}
@media (hover: hover) {
  .lil-controller.lil-option .lil-widget:hover .lil-display {
    background: var(--hover-color);
  }
}
.lil-controller.lil-number input {
  color: var(--number-color);
}
.lil-controller.lil-number.lil-has-slider input {
  margin-left: var(--spacing);
  width: var(--slider-input-width);
  min-width: var(--slider-input-min-width);
  flex-shrink: 0;
}
.lil-controller.lil-number .lil-slider {
  width: 100%;
  height: var(--widget-height);
  background: var(--widget-color);
  border-radius: var(--widget-border-radius);
  padding-right: var(--slider-knob-width);
  overflow: hidden;
  cursor: ew-resize;
  touch-action: pan-y;
}
@media (hover: hover) {
  .lil-controller.lil-number .lil-slider:hover {
    background: var(--hover-color);
  }
}
.lil-controller.lil-number .lil-slider.lil-active {
  background: var(--focus-color);
}
.lil-controller.lil-number .lil-slider.lil-active .lil-fill {
  opacity: 0.95;
}
.lil-controller.lil-number .lil-fill {
  height: 100%;
  border-right: var(--slider-knob-width) solid var(--number-color);
  box-sizing: content-box;
}

.lil-dragging .lil-gui {
  --hover-color: var(--widget-color);
}
.lil-dragging * {
  cursor: ew-resize !important;
}
.lil-dragging.lil-vertical * {
  cursor: ns-resize !important;
}

.lil-gui .lil-title {
  height: var(--title-height);
  font-weight: 600;
  padding: 0 var(--padding);
  width: 100%;
  text-align: left;
  background: none;
  text-decoration-skip: objects;
}
.lil-gui .lil-title:before {
  font-family: "lil-gui";
  content: "▾";
  padding-right: 2px;
  display: inline-block;
}
.lil-gui .lil-title:active {
  background: var(--title-background-color);
  opacity: 0.75;
}
@media (hover: hover) {
  body:not(.lil-dragging) .lil-gui .lil-title:hover {
    background: var(--title-background-color);
    opacity: 0.85;
  }
  .lil-gui .lil-title:focus {
    text-decoration: underline var(--focus-color);
  }
}
.lil-gui.lil-root > .lil-title:focus {
  text-decoration: none !important;
}
.lil-gui.lil-closed > .lil-title:before {
  content: "▸";
}
.lil-gui.lil-closed > .lil-children {
  transform: translateY(-7px);
  opacity: 0;
}
.lil-gui.lil-closed:not(.lil-transition) > .lil-children {
  display: none;
}
.lil-gui.lil-transition > .lil-children {
  transition-duration: 300ms;
  transition-property: height, opacity, transform;
  transition-timing-function: cubic-bezier(0.2, 0.6, 0.35, 1);
  overflow: hidden;
  pointer-events: none;
}
.lil-gui .lil-children:empty:before {
  content: "Empty";
  padding: 0 var(--padding);
  margin: var(--spacing) 0;
  display: block;
  height: var(--widget-height);
  font-style: italic;
  line-height: var(--widget-height);
  opacity: 0.5;
}
.lil-gui.lil-root > .lil-children > .lil-gui > .lil-title {
  border: 0 solid var(--widget-color);
  border-width: 1px 0;
  transition: border-color 300ms;
}
.lil-gui.lil-root > .lil-children > .lil-gui.lil-closed > .lil-title {
  border-bottom-color: transparent;
}
.lil-gui + .lil-controller {
  border-top: 1px solid var(--widget-color);
  margin-top: 0;
  padding-top: var(--spacing);
}
.lil-gui .lil-gui .lil-gui > .lil-title {
  border: none;
}
.lil-gui .lil-gui .lil-gui > .lil-children {
  border: none;
  margin-left: var(--folder-indent);
  border-left: 2px solid var(--widget-color);
}
.lil-gui .lil-gui .lil-controller {
  border: none;
}

.lil-gui label, .lil-gui input, .lil-gui button {
  -webkit-tap-highlight-color: transparent;
}
.lil-gui input {
  border: 0;
  outline: none;
  font-family: var(--font-family);
  font-size: var(--input-font-size);
  border-radius: var(--widget-border-radius);
  height: var(--widget-height);
  background: var(--widget-color);
  color: var(--text-color);
  width: 100%;
}
@media (hover: hover) {
  .lil-gui input:hover {
    background: var(--hover-color);
  }
  .lil-gui input:active {
    background: var(--focus-color);
  }
}
.lil-gui input:disabled {
  opacity: 1;
}
.lil-gui input[type=text],
.lil-gui input[type=number] {
  padding: var(--widget-padding);
  -moz-appearance: textfield;
}
.lil-gui input[type=text]:focus,
.lil-gui input[type=number]:focus {
  background: var(--focus-color);
}
.lil-gui input[type=checkbox] {
  appearance: none;
  width: var(--checkbox-size);
  height: var(--checkbox-size);
  border-radius: var(--widget-border-radius);
  text-align: center;
  cursor: pointer;
}
.lil-gui input[type=checkbox]:checked:before {
  font-family: "lil-gui";
  content: "✓";
  font-size: var(--checkbox-size);
  line-height: var(--checkbox-size);
}
@media (hover: hover) {
  .lil-gui input[type=checkbox]:focus {
    box-shadow: inset 0 0 0 1px var(--focus-color);
  }
}
.lil-gui button {
  outline: none;
  cursor: pointer;
  font-family: var(--font-family);
  font-size: var(--font-size);
  color: var(--text-color);
  width: 100%;
  border: none;
}
.lil-gui .lil-controller button {
  height: var(--widget-height);
  text-transform: none;
  background: var(--widget-color);
  border-radius: var(--widget-border-radius);
}
@media (hover: hover) {
  .lil-gui .lil-controller button:hover {
    background: var(--hover-color);
  }
  .lil-gui .lil-controller button:focus {
    box-shadow: inset 0 0 0 1px var(--focus-color);
  }
}
.lil-gui .lil-controller button:active {
  background: var(--focus-color);
}

@font-face {
  font-family: "lil-gui";
  src: url("data:application/font-woff2;charset=utf-8;base64,d09GMgABAAAAAALkAAsAAAAABtQAAAKVAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHFQGYACDMgqBBIEbATYCJAMUCwwABCAFhAoHgQQbHAbIDiUFEYVARAAAYQTVWNmz9MxhEgodq49wYRUFKE8GWNiUBxI2LBRaVnc51U83Gmhs0Q7JXWMiz5eteLwrKwuxHO8VFxUX9UpZBs6pa5ABRwHA+t3UxUnH20EvVknRerzQgX6xC/GH6ZUvTcAjAv122dF28OTqCXrPuyaDER30YBA1xnkVutDDo4oCi71Ca7rrV9xS8dZHbPHefsuwIyCpmT7j+MnjAH5X3984UZoFFuJ0yiZ4XEJFxjagEBeqs+e1iyK8Xf/nOuwF+vVK0ur765+vf7txotUi0m3N0m/84RGSrBCNrh8Ee5GjODjF4gnWP+dJrH/Lk9k4oT6d+gr6g/wssA2j64JJGP6cmx554vUZnpZfn6ZfX2bMwPPrlANsB86/DiHjhl0OP+c87+gaJo/gY084s3HoYL/ZkWHTRfBXvvoHnnkHvngKun4KBE/ede7tvq3/vQOxDXB1/fdNz6XbPdcr0Vhpojj9dG+owuSKFsslCi1tgEjirjXdwMiov2EioadxmqTHUCIwo8NgQaeIasAi0fTYSPTbSmwbMOFduyh9wvBrESGY0MtgRjtgQR8Q1bRPohn2UoCRZf9wyYANMXFeJTysqAe0I4mrherOekFdKMrYvJjLvOIUM9SuwYB5DVZUwwVjJJOaUnZCmcEkIZZrKqNvRGRMvmFZsmhP4VMKCSXBhSqUBxgMS7h0cZvEd71AWkEhGWaeMFcNnpqyJkyXgYL7PQ1MoSq0wDAkRtJIijkZSmqYTiSImfLiSWXIZwhRh3Rug2X0kk1Dgj+Iu43u5p98ghopcpSo0Uyc8SnjlYX59WUeaMoDqmVD2TOWD9a4pCRAzf2ECgwGcrHjPOWY9bNxq/OL3I/QjwEAAAA=") format("woff2");
}`,di=!1,ea=class e{constructor({parent:e,autoPlace:t=e===void 0,container:n,width:r,title:i=`Controls`,closeFolders:a=!1,injectStyles:o=!0,touchStyles:s=!0}={}){this.parent=e,this.root=e?e.root:this,this.children=[],this.controllers=[],this.folders=[],this._closed=!1,this._hidden=!1,this.domElement=document.createElement(`div`),this.domElement.classList.add(`lil-gui`),this.$title=document.createElement(`button`),this.$title.classList.add(`lil-title`),this.$title.setAttribute(`aria-expanded`,!0),this.$title.addEventListener(`click`,()=>this.openAnimated(this._closed)),this.$title.addEventListener(`touchstart`,()=>{},{passive:!0}),this.$children=document.createElement(`div`),this.$children.classList.add(`lil-children`),this.domElement.appendChild(this.$title),this.domElement.appendChild(this.$children),this.title(i),this.parent?(this.parent.children.push(this),this.parent.folders.push(this),this.parent.$children.appendChild(this.domElement)):(this.domElement.classList.add(`lil-root`),s&&this.domElement.classList.add(`lil-allow-touch-styles`),!di&&o&&(function(e){let t=document.createElement(`style`);t.innerHTML=e;let n=document.querySelector(`head link[rel=stylesheet], head style`);n?document.head.insertBefore(t,n):document.head.appendChild(t)}(ui),di=!0),n?n.appendChild(this.domElement):t&&(this.domElement.classList.add(`lil-auto-place`,`autoPlace`),document.body.appendChild(this.domElement)),r&&this.domElement.style.setProperty(`--width`,r+`px`),this._closeFolders=a)}add(e,t,n,r,i){if(Object(n)===n)return new ci(this,e,t,n);let a=e[t];switch(typeof a){case`number`:return new si(this,e,t,n,r,i);case`boolean`:return new ti(this,e,t);case`string`:return new li(this,e,t);case`function`:return new oi(this,e,t)}console.error(`gui.add failed
	property:`,t,`
	object:`,e,`
	value:`,a)}addColor(e,t,n=1){return new ai(this,e,t,n)}addFolder(t){let n=new e({parent:this,title:t});return this.root._closeFolders&&n.close(),n}load(e,t=!0){return e.controllers&&this.controllers.forEach(t=>{t instanceof oi||t._name in e.controllers&&t.load(e.controllers[t._name])}),t&&e.folders&&this.folders.forEach(t=>{t._title in e.folders&&t.load(e.folders[t._title])}),this}save(e=!0){let t={controllers:{},folders:{}};return this.controllers.forEach(e=>{if(!(e instanceof oi)){if(e._name in t.controllers)throw Error(`Cannot save GUI with duplicate property "${e._name}"`);t.controllers[e._name]=e.save()}}),e&&this.folders.forEach(e=>{if(e._title in t.folders)throw Error(`Cannot save GUI with duplicate folder "${e._title}"`);t.folders[e._title]=e.save()}),t}open(e=!0){return this._setClosed(!e),this.$title.setAttribute(`aria-expanded`,!this._closed),this.domElement.classList.toggle(`lil-closed`,this._closed),this}close(){return this.open(!1)}_setClosed(e){this._closed!==e&&(this._closed=e,this._callOnOpenClose(this))}show(e=!0){return this._hidden=!e,this.domElement.style.display=this._hidden?`none`:``,this}hide(){return this.show(!1)}openAnimated(e=!0){return this._setClosed(!e),this.$title.setAttribute(`aria-expanded`,!this._closed),requestAnimationFrame(()=>{let t=this.$children.clientHeight;this.$children.style.height=t+`px`,this.domElement.classList.add(`lil-transition`);let n=e=>{e.target===this.$children&&(this.$children.style.height=``,this.domElement.classList.remove(`lil-transition`),this.$children.removeEventListener(`transitionend`,n))};this.$children.addEventListener(`transitionend`,n);let r=e?this.$children.scrollHeight:0;this.domElement.classList.toggle(`lil-closed`,!e),requestAnimationFrame(()=>{this.$children.style.height=r+`px`})}),this}title(e){return this._title=e,this.$title.textContent=e,this}reset(e=!0){return(e?this.controllersRecursive():this.controllers).forEach(e=>e.reset()),this}onChange(e){return this._onChange=e,this}_callOnChange(e){this.parent&&this.parent._callOnChange(e),this._onChange!==void 0&&this._onChange.call(this,{object:e.object,property:e.property,value:e.getValue(),controller:e})}onFinishChange(e){return this._onFinishChange=e,this}_callOnFinishChange(e){this.parent&&this.parent._callOnFinishChange(e),this._onFinishChange!==void 0&&this._onFinishChange.call(this,{object:e.object,property:e.property,value:e.getValue(),controller:e})}onOpenClose(e){return this._onOpenClose=e,this}_callOnOpenClose(e){this.parent&&this.parent._callOnOpenClose(e),this._onOpenClose!==void 0&&this._onOpenClose.call(this,e)}destroy(){this.parent&&(this.parent.children.splice(this.parent.children.indexOf(this),1),this.parent.folders.splice(this.parent.folders.indexOf(this),1)),this.domElement.parentElement&&this.domElement.parentElement.removeChild(this.domElement),Array.from(this.children).forEach(e=>e.destroy())}controllersRecursive(){let e=Array.from(this.controllers);return this.folders.forEach(t=>{e=e.concat(t.controllersRecursive())}),e}foldersRecursive(){let e=Array.from(this.folders);return this.folders.forEach(t=>{e=e.concat(t.foldersRecursive())}),e}},X=e=>`<svg viewBox="0 0 24 24" aria-hidden="true">${e}</svg>`,ta=X(`<path d="M8 5v14M16 5v14" />`),na=X(`<path d="M8 5l11 7-11 7z" fill="currentColor" />`),ra=X(`<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" /><circle cx="12" cy="12" r="3" />`),ia=X(`<path d="M6 6l12 12M18 6L6 18" />`),aa=[`The finished picture.`,`Plain grey, to judge shapes.`,`Foam in mint, bubbles in blue, spray in orange.`,`Wet rock in orange, dry rock dark. Water is bluer where deep.`,`Rock and water as wireframes.`],oa=[[`1 to 5`,`View`],[`Space`,`Play or pause`],[`R`,`Restart`],[`C`,`Reset camera`],[`S`,`Open or close panel`],[`H`,`Hide everything`]],sa=[.5,.75,1],Z=e=>document.getElementById(e),Q=Z(`view`),ca=Z(`status`),la=Z(`bar`),$=(e,t)=>{document.body.classList.add(`loading`),ca.classList.remove(`error`),Z(`message`).textContent!==e&&(Z(`message`).textContent=e),la.style.strokeDashoffset=String(1-Math.max(t,.06))},ua=e=>{document.body.classList.add(`loading`),ca.classList.add(`error`),Z(`message`).textContent=e instanceof Error?e.message:String(e),console.error(e)},da=()=>new Promise(requestAnimationFrame);(async function(){$(`Starting WebGPU`,0);let e=await p.create(),t=!1;e.device.lost.then(e=>{t=!0,ua(Error(`The graphics device stopped responding. Reload the page to restart. (${e.message||e.reason})`))}),e.device.addEventListener(`uncapturederror`,e=>console.error(e.error.message));let n=Q.getContext(`webgpu`),r=navigator.gpu.getPreferredCanvasFormat();n.configure({device:e.device,format:r,alphaMode:`opaque`});let i=new URLSearchParams(location.search),a=(i.get(`detail`)??i.get(`quality`)??``).toLowerCase(),o=Object.hasOwn(nn,a)?a:`medium`,s=(e,t,n)=>{let r=new URL(location.href);e===`detail`&&r.searchParams.delete(`quality`),t===n?r.searchParams.delete(e):r.searchParams.set(e,t),history.replaceState(null,``,r)},u=new c,d=new ei(e,3),f=new l(e),m=new tt(e,r),h=ur.compile(e),_,y=!1,b=!1,x=.5,S=sa.find(e=>String(e*100)===i.get(`resolution`))??.75,C=0,w=!1,T=0,E=0,D=async(t,n=0)=>{let r=Math.round(1.6/_.quality.dt);for(;_.steps<r&&t===T;){for(let e=0;e<12;e++)_.step();$(`Filling the inlet`,n+(1-n)*_.steps/r),await e.device.queue.onSubmittedWorkDone(),await da()}t===T&&($(`Compiling shaders`,1),await m.compiled),t===T&&(document.body.classList.remove(`loading`),y=!0,I(),setTimeout(ie,9e3))},O=async t=>{let n=++T;y=!1,$(`Carving the rock`,.1),o=t,await e.device.queue.onSubmittedWorkDone(),await m.rock.bake(nn[t].rockVoxel,e=>$(`Carving the rock`,.1+.4*e));let r=await h;n===T&&(_?.destroy(),_=ur.create(e,r,nn[t],m.rock.view,m.linearSampler),await D(n,.5))},k=()=>{if(!_)return;let e=++T;y=!1,_.reset(),D(e).catch(ua)},A=function(e){let t=new ea({title:`Controls`,width:300,touchStyles:0});t.domElement.id=`panel`;let n=(e,t,n)=>{let r=document.createElement(e);return r.className=t,n.append(r),r},r=(e,t,r,i)=>{let a=n(`button`,``,e);return a.type=`button`,a.innerHTML=t,a.title=r,a.onclick=i,a};t.$title.textContent=``,t.$title.title=`Settings (S)`,n(`span`,`gear`,t.$title).innerHTML=ra,n(`span`,`heading`,t.$title).textContent=`Settings`;let i=n(`span`,`rate`,t.$title);n(`span`,`close`,t.$title).innerHTML=ia;let a=n(`div`,`transport`,t.$children),o=r(a,``,``,e.togglePause);r(a,`${X(`<path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5" />`)}Restart`,`Restart (R)`,e.restart),r(a,`${X(`<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /><circle cx="12" cy="12" r="2.2" />`)}Camera`,`Reset camera (C)`,e.resetCamera);let s=n(`div`,`views`,t.$children);s.setAttribute(`role`,`group`),s.setAttribute(`aria-label`,`View`),e.views.forEach((t,n)=>r(s,`<span class="swatch" style="--i:${n}"></span>${t}`,`${t} (${n+1})`,()=>e.setView(n)));let c=n(`p`,`tip`,t.$children),l=n(`p`,`stats`,t.$children),u=(e,t,n=!0)=>{let r=t.addFolder(e);return n||r.close(),r},d=(e,t,r)=>(e.name(t),n(`p`,`tip`,e.domElement).textContent=r,e.$widget.title=`Double-click to reset`,e.domElement.addEventListener(`dblclick`,t=>{t.target instanceof HTMLInputElement||e.reset()}),e),f=(e,t,n,r,i,a,o=0)=>{let s=e.add(g[t],n,o,i,.01).decimals(2);return d(s,r,a)},p=(e,t,i,a,o,s,c)=>{let l=e.add(t,i,s).name(a);l.domElement.classList.add(`choice`),l.$widget.replaceChildren(),l.$widget.setAttribute(`role`,`group`),l.$widget.setAttribute(`aria-label`,a);let u=Object.entries(s).map(([e,t])=>({value:t,button:r(l.$widget,e,`${a}: ${e}`,()=>{l.getValue()!==t&&l.setValue(t)})})),d=()=>u.forEach(({value:e,button:t})=>t.setAttribute(`aria-pressed`,String(e===l.getValue())));return n(`p`,`tip`,l.domElement).textContent=o,l.onChange(e=>{d(),c(e)}),d(),l};t.onChange(({controller:e})=>e.domElement.classList.toggle(`changed`,e.getValue()!==e.initialValue));let m=u(`Simulation`,t),h={speed:1,detail:e.detail,resolution:e.resolution};p(m,h,`detail`,`Detail`,`Finer water and more particles, but slower.`,{Low:`low`,Medium:`medium`,High:`high`,Ultra:`ultra`},e.setDetail),p(m,h,`resolution`,`Resolution`,`Sharpness of the picture.`,{"50%":.5,"75%":.75,"100%":1},e.setResolution),d(m.add(h,`speed`,.1,2,.05).decimals(2).onChange(e.setSpeed),`Speed`,`Playback speed of the water.`),f(m,`motion`,`waves`,`Wave size`,2,`Height of the waves. 0 is a calm sea.`),f(m,`motion`,`apic`,`PIC to APIC`,1,`High keeps swirls alive, low makes water thick and smooth.`);let _=u(`Water`,t);d(_.addColor(g.water,`color`),`Base color`,`Color of deep water.`),f(_,`water`,`clarity`,`Clarity`,4,`How far you can see into the water.`,.25),f(_,`water`,`reflections`,`Reflections`,3,`Strength of sky and rock reflections.`),f(_,`water`,`ripples`,`Ripples`,3,`Fine ripples on the surface.`);let v=u(`Sun`,t),y={cycle:`off`},b=p(v,y,`cycle`,`Day cycle`,`Lets the sun rise, cross the sky and set, over and over.`,{Off:`off`,On:`on`},t=>e.setCycle(t===`on`)),x=[d(v.add(g.light,`direction`,-180,180,1).decimals(0),`Direction`,`Where the sun stands. 0 is straight ahead, 180 is behind you.`),d(v.add(g.light,`height`,2,85,1).decimals(0),`Height`,`Low gives long shadows and golden light.`)];x.forEach(e=>e.domElement.addEventListener(`pointerdown`,()=>{y.cycle===`on`&&b.setValue(`off`)})),f(v,`light`,`sun`,`Sunlight`,2,`Strength of the direct sun. 0 is overcast.`),f(v,`light`,`sky`,`Sky light`,2,`Soft light from the sky, which fills the shadows.`,.1);let S=u(`Whitewater`,t),C=u(`Emission`,S,!1);f(C,`emission`,`amount`,`Amount`,3,`How much whitewater forms.`),f(C,`emission`,`openSea`,`From open sea`,3,`Foam drifting in with the waves.`),f(C,`emission`,`shear`,`Min. turbulence`,3,`How turbulent water must be to foam.`,.2),f(C,`emission`,`speed`,`Min. speed`,3,`How fast water must move to foam.`,.2);let w=u(`Foam`,S,!1);d(w.addColor(g.foam,`color`),`Color`,`Color of dense foam.`),f(w,`foam`,`coverage`,`Coverage`,3,`How opaque the foam looks.`),f(w,`foam`,`size`,`Size`,2.5,`Size of each foam speck.`,.3),f(w,`foam`,`bubbles`,`Bubble size`,3,`Size of the bubbles seen in the foam.`),f(w,`foam`,`cohesion`,`Cohesion`,8,`High pulls thin foam into threads.`),f(w,`foam`,`lifetime`,`Lifetime`,4,`How long foam lasts.`,.1),f(w,`foam`,`spread`,`Swirl`,3,`How much foam is stirred into lace.`);let T=u(`Bubbles`,S,!1);f(T,`bubbles`,`brightness`,`Brightness`,4,`How milky bubbles make the water.`),f(T,`bubbles`,`rise`,`Rise speed`,3,`How fast bubbles float up.`),f(T,`bubbles`,`lifetime`,`Lifetime`,4,`How long bubbles last under water.`,.1);let E=u(`Spray`,S,!1);f(E,`spray`,`amount`,`Amount`,4,`Share of whitewater thrown into the air.`),f(E,`spray`,`size`,`Droplet size`,3,`Size of each droplet.`,.3),f(E,`spray`,`drag`,`Air drag`,4,`How quickly air slows the droplets.`);let D=n(`dl`,``,u(`Shortcuts`,t,!1).$children);for(let[e,t]of oa){let r=n(`div`,``,D);n(`dt`,``,r).textContent=t,n(`kbd`,``,n(`dd`,``,r)).textContent=e}t.add({reset(){let e=[`detail`,`resolution`,`reset`];for(let n of t.controllersRecursive())e.includes(n.property)||n.reset()}},`reset`).name(`Reset all`),n(`p`,`tip`,t.$children).textContent=`Puts every slider and color back to its default.`,t.close();let O=()=>setTimeout(()=>{let e=document.activeElement;e instanceof HTMLElement&&t.domElement.contains(e)&&!e.matches(`input`)&&e.blur()});t.domElement.addEventListener(`click`,e=>{e.detail>0&&!e.target.closest(`select`)&&O()}),t.domElement.addEventListener(`change`,e=>{e.target.matches(`select`)&&O()});let k={toggle:(e=t._closed)=>{e===t._closed&&t.openAnimated(e)},showView:e=>{[...s.children].forEach((t,n)=>t.setAttribute(`aria-pressed`,String(n===e))),c.textContent=aa[e]},showPaused:e=>{o.innerHTML=e?`${na}Play`:`${ta}Pause`,o.title=`${e?`Play`:`Pause`} (Space)`},showStats:(e,t)=>{i.textContent=e,l.textContent=t},showGpu:e=>{l.title=e},showSun:()=>x.forEach(e=>e.updateDisplay())};return k.showView(0),k.showPaused(!1),k}({views:ae,detail:o,resolution:S,setView:e=>j(e),togglePause:()=>ee(!b),restart:k,resetCamera:()=>u.home(),setSpeed:e=>{x=e*.5},setCycle:e=>{m.drifting=e,e&&(E=(e=>v((e-te)/220,.02,.98))(g.light.direction))},setDetail:e=>{s(`detail`,e,`medium`),O(e).catch(ua)},setResolution:e=>{S=e,s(`resolution`,String(e*100),`75`)}}),j=e=>{let t=ae[e];m.mode=e,A.showView(e),M.hidden=e===0,Z(`split-name`).textContent=t,s(`view`,t.toLowerCase(),`beauty`)},ee=e=>{b=e,A.showPaused(e)},M=Z(`split`),N=e=>{m.split=Math.min(Math.max(e,0),1),M.style.left=`${m.split*100}%`,M.style.setProperty(`--lean`,`${Math.atan(m.slope(innerWidth/innerHeight))}rad`),M.setAttribute(`aria-valuenow`,String(Math.round(m.split*100)))},P=null;M.onpointerdown=e=>{e.button===0&&(M.setPointerCapture(e.pointerId),P=e.clientX-m.split*innerWidth,M.classList.add(`dragging`))},M.onpointermove=e=>{P!==null&&N((e.clientX-P)/innerWidth)},M.onpointerup=M.onpointercancel=()=>{P=null,M.classList.remove(`dragging`)},M.ondblclick=()=>N(.5),M.onkeydown=e=>{let t={ArrowLeft:m.split-.02,ArrowRight:m.split+.02,Home:0,End:1}[e.key];t!==void 0&&(e.preventDefault(),N(t))},addEventListener(`resize`,()=>N(m.split)),N(m.split);let F=ae.findIndex(e=>e.toLowerCase()===i.get(`view`)?.toLowerCase());F>0&&j(F);let re=0,I=()=>{document.body.classList.remove(`idle`),clearTimeout(re),re=window.setTimeout(()=>document.body.classList.add(`idle`),3500)};for(let e of[`pointermove`,`pointerdown`,`keydown`,`wheel`])addEventListener(e,I,{passive:!0});I();let ie=()=>Z(`hint`).classList.add(`gone`);Q.addEventListener(`pointerdown`,ie),addEventListener(`keydown`,e=>{let t=e.target instanceof HTMLElement&&/^(SELECT|INPUT|BUTTON|A)$/.test(e.target.tagName);e.ctrlKey||e.metaKey||e.altKey||t&&e.key===` `||(e.key===` `?(e.preventDefault(),ee(!b)):e.key>=`1`&&e.key<=`5`?j(Number(e.key)-1):e.key===`r`?k():e.key===`c`?u.home():e.key===`s`?A.toggle():e.key===`Escape`?A.toggle(!1):e.key===`h`&&document.body.classList.toggle(`bare`))});let L=new Map,R=!1,z=null,oe=e=>{let t=Q.getBoundingClientRect();return u.hit((e.clientX-t.left)/t.width*2-1,1-(e.clientY-t.top)/t.height*2,t.width/t.height,.34)},se=e=>{let t=oe(e);if(!t||!_)return;let n=e.timeStamp/1e3;if(z&&n>z.time){let e=1/(n-z.time)/Math.max(x,.25),r=(t[0]-z.point[0])*e,i=(t[1]-z.point[1])*e,a=Math.hypot(r,i),o=Math.min(1,1.5/Math.max(a,1e-6));_.stir={position:[t[0],t[1],.33],velocity:[r*o,i*o,.2*Math.min(a,1.5)],strength:.5}}z={point:t,time:n}};Q.oncontextmenu=e=>e.preventDefault(),Q.onpointerdown=e=>{Q.setPointerCapture(e.pointerId),L.set(e.pointerId,e),R=e.button===2||e.shiftKey,z=null},Q.onpointermove=e=>{let t=L.get(e.pointerId);if(t){if(L.size===2){let n=[...L.values()].find(t=>t.pointerId!==e.pointerId),r=e=>Math.hypot(e.clientX-n.clientX,e.clientY-n.clientY);u.zoom(r(t)/Math.max(r(e),1))}else R?se(e):u.orbit(e.clientX-t.clientX,e.clientY-t.clientY);L.set(e.pointerId,e)}},Q.onpointerup=Q.onpointercancel=e=>{L.delete(e.pointerId),R=!1,_&&(_.stir.strength=0)},Q.addEventListener(`wheel`,e=>{e.preventDefault(),u.zoom(Math.exp(e.deltaY*.001))},{passive:!1});let B=new Intl.NumberFormat(`en-US`),V=new Intl.NumberFormat(`en-US`,{notation:`compact`,maximumSignificantDigits:3}),ce=0,le=({water:e,foam:t,spray:n})=>{Z(`total`).textContent=B.format(e+t+n),Z(`n-water`).textContent=V.format(e),Z(`n-foam`).textContent=V.format(t),Z(`n-spray`).textContent=V.format(n)},ue=(t,r)=>{let i=Math.round(Math.max(Q.clientWidth,1)*devicePixelRatio),a=Math.round(Math.max(Q.clientHeight,1)*devicePixelRatio);(Q.width!==i||Q.height!==a)&&(Q.width=i,Q.height=a),m.resize(Math.max(Math.round(i*S),16),Math.max(Math.round(a*S),16));for(let e=0;e<t;e++)_.step(e===0?d.writes(0):void 0);R&&(_.stir.strength*=.85);let o=e.device.createCommandEncoder();(t||!w)&&_.surface(o,d.writes(1)),w=!0;let s=e.timestamps?{first:d.writes(2,`begin`),last:d.writes(2,`end`)}:void 0;m.frame(o,_,u,r,n.getCurrentTexture().createView(),[i,a],s);let c=performance.now(),l=c-ce>150?f.take(o,_,le):void 0;l&&(ce=c),d.resolve(o),e.device.queue.submit([o.finish()]),d.collect(),l?.()},H=performance.now(),U=60,de=0,et=()=>{let[t,n,r]=d.ms,i=`${m.width}×${m.height}`,a=e.timestamps?`, GPU ${(t+n+r).toFixed(1)} ms`:``;A.showStats(`${Math.round(U)} fps`,i+a),A.showGpu(e.timestamps?`Step ${t.toFixed(1)}, surface ${n.toFixed(1)}, render ${r.toFixed(1)} ms`:``)},W=e=>{if(t)return;requestAnimationFrame(W);let n=Math.min((e-H)/1e3,.1);if(H=e,!y){w=!1,C=0;return}U+=(1/Math.max(n,.001)-U)*.05;let r=0;if(!b){let{dt:e}=_.quality;C+=n*x,r=Math.min(Math.floor(C/e+.02),4),C=r===4?0:C-r*e}m.drifting&&!b&&(E=(E+n/60)%1,Object.assign(g.light,(e=>({direction:te+220*e,height:ne*Math.sin(Math.PI*e)}))(E))),ue(r,u.update(n)),e-de>400&&(de=e,m.drifting&&A.showSun(),et())};requestAnimationFrame(W),await O(o)})().catch(ua);
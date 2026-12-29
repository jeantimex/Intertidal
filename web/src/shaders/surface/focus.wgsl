// Project rays to the average height of the shallow bed. At shading time
// correct for the actual receiver height along the mean underwater ray.
const BED_PLANE = 0.222;

fn sun_in_water() -> vec3f {
  return refract(-view.sunDirection, vec3f(0, 0, 1), 0.75);
}

fn bed_uv(p: vec3f, ray: vec3f) -> vec2f {
  return (p.xy + ray.xy * ((BED_PLANE - p.z) / min(ray.z, -0.15))) / DOMAIN.xy;
}

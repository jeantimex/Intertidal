// For passes that run on listed blocks only (see blocks.wgsl): two workgroups per 8^3 block.
@group(0) @binding(9) var<storage, read> blockList: array<u32>;
fn block_org(w: vec3u) -> vec3u { let b = blockList[w.x]; return vec3u(b & 1023u, (b >> 10u) & 1023u, b >> 20u) * 8u + vec3u(0, 0, w.y * 4u); }

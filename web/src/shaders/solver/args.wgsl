@group(0) @binding(0) var<storage, read> cnt: array<u32, 4>;
@group(0) @binding(1) var<storage, read_write> args: array<u32, 8>;
@compute @workgroup_size(1) fn main() { for (var i = 0u; i < 2u; i++) { args[i * 4u] = min((cnt[i] + 63u) / 64u, 65535u); args[i * 4u + 1u] = 1u; args[i * 4u + 2u] = 1u; } }

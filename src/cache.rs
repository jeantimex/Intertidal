//! Liquid surface reconstruction (level set at dx/2) and the per-frame geometry cache every pass shares.
use crate::bricks::Skip; use crate::math::*; use crate::sim::*;
use rayon::prelude::*; use std::{fs, io::*};

const B: usize = 8;
#[derive(Clone, Copy)] #[repr(C)] pub struct FoamRec { pub x: [u16; 3], pub kind: u8, pub life: u8, pub r: u8, pub rnd: u8 }
#[derive(Clone, Copy)] #[repr(C)] pub struct Drop { pub x: V3, pub v: V3, pub r: f32, pub id: u32 }
pub struct Frame { pub dx: f32, pub state: Vec<u8>, pub phi: Vec<i16>, pub foam: Vec<FoamRec>, pub drops: Vec<Drop>, pub wet: Vec<u8> }

pub struct Mesher { pub bn: [usize; 3], vn: [usize; 3], a: Vec<f32>, b: Vec<f32> }
impl Mesher {
    pub fn new(s: &Sim) -> Mesher {
        let bn = [s.n[0].div_ceil(4), s.n[1].div_ceil(4), s.n[2].div_ceil(4)]; let vn = [bn[0] * B, bn[1] * B, bn[2] * B]; let t = vn[0] * vn[1] * vn[2];
        Mesher { bn, vn, a: vec![0.0; t], b: vec![0.0; t] }
    }
    pub fn frame(&mut self, s: &Sim) -> Frame {
        let (bn, vn, n) = (self.bn, self.vn, s.n); let vox = s.dx * 0.5; let far = 2.0 * vox;
        let cid = |i: usize, j: usize, k: usize| (j * n[0] + i) * n[2] + k;
        // Isolated liquid particles leave the level set and render as droplets.
        let lone = |c: usize| { let mut m = 0; for dj in 0..3 { for di in 0..3 { let r = c + dj * n[0] * n[2] + di * n[2] - n[0] * n[2] - n[2] - 1; m += s.start[r + 3] - s.start[r]; } } m < 9 };
        let interior = |i: usize, j: usize, k: usize| i > 0 && j > 0 && k > 0 && i < n[0] - 1 && j < n[1] - 1 && k < n[2] - 1;
        let state: Vec<u8> = (0..bn[0] * bn[1] * bn[2]).into_par_iter().map(|b| {
            let (k, r) = (b % bn[2], b / bn[2]); let (i, j) = (r % bn[0], r / bn[0]);
            let (mut full, mut empty) = (true, true); let e = 2;
            for y in (j * 4).saturating_sub(e)..(j * 4 + 4 + e).min(n[1]) { for x in (i * 4).saturating_sub(e)..(i * 4 + 4 + e).min(n[0]) {
                let o = cid(x, y, 0); let (a, b) = ((k * 4).saturating_sub(e), (k * 4 + 4 + e).min(n[2]));
                if s.start[o + b] > s.start[o + a] { empty = false; }
                if full { for z in a..b { if s.fill[o + z] < 0.72 { full = false; break; } } }
            } }
            if empty { 0 } else if full { 2 } else { 1 }
        }).collect();
        self.a.par_chunks_mut(1 << 16).for_each(|c| c.fill(far));
        let ap = Ptr::of(&mut self.a); let vid = |i: usize, j: usize, k: usize| (j * vn[0] + i) * vn[2] + k;
        let br = |b: usize| { let (k, r) = (b % bn[2], b / bn[2]); (r % bn[0], r / bn[0], k) };
        let h = 2.7 * vox; let ih2 = 1.0 / (h * h); let rad = 1.05 * vox;
        state.par_iter().enumerate().for_each(|(b, &st)| {
            if st == 0 { return; } let (bi, bj, bk) = br(b); let (i0, j0, k0) = (bi * B, bj * B, bk * B);
            if st == 2 { for j in 0..B { for i in 0..B { unsafe { ap.sl(vid(i0 + i, j0 + j, k0), B).fill(-far); } } } return; }
            let mut w = [[0f32; B]; 4 * B * B];
            let (lo, hi) = (|v: usize| (v * 4).saturating_sub(2), |v: usize, m: usize| (v * 4 + 6).min(m));
            for y in lo(bj)..hi(bj, n[1]) { for x in lo(bi)..hi(bi, n[0]) { for z in lo(bk)..hi(bk, n[2]) {
                let c = cid(x, y, z); if s.count(c) == 0 || (s.fill[c] < 0.35 && interior(x, y, z) && lone(c)) { continue; }
                for p in &s.p[s.start[c] as usize..s.start[c + 1] as usize] {
                    let q = [p.x[0] - i0 as f32 * vox, p.x[1] - j0 as f32 * vox, p.x[2] - k0 as f32 * vox];
                    let rg = |v: f32| (((v - h) / vox).ceil().max(0.0) as usize, (((v + h) / vox).floor() + 1.0).clamp(0.0, 8.0) as usize);
                    let ((x0, x1), (y0, y1)) = (rg(q[0]), rg(q[1]));
                    for j in y0..y1 { for i in x0..x1 { let (dx, dy) = (i as f32 * vox - q[0], j as f32 * vox - q[1]); let d2 = dx * dx + dy * dy; if d2 > h * h { continue; }
                        let o = (j * B + i) * 4; let [a0, a1, a2, a3] = &mut w[o..o + 4] else { unreachable!() };
                        for k in 0..B { let dz = k as f32 * vox - q[2]; let t = (1.0 - (d2 + dz * dz) * ih2).max(0.0); let t = t * t * t;
                            a0[k] += t; a1[k] += t * dx; a2[k] += t * dy; a3[k] += t * dz; }
                    } }
                } } } }
            for j in 0..B { for i in 0..B { let o = (j * B + i) * 4; let out = unsafe { ap.sl(vid(i0 + i, j0 + j, k0), B) };
                for k in 0..B { let m = w[o][k]; out[k] = if m > 1e-5 { let q = 1.0 / m; ((w[o + 1][k] * q).powi(2) + (w[o + 2][k] * q).powi(2) + (w[o + 3][k] * q).powi(2)).sqrt() - rad } else { far }; } } }
        });
        // Smooth out particle bumps: three passes of a 7-point blur with a slight volume-restoring offset.
        for pass in 0..4 {
            let (src, dst) = if pass % 2 == 0 { (&self.a, Ptr::of(&mut self.b)) } else { (&self.b, Ptr::of(&mut self.a)) };
            if pass == 0 { dst_copy(src, dst); }
            state.par_iter().enumerate().for_each(|(b, &st)| { if st != 1 { return; } let (bi, bj, bk) = br(b); let (sx, sy) = (vn[2], vn[0] * vn[2]);
                for j in bj * B..bj * B + B { for i in bi * B..bi * B + B { for k in bk * B..bk * B + B {
                    let c = vid(i, j, k); if i == 0 || j == 0 || k == 0 || i == vn[0] - 1 || j == vn[1] - 1 || k == vn[2] - 1 { unsafe { *dst.at(c) = src[c]; } continue; }
                    let m = (src[c - sx] + src[c + sx] + src[c - sy] + src[c + sy] + src[c - 1] + src[c + 1]) * (1.0 / 6.0);
                    unsafe { *dst.at(c) = lerp(src[c], m, 0.62); }
                } } }
            });
        }
        let act: Vec<usize> = (0..state.len()).filter(|&b| state[b] == 1).collect();
        let mut phi = vec![0i16; act.len() * 512]; let a = &self.a;
        phi.par_chunks_mut(512).zip(&act).for_each(|(o, &b)| { let (bi, bj, bk) = br(b);
            for j in 0..B { for i in 0..B { for k in 0..B { o[(j * B + i) * B + k] = (a[vid(bi * B + i, bj * B + j, bk * B + k)] / far * 32767.0).clamp(-32767.0, 32767.0) as i16; } } } });
        let mut drops: Vec<Drop> = (0..n[1] - 2).into_par_iter().flat_map_iter(|j| { let mut out = vec![]; let j = j + 1;
            for i in 1..n[0] - 1 { for k in 1..n[2] - 1 { let c = cid(i, j, k); if s.count(c) == 0 || s.fill[c] >= 0.35 || !lone(c) || s.solid[c] < 0.4 * s.dx { continue; }
                for p in &s.p[s.start[c] as usize..s.start[c + 1] as usize] { let h = hash1(p.id); if h < 0.25 { continue; } out.push(Drop { x: v3(p.x[0], p.x[1], p.x[2]), v: v3(p.v[0], p.v[1], p.v[2]), r: (0.45 + 1.7 * h * h * h) * 1e-3, id: p.id }); } } }
            out }).collect();
        let q = 65535.0 / 2.1;
        let foam = s.dif.par_iter().filter(|d| d.kind != Kind::Spray).map(|d| FoamRec { x: [(d.x.x * q) as u16, (d.x.y * q) as u16, (d.x.z * q) as u16], kind: d.kind as u8, life: (d.life * 60.0).min(255.0) as u8, r: (d.r * 100.0) as u8, rnd: d.id as u8 }).collect();
        drops.par_extend(s.dif.par_iter().filter(|d| d.kind == Kind::Spray).map(|d| Drop { x: d.x, v: d.v, r: d.r * 1e-3, id: d.id }));
        Frame { dx: s.dx, state, phi, foam, drops, wet: s.wet.iter().map(|w| (w * 255.0) as u8).collect() }
    }
}
fn dst_copy(a: &[f32], d: Ptr<f32>) { a.par_chunks(1 << 16).enumerate().for_each(|(i, c)| unsafe { d.sl(i << 16, c.len()).copy_from_slice(c) }); }

fn bytes<T>(v: &[T]) -> &[u8] { unsafe { std::slice::from_raw_parts(v.as_ptr() as *const u8, std::mem::size_of_val(v)) } }
fn put<T>(f: &mut impl Write, v: &[T]) { f.write_all(&(v.len() as u64).to_le_bytes()).unwrap(); f.write_all(bytes(v)).unwrap(); }
fn get<T: Clone>(f: &mut impl Read) -> Vec<T> { let mut l = [0u8; 8]; f.read_exact(&mut l).unwrap(); let n = u64::from_le_bytes(l) as usize; let sz = std::mem::size_of::<T>();
    let mut v: Vec<T> = Vec::with_capacity(n); unsafe { f.read_exact(std::slice::from_raw_parts_mut(v.as_mut_ptr() as *mut u8, n * sz)).unwrap(); v.set_len(n); } v }
impl Frame {
    /// Only written and read back by this program; the layout is not portable.
    pub fn save(&self, path: &str) { let tmp = format!("{path}.tmp"); { let mut f = BufWriter::with_capacity(1 << 20, fs::File::create(&tmp).unwrap()); f.write_all(&self.dx.to_le_bytes()).unwrap();
        put(&mut f, &self.state); put(&mut f, &self.phi); put(&mut f, &self.foam); put(&mut f, &self.drops); put(&mut f, &self.wet); f.flush().unwrap(); } fs::rename(tmp, path).unwrap(); }
    pub fn load(path: &str) -> Frame { let mut f = BufReader::with_capacity(1 << 20, fs::File::open(path).unwrap_or_else(|e| panic!("{path}: {e}"))); let mut b = [0u8; 4]; f.read_exact(&mut b).unwrap();
        Frame { dx: f32::from_le_bytes(b), state: get(&mut f), phi: get(&mut f), foam: get(&mut f), drops: get(&mut f), wet: get(&mut f) } }
}

/// Ray-traceable liquid volume rebuilt from a cached frame.
pub struct Liquid { pub vox: f32, bn: [usize; 3], vn: [usize; 3], data: Vec<i16>, state: Vec<u8>, pub skip: Skip, scale: f32 }
impl Liquid {
    pub fn new(f: &Frame, n: [usize; 3]) -> Liquid {
        let bn = [n[0].div_ceil(4), n[1].div_ceil(4), n[2].div_ceil(4)]; let vn = [bn[0] * B, bn[1] * B, bn[2] * B]; let vox = f.dx * 0.5;
        let mut data = vec![0i16; vn[0] * vn[1] * vn[2]]; let dp = Ptr::of(&mut data);
        let mut k = 0; let id: Vec<usize> = f.state.iter().map(|&s| if s == 1 { k += 1; k - 1 } else { 0 }).collect();
        f.state.par_iter().enumerate().for_each(|(b, &st)| { let (bk, r) = (b % bn[2], b / bn[2]); let (bi, bj) = (r % bn[0], r / bn[0]);
            for j in 0..B { for i in 0..B { let o = unsafe { dp.sl(((bj * B + j) * vn[0] + bi * B + i) * vn[2] + bk * B, B) };
                match st { 0 => o.fill(32767), 2 => o.fill(-32767), _ => { let s = id[b] * 512 + (j * B + i) * B; o.copy_from_slice(&f.phi[s..s + B]); } } } } });
        // A brick is empty space only if its +1 apron is uniform too.
        let occ = |b: usize| { if f.state[b] == 1 { return true; } let (k, r) = (b % bn[2], b / bn[2]); let (i, j) = (r % bn[0], r / bn[0]);
            for c in 1..8 { let (x, y, z) = (i + (c & 1), j + (c >> 1 & 1), k + (c >> 2)); if x < bn[0] && y < bn[1] && z < bn[2] && f.state[(y * bn[0] + x) * bn[2] + z] != f.state[b] { return true; } } false };
        let skip = Skip::new(splat(0.0), vox * B as f32, bn, occ);
        Liquid { vox, bn, vn, data, state: f.state.clone(), skip, scale: 2.0 * vox / 32767.0 }
    }
    #[inline]
    pub fn phi(&self, p: V3) -> f32 {
        let q = p * (1.0 / self.vox); let (i, j, k) = (fl(q.x), fl(q.y), fl(q.z)); let vn = self.vn;
        if i < 0 || j < 0 || k < 0 || i >= vn[0] as i32 - 1 || j >= vn[1] as i32 - 1 || k >= vn[2] as i32 - 1 { return 2.0 * self.vox; }
        let (x, y, z) = (q.x - i as f32, q.y - j as f32, q.z - k as f32); let o = (j as usize * vn[0] + i as usize) * vn[2] + k as usize; let sy = vn[0] * vn[2];
        let g = |a: usize| lerp(self.data[a] as f32, self.data[a + 1] as f32, z);
        lerp(lerp(g(o), g(o + vn[2]), x), lerp(g(o + sy), g(o + sy + vn[2]), x), y) * self.scale
    }
    pub fn normal(&self, p: V3) -> V3 { let g = |h: f32| { let (a, b, c, d) = (v3(1., -1., -1.), v3(-1., -1., 1.), v3(-1., 1., -1.), v3(1., 1., 1.));
        a * self.phi(p + a * h) + b * self.phi(p + b * h) + c * self.phi(p + c * h) + d * self.phi(p + d * h) }; (g(self.vox * 0.6) + g(self.vox * 1.1) + v3(0.0, 0.0, 1e-7)).norm() }
    /// Air -> liquid.
    pub fn enter(&self, o: V3, d: V3, t0: f32, t1: f32) -> Option<f32> { self.skip.march(o, d, t0, t1, self.vox, 0.75, 1.0, |p| self.phi(p)) }
    /// Liquid -> air.
    pub fn exit(&self, o: V3, d: V3, t0: f32, t1: f32) -> Option<f32> { self.skip.march(o, d, t0, t1, self.vox, 0.75, -1.0, |p| self.phi(p)) }
    #[allow(dead_code)] pub fn inside(&self, p: V3) -> bool { self.skip.cell(p).map(|c| self.state[c.0] == 2 || self.phi(p) < 0.0).unwrap_or(false) }
    #[allow(dead_code)] pub fn dims(&self) -> [usize; 3] { self.bn }
}

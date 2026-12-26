//! Small vector type, noise, and a Sync raw pointer for disjoint parallel writes.
use std::ops::*;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
#[repr(C)]
pub struct V3 { pub x: f32, pub y: f32, pub z: f32 }
#[inline(always)]
pub const fn v3(x: f32, y: f32, z: f32) -> V3 { V3 { x, y, z } }
#[inline(always)]
pub const fn splat(a: f32) -> V3 { V3 { x: a, y: a, z: a } }
macro_rules! op { ($t:ident,$f:ident,$o:tt) => {
    impl $t for V3 { type Output = V3; #[inline(always)] fn $f(self, b: V3) -> V3 { v3(self.x $o b.x, self.y $o b.y, self.z $o b.z) } }
    impl $t<f32> for V3 { type Output = V3; #[inline(always)] fn $f(self, b: f32) -> V3 { v3(self.x $o b, self.y $o b, self.z $o b) } }
} }
op!(Add, add, +); op!(Sub, sub, -); op!(Mul, mul, *); op!(Div, div, /);
impl Neg for V3 { type Output = V3; #[inline(always)] fn neg(self) -> V3 { v3(-self.x, -self.y, -self.z) } }
impl AddAssign for V3 { #[inline(always)] fn add_assign(&mut self, b: V3) { *self = *self + b; } }
impl V3 {
    #[inline(always)] pub fn dot(self, b: V3) -> f32 { self.x * b.x + self.y * b.y + self.z * b.z }
    #[inline(always)] pub fn cross(self, b: V3) -> V3 { v3(self.y * b.z - self.z * b.y, self.z * b.x - self.x * b.z, self.x * b.y - self.y * b.x) }
    #[inline(always)] pub fn len(self) -> f32 { self.dot(self).sqrt() }
    #[inline(always)] pub fn norm(self) -> V3 { self * (1.0 / self.len().max(1e-20)) }
    #[inline(always)] pub fn exp(self) -> V3 { v3(self.x.exp(), self.y.exp(), self.z.exp()) }
    #[inline(always)] pub fn lum(self) -> f32 { 0.2126 * self.x + 0.7152 * self.y + 0.0722 * self.z }
    #[inline(always)] pub fn arr(self) -> [f32; 3] { [self.x, self.y, self.z] }
}
#[inline(always)] pub fn mix(a: V3, b: V3, t: f32) -> V3 { a + (b - a) * t }
#[inline(always)] pub fn lerp(a: f32, b: f32, t: f32) -> f32 { a + (b - a) * t }
#[inline(always)] pub fn smooth(a: f32, b: f32, x: f32) -> f32 { let t = ((x - a) / (b - a)).clamp(0.0, 1.0); t * t * (3.0 - 2.0 * t) }
#[inline(always)] pub fn fl(x: f32) -> i32 { x.floor() as i32 }

#[inline(always)]
pub fn hash3(x: i32, y: i32, z: i32) -> u32 {
    let mut h = (x as u32).wrapping_mul(0x8da6b343) ^ (y as u32).wrapping_mul(0xd8163841) ^ (z as u32).wrapping_mul(0xcb1ab31f);
    h ^= h >> 15; h = h.wrapping_mul(0x2c1b3c6d); h ^= h >> 12; h = h.wrapping_mul(0x297a2d39); h ^ (h >> 15)
}
#[inline(always)] pub fn hash1(x: u32) -> f32 { (hash3(x as i32, 71, 13) >> 8) as f32 / 16777216.0 }

/// Gradient noise, about [-1, 1].
pub fn noise(p: V3) -> f32 {
    let (fx, fy, fz) = (p.x.floor(), p.y.floor(), p.z.floor());
    let (i, j, k) = (fx as i32, fy as i32, fz as i32);
    let (x, y, z) = (p.x - fx, p.y - fy, p.z - fz);
    #[inline(always)] fn q(t: f32) -> f32 { t * t * t * (t * (t * 6.0 - 15.0) + 10.0) }
    #[inline(always)] fn g(h: u32, x: f32, y: f32, z: f32) -> f32 {
        let a = (h & 1023) as f32 * (2.0 / 1023.0) - 1.0;
        let b = ((h >> 10) & 1023) as f32 * (2.0 / 1023.0) - 1.0;
        let c = ((h >> 20) & 1023) as f32 * (2.0 / 1023.0) - 1.0;
        a * x + b * y + c * z
    }
    let (u, v, w) = (q(x), q(y), q(z));
    let l = |k: i32, z: f32| {
        let a = lerp(g(hash3(i, j, k), x, y, z), g(hash3(i + 1, j, k), x - 1.0, y, z), u);
        let b = lerp(g(hash3(i, j + 1, k), x, y - 1.0, z), g(hash3(i + 1, j + 1, k), x - 1.0, y - 1.0, z), u);
        lerp(a, b, v)
    };
    1.5 * lerp(l(k, z), l(k + 1, z - 1.0), w)
}
pub fn fbm(mut p: V3, oct: u32) -> f32 {
    let (mut a, mut s) = (0.5, 0.0);
    for _ in 0..oct { s += a * noise(p); p = p * 2.03 + v3(17.3, 5.1, 9.7); a *= 0.5; }
    s
}
/// Ridged multifractal in [0,1]-ish, sharp crests.
pub fn ridged(mut p: V3, oct: u32) -> f32 {
    let (mut a, mut s, mut prev) = (0.5, 0.0, 1.0);
    for _ in 0..oct {
        let n = 1.0 - (noise(p) * 1.4).abs().min(1.0); let n = n * n;
        s += a * n * prev; prev = n; p = p * 2.11 + v3(3.3, 15.1, 7.7); a *= 0.55;
    }
    s
}

pub struct Rng(pub u64);
impl Rng {
    pub fn new(a: u64) -> Rng { Rng(a.wrapping_mul(0x9E3779B97F4A7C15) ^ 0x1234567887654321) }
    #[inline(always)] pub fn u(&mut self) -> u32 {
        self.0 = self.0.wrapping_add(0x9E3779B97F4A7C15);
        let mut z = self.0; z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9); z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
        (z >> 32) as u32
    }
    #[inline(always)] pub fn f(&mut self) -> f32 { (self.u() >> 8) as f32 / 16777216.0 }
    #[inline(always)] pub fn s(&mut self) -> f32 { self.f() * 2.0 - 1.0 }
}

/// Shared mutable pointer. Callers guarantee that parallel tasks write disjoint elements.
pub struct Ptr<T>(pub *mut T);
impl<T> Clone for Ptr<T> { fn clone(&self) -> Self { *self } }
impl<T> Copy for Ptr<T> {}
unsafe impl<T> Sync for Ptr<T> {}
unsafe impl<T> Send for Ptr<T> {}
impl<T> Ptr<T> {
    pub fn of(v: &mut [T]) -> Ptr<T> { Ptr(v.as_mut_ptr()) }
    #[inline(always)] #[allow(clippy::mut_from_ref)] pub unsafe fn at(&self, i: usize) -> &mut T { &mut *self.0.add(i) }
    #[inline(always)] #[allow(clippy::mut_from_ref)] pub unsafe fn sl(&self, i: usize, n: usize) -> &mut [T] { std::slice::from_raw_parts_mut(self.0.add(i), n) }
}

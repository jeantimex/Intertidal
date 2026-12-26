"""Shoreline sound synthesised only from solver telemetry (frames.csv). 48 kHz / 24-bit stereo."""
import csv, re, subprocess, sys
import numpy as np
from scipy.signal import butter, sosfilt, sosfiltfilt

SR, FPS = 48000, 30
src, out = sys.argv[1], sys.argv[2]
rows = list(csv.DictReader(open(src)))
col = lambda k: np.array([float(r[k]) for r in rows])
n = int(len(rows) / FPS * SR); t = np.arange(n) / SR; ft = np.arange(len(rows)) / FPS
rng = np.random.default_rng(7)

def env(x, lo=0.0, smooth=3.0, p=1.0):
    """Frame curve -> audio-rate envelope in 0..1, robust to outliers."""
    a, b = np.percentile(x, 3), np.percentile(x, 98.5)
    y = np.clip((x - a) / (b - a + 1e-9), 0, 1.3) ** p
    k = np.exp(-0.5 * (np.arange(-12, 13) / smooth) ** 2); y = np.convolve(np.pad(y, 12, mode="edge"), k / k.sum(), "valid")
    return np.interp(t, ft, lo + (1 - lo) * y)

def noise(lo, hi, order=2, tilt=0.0):
    w = rng.standard_normal((2, n + SR)); f = np.fft.rfft(w, axis=1); fr = np.fft.rfftfreq(n + SR, 1 / SR); fr[0] = fr[1]
    w = np.fft.irfft(f * (fr / 1000) ** tilt, axis=1)
    w = sosfilt(butter(order, [lo, hi], "band", fs=SR, output="sos"), w, axis=1)[:, SR // 2:SR // 2 + n]
    return w / w.std()

def pan(x, p):  # -1 left .. 1 right, constant power
    a = (p + 1) * np.pi / 4; return np.stack([x * np.cos(a), x * np.sin(a)])

drops, foam, bub, imp, en = col("droplets"), col("foam"), col("bubbles"), col("impact"), col("energy")
bay, gully, front = col("eta_bay"), col("eta_gully"), col("eta_front")
rise = lambda e: np.maximum(np.gradient(np.convolve(np.pad(e, 4, mode="edge"), np.ones(9) / 9, "valid")), 0)

mix = np.zeros((2, n))
mix += 0.55 * noise(38, 170, tilt=-0.9) * (env(en, 0.25, 6) + 0.6 * env(rise(bay), 0, 4))          # body of the swell
slow = 1 + 0.25 * np.sin(2 * np.pi * 0.37 * t + 1) * np.sin(2 * np.pi * 0.91 * t)
mix += 0.34 * noise(220, 1500, tilt=-0.5) * env(foam + 0.5 * bub, 0.35, 5) * slow                    # wash
mix += pan(noise(350, 2600, tilt=-0.4)[0] * 0.42 * env(rise(bay), 0, 3, 0.8), 0.45)                 # surge in the bay
mix += pan(noise(260, 1900, tilt=-0.4)[1] * 0.30 * env(rise(gully), 0, 3, 0.8), -0.25)              # channel filling
mix += 0.20 * noise(2200, 9500, tilt=-0.35) * env(imp, 0.06, 2, 0.8)                                 # spray landing
mix += 0.085 * noise(5200, 15000) * env(foam, 0.35, 8) * (0.8 + 0.2 * np.interp(t, np.arange(0, 16, .02), rng.random(800)))  # foam fizz

def grains(rate, make, gain):
    """Poisson events whose density follows a telemetry envelope."""
    out = np.zeros((2, n + SR)); p = rate / SR; ev = np.nonzero(rng.random(n) < p)[0]
    for s in ev:
        g = make(); a = gain * rng.lognormal(0, 0.7); k = (rng.random() * 1.7 - 0.8 + 0.15); out[:, s:s + len(g)] += pan(g * a, np.clip(k, -0.95, 0.95))
    return out[:, :n], len(ev)

def bubble():  # Minnaert resonance: f = 3.26 / r, rising slightly as the bubble nears the surface
    r = np.exp(rng.uniform(np.log(0.0009), np.log(0.0065))); f = 3.26 / r; d = 0.014 * f ** 0.35 / 10 + 9 / f; m = int(min(0.25, 6 * d) * SR); q = np.arange(m) / SR
    return np.sin(2 * np.pi * f * (q + 1.6 * q * q)) * np.exp(-q / d) * np.minimum(q * 2500, 1) * (r / 0.003) ** 0.7
def tick():    # droplet striking wet rock
    f = rng.uniform(2200, 7800); m = int(0.012 * SR); q = np.arange(m) / SR
    return (np.sin(2 * np.pi * f * q) + 0.5 * rng.standard_normal(m)) * np.exp(-q * rng.uniform(420, 1100))
b, nb = grains(35 + 330 * env(bub, 0.1, 4), bubble, 0.055); d, nd = grains(12 + 420 * env(imp, 0.0, 2), tick, 0.030)
mix += b + d

# Short diffuse reflection off the rock walls.
ir = rng.standard_normal((2, int(0.32 * SR))) * np.exp(-np.arange(int(0.32 * SR)) / (0.055 * SR)); ir[:, :300] = 0; ir /= np.sqrt((ir ** 2).sum(1, keepdims=True))
m = n + ir.shape[1]; wet = np.fft.irfft(np.fft.rfft(mix, m) * np.fft.rfft(ir, m), m)[:, :n]; mix = mix + 0.20 * wet
mix = sosfiltfilt(butter(2, 28, "high", fs=SR, output="sos"), mix, axis=1)
mix = np.tanh(mix / (4.2 * mix.std())) * 4.2
fade = np.minimum(1, np.minimum(t / 0.25, (t[-1] - t) / 0.5)); mix *= fade

def write(x):
    a = (np.clip(x, -1, 1).T * 8388607).astype("<i4").tobytes()
    b = np.frombuffer(a, np.uint8).reshape(-1, 4)[:, :3].tobytes()
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "s24le", "-ar", str(SR), "-ac", "2", "-i", "-", "-c:a", "pcm_s24le", out], input=b, check=True)
def measure():
    e = subprocess.run(["ffmpeg", "-hide_banner", "-i", out, "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True).stderr
    return float(re.findall(r"I:\s+(-?[\d.]+) LUFS", e)[-1]), float(re.findall(r"Peak:\s+(-?[\d.]+) dBFS", e)[-1])
mix *= 0.2 / np.abs(mix).max(); write(mix); l, p = measure(); g = min(-17.0 - l, -1.5 - p); mix *= 10 ** (g / 20); write(mix)
print(f"{n / SR:.3f}s  {nb} bubbles  {nd} drops  {'%.1f LUFS / true peak %.1f dBFS' % measure()}")

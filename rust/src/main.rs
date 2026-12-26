mod bricks; mod cache; mod math; mod mg; mod render; mod sim; mod terrain; mod waves;
use std::{collections::HashMap, fs, io::Write, time::Instant};

pub const FPS_PHYS: f32 = 1.0 / 60.0; // 30 fps playback at half speed

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let mut o: HashMap<String, String> = HashMap::new();
    for w in a[1.min(a.len())..].chunks(2) { if w.len() == 2 { o.insert(w[0].trim_start_matches("--").into(), w[1].clone()); } }
    let g = |k: &str, d: &str| o.get(k).cloned().unwrap_or(d.into());
    match a.first().map(|s| s.as_str()) {
        Some("sim") => simulate(g("dx", "0.006").parse().unwrap(), &g("cache", "cache"), g("frames", "450").parse().unwrap(), g("warm", "1.3").parse().unwrap()),
        Some("render") => render::run(&g("cache", "cache"), &g("frames", "0..450"), &g("pass", "film"), g("width", "3840").parse().unwrap(), g("spp", "4").parse().unwrap(), &g("out", "out/film.mp4")),
        _ => eprintln!("usage:\n  intertidal sim    [--dx 0.006] [--frames 450] [--cache cache]\n  intertidal render [--cache cache] [--frames 0..450 | 0,60,149] [--pass film|beauty|clay|particles|wetdepth] [--width 3840] [--spp 4] [--out out/film.mp4 | out/still_%03d.png]"),
    }
}

fn simulate(dx: f32, dir: &str, frames: usize, warm: f32) {
    fs::create_dir_all(dir).unwrap();
    let t0 = Instant::now(); let mut s = sim::Sim::new(dx);
    let w = (warm / FPS_PHYS).round() as i32; s.init(-(w as f32) * FPS_PHYS);
    eprintln!("grid {:?}  particles {:.2}M", s.n, s.p.len() as f64 / 1e6);
    let mut m = cache::Mesher::new(&s);
    let mut csv = fs::File::create(format!("{dir}/frames.csv")).unwrap();
    writeln!(csv, "frame,time,liquid,droplets,foam,bubbles,impact,vmax,eta_gully,eta_bay,eta_front,energy,substeps").unwrap();
    for f in -w..frames as i32 {
        if f > -w { s.advance(FPS_PHYS); } else { s.advance(0.002); }
        if f < 0 { if f % 10 == 0 { eprintln!("warm {f}: {:.2}M liquid, {} ww, {:?}  {:.0}s\n   {}", s.p.len() as f64 / 1e6, s.dif.len(), s.st, t0.elapsed().as_secs_f32(), s.diag()); s.prof = [0.0; 7]; } continue; }
        let fr = m.frame(&s);
        let foam = fr.foam.iter().filter(|q| q.kind == 1).count(); let bub = fr.foam.len() - foam;
        let eta = |x: f32, y: f32| { let mut z = terrain::DOMAIN[2] - 0.02; while z > 0.02 && s.fill_at(math::v3(x, y, z)) < 0.5 { z -= dx * 0.5; } z };
        let en: f64 = s.p.iter().step_by(37).map(|p| (p.v[0] * p.v[0] + p.v[1] * p.v[1] + p.v[2] * p.v[2]) as f64).sum::<f64>() / (s.p.len() as f64 / 37.0);
        writeln!(csv, "{f},{:.4},{},{},{foam},{bub},{:.1},{:.3},{:.4},{:.4},{:.4},{:.5},{}", f as f32 / 30.0, s.p.len(), fr.drops.len(), s.st.impact, s.st.vmax, eta(0.93, 0.88), eta(1.4, 1.0), eta(1.1, 0.5), en, s.st.steps).unwrap();
        fr.save(&format!("{dir}/f{f:04}.bin"));
        if f % 10 == 0 { eprintln!("F{f:03} {:.2}M liquid  {} drops  {foam} foam  {bub} bubbles  {} bricks  {:?}  {:.0}s", s.p.len() as f64 / 1e6, fr.drops.len(), fr.phi.len() / 512, s.st, t0.elapsed().as_secs_f32()); }
    }
    eprintln!("{}", s.diag()); eprintln!("done in {:.1} min", t0.elapsed().as_secs_f32() / 60.0);
}

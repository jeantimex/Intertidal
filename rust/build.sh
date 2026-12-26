#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"; mkdir -p out
cargo build --release
BIN=target/release/intertidal
[ -f cache/f0449.bin ] || "$BIN" sim --dx 0.006 --cache cache --frames 450
"$BIN" render --cache cache --pass film --width 3840 --spp 4 --out out/film.mp4
python tools/audio.py cache/frames.csv out/sound.wav
ffmpeg -v error -y -i out/film.mp4 -i out/sound.wav -c:v copy -c:a aac -b:a 320k -movflags +faststart out/intertidal_4k.mp4
python tools/sheet.py out/film.mp4 cache/frames.csv out/contact_sheet.png

# Intertidal

Waves breaking into a basalt inlet, simulated in 3D from scratch. Two implementations of the same scene:

| Folder | What it is | Run it |
|---|---|---|
| [`rust/`](rust/) | Offline version: CPU fluid solver and renderer that produce a 15 s native-4K film with sound | `bash rust/build.sh` |
| [`web/`](web/) | Real-time version in the browser: Vite + TypeScript + WebGPU | `cd web && npm install && npm run dev` |
| `reference/` | The original author's clip and contact sheet that inspired this (not in git) | |

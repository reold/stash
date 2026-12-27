# Stash

Fast card game by Reold. Live at https://stash.reold.top

Create a game, share the link (`https://stash.reold.top/g/CODE`), friends tap it, pick a name, play. No install, no sign-up. Or play the bot solo.

## How it works

- One Cloudflare Worker (`worker.js`, built from `worker-src.js` + `index.html` by `build.py`) serves the whole UI (full-screen Three.js 3D table, self-hosted at `/three.js`), and the game API — no separate frontend host, no cold-starting backend.
- Each game room is a Durable Object (`Room` class), so state is strongly consistent and answers in milliseconds at the edge.
- Rules: match colour/number/symbol, +2/+4 make the next player draw and miss a turn, reverse flips direction (skip with 2 players), skip, wild picks a colour. First to empty their hand wins. Rematch keeps the same table.
- Icons are official Material Symbols (Rounded) paths from google/material-design-icons: `swap_horiz` for reverse, `block` for skip, plus share/copy/fullscreen/help/group_add/casino/link/refresh/exit_to_app/layers.

## Develop

```sh
python3 build.py          # index.html + worker-src.js -> worker.js
node snapbolt.mjs http://localhost:8791/ shots/home.png 1280 900
```

`snapbolt.mjs` is the fast screenshot runner: chromium headless shell directly, ~0.7–1s per shot, no Playwright install.

Deploy: upload `worker.js` as Worker `stash` with a Durable Object binding `ROOM` -> `Room` (SQLite class migration `v1`), custom domain `stash.reold.top`. See `wrangler.toml`.

Old version: Svelte frontend on GitHub Pages talking to a Deta backend (`backend-1-d2336410.deta.app`) that died — create-game timed out after ~101s. Replaced 2026-12-27.

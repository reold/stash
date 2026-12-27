# Stash — context for any model

- What: UNO-style card game, 2–4 players or vs bot. Owner Aadhi (GitHub reold).
- Live: https://stash.reold.top (Cloudflare Worker `stash`, zone reold.top). Share links `/g/CODE` (5-char code), legacy `?g=`/`#CODE` also parsed client-side.
- Why this shape (2026-12-27 revamp): old Svelte app on reold.github.io/stash called a Deta backend that no longer answers (measured 101s timeout on create). Server moved to the edge: Worker + Durable Object per room. UI revamped whole, vanilla single-file `index.html` embedded into the worker at build time for fastest load.
- Files: `index.html` (UI), `worker-src.js` (API + Room DO + rules + bot), `build.py` (embeds HTML -> `worker.js`), `worker.js` (deploy artifact, committed), `snapbolt.mjs` (fast screenshots via chromium headless shell), `wrangler.toml`.
- API: POST /api/create {name,maxPlayers,cards,bot?}, POST /api/join {code,name}, GET /api/state?code&token, POST /api/action {code,token,type:play|draw|pass|start|rematch|leave,index?,color?}, GET /api/health. Player identity = random token in localStorage `stash:session`; name in `stash:name`.
- Rules implemented server-side only (client never trusted): full deck, match colour/number/symbol, +2/+4 draw+skip, reverse (2p = skip), skip, wild/+4 colour pick, draw-then-play-or-pass, win on empty hand, rematch, leave mid-game hands seat to bot, lobby host-start or auto-start when full, bot auto-moves on state poll after ~1.1s.
- Icons: official Material Symbols Rounded paths (google/material-design-icons), verified by name: swap_horiz=reverse, block=skip. No text labels like "rev" on cards.
- UI copy stays human-level; no implementation detail in strings.
- Do not resurrect the Deta backend or the Svelte build. Old code is in git history before the revamp commit.

# Aurelia Vale - The Dawn Shards

[![make.fun · best-open-world-game-20261224-0000](https://make.fun/badge/best-open-world-game-20261224-0000.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000?utm_source=github&utm_medium=readme&utm_campaign=best-open-world-game-20261224-0000)
[![rank](https://make.fun/badge/best-open-world-game-20261224-0000/abctinging/aurelia-vale/rank.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-open-world-game-20261224-0000)
[![reward](https://make.fun/badge/best-open-world-game-20261224-0000/abctinging/aurelia-vale/reward.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000?utm_source=github&utm_medium=readme&utm_campaign=best-open-world-game-20261224-0000)

Entered in [Make the best open world game](https://make.fun) on make.fun.

An original open-world browser game. Cross a hand-shaped vale on foot or
by horse cart, follow the golden route between nine landmarks
(Emberbrook Village, the Listening Stones, Veilwater Falls, Old Barley
Windmill, Crossroads Market, the Shrine of the Dawn, Castle Veyra,
Gullspire Lighthouse and Saltmere Harbor), talk to its people, fight
slimes, and recover the eight Dawn Shards for the shrine.

## Play

Open `game/index.html` in a desktop browser (or serve `game/` with any
static file server). No network, no dependencies, no build step.

- WASD / arrows: move
- Shift: sprint (stamina)
- Space / click: sword
- E: talk to people, mount or leave the horse cart
- M: full map with landmarks and route
- N: toggle night, R: rain

The world runs a full day/night cycle with a lighthouse beam at night,
animated windmill, waterfall, harbor boats, wandering NPCs and sheep,
a quest HUD, a minimap with a live route to the next shard, and a win
state when all eight shards reach the shrine.

## Source layout

- `game/src/world.js` - terrain generation, roads, river, landmarks, shards, NPCs
- `game/src/render.js` - terrain, y-sorted props and people, landmarks, light, minimap, HUD
- `game/src/main.js` - game loop, movement, cart, combat, quest state
- `game/src/font.js` - tiny bitmap font, so no font files are needed
- `tools/shot.mjs` - headless screenshot harness (software rasterizer)
- `main.ts` - hands `game/` and `screenshots/` to the grader output

## License

MIT. See LICENSE.

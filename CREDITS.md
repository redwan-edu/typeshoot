# Credits

Every model, texture, sound and font must be listed here before it is used in the game. Players find the same names under **Credits** in the menu (`src/ui/credits.ts`): change both together.

## Materials

All from [Poly Haven](https://polyhaven.com), licensed [CC0](https://polyhaven.com/license). Downloaded 27 and 28 December 2026. Changes: converted to WebP, recoloured and dirtied in the game.

| Asset | Artist | Source |
|---|---|---|
| worn_tile_floor | Dimitrios Savva | https://polyhaven.com/a/worn_tile_floor |
| long_white_tiles | Jenelle van Heerden, Sergej Majboroda | https://polyhaven.com/a/long_white_tiles |
| cracked_concrete_wall | Dimitrios Savva, Rico Cilliers | https://polyhaven.com/a/cracked_concrete_wall |
| concrete_wall_007 | Dario Barresi, Rico Cilliers, Charlotte Baglioni | https://polyhaven.com/a/concrete_wall_007 |
| rusty_metal_02 | Rob Tuytel | https://polyhaven.com/a/rusty_metal_02 |
| corrugated_iron_02 | Jenelle van Heerden, Sergej Majboroda | https://polyhaven.com/a/corrugated_iron_02 |
| blue_metal_plate | Rob Tuytel | https://polyhaven.com/a/blue_metal_plate |
| weathered_brown_planks | Dimitrios Savva, Rico Cilliers | https://polyhaven.com/a/weathered_brown_planks |

## Props

Same source, licence and date. Changes: scaled, placed and merged into the station.

| Asset | Artist | Source |
|---|---|---|
| painted_wooden_bench | Kirill Sannikov | https://polyhaven.com/a/painted_wooden_bench |
| barrel_03 | Serhii Khromov | https://polyhaven.com/a/barrel_03 |
| trashbag | Benny Weimer | https://polyhaven.com/a/trashbag |
| metal_trash_can | GurJas Studios | https://polyhaven.com/a/metal_trash_can |
| utility_box_01 | James Ray Cock | https://polyhaven.com/a/utility_box_01 |
| wooden_crate_01 | James Ray Cock | https://polyhaven.com/a/wooden_crate_01 |

## Zombies

From [Sketchfab](https://sketchfab.com), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), downloaded 28 December 2026. This licence asks for credit wherever the game is shown, so the list also ships with the game in `assets/zombies/CREDITS.txt` (written by `tools/zombies/credits.py` from the details inside each download).

Every zombie was changed: reshaped, given new clothes, eyes, wounds, colours and textures, a new skeleton with a moving jaw and eyes, and lighter versions for the distance.

| Model | Artist | Used for |
|---|---|---|
| [Zombie (Rigged & Animated)](https://sketchfab.com/3d-models/zombie-rigged-animated-131688807ad444609ed9b2ed572dc4aa) | [Aiden Studios](https://sketchfab.com/aidenstudios) | Walker, Crawler, Armoured, The Conductor and The Hive: body, head and hands |
| [Zombie (Male 1)](https://sketchfab.com/3d-models/zombie-male-1-f40dda49b8b94f2faedf58679f676763) | [LokitoBlu](https://sketchfab.com/martinezequielgorno) | Short hair only: Walker, Crawler, The Hive |
| [Zombie (Female 1)](https://sketchfab.com/3d-models/zombie-female-1-ce037bf3c08e40eea92df46e4ec32b16) | [LokitoBlu](https://sketchfab.com/martinezequielgorno) | Long hair only: Walker, Crawler, Screamer, The Hive |
| [Zombie_Smoke_Mummy_Character_12_MB](https://sketchfab.com/3d-models/zombie-smoke-mummy-character-12-mb-ce5457cbfd9543ee913f823db5b748b6) | [Mehdi Shahsavan](https://sketchfab.com/ahmagh2e) | Runner: body |
| [Zombie_Smoke_Mummy_Character_12_MB](https://sketchfab.com/3d-models/zombie-smoke-mummy-character-12-mb-855ade268167415e954f4377ed4519c5) | [Mehdi Shahsavan](https://sketchfab.com/ahmagh2e) | Spitter: body |
| [The Bloated One](https://sketchfab.com/3d-models/the-bloated-one-012916b79a7f424cbf4bee5d7d380143) | [khirdanreza](https://sketchfab.com/khirdanreza) | Bloater: body |
| [creature ( rigged)](https://sketchfab.com/3d-models/creature-rigged-7e2e11ee98e340349c9f726dd34f7ffe) | [aziz](https://sketchfab.com/AZlZ) | Screamer: body |
| [Zombie Mutant](https://sketchfab.com/3d-models/zombie-mutant-795f6432ebcb4c39a2aa5039752be92a) | [L.](https://sketchfab.com/A2555) | Brute: body |
| [Tactical Gear](https://sketchfab.com/3d-models/tactical-gear-2211ca194dbc4cf68065fb370aee24c7) | [drcrazzie](https://sketchfab.com/drcrazzie) | Armoured: vest, helmet and balaclava only |
| [Police 3D Model](https://sketchfab.com/3d-models/police-3d-model-c02d07f380f74bd485a4820f0f5f7541) | [Aayush.Bhattarai](https://sketchfab.com/Aayush.Bhattarai) | The Conductor: the shape of the cap only, without its badge or picture |

## Movement

The zombies move with recordings from the [100STYLE dataset](https://zenodo.org/records/8127870) by Ian Mason, Sebastian Starke and Taku Komura, licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), downloaded 28 December 2026. Changes: single steps cut out, made to repeat, put on the zombies' skeletons and mixed with limps, stoops and twitches (`tools/movement/build.py`). Climbing, falling, attacking and flinching are made in the game's code. The credit ships with the game in `assets/zombies/CREDITS.txt`.

## Made for this game

- The music (`public/assets/score`): composed and mixed by `tools/score/compose.py` from the recordings under [Music](#music).
- All other sounds: made by the game itself while you play (`src/audio`). No recordings are used.
- The mirror images of the station (`reflections.webp`): taken in the game itself with `src/dev/photograph.ts`.

- The station, train, barricade and litter: built by `tools/station.py`.
- The lit train on the free track: built by `tools/express.py`. Its passengers are the Walker and the Runner from the list of models, in new poses.
- The rifle's scope and small screen, its box magazine and bolt, the laser rifle's energy cell, lid, switches and lenses, and how the hands hold and move the weapons: made by `tools/arsenal.py` and the game's code.
- All clothes and shoes, the riot pads and visor, The Conductor's coat, spikes, chain and lamp, the flesh of The Hive, spines and entrails, and all zombie textures: made by the scripts in `tools/zombies`.
- Signs, posters and grime (`signs.webp`, `noise.png`): drawn by `tools/textures.py`. The lettering uses Arial and Georgia, saved as pictures.
- Worn paint and scratched steel of the display and menus (`wear.webp`, `grime.webp`): made by `tools/build_hud.py`. The small signs next to the numbers are drawn in `src/ui/icons.ts`.

## Weapons

All of them come from Sketchfab under CC Attribution, downloaded on 28 December 2026 and changed by `tools/arsenal.py` (cut, scaled, simplified; the sniper rifle's scope is our own). The hands on all three guns came with a model of a knife. The knife itself is not in the game.

| Used for | Model | Made by |
|---|---|---|
| Sniper rifle | [PEACEMAKER - SCI FI GUN](https://sketchfab.com/3d-models/peacemaker-sci-fi-gun-b8f093b4356c48c1b1aaacc54fdd4e28) | Kerem Kavalci |
| Laser rifle | [Fallout - Laser Rifle](https://sketchfab.com/3d-models/fallout-laser-rifle-f3ed423b373d4ff1bc4f0e0a8580deae) (fan art of a design from the Fallout games) | Solar Wayfarer |
| Pistol | [Pistol](https://sketchfab.com/3d-models/pistol-54c52df11e164b42992a7d418d99cd3f) | SINNIK |
| Hands, gloves and sleeves | [knife Animated](https://sketchfab.com/3d-models/knife-animated-f3140db917cc43389c14b5b2536c1dc8) | DJMaesen |

## Music

62 single notes and sounds out of two libraries by [Versilian Studios](https://versilian-studios.com), both [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/): free for any use, no name needed. We name them anyway. Downloaded on 29 December 2026. Changes: tuned, stretched, given an echo and mixed into ten pieces.

| Library | Used from it |
|---|---|
| [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) | Basses, cellos, violas and violins (held, trembling and short notes), tuba, trombone, piano |
| [Versilian Community Sample Library](https://github.com/sgossner/VCSL) | Gongs, cymbals, big drum, timpani, bowed glass, bowed psaltery, bowed brake drums, chimes |

## Fonts

Both under the [SIL Open Font License 1.1](https://openfontlicense.org), from [Fontsource](https://fontsource.org). The licences ship with the game in `assets/ui/font-licences.txt`.

| Font | Used for |
|---|---|
| [Big Shoulders Stencil](https://fontsource.org/fonts/big-shoulders-stencil) | Titles, buttons and large numbers |
| [Chakra Petch](https://fontsource.org/fonts/chakra-petch) | All other text of the display and menus |

## Software shipped with the game

| Name | Licence |
|---|---|
| [Three.js](https://threejs.org) | MIT |
| [Draco decoder](https://github.com/google/draco) (comes with Three.js) | Apache 2.0 |
| [Neon serverless driver](https://github.com/neondatabase/serverless) (server only) | MIT |
| [Obscenity](https://github.com/jo3-l/obscenity), the word filter for nicknames (server only) | MIT |

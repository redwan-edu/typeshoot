# TypeShoot: Product Requirements Document

**Status:** Draft 7. Phases 1 to 9 approved, with phase 9 running on this computer only. Phase 10 is built and ready for your approval. Nothing is online yet
**Platform:** Desktop web browser, physical keyboard required
**Mode:** Single player

> **How to edit:** change anything directly. Items marked **[Added]** are my ideas, so delete any you don't like. Numbers such as speeds and timings are starting values that we tune by playing. Your key decisions are in Part C.

**Contents**

- **Part A:** The game and its rules
- **Part B:** The 10 build phases
- **Part C:** Decisions, risks and the final checklist

---

# Part A: The game

## A1. Concept

You are trapped behind a barricade in an abandoned subway station. Zombies come out of the dark, each with a word carved into its forehead. Type the word and your gun tears it off, one letter per shot. Finish its last word and the zombie dies.

You can only slide left and right. The more you kill, the longer and harder the words get. Five hits and you're dead.

**It should feel like:** a horror film where your keyboard is the weapon.

## A2. One run, start to finish

1. Click **Start**. The lights flicker and the first zombie steps out of the tunnel.
2. Type the first letter of a visible word. The gun locks onto that zombie.
3. Each correct letter fires a shot and takes that letter away.
4. The final letter kills it. Pick the next target.
5. Slide to dodge attacks and see around pillars.
6. Kills raise the difficulty. Master zombies break up the action.
7. The fifth hit kills you. See your results, then press **Enter** to restart.

A typical run should last 3 to 8 minutes.

## A3. Controls

| Input | Action |
|---|---|
| A to Z | Fire at the zombie whose word matches |
| Left / Right arrow | Slide left / right |
| Mouse | Point the gun anywhere on the screen |
| Right mouse button, or Ctrl + Alt | Raise the scope or sights: press once to switch it on or off, or hold it as long as you need it |
| Alt + Tab | Next weapon, in full screen (Chrome and Edge). Add Shift for the one before |
| Tab, mouse wheel, or Alt + 1 to 3 | Change weapons, in every browser and also in a window |
| Backspace | Release the target and choose another |
| Esc | Pause |
| Enter | Restart after death |
| Arrow keys, Enter, Esc | Go through every menu without the mouse |

A and D don't move the player because those letters are needed for typing. The mouse moves the gun, and the view turns along a little. Your typing still decides who is hit: while you type a word, the gun turns to that zombie, so you never need the mouse to survive.

## A4. Core rules

- **Health:** you have five. Every blow of a hand and every attack that hits you costs one. The fifth is death.
- **Typos:** reset your combo. They never cost health.
- **At the barricade:** zombies stay where they are and strike again and again until you shoot them. One hand comes down at a time, and after a hit nothing can hurt you for 1.5 seconds.
- **Fairness:** a zombie is dead the instant its last letter is typed, whatever its animation is doing.

## A5. Not in version 1

Multiplayer, mobile or touch play, email or social login, free walking, and languages other than English.

---

# Part B: The 10 phases

| # | Phase | What you can see at the end |
|---|---|---|
| 1 | Project creation | A plain-shapes version you can play |
| 2 | 3D environment | The realistic station |
| 3 | FPS design | First-person view with gun, hands and on-screen display |
| 4 | Zombie design | 8 zombies and 2 masters in a viewing room |
| 5 | Movement | Player and zombies moving realistically |
| 6 | Shooting and player death | Combat, being hit and dying |
| 7 | Score and word engine | The complete game loop |
| 8 | Zombie death | A distinct death for every zombie |
| 9 | Database and sync | Saved progress and leaderboards |
| 10 | Overall look and polish | The finished, published game |

**Rule for every phase:** you play it and approve it before the next one starts. Each phase must leave the game running without errors.

---

## Phase 1: Project creation

**Goal:** a solid foundation, plus proof that typing while dodging is fun before any art is made.

### 1.1 Technology

| Area | Choice | Why |
|---|---|---|
| Language | TypeScript | Catches mistakes early |
| Build tool | Vite | Fast to run and simple to publish |
| 3D | Three.js | Mature, realistic rendering in the browser |
| Menus and display | HTML and CSS over the 3D view | Sharp text, easy to restyle |
| Tests | Vitest | Checks the rules automatically |
| Code history | Git | Any phase can be undone |

### 1.2 Project structure

```
typeshoot/
  public/assets/     models, textures, sounds
  src/
    core/            game loop, game states, events
    world/           station, lights, fog
    player/          camera, gun, aiming, movement, dying
    zombies/         types, behaviour, animation, deaths
    typing/          key input, targeting, word engine
    score/           points, combo, difficulty
    ui/              display, menus, results
    data/            saving and sync
    config/          every tunable number in one place
  assets-source/     original downloads and Blender files
  tools/             scripts that rebuild the station and its textures
  server/            API, database tables and score checks
  tests/
  CREDITS.md         source and licence of every asset
```

Game rules stay separate from graphics, so they can be tested without drawing anything.

### 1.3 Game states

Loading → Title → Playing ⇄ Paused → Dying → Results → Playing

The game pauses by itself if you switch tabs or the window loses focus.

### 1.4 Plain-shapes prototype [Added]

- Boxes for zombies, with words above them, walking towards you
- Typing locks on and kills, arrow keys slide, five hits end the run
- One simple dodgeable attack
- A short fixed word list

### 1.5 Developer tools

- A panel showing frame rate, zombie count and current state
- Shortcuts to spawn any zombie, change difficulty and turn off damage
- All of it removed from the published game

### Done when

- [x] The project starts with one command and builds without errors
- [x] The prototype plays from start to death to restart
- [x] Pausing and returning never breaks a run
- [ ] You have played it and agree that typing plus dodging is fun

---

## Phase 2: 3D environment

**Goal:** a station that feels real and threatening while completely empty.

### 2.1 Layout

- **Your position:** a raised walkway 6 metres wide, behind a barricade of benches, metal sheets and a ticket gate.
- **Ahead:** 30 metres of flooded platform leading to a dark tunnel, where zombies appear.
- **Left:** a derailed train car with broken windows and one flickering interior light.
- **Right:** tiled wall, collapsed stairway, dead vending machines.
- **Pillars:** four, placed so that sliding always reveals a word hidden behind one.

### 2.2 Materials

- Scanned real-world textures for concrete, tile, rust, wood and metal
- Dirt, water stains, cracks and old posters to break up repetition
- Shallow puddles that reflect lights and zombies

### 2.3 Lighting

| Light | Purpose |
|---|---|
| Cold ceiling tubes, some flickering | Main light, sets the mood |
| Red emergency lamp in the tunnel | Outlines zombies as they appear |
| Warm light in the train car | Contrast and depth |
| Torch on your gun | Keeps zombies readable up close |

Still scenery uses pre-calculated lighting for speed. Moving things cast real shadows.

### 2.4 Atmosphere

- Fog thick enough to hide where zombies appear, thin enough to read words
- Drifting dust, dripping water, steam from a broken pipe
- Occasional events: a spark shower, a far-off train rumble, a light dying **[Added]**

### 2.5 Quality levels

| Level | Shadows | Reflections | Fog and particles |
|---|---|---|---|
| Low | Torch only | Simple | Light |
| Medium | Main lights | Puddles | Full |
| High | All key lights | Detailed | Full, with visible light beams |

### Done when

- [ ] A still screenshot looks convincingly real at first glance
- [x] No visible gaps, floating objects or obvious repeated textures
- [x] The station alone runs at 90 frames per second or more on Medium, leaving room for zombies
- [x] A test word is readable at every distance from 25 metres inwards

---

## Phase 3: FPS design

**Goal:** you feel like a person standing there holding a weapon, not a floating camera.

### 3.1 Camera

- Eye height 1.7 metres, 70° field of view, adjustable from 60° to 90°
- Slow breathing movement, stronger with each hit
- Turns slightly towards the current target, never enough to cause discomfort

### 3.2 The three guns

You carry three guns and can change between them at any moment, even in the middle of a word. The change takes about half a second, but typing never waits for it.

| Weapon | How it feels | Aiming (right mouse button) |
|---|---|---|
| **Sniper rifle** | One heavy violet slug that leaves a trail of vapour, a whip crack with a long echo, the hardest kick | A real scope: you look through its lens, and the picture goes dark at one side when a shot knocks it from your eye |
| **Laser rifle** | Three short red bolts, one after the other, rough and electric. Worn steel, wood and copper, held at the shoulder like the sniper rifle | Aim along the top |
| **Pistol** | Real bullets: a hard bang, a yellow flash, and brass cartridges that jump out to the right | Aim over the sights |

- **Same strength:** a finished word costs a zombie one word, whatever you hold. The guns differ only in feel.
- **No beams:** every letter sends its own shot, which flies, hits and is gone.
- **Its own music:** each gun has its own theme. See 3.7.
- **Small screen on the rifle:** shows the letters left in the current word **[Added]**.
- **Heat:** the air shimmers above a gun during fast typing.

### 3.3 Hands

- **Guns are held with both hands.** On both rifles the left hand carries the front, on the pistol it closes around the right one
- The weapons are close to you: you see mostly the front of the gun, and as little of hands and sleeves as possible
- The stock of a rifle rests against your shoulder: that part is out of view, and the gun turns around that point
- Both hands go up in front of your face when you die
- Natural grip, small finger movements, sleeves that match the setting
- Blood and dirt build up with each hit **[Added]**

### 3.4 Gun animations

| Animation | When |
|---|---|
| Idle sway | Always |
| Aim turn | Target changes, completes within 0.12 seconds |
| Follow the mouse | Always |
| Raise the scope | Right mouse button or Ctrl + Alt, takes 0.22 seconds |
| Recoil | Every correct letter: gun, both arms, view and crosshair kick up. Fast typing makes them climb, the last letter kicks hardest |
| Reload | After a finished word, once 14 to 22 letters are fired. The right hand tilts the gun, the left one drops the empty power cell (the pistol: its magazine), takes a new one from the belt and pushes it in. If you go on typing it is done in a hurry |
| Change weapons | One goes down, the other comes up. The left hand takes hold of a gun on the way |
| Misfire spark | Every wrong letter |
| Vent and cool | After finishing a word |
| Raise and drop | Start of run and death |

Firing never waits for an animation. At 100 WPM you type more than 8 letters a second, so each shot restarts the recoil smoothly.

### 3.5 On-screen display

Worn steel plates and old stencil paint, like equipment somebody saved from the ruins. Everything sits at the edges, so the platform stays free.

| Position | Shows |
|---|---|
| Top left | Health: 5 marks and the number left. Orange at two, red and beating at the last one. Below it your kills, and the threat level with a bar to the next one |
| Top right | You: nickname, player number and score. Below it the combo, and your last 5 kills: weapon, zombie, points |
| Middle right | The three guns as small icons, always in view. The one in your hands sticks out with an orange edge. The mouse wheel, Tab or Alt changes it, and the names show for a moment |
| Bottom left | Radar: who is coming, from which side and how close. Red is near, a diamond is a master, a ring is about to attack, blue brackets mark your target. No signal while the lights are out |
| Bottom middle | Ruler: how far you have moved to the left or right, in metres. The red part is where the next attack comes down |
| Under the crosshair | Current word: typed letters dim, next letter bright |
| Above the ruler | A power-up, while it works |

- The player number tells players with the same name apart. It gives nothing away: the transfer code can't be worked out from it.
- A forehead word never hides behind the display. It moves towards the middle instead.
- The radar isn't a true map. The platform is long and narrow, so it shows left and right much wider than they are.

### 3.6 Forehead words

- Carved, glowing letters that follow the head and always turn enough to face you
- A minimum size on screen, however distant the zombie
- Overlapping words move apart
- An easy-reading font and larger text are available in settings

### 3.7 Music [Added]

Every gun has its own theme. When you change weapons, one fades out while the other comes in. More instruments join as the zombies get closer, and it falls silent when you die. The masters and the menus have themes of their own: see 10.3.

| Weapon | Theme |
|---|---|
| Sniper rifle | Slow and tense: a deep drone, a heartbeat, a ticking clock |
| Laser rifle | Electronic: pulsing bass and bright, restless notes |
| Pistol | Fast and rough: drums, bass and hard guitars |

The game plays the music itself, note by note. Nothing was downloaded. It has its own volume in the settings.

### 3.8 Choices made while building [Added]

- **Alt + Tab belongs to Windows.** Only a game in full screen can have it, and only in browsers that allow it (Chrome and Edge). So the game starts in full screen, which can be switched off in the settings. Tab alone always works.
- **You begin with the sniper rifle.** Your last choice stays for the next run.
- **No blades.** The game had a knife and a katana for a while. They were taken out again at your request.

### Done when

- [x] The gun and hands never pass through the camera or each other
- [x] The gun can fire 12 times a second without glitches
- [x] The display is clear at 1280×720, 1920×1080 and 2560×1440
- [ ] Five minutes of watching the idle view causes no discomfort

---

## Phase 4: Zombie design

**Goal:** 8 zombie types and 2 masters, each recognisable by outline alone in the dark.

### 4.1 The 8 zombies

| # | Type | Look | Words | Special behaviour | From tier |
|---|---|---|---|---|---|
| 1 | **Walker** | Rotting commuter, torn suit, hanging jaw | 1 | None, the basic enemy | 1 |
| 2 | **Runner** | Thin, ripped sportswear, exposed ribs | 1 short | Very fast | 2 |
| 3 | **Spitter** | Tall, stretched neck, glowing green throat | 1 | Spits acid you must dodge | 2 |
| 4 | **Crawler** | No legs, drags itself, exposed spine | 1 | Low and easy to miss | 3 |
| 5 | **Armoured** | Riot police gear, cracked helmet | 2 | First word breaks the helmet | 3 |
| 6 | **Bloater** | Swollen with gas, skin splitting | 1 | Bursts when killed, removing one word from each nearby zombie | 4 |
| 7 | **Screamer** | Pale, eyeless, jaw torn wide open | 1 long | Others move 30% faster while it lives | 4 |
| 8 | **Brute** | 2.5 metres tall, exposed muscle | 3 | Lunges at you | 5 |

### 4.2 The 2 master zombies

**Master 1: The Conductor**

- **Look:** a 3-metre train driver in a rotted uniform and cap, dragging a heavy signal lamp, with railway spikes through its shoulders.
- **Words:** one full sentence in 4 sections. Spaces are filled in for you.
- **Fight:** swings its lamp every 8 seconds, and you slide clear. After each section it blacks out the station for 2 seconds, leaving only its words glowing.

**Master 2: The Hive**

- **Look:** six bodies fused into one crawling mass, with arms used as legs and several faces.
- **Words:** 6 heads, each with its own word, typed in any order.
- **Fight:** crawls steadily towards you. Each destroyed head knocks it back 2 metres, and the remaining ones scream louder.

### 4.3 Variety

- At least 3 skin or clothing variations for each regular type
- Small random changes in height, posture and wounds
- Two identical zombies never appear side by side

### 4.4 Model requirements

| | Regular zombies | Masters |
|---|---|---|
| Detail up close | 25,000 to 40,000 triangles | Up to 80,000 |
| Textures | 2K | 4K |
| Simpler distant versions | 2 | 1 |
| Face | Moving jaw and eyes | Moving jaw and eyes |

- Skin that looks damp and lets a little light through
- A clear, flat forehead area for the word, checked on every model. A word bigger than the forehead grows upwards from the brow, so the face stays visible
- Separate body parts wherever phase 8 needs them

### 4.5 Where the models come from

We start from existing public 3D models and reshape them in **Blender** (version 5.2 is already installed on this computer).

**Sources, in order**

1. **Sketchfab:** the main source for zombies, using its downloadable models.
2. **Other public libraries**, when Sketchfab has nothing suitable.
3. **A paid model**, only if you choose to buy one.

**Licence rules**

| Licence | Use it? |
|---|---|
| CC0 (public domain) | Yes |
| CC BY | Yes, with credit to the artist |
| CC BY-SA | Avoid: changed versions must be shared under the same licence |
| Any "NC" (non-commercial) | No, it would stop you ever earning from the game |
| Any "ND" (no changes allowed) | No, because we reshape every model |
| Models copied from other games or films | No, whatever licence the page claims |

Each model's link, artist, licence and download date go in `CREDITS.md` before it enters the game.

**Shaping each model in Blender**

1. **Clean:** fix scale, direction and broken surfaces.
2. **Shape:** change the body, wounds and clothing to match its type in 4.1 and 4.2.
3. **Forehead:** flatten and clear the area for the word, and add a marker the game uses to place it.
4. **Simplify:** reduce detail to the limits in 4.4 while keeping the look in its textures.
5. **Skeleton:** add or repair bones, including the jaw, for phase 5 movement.
6. **Separate parts:** split the helmet, arms and heads that come off in phase 8.
7. **Variations:** make the alternative skins and clothing.
8. **Export:** save as a compressed GLB file with its simpler distant versions.

These steps are scripted where possible, so they can be repeated. Original downloads are kept untouched in `assets-source/`, separate from the game files.

**The masters** are built by combining and altering several models: a scaled and re-dressed body for The Conductor, and six merged bodies for The Hive.

**Order of work**

1. Shortlist 2 or 3 candidates for each type, with links and licences. *(done)*
2. You choose, then download them. *(done: 10 models)*
3. Prepare one Walker completely and check it in the station. *(done)*
4. You approve its quality. *(approved)*
5. Only then prepare the other nine. *(done)*

**Needed from you:** a free Sketchfab account, because downloads require signing in. You sign in yourself.

### 4.6 Viewing room

A test page to rotate each zombie, switch variations, and view it in station lighting. It opens at `/room.html` while the game runs with `npm run dev`, and is left out of the finished game. Choose "line-up of all" to see everyone together, and "outline" to compare their black outlines.

### Done when

- [x] All 10 characters are in the viewing room
- [ ] You can name each type from its black outline
- [x] Forehead words are readable on every model
- [x] 10 zombies at once hold 60 frames per second on Medium

---

## Phase 5: Realistic player and zombie movement

**Goal:** everything moves with weight. Nothing slides, floats or snaps.

### 5.1 Player movement

- Moves only left and right, within the 6-metre walkway
- Top speed 4 metres per second, reached in 0.15 seconds, with a short natural stop
- Camera leans slightly into the movement and bobs with each step
- The gun lags a little behind, then settles
- Footsteps splash in water and clang on metal
- At the edges, a player with a free hand puts it on the wall rather than hitting an invisible barrier **[Added]**

### 5.2 Zombie movement

| Type | Speed (m/s) | Time to reach you | How it moves |
|---|---|---|---|
| Walker | 1.2 | 25 s | Uneven limp, one foot dragging |
| Runner | 3.5 | 9 s | Frantic sprint, stumbles and recovers |
| Spitter | 1.2 | Stops at 12 m | Slow sway, head leading |
| Crawler | 1.6 | 19 s | Pulls itself hand over hand |
| Armoured | 1.8 | 17 s | Heavy, steady march |
| Bloater | 1.0 | 30 s | Waddles, belly swinging |
| Screamer | 1.2 | 25 s | Jerky steps, twitching head |
| Brute | 1.0 | 30 s | Slow stomps that shake the camera |
| The Conductor | 0.8 | Stops at 8 m | Drags its lamp |
| The Hive | 0.5 | 40 s from 20 m | Many limbs moving at once |

### 5.3 What makes it look real

- Feet stay planted on the ground without skating
- Each zombie starts its walk at a different moment and has its own rhythm
- Heads follow you as you slide
- Smooth blending between walking, flinching, attacking and falling
- Zombies steer around pillars and each other and never overlap
- They climb out of the train, drop from the stairway or rise from the water, as well as using the tunnel **[Added]**

### 5.4 Attacks and dodging

| Attack | Used by | Warning | How to avoid it |
|---|---|---|---|
| Acid spit | Spitter | Throat glows for 1.5 s | Slide out of the marked area |
| Lunge | Brute | Crouches and roars for 1.5 s | Slide out of the marked area |
| Lamp swing | The Conductor | Raises lamp for 1.5 s | Slide to the safe side |
| Strike with the hand | Any zombie at the barricade | Raises its hand for 0.55 s | Shoot it, or slide out of its reach |

- Attacks aim at where you stood when the warning began.
- The danger area for spit and lunges is about 1.2 metres wide, so a slide of under half a second is enough.
- Only one dodgeable attack happens at a time.

### 5.5 Choices made while building [Added]

Change any of these. Most are one number in `src/config/tuning.ts`.

- **Real movement:** the zombies move with recordings of a real person's walks (the 100STYLE collection), bent and broken in the game to fit each type.
- **Steel posts:** the station had no wall within reach, so a cut-off steel beam now stands at each end of the walkway. Your left hand leans on it when it is free. Both stay below your eyes, so they hide nobody.
- **Other ways in:** 30% of zombies come from the train, the stairway or the water, never the first one, and only while at most one zombie is closer than 14 metres. Their words can be typed once you can see them.
- **Danger mark:** your visor draws the danger area, with arrows towards the safe side.
- **Lamp swing:** it sweeps your half of the walkway and 0.4 metres past the middle.
- **A missed lunge:** the Brute hits the barricade and staggers back about 1.5 metres.
- **Shockwave:** only the power-up makes one now. It throws regular zombies back to at least 12 metres, and the two masters stand firm.
- **The Hive:** it comes out of the tunnel at 1.4 metres per second until 20 metres, then slows to 0.5. Otherwise you would wait a minute for it.
- **Screamer:** its scream makes the others 30% faster.
- **Strikes with the hand:** a zombie raises its hand for 0.55 seconds. Killing it in that time still saves you. It reaches 1.3 metres to the side and shuffles after you when you slide away, so no spot on the walkway stays safe. The same zombie rests 1 to 2 seconds between blows.
- **Who comes:** all ten types arrive by themselves since phase 7. The developer panel can still call any of them: press 0 to open it.

### Done when

- [x] No foot sliding is visible at normal play distance
- [x] A crowd of 10 never moves in step
- [x] Every attack can be avoided from any position on the walkway
- [x] Movement responds within one frame of a key press

---

## Phase 6: Realistic shooting and player death

**Goal:** every key press is satisfying, and dying is frightening.

*This phase uses a small temporary word list. The full word engine arrives in phase 7.*

### 6.1 What happens on a correct letter

All of this starts on the frame after the key press:

1. The gun kicks. Burning gas shoots out of the muzzle, different and torn each time, for less than a tenth of a second. Smoke drifts away from it.
2. A shot flies to the zombie and arrives within 0.1 seconds.
3. Laser shots light up the walls, water and zombies they pass. A bullet only lights up what is near the muzzle.
4. The letter burns off in sparks and embers.
5. The zombie flinches according to where it was hit.
6. The gun goes off with a loud, natural bang, and the hall throws it back: first from floor, walls and ceiling, then as a long roar, and last as a faint answer from the far end of the tunnel.

### 6.2 Wrong letters

The gun sparks and clicks, the display flickers red once, and the combo resets. You can type again immediately.

### 6.3 Targeting rules

- The first letter picks the target. If several words match, the closest zombie wins.
- Once locked, letters only count towards that word until it is finished or you press Backspace.
- A half-typed word keeps its progress.
- If the target dies some other way, such as from a Bloater, the lock is released automatically.

### 6.4 Realistic impact

- Glowing burn marks that cool from white to orange to black
- Smoke from hit points
- Hits on armour throw sparks, and hits on flesh throw embers and blood
- The final letter is a stronger, brighter shot
- Bullets leave small holes that don't glow

### 6.5 Being hit

A zombie at the barricade leans over and strikes at your face. It stays there, and every blow costs one health.

| Hit | See | Hear | Camera |
|---|---|---|---|
| Every one | The claws leave four bloody slashes across your view, which slowly run off | A tearing blow | Your head is thrown to the side |
| 1 to 4 | More cracks and blood each time | Heavier breathing, then your heartbeat | A harder jolt each time |
| 5 | Death sequence | See below | See below |

After a hit you can't be hurt for 1.5 seconds, and no new zombie comes for 2.5 seconds.

### 6.6 Player death sequence

Lasts about 7 seconds, and **Enter** skips it after the first second. Letters don't, because you are often still typing when you die.

1. The fifth hit throws you two feet back. Time slows, your visor shatters, and the gun falls from your hand.
2. For one moment you see them all come. Then they leap over the barricade, six at once, and you go down on your back.
3. They kneel over you and tear at you together. Six blows from different zombies slash across your view, and you hold your hands in front of your face.
4. Your sight closes in from the edges. You struggle for air while the lights go out one by one.
5. A last breath in the dark, one heartbeat, a black screen, and **GAME OVER** with your results.

### 6.7 Choices made while building [Added]

- **Where shots land:** letters burn all over the body, and the last one goes for the head.
- **Fast typing is safe for the eyes:** the light of the shots doesn't flash per letter but stays on and fades. The lights that die at the end go out at least 0.3 seconds apart.
- **Always a crowd:** when fewer than six zombies are near at your death, more come running out of the dark.
- **You can't look away:** your eyes are drawn to the face closest to yours. The gun lies next to you, its torch still shining on them.
- **What hit you last** only changes the first jolt: a claw, acid, a Brute's lunge or The Conductor's lamp.
- **Blows can be avoided:** sliding out of reach makes a blow miss, but the zombie shuffles after you.
- **Sound:** all sounds are made by the game itself, so nothing was downloaded. Volume sliders are in the settings. Voices, ambience and the other themes came in phase 10.
- **Less camera movement:** this setting also softens the jolts and the light of the shots. The death sequence stays the same, but can be skipped.

### Done when

- [x] Every correct letter gives exactly one shot, even when typing very fast
- [x] A shot always starts at the gun and ends at the right zombie
- [x] One blow never costs more than one health
- [x] Zombies stay at the barricade after a hit
- [x] The fifth hit always ends the run
- [x] Restarting takes under 1 second and leaves nothing behind from the last run

---

## Phase 7: Score and word engine

**Goal:** a fair challenge that always sits at the edge of your ability.

### 7.1 Difficulty tiers

| Tier | Kills | Word length | Examples | A new word every | Speed needed* |
|---|---|---|---|---|---|
| 1 | 0 to 14 | 3 to 5 | run, dark, blood | 3.5 s | about 14 WPM |
| 2 | 15 to 34 | 4 to 6 | grave, tunnel | 3.0 s | about 20 WPM |
| 3 | 35 to 59 | 6 to 8 | survive, darkness | 2.7 s | about 31 WPM |
| 4 | 60 to 89 | 8 to 10 | infection, barricade | 2.4 s | about 45 WPM |
| 5 | 90 to 129 | 10 to 13 | contamination | 2.3 s | about 60 WPM |
| 6 | 130+ | 12+ | claustrophobic | 2.2 s, slowly dropping | 71 WPM and up |

*\*Estimates. WPM means words per minute, counting 5 letters as one word.*

- **Masters:** The Conductor at 35 kills and The Hive at 90. From 140 they alternate every 50 kills. New regular zombies stop arriving while a master lives.
- **Difficulty setting [Added]:** Easy brings words 25% slower, Hard 25% faster.

### 7.2 Word rules

- At least 300 words per tier, common enough to recognise
- Letters only: no hyphens, apostrophes or accents
- Offensive words removed
- No two visible words start with the same letter
- No repeats in a run until the tier's list runs out
- Runners always get short words, and Screamers get the longest in the tier
- Harder tiers also favour awkward letter patterns, not just length

### 7.3 Spawn rules

- Each word counts towards the pace, so a 3-word Brute uses three turns
- Never more than 10 zombies at once
- New types are introduced alone, before joining a crowd
- After a hit, spawning pauses for 2.5 seconds

### 7.4 Scoring

| Action | Points |
|---|---|
| Correct letter | 10 |
| Finished word | 10 × word length |
| Walker, Crawler | 50 |
| Runner, Spitter, Bloater | 75 |
| Armoured, Screamer | 100 |
| Brute | 200 |
| Master | 1,000 |

All points are multiplied by your combo at that moment.

| Correct letters in a row | 0 | 20 | 50 | 100 | 150 |
|---|---|---|---|---|---|
| Multiplier | x1 | x2 | x3 | x4 | x5 |

**Example:** killing a Walker with "grave" at x2 gives (50 + 50 + 50) × 2 = **300 points**.

### 7.5 Power-ups [Added]

A glowing canister sometimes appears with its own word. Finishing the word uses it immediately.

| Power-up | Effect |
|---|---|
| Freeze | Zombies move 60% slower for 5 seconds |
| Chain laser | Your next 3 kills also remove one word from the nearest zombie |
| Shockwave | Pushes all regular zombies back |

### 7.6 Results screen

Score, personal best, kills, WPM, accuracy, longest combo, time survived, and your three most-missed letters.

- **WPM:** correct letters ÷ 5 ÷ minutes, ignoring pauses and moments with no target on screen
- **Accuracy:** correct letters ÷ all letters pressed

### 7.7 Choices made while building [Added]

Change any of these. Most are one number in `src/config/tuning.ts`.

- **A little faster than first planned:** from tier 3 on, words come 0.1 to 0.3 seconds sooner. I set the pace with a simulated typist that hesitates, makes mistakes and gets slower in a crowd.
- **New faces:** a new type comes when nobody else is around, and gets 5 seconds before the next zombie. At least 5 kills lie between two new types.
- **Empty platform:** the next zombie then comes within 1.2 seconds, so fast typists never wait.
- **Masters:** they come once 3 or fewer regular zombies are left, or after 8 seconds. The Conductor hurries to 9 metres, so you don't wait for him.
- **The Conductor's sentences:** there are 18, all in the style of station announcements.
- **Marks above a word:** one small diamond for each word still to come.
- **Power-ups:** the first can come after 10 kills, then one every 26 to 44 seconds, but only while at least 3 zombies are there. The canister hangs from the ceiling for 12 seconds, and its own word also scores. A Bloater's burst and the chain laser work on masters too.
- **Words that vanish:** when a burst or the chain laser removes the word you are typing, the letters you still type for 0.8 seconds don't count as typos.
- **Personal best:** kept separately for Easy, Normal and Hard, on this computer. Phase 9 moves it to the database.
- **Difficulty** is in the settings. A change counts from the next run.
- **New types load while you play:** they are prepared out of sight, so the game doesn't freeze when they step out of the tunnel.
- **Until phase 8:** a broken helmet simply disappears.

### Done when

- [x] A full run works from tier 1 to death
- [x] Automated tests cover scoring, combo, tiers, targeting and word selection
- [x] A simulated run of 500 kills never shows two words with the same first letter
- [x] A 40 WPM typist usually reaches tier 3 or 4 on Normal
- [ ] No sudden jump in difficulty feels unfair to you

---

## Phase 8: Zombie death

**Goal:** every kill is a reward, and no two look exactly alike.

### 8.0 Already built, at your request

You asked for this before approving phase 7:

- **Real falls:** all ten kinds collapse with weight. Knees give way, bodies twist, hit the floor and settle, and no two falls are the same.
- **Piles:** the dead stay where they fall and lie on top of each other.
- **Climbing over them:** the others step up onto the bodies, are slowed down by them, and now and then someone trips.
- **Blood:** a spray from the head, spurts that get weaker, drops on the floor, and a pool that slowly spreads.

Everything below was built after that.

### 8.1 Sequence of a kill

1. The last letter fires the stronger final shot.
2. The word burns out in a flash across the skull.
3. The zombie dies in its own way, reacting to the shot's direction.
4. The body falls naturally under gravity, colliding with the floor and pillars.
5. It smoulders for about 8 seconds and stays there. The oldest bodies sink into the floor when there are more than 14.

### 8.2 A death for each type

| Type | Death |
|---|---|
| Walker | Head snaps back, knees buckle, collapses |
| Runner | Trips at full speed and tumbles forward |
| Spitter | Throat ruptures and acid melts its chest |
| Crawler | Arms give out, slides to a stop |
| Armoured | Helmet flies off on word one, falls like a dropped weight on word two |
| Bloater | Swells, then bursts in a cloud that hits its neighbours |
| Screamer | Scream cuts off, head splits with light |
| Brute | Loses an arm, then drops to one knee, then crashes down |

Walkers and Runners get at least 3 variations each, as you will see them most.

### 8.3 Master deaths

- **The Conductor:** its lamp shatters, every light in the station surges, and it falls onto the tracks as a ghost train roars past.
- **The Hive:** its bodies tear apart one at a time, then the whole mass collapses in a wave of water.

Both play in slow motion for about 3 seconds, with nothing able to hurt you.

### 8.4 Special moments [Added]

- **Close call:** shooting a zombie within 2 metres of the barricade triggers a half-second of slow motion.
- **Multi-kill:** three kills within 2 seconds makes the lights pulse.

Slow motion never delays or drops your typing.

### 8.5 Gore and speed limits

- **Full:** blood, detached parts, burn wounds
- **Reduced:** no blood or torn-off limbs, and zombies turn to ash. A helmet still flies off, since that is only steel
- Switch between them in the settings under **Blood and gore**, also in the middle of a run
- At most 14 bodies remain at once, with the oldest removed first

### 8.6 Choices made while building [Added]

- **Every drop is different:** blood, acid and water break up into fine and heavy drops that don't all leave at once. First the word flares up on the skull, then the blood follows.
- **Slow motion has a pause:** after a close call the next one waits 3 seconds. Otherwise a crowd at the barricade would slow everything down for good.
- **The Brute kneels for 2.3 seconds** before its last word. It can't hurt you while it is down, so that is your chance.
- **The Conductor leaves no body.** The ghost train throws it into the water between the rails.
- **A Bloater swells for almost half a second** before it bursts. Its neighbours are hit when it bursts, not when you finish the word.
- **The lights never flash more than three times a second,** however fast you kill.
- **Slower computers no longer freeze.** When the game lowers its own graphics quality, it now prepares that in the background. Before, the picture could stand still for up to 10 seconds the first time.
- **Speed:** shadows are drawn once per picture instead of twice. Measured on your laptop at 1080p on Medium, with other programs running: 66 frames a second with 10 living zombies, 97 with 10 dead ones on the floor, and 51 with both at once.

### Done when

- [x] All 10 characters have their own death
- [x] Bodies never shake, stretch or fall through the floor
- [x] Dead zombies can't attack, block shots or be targeted
- [x] Five quick kills don't cause a visible slowdown
- [x] Reduced gore works for every type

---

## Phase 9: Database connection and sync

**Goal:** your progress is safe and you can compete, without the internet ever interrupting play.

### 9.1 Setup

| Part | Choice |
|---|---|
| Database | Neon (hosted Postgres) |
| API | Small TypeScript service on Cloudflare Workers |
| Saving on your computer | The browser's built-in database (IndexedDB) |
| While building **[Added]** | The same server on your own computer with its own small Postgres: `npm run server`. No account needed |

The game never talks to the database directly. Everything goes through the API, so passwords and keys never reach the player's browser.

### 9.2 Players

- No email or password. The game creates an anonymous player on first launch, and you choose a nickname.
- The player exists only on your computer until there is something to save online. Someone who only looks around leaves no trace on the server.
- **Transfer code [Added]:** a private code of four groups of five letters and numbers that moves your progress to another computer. The runs already played there join you.
- Nicknames are 3 to 16 characters and filtered for offensive words.

### 9.3 What is stored

| Table | Contents |
|---|---|
| **players** | ID, nickname, hashed access key, date created |
| **runs** | ID, player, score, kills, WPM, accuracy, best combo, tier reached, duration, difficulty, missed letters, game version, date |
| **settings** | Player, chosen settings, last updated |

Personal bests and leaderboards are calculated from **runs**, so they can't disagree with it.

### 9.4 How sync works

1. A finished run is saved on your computer first.
2. The results screen appears immediately.
3. The run uploads in the background.
4. If you're offline, it waits and retries when you reconnect.
5. Each run has a unique ID, so a retry never creates a duplicate.
6. If settings differ between computers, the most recent change wins.

A small icon in the menu shows **Synced**, **Waiting** or **Offline**. Nothing is uploaded during play.

### 9.5 Leaderboards

- All-time and weekly, separate for Easy, Normal and Hard
- Top 100, plus your own position
- One entry per player: their best run
- The week starts on Monday at 00:00 UTC
- Only players with a nickname are listed. Without one, you see your own position but nobody else does

### 9.6 Security and privacy

- The server rejects impossible results, such as a score too high for the kills or time
- Limits on how often one player can submit
- Backups through the database provider
- A **Delete my data** button that removes your player, runs and settings

**Honest limit:** these checks stop casual cheating. No browser game can fully prevent a determined cheater.

### 9.7 Choices made while building [Added]

- **Speed and accuracy are worked out on the server** from the letters typed, so nobody can simply claim them.
- **The limits for a believable score come from the game's own rules.** A test plays 45 runs with five kinds of typists, from beginner to 260 words per minute without a mistake, and all of them have to be accepted.
- **Limits:** 60 requests a minute from one address, and 400 runs a day for one player. Runs above that stay on the computer and are sent later.
- **Graphics quality is not synced.** It belongs to the computer. All other settings move with you.
- **Failed attempts repeat** after 10 seconds, then with longer and longer pauses of up to 5 minutes, and at once when the connection returns.
- **Results from before this phase** stay as personal bests in the browser they were made in. They have no run behind them, so they can't go online.
- **Runs with developer options** (no damage, extra tier, no zombies) are never saved.
- **The word filter** knows English only. It also catches words spelled with numbers or gaps.
- Leaderboards are a plain table for now. The departure-board look comes in phase 10.

### 9.8 Going online: needed from you

You create the accounts and sign in yourself.

1. Create a free account and a project at neon.com, and copy its connection string.
2. Put it into a file called `.env` in the project folder: `DATABASE_URL=` followed by the string. Git ignores that file.
3. Then, after you approve it, the tables are created (`npm run migrate`), the address is stored as a secret at Cloudflare, and the server is published.

### Done when

Checked with the server on your own computer:

- [x] A run played offline appears online after reconnecting, exactly once
- [x] The game is fully playable with the server switched off
- [x] A transfer code restores progress in a different browser
- [x] Fake or impossible scores are rejected in tests
- [x] No secret keys appear in the published game files

Still open:

- [ ] The same works with the real database at Neon and the server at Cloudflare

---

## Phase 10: Overall look and polish

**Goal:** everything feels like one finished game made by one team.

### 10.1 Final visual pass

- Film-style colour: cold greens and blues, with red and laser light standing out
- Soft glow, light grain, darkened edges, subtle motion blur when the view turns. The gun always stays sharp
- Consistent brightness, so words are always the clearest thing on screen
- Colour drains as hits build up

### 10.2 Menus

The style was built together with the display in 3.5: old stencil paint, scratched steel plates and hazard tape, for every screen.

| Screen | Design |
|---|---|
| Loading | Dark tunnel with an approaching light as the progress bar |
| Title | The live station behind the logo, with zombies shifting in the fog |
| Pause | Frozen, blurred scene |
| Settings | Grouped, with instant preview: the station stays in view and every change shows at once |
| Results | The score counts up, then your numbers appear one by one, with **Enter** to restart at any moment |
| Leaderboard | Styled as an old station departure board, whose letters flip over **[Added]** |
| Credits | Everyone whose work is in the game, with links. Their licences ask for it **[Added]** |

Every menu works with the keyboard alone.

### 10.3 Sound and music

Zombie sounds are directional, so you hear which side they're on, and duller the farther away they are. Every type has its own voice:

| Type | Voice |
|---|---|
| Walker | A long, empty moan |
| Runner | Pants like a dog, with snarls in between |
| Spitter | Chokes and gurgles |
| Crawler | Draws air through a torn windpipe, nails scratch over the tiles |
| Armoured | A moan behind steel, with rattling gear |
| Bloater | Heavy breath and a wet belch |
| Screamer | Sobs, until it screams |
| Brute | A growl so deep that you feel it first |
| The Conductor | Three words too low to understand, and the chain of its lamp |
| The Hive | Several mouths that never agree |

- **Themes:** The Conductor has a train that can't be stopped, The Hive has notes that rub against each other. The menus have a quiet night theme
- **Ambience:** dripping water, a draught, humming lamps, distant trains, and now and then a creak or a door far away
- **Silence:** music and station fall silent for 1.6 seconds before a master appears **[Added]**

### 10.4 Settings

| Group | Settings |
|---|---|
| Game | Difficulty, full screen |
| Picture | Graphics quality, field of view |
| Sound | Volume for effects, music and ambience |
| Words | Size, easy-reading font, with an example |
| Comfort | Blood and gore, less flashing, less camera movement |

- **Graphics quality is chosen automatically.** On the first visit the game looks at the graphics chip, draws a few test pictures behind the loading screen, and remembers the result
- **Less flashing** keeps every lamp steady, makes the light of shots far weaker, and lets light and dark change slowly. In a test with every gun, the part of the picture that changes quickly shrank by a third to a half. It is a help, not a guarantee: that is why the warning stays
- **A gore and flashing-lights warning** appears once, before the first run, with the three comfort settings right there

### 10.5 Performance

Measured on this computer (28 and 29 December 2026) at 1920 × 1080 with ten zombies, the most there can be:

| Target | Value | Measured |
|---|---|---|
| Mid-range gaming laptop, Medium, 1080p | 60 frames per second | 102 (RTX 4050) |
| Laptop without a graphics card, Low | 30 frames per second | 34 (Intel UHD). It was 11 before this phase |
| Download before first play | Under 80 MB | 29 MB, and 9 MB more in the background |
| Time until the title, without the download | | 11 seconds on the first visit, 7 after that |
| Browsers | Current Chrome, Edge and Firefox | Edge. Chrome is built on the same engine. **Firefox isn't tested yet:** it isn't installed here |

Later zombies and masters download in the background while you play.

### 10.6 Final testing and release

- [x] Full runs on Low, Medium and High, each with all ten types, all six levels, death, results and restart. A script played them at four times the speed and skipped ahead in the kill count
- [x] A 30-minute session: two full runs and most of a third, about 500 kills, no errors. It stayed between 74 and 124 frames per second, memory stayed at 19 to 26 MB, and nothing keeps piling up. The only stutters (21 frames slower than a tenth of a second) came in the first 6 minutes, while other tests ran on the same computer
- [x] Slow, average and fast typists on every difficulty: see the table
- [ ] A full run in Firefox
- [ ] Publishing to a web address, after you approve it

The middle result of nine simulated runs each:

| Words per minute | Easy | Normal | Hard |
|---|---|---|---|
| 20 | 49 kills, 4.8 min | 34 kills, 2.5 min | 26 kills, 1.7 min |
| 40 | 102 kills, 7.7 min | 86 kills, 5.3 min | 68 kills, 3.9 min |
| 60 | 164 kills, 11.0 min | 112 kills, 6.8 min | 111 kills, 6.2 min |
| 80 | 186 kills, 11.5 min | 163 kills, 9.1 min | 123 kills, 6.0 min |
| 100 | 242 kills, 13.7 min | 189 kills, 9.7 min | 161 kills, 7.7 min |

An average typist on Normal gets the planned 3 to 8 minutes, and faster typing always gets you further. So the numbers of phase 7 stay as they are.

### 10.7 Choices made while building [Added]

- **Low draws fewer pixels:** at most 0.75 million, enlarged to your screen. The words and the display always stay at full sharpness. A computer that starts on Low also loads pictures of half the size
- **No silence on pause:** the menu theme plays quietly. Everything is silent when the window is in the background
- **Browsers only allow sound after your first key or click,** so the title is silent until then
- **Not everyone groans at once:** one voice at a time, and those who are close speak more often

### Done when

- [ ] Every item in the final checklist in Part C is ticked
- [ ] You have played the published version and approved it

---

# Part C: Decisions, risks and checklist

## C1. Your decisions

If you leave these alone, I'll build the default.

| # | Question | Default | Alternative | Needed by |
|---|---|---|---|---|
| 1 | Where are you trapped? | Subway station | Hospital, street, rooftop, bunker | Phase 2 |
| 2 | Where do zombie models come from? | **Decided:** Sketchfab or other public models, reshaped in Blender | Buy one if no free model is good enough | Phase 4 |
| 3 | How gory is it? | Full, with a reduced setting | Reduced by default | Phase 4 |
| 4 | Do typos cost health? | No, they reset the combo | Yes, much harsher | Phase 6 |
| 5 | Is there an ending? | No, survive as long as you can | Final fight and escape | Phase 7 |
| 6 | Do players need accounts? | No, nickname and transfer code | Email or Google login | Phase 9 |
| 7 | Final name? | TypeShoot | Your choice | Before it is published |

## C2. Main risks

| Risk | How we handle it |
|---|---|
| Realistic zombies are hard to find, especially the masters | Approve one Walker first. Build masters by combining and altering existing models in Blender |
| A free model has an unclear or false licence | Check the source and artist before use, and replace anything doubtful |
| Too slow on weaker computers | Speed is checked in phases 2, 4, 8 and 10 rather than left to the end |
| Words are hard to read in the dark | Tested in phases 2, 3 and 4 |
| Moving while typing is frustrating | Tested in phase 1 with plain shapes |
| Browser graphics fall short of expectations | It can look realistic and cinematic, but not equal a big-budget PC game |

## C3. Final checklist

- [x] A run works from title to death to instant restart
- [x] All 8 zombies and both masters work, each with its own movement and death
- [ ] All 6 tiers feel fair (the simulated typists say so, your own hands decide)
- [x] The fifth hit always ends the run
- [x] Every word is readable when it needs typing
- [x] Performance targets are met (Firefox still to be tested)
- [ ] Scores sync correctly and offline play works (tested on this computer, not yet online)
- [ ] Every model, texture and sound is licensed and credited (all are credited in the game. One is open: the laser rifle is fan art of a design from the Fallout games, so its artist's licence may not be enough. Decide before publishing)

## C4. After version 1 [Added]

- Zombies that target the letters you miss most
- Daily challenge with the same words for everyone
- Gun skins unlocked by milestones
- More locations
- Custom word lists

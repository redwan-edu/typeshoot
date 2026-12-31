# TypeShooter: Product Requirements Document

**Status:** Draft 15. Phases 1 to 9 approved, phase 10 is built. **The game is online** at https://typeshooter.doddlesoft.workers.dev, hosted at Cloudflare. **Since version 1.2 the scores are kept at Cloudflare too, and the accounts at Clerk** (phase 9). Signing in opens there as soon as Clerk's live keys are in. Until then the game says so, and runs wait in the browser. **New in this draft: The Conductor comes all the way to you, and a long word stops his lamp** (4.2, 5.4, 6.6). New, after the first testers: **an introduction you play** (10.2), **spaces count** in the Conductor's sentences (4.2), **a stricter speed** (7.6), **a way back to the main menu** (1.3), **sound that doesn't drop out** (10.3), and **the check against bots only where somebody signs in** (9.6)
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

**Master your typing skill while playing an FPS zombie shooting game. [Changed]**

- **For people who can already type** and want to become fast and exact.
- **Not a typing course.** No lessons, no finger positions, no exercises. The introduction explains the game, not the keyboard.
- **You get better by playing:** the levels push your speed, the combo rewards accuracy, and the report after each run shows what holds you back (7.6).
- **Everything that describes the game says it this way:** the page title, the preview of a shared link, the start screen and the project page.

You are trapped behind a barricade in an abandoned subway station. Zombies come out of the dark, each with a word carved into its forehead. Type the word and your gun tears it off, one letter per shot. Finish its last word and the zombie dies.

You can only slide left and right. The more you kill, the longer and harder the words get. Five hits and you're dead.

**It should feel like:** a horror film where your keyboard is the weapon.

## A2. One run, start to finish

1. Click **Start the game**. The lights flicker and the first zombie steps out of the tunnel. The very first time, the station shows you how the game works before that (10.2).
2. Type the first letter of a visible word. The gun locks onto that zombie.
3. Each correct letter fires a shot and takes that letter away.
4. The final letter kills it. Pick the next target.
5. Slide to dodge attacks and see around pillars.
6. The gun is reloaded by itself, between two zombies and never in the middle of a word.
7. Everyone in the level dead: **level cleared**, a short breath, and the next one brings more zombies and harder words. Master zombies come from level 3 on.
8. The fifth hit kills you. See your results, then press **Enter** to restart.

A typical run should last 3 to 12 minutes.

## A3. Controls

| Input | Action |
|---|---|
| A to Z | Fire at the zombie whose word matches |
| A to Z, the yellow word at the top | Raise the shield, while poison or the Conductor's lamp is coming |
| Space | The spaces in the Conductor's sentences |
| Left / Right arrow | Slide left / right |
| Mouse | Point the gun anywhere on the screen |
| Right mouse button, or Ctrl + Alt | Raise the scope or sights: press once to switch it on or off, or hold it as long as you need it |
| Alt + Tab | Next weapon, in full screen (Chrome and Edge). Add Shift for the one before |
| Tab, mouse wheel, or Alt + 1 to 3 | Change weapons, in every browser and also in a window |
| Backspace | Release the target and choose another |
| Esc | Pause |
| Enter | Restart after death |
| Arrow keys, Enter, Esc | Go through every menu without the mouse |
| Mouse wheel, in a menu | Move the selection |

A and D don't move the player because those letters are needed for typing. The mouse moves the gun, and the view turns along a little. Your typing still decides who is hit: while you type a word, the gun turns to that zombie, so you never need the mouse to survive.

## A4. Core rules

- **Health:** you have five. Every blow of a hand and every attack that hits you costs one. The fifth is death.
- **Typos:** reset your combo. They never cost health.
- **At the barricade:** zombies stay where they are and strike again and again until you shoot them. One hand comes down at a time, whoever has waited longest is next, and after a hit nothing can hurt you for 1.5 seconds.
- **The masters are the exception:** once The Hive is through the barricade, or The Conductor stands right in front of you, you die, whatever health you have left.
- **The shield [Added]:** when poison is about to come, a short word appears at the top of the yellow mark. When The Conductor swings his lamp, it is a long one. Type it in time and the mark turns into a blue wall that stops the attack. See 5.4.
- **Levels:** each has a fixed number of zombies. Your health is not filled up between them, your magazine is.
- **Magazines:** every correct letter is one round. The gun is reloaded by itself, without a key, and never in the middle of a word:
  1. **Right after a kill,** if a fifteenth of the magazine or less is left.
  2. **While you don't type for a second,** if a ninth or less is left.
  3. **Before the first shot,** if the next word has more letters than there are rounds.
- **Typing during a reload:** your letters are kept, and their shots go off as soon as the gun is ready. Only the last letter of a word waits for the gun: you press it once the reload is over. So no zombie ever dies by itself, it always dies on your key press.
- **Fairness:** a zombie is dead the instant the shot of its last letter goes off, whatever its animation is doing.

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

**Main menu** leads back to the title, from the pause and from the results. During a run you are asked first, because the points and the level are lost: **Keep playing** or **End run**.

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
- **Left:** two tracks with a row of steel columns between them. On the far one stands the abandoned train, with broken windows and one flickering interior light. The near one is free: see 8.4.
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

**Automatic** picks the level and keeps adjusting it: see 10.4.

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

You carry three guns and can change between them at any moment, even in the middle of a word. The change takes about half a second, but typing never waits for it. A full gun in your hands is often faster than a reload.

| Weapon | Rounds | Reload | How it feels | Aiming (right mouse button) |
|---|---|---|---|---|
| **Sniper rifle** | 90 | 2.2 s | One heavy violet slug that leaves a trail of vapour, a whip crack with a long echo, the hardest kick | A real scope: you look through its lens, and the picture goes dark at one side when a shot knocks it from your eye |
| **Laser rifle** | 135 | 2 s | Three short red bolts, one after the other, rough and electric. Worn steel, wood and copper, held at the shoulder like the sniper rifle | Aim along the top |
| **Pistol** | 63 | 1 s | Real bullets: a hard bang, a yellow flash, and brass cartridges that jump out to the right | Aim over the sights |

- **Same strength:** a finished word costs a zombie one word, whatever you hold. The guns differ in feel, in how much they hold, and in how long a reload takes.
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
| Reload | By itself when the magazine is empty, and in the pause between two levels. Each gun has its own: see below |
| Change weapons | One goes down, the other comes up. The left hand takes hold of a gun on the way |
| Misfire spark | Every wrong letter |
| Vent and cool | After finishing a word |
| Raise and drop | Start of run and death |

**The three reloads.** Both hands work, every finger moves, and the gun never stands still meanwhile. The old magazine falls to the floor, and each step has its own sound.

| Gun | Step by step |
|---|---|
| **Sniper rifle** | It drops from your eye and leans over, so you see where the magazine sits. The left hand presses the catch and pulls the empty box out, lets it fall, and takes a full one from the belt. It goes in and is pushed home with a heavy click. Then the hand turns the bolt up, pulls it back, pushes it forward, and an empty case flies out. The scope comes back up by itself if you were looking through it |
| **Laser rifle** | A finger presses the red switch on the side. The empty cell shoots out, the lid over the glowing vents springs open, and steam escapes. A fresh, glowing cell is pushed in from the side: the light at the rear goes from red to yellow to green. A tap on the yellow button makes the lenses glide out and back, the lid falls shut, and the bar of light fills up |
| **Pistol** | It tilts to the side and the thumb presses the release: the empty magazine drops out on its own. The left hand pushes a new one straight up into the grip, and the pistol snaps back to the target. The slide never locks back, so there is nothing to pull |

Looking through the scope doesn't stop you from reloading: the gun leaves your eye and returns.

At 100 WPM you type more than 8 letters a second, so each shot restarts the recoil smoothly.

### 3.5 On-screen display

Worn steel plates and old stencil paint, like equipment somebody saved from the ruins. Everything sits at the edges, so the platform stays free.

| Position | Shows |
|---|---|
| Top left | Health: 5 marks and the number left. Orange at two, red and beating at the last one. Below it your kills, and the level: how many of its zombies are dead, and how many levels you have cleared |
| Top right | You: nickname, player number and score. Below it the combo, and your last 5 kills: weapon, zombie, points |
| Middle right | The three guns as small icons, always in view. The one in your hands sticks out with an orange edge. The mouse wheel, Tab or Alt changes it, and the names show for a moment, with the rounds left in each |
| Bottom left | Radar: who is coming, from which side and how close. Red is near, a diamond is a master, a ring is about to attack, blue brackets mark your target. No signal while the lights are out |
| Bottom middle | Ruler: how far you have moved to the left or right, in metres. The red part is where the next attack comes down |
| Bottom right | **Your rounds:** the gun's name, a large number for what is left, a small one for a full magazine, and a thin bar. It turns orange when a fifth is left, and red at a tenth. During a reload it says **Reloading**, and the bar fills up |
| Upper middle, for a moment | **Level 4**, or **Level 4 cleared**. Nothing else |
| Under the crosshair | Current word: typed letters dim, next letter bright. Letters that wait for the gun stay orange, with **Reloading** below them |
| Above the ruler | A power-up, while it works |

- The player number tells players with the same name apart. It gives nothing away about the account.
- A forehead word never hides behind the display. It moves towards the middle instead.
- The radar isn't a true map. The platform is long and narrow, so it shows left and right much wider than they are.

### 3.6 Forehead words

- Carved, glowing letters that follow the head and always turn enough to face you
- A minimum size on screen, however distant the zombie
- Overlapping words move apart
- An easy-reading font and larger text are available in settings

### 3.7 Music [Added]

One dark, slow score plays from the first second to the last: basses under everything, cellos, bowed glass, gongs far away. Every gun adds its own layer on top. When you change weapons only that layer changes, without losing the beat. More layers join as the zombies get closer, and everything falls silent when you die. The masters and the menus have pieces of their own: see 10.3.

| Weapon | Its layer |
|---|---|
| Sniper rifle | Hold your breath: a heartbeat, a ticking clock, and a few lonely notes |
| Laser rifle | A machine: cellos that saw without a rest, thrown back and forth by the walls |
| Pistol | Run: big drums at twice the speed, and basses that push |

It has its own volume in the settings.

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

| # | Type | Look | Words | Special behaviour | From level |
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
- **Words:** one full sentence in 4 sections. **The spaces have to be typed too [Changed]:** each one is marked on his forehead, costs a round and scores like a letter. A forgotten space is a mistake like any other wrong key.
- **Movement [Changed]:** he used to stop at 8 metres. Now he walks slowly towards you all the way, and straight at you, wherever you slide.
- **Fight [Changed]:** he swings his lamp again and again while he comes closer. Type the long yellow word to raise the shield, or slide clear. After each section he blacks out the station for 2 seconds, leaving only his words glowing.
- **Throwing him back [Added]:** each section finished while he walks throws him back 0.8 metres, and a lamp that bounces off your shield 1.2 metres.
- **When he reaches you [Added]:** he swings no more. He lifts the lamp high and brings it down on your head: one blow, and you are dead. No shield, no step aside and no word helps then. See 6.6.

**Master 2: The Hive**

- **Look:** ten bodies grown together in a ring. Six walk on their hands, four rise from the top.
- **Words:** 10 heads, each with its own word. The ones turned towards you can be typed, in any order, and there are always at least three.
- **Movement:** the whole ring turns slowly while it rolls towards you, hand over hand.
- **Fight:** it throws lumps of poison all the way, one from far away and up to four at once when it is close. At the barricade it rears up, breaks through and drowns you in poison.
- **Losing bodies:** every letter is a bullet in the body you are typing. The last one tears off its head or its whole upper half, and that body throws no more.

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

**The masters** are built by combining and altering several models: a scaled and re-dressed body for The Conductor, and ten merged bodies for The Hive.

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
| The Conductor | 0.3 | About 40 s from 9 m | Drags its lamp |
| The Hive | 0.5 | 40 s from 20 m | The whole ring turns as it rolls, on twelve hands |

### 5.3 What makes it look real

- Feet stay planted on the ground without skating
- Each zombie starts its walk at a different moment and has its own rhythm
- Heads follow you as you slide
- Smooth blending between walking, flinching, attacking and falling
- Zombies steer around pillars and each other and never overlap
- They step out of the train, cross the free track and climb onto the platform, drop from the stairway or rise from the water, as well as using the tunnel **[Added]**

### 5.4 Attacks and dodging

| Attack | Used by | Warning | How to avoid it |
|---|---|---|---|
| Acid spit | Spitter | Throat glows for 1.9 s | Raise the shield, or slide out of the marked area |
| Lunge | Brute | Crouches and roars for 1.5 s | Slide out of the marked area |
| Lamp swing | The Conductor | Whirls the lamp over his head for 2.3 s, faster and faster | Raise the shield with a long word, or slide to the safe side |
| Blow on the head | The Conductor, right in front of you | None: it always kills | Only by finishing his sentence before he gets there |
| Poison, 1 to 4 lumps | The Hive | Arms go up and yellow marks appear, 1.6 s before the first lump flies | Raise the shield, or slide to where no lump comes down. Four cover the whole walkway |
| Breaking through | The Hive at the barricade | Rears up for 2.4 s | Only by killing it. Each head it loses holds it up for 0.9 s more |
| Strike with the hand | Any zombie at the barricade | Raises its hand for 0.55 s | Shoot it, or slide out of its reach |

- Attacks aim at where you stood when the warning began.
- The danger area for spit and lunges is about 1.2 metres wide, so a slide of under half a second is enough.
- Only one dodgeable attack happens at a time.

**The shield [Added]**

1. With the yellow mark, a word of at most four letters appears at its top. **Against the lamp it is a long word of three syllables [Changed],** such as *underground* or *wilderness*, with 8 to 12 letters. No other word on the screen begins with the same letter.
2. You can type it in the middle of another word. Afterwards you are back at the letter where you stopped.
3. **The time follows your own speed.** Someone who types fast has about 2.3 seconds. For slower typists the poison takes longer to gather, worked out from their last 40 letters: enough to make it, but only without dawdling. At most the warning lasts 1.9 times as long, and 2.6 times for the long word.
4. The last letter turns the mark into a blue wall. The poison bursts on it, splashes, and runs down like water. The lamp bounces off with a clang and sparks, and throws The Conductor back. Then the wall is gone.
5. It covers the marked area, against poison and the lamp [Changed]: not against hands, the lunge, or The Conductor's last blow.
6. If you are too late, the attack comes as before. Stepping aside always works as well.
7. Raising it pays like finishing a word. After a volley that was stopped, The Hive shrinks back and rests 1.8 seconds longer.

### 5.5 Choices made while building [Added]

Change any of these. Most are one number in `src/config/tuning.ts`.

- **Real movement:** the zombies move with recordings of a real person's walks (the 100STYLE collection), bent and broken in the game to fit each type.
- **Steel posts:** the station had no wall within reach, so a cut-off steel beam now stands at each end of the walkway. Your left hand leans on it when it is free. Both stay below your eyes, so they hide nobody.
- **Other ways in:** 30% of zombies come from the train, the stairway or the water, never the first one, and only while at most one zombie is closer than 14 metres. Their words can be typed once you can see them.
- **Nobody alive on the free track:** while the other train is on its way, nobody new comes from the old train or the water. If somebody is still crossing, the train waits for them.
- **Danger mark:** your visor draws the danger area, with arrows towards the safe side.
- **Lamp swing:** it sweeps your half of the walkway and 0.4 metres past the middle. Its mark is yellow now, not red: **yellow means that a word can stop it, red that you have to move.**
- **The Conductor over a crowd:** when others stand packed at the barricade in front of him, he strikes over their heads. So they can't protect you.
- **The Conductor and the train:** nobody can look away while a train goes by, so a second Conductor waits with his blow until it has passed.
- **A missed lunge:** the Brute hits the barricade and staggers back about 1.5 metres.
- **Shockwave:** only the power-up makes one now. It throws regular zombies back to at least 12 metres and The Hive back by 2.5, unless it is already at the barricade. The Conductor stands firm.
- **The Hive:** it comes out of the tunnel at 1.4 metres per second until 20 metres, then slows to 0.5. Otherwise you would wait a minute for it.
- **The Hive's poison:** 1 lump at a time from 21 metres, 2 from 14, 3 from 8 and 4 from 4.5, with 4.6 down to 2.4 seconds between them. All lumps of one throw together cost one health. In 40 simulated fights each, alone with it, it always won against 20 words per minute, won 12 of 40 against 25, and always lost against 30 and more. In a run its crowd makes it harder.
- **Screamer:** its scream makes the others 30% faster.
- **Strikes with the hand:** a zombie raises its hand for 0.55 seconds. Killing it in that time still saves you. It reaches 1.3 metres to the side and shuffles after you when you slide away, so no spot on the walkway stays safe. The same zombie rests 1 to 2 seconds between blows.
- **Nobody is left out in a crowd:** those in the second row strike over the shoulders of the first, and whoever has been kept out of reach for 2 seconds leans in further. Before, two zombies could stand in each other's way for up to 36 seconds without a blow. In 30 simulated runs of nearly 3 minutes with a crowd, the barricade is now never quiet for more than 2.4 seconds.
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
| The Hive's poison | Yellow slime runs down your visor | A wet blow | Your head is thrown to the side |

After a hit you can't be hurt for 1.5 seconds, and no new zombie comes for 2.5 seconds.

### 6.6 Player death sequence

Lasts about 7 seconds, and **Enter** skips it after the first second. Letters don't, because you are often still typing when you die.

1. The fifth hit throws you two feet back. Time slows, your visor shatters, and the gun falls from your hand.
2. For one moment you see them all come. Then they leap over the barricade, six at once, and you go down on your back.
3. They kneel over you and tear at you together. Six blows from different zombies slash across your view, and you hold your hands in front of your face.
4. Your sight closes in from the edges. You struggle for air while the lights go out one by one.
5. A last breath in the dark, one heartbeat, a black screen, and **GAME OVER** with your results.

**Killed by The Hive**

1. It takes hold of the barricade and shakes it, all its throats rising together. This is your last chance.
2. The barricade bursts, pieces fly past you, and it leaps. You fall on your back, and the gun slips away.
3. It lies on top of you, with its faces right in front of yours. Their mouths open, and yellow poison comes out of all of them, three times.
4. The poison runs down your visor until nothing else can be seen. You choke, the last bubbles rise, and it is dark.

**Killed by The Conductor [Added]**

1. He plants himself in front of you and lifts the lamp on its chain high over your head. You look up at him and can't move.
2. It comes down on your head, 1.25 seconds later. Your visor cracks, everything goes black for a moment, and the gun falls from your hand.
3. You faint: what you see is blurred and sways, you sink to your knees, and then you fall on your back.
4. He stands over you while your eyes fall shut again and again. The last time they stay shut.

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

### 7.1 Levels [Changed]

A level is cleared when everyone in it is dead. Then there is a pause of about 5 seconds with a new magazine, and the next one begins.

| Level | Zombies | Most at once | Words, for example | A new word every | Master zombies at the end |
|---|---|---|---|---|---|
| 1 | 8 | 4 | old, yard, ghost | 4.2 s | None |
| 2 | 12 | 5 | island, wound, jingle | 3.6 s | None |
| 3 | 14 | 6 | wound, missed, barrier | 3.2 s | 1 tall |
| 4 | 16 | 7 | warrior, operate, collapse | 2.9 s | 2 tall |
| 5 | 18 | 8 | avenger, atrocity, outlandish | 2.7 s | 1 round |
| 6 | 20 | 9 | ferocious, bacterial, scattering | 2.5 s | 1 tall, 1 round |
| 7 | 22 | 9 | ancestral, southbound, desecrate | 2.35 s | 2 tall, 1 round |
| 8 | 24 | 10 | earthquakes, immobilize, chemotherapy | 2.2 s | 1 tall, 2 round |
| 9 | 26 | 10 | thermometers, biochemistry, indefatigable | 2.1 s | 2 tall, 2 round |
| 10 | 28 | 10 | antibacterial, unapproachable, crystallization | 2.0 s | 3 tall, 2 round |
| 11 and on | 2 more each | 10 | like level 10 | 5% faster each, down to 1 s | 1 more each, up to 8 |

- **The tall one** is The Conductor, **the round one** is The Hive. They come once most of the others are dead, 5 seconds apart. Two Conductors can be there together, but only one Hive.
- **Difficulty setting [Added]:** Easy brings words 25% slower, Hard 25% faster.

### 7.2 Word rules

- All 2,880 words are sorted by how hard they are to type, in ten grades of 288. **Length** counts most. **Key combinations** add to it: two keys with the same finger, a jump over a row, rare letters, and keys for the little finger. So "airless" comes in level 2, and "inhuman", just as long, in level 6
- Letters only: no hyphens, apostrophes or accents
- Offensive words removed
- No two visible words start with the same letter
- No repeats in a run until all words of the level are used up
- Runners always get short words, and Screamers get the longest of the level

### 7.3 Spawn rules

- Each word counts towards the pace, so a 3-word Brute uses three turns
- Never more on the platform at once than the level allows, and never more than 10
- New types are introduced alone, before joining a crowd
- After a hit, spawning pauses for 2.5 seconds

### 7.4 Scoring

| Action | Points |
|---|---|
| Correct letter | 10 |
| Finished word | 10 × word length |
| Shield raised | 10 × word length |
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

On the left your score, personal best, levels cleared, kills, longest combo and time survived, with **Enter** to play again. On the right how you typed, all of it on one page:

| Part | What it tells you |
|---|---|
| Seven numbers | Words per minute, the same with wrong keys, your best ten seconds, speed inside a word, accuracy, how even your rhythm is, and how long you take to find the next word |
| Speed over the run | A curve with a mark for every wrong key. Point at it for the numbers of that moment |
| Your keyboard | The redder a key, the more often you missed it. Point at a key to see what you pressed instead and how long you take to reach it. Accuracy of each hand, slowest letters, slowest pairs |
| Mistakes | Wrong keys, how many you put right and how fast, what you typed in place of what, and why: the key next to it, the same key twice, one letter ahead, or another one |
| Words | Finished, without a mistake, fastest, slowest. **Missed** words with the reason: it hit you, no shield, or not finished. **Mistyped** words with the wrong letters marked |

- **Words per minute [Changed]:** letters that were right at the first try ÷ 5 ÷ minutes. A letter you mistyped first doesn't count, and neither does a word you never finished. The time for both does. Moments with nothing to type don't count, and of a longer pause only the first 2 seconds
- **With wrong keys:** the same time, but with every key you pressed. The distance between the two is what your mistakes cost you
- **Accuracy:** correct letters ÷ all letters pressed
- **To the millisecond:** every key counts from the moment it goes down, not from the next picture. A slow computer doesn't make you look slower, and slow motion doesn't make you look faster
- **Fair:** a word that an explosion takes from you is not a missed word
- **Share score [Changed]:** makes a PNG of the whole score board, with the name of the game and its address on it. **Share** hands the picture and a text with the link to your apps, where the browser can do that. **WhatsApp** and **X** open a post with the text and the link in it, and the picture waits on the clipboard. You can also copy the picture, copy the text, or save the picture

### 7.7 Choices made while building [Added]

Change any of these. Most are one number in `src/config/tuning.ts`.

- **The pace comes from a simulated typist** that hesitates, makes mistakes, reloads, and gets slower in a crowd.
- **New faces:** a new type comes when nobody else is around, and gets 5 seconds before the next zombie. At least 3 kills lie between two new types.
- **Empty platform:** the next zombie then comes within 1.2 seconds, so fast typists never wait.
- **Masters:** The Conductor hurries to 9 metres, so you don't wait for him.
- **How many rounds [Changed]:** 90, 135 and 63, three times as many as before, and the reload comes as late as it can. It used to interrupt the shooting far too often: at 80 words per minute the sniper rifle was reloaded 6 times a minute in the middle of a fight, a quarter of the time. Now it is 1.6 times, and 6% of the time. The game is as hard as before.
- **The Hive waits for your magazine:** when it rears up over the barricade, a finished word holds it back even while the gun is being reloaded.
- **The Hive needs room:** zombies in its way step aside.
- **The Conductor's sentences:** there are 18, all in the style of station announcements. With the spaces they are about a sixth longer.
- **Marks above a word:** one small diamond for each word still to come.
- **Power-ups:** the first can come after 10 kills, then one every 26 to 44 seconds, but only while at least 3 zombies are there. The canister hangs from the ceiling for 12 seconds, and its own word also scores. A Bloater's burst and the chain laser work on masters too.
- **Words that vanish:** when a burst or the chain laser removes the word you are typing, the letters you still type for 0.8 seconds don't count as typos.
- **Personal best:** kept separately for Easy, Normal and Hard, on this computer. Phase 9 moves it to the database.
- **Difficulty** is in the settings. A change counts from the next run.
- **New types load while you play:** they are prepared out of sight, so the game doesn't freeze when they step out of the tunnel.
- **Until phase 8:** a broken helmet simply disappears.

### Done when

- [x] A full run works from level 1 to death
- [x] Automated tests cover scoring, combo, levels, magazines, targeting and word selection
- [x] A simulated run of 500 kills never shows two words with the same first letter
- [x] A 40 WPM typist usually reaches level 6 on Normal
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

- **The Conductor:** its lamp shatters, every light in the station surges and dies, and the ground begins to shake violently. The dead body trembles, stumbles towards the free track, and is swept away by the middle of a passing train: see 8.4.
- **The Hive:** it loses its bodies one at a time, each a head or an upper half, which fly off and stay on the floor. With the last word everything seizes up and swells, and then it bursts: a blast of blood that runs over the floor, up the pillars and walls and onto your visor. What is left lies flat and still.

Both play in slow motion, with the camera moving in closer and nothing able to hurt you: about 8 seconds for The Conductor, until the train has taken the body away, and 4.6 for The Hive.

### 8.4 The train

Only the death of The Conductor calls it.

All of it plays in slow motion. The times are your own seconds, for a Conductor who dies in the middle of the platform at 8 metres:

| Time | What happens |
|---|---|
| 0 s | **The ground shakes.** The picture jolts, plaster and dust fall, lamps, cables and signs swing, bins and crates hop, and the barricade rattles. The lamps burn brighter and brighter, and go out for a moment |
| 0 to 4 s | **The dead body can't stay in one place.** Shock after shock runs through it. Its arms fly about, it stumbles, drops to its knees and is thrown up again, always a little closer to the track |
| About 2.5 s | **The train and the blue wave arrive together,** from behind you, at 100 kilometres per hour. The lamps fail, and only their light is left |
| About 5.5 s | **The middle of the train strikes the body** as it topples against the carriages. This is the slowest moment. Its shoulders are torn away first and its legs swing after them, with sparks, lightning and blood |
| Until 8 s | It is dragged along the side of the train and vanishes in the tunnel. The lamps come back, and time runs normally again |
| About 9 s | Two red lamps grow smaller in the dark, and the ground is quiet |

- **The blue electric wave** lies around all five carriages like a second skin. It has ragged crests along the roof, bright lines that swing along the sides, and veins of lightning that crawl over everything. It flutters more towards the end, rolls ahead of the front like the wave in front of a ship, and washes over the edge of the platform. Lightning jumps from it to the floor, the columns, the ceiling and the body.
- **Five carriages, brightly lit and packed.** At every window and door zombies press their hands and faces against the glass, hammer on it and slide down it. You see them through the blue light. Nobody ever gets out: the places are worked out so that no hand can reach through, and a test checks each one.
- **It lights up the station:** the blue light and the windows run along the floor, the columns and the ceiling, are mirrored in the puddles, and shine on the zombies on the platform.
- **You hear it coming:** a growl deep in the ground, cracks in the walls and rattling steel, then a blow of air, the hum and crackle of a broken power line, a horn that sinks in pitch as it goes by, wheels on the rail joints, fists on glass, and 30 voices screaming.
- **The old train** still stands behind it, and zombies still come from there.
- **You, the camera and the walkway** are where they always were.
- **With less flashing and less camera movement** the lamps stay on, there is no lightning, the wave and the train are much darker, and the picture hardly shakes.

### 8.5 Special moments [Added]

- **Close call:** shooting a zombie within 2 metres of the barricade triggers a half-second of slow motion.
- **Multi-kill:** three kills within 2 seconds makes the lights pulse.

Slow motion never delays or drops your typing.

### 8.6 Gore and speed limits

- **Full:** blood, detached parts, burn wounds
- **Reduced:** no blood or torn-off limbs, and zombies turn to ash. A helmet still flies off, since that is only steel
- Switch between them in the settings under **Blood and gore**, also in the middle of a run
- At most 14 bodies remain at once, with the oldest removed first

### 8.7 Choices made while building [Added]

- **Every drop is different:** blood, acid and water break up into fine and heavy drops that don't all leave at once. First the word flares up on the skull, then the blood follows.
- **Slow motion has a pause:** after a close call the next one waits 3 seconds. Otherwise a crowd at the barricade would slow everything down for good.
- **The Brute kneels for 2.3 seconds** before its last word. It can't hurt you while it is down, so that is your chance.
- **The Conductor leaves no body.** The train takes it along.
- **The train goes the other way** than the old one once did: it comes from behind you and leaves into the tunnel, so you see the body being hit and carried off.
- **The body gets there on its own feet.** Nothing pulls it through the air. The train waits until the body can be at the edge, so one that dies further from the track gives you a little more time.
- **While time is slow nothing can hurt you,** and you can type on. The camera only stays on the body for as long as you leave the other words alone.
- **Two Conductors who die together** get one train. If the second dies while it is still passing, one of its last carriages takes it along, or another train comes.
- **No stutter when the lights go out:** the wide glow around the words cost a twentieth of a second over a crowd. It is drawn in a simpler way now.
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

### 9.1 Setup [Changed]

| Part | Choice |
|---|---|
| Database | Cloudflare D1, with an empty one of its own on your computer for trying things out |
| Accounts | Clerk. Cloudflare has no product for the accounts of players |
| Game and API | One Cloudflare Worker. It hands out the game's files and answers its questions, under one address |
| Bot protection | Cloudflare Turnstile, built into Clerk's form |
| Saving on your computer | The browser's built-in database (IndexedDB) |
| While building **[Added]** | The same Worker on your own computer, with its own database: `npm run migrate` once, `npm run build`, then `npm run server` |

The game never talks to the database directly. Everything goes through the API, and the database has no password at all: only the Worker can reach it. Signing in happens in Clerk's own form, so a player's password never passes through the game.

### 9.2 Players and accounts [Changed]

- **Playing needs no account.** Runs and personal bests stay in the browser.
- **To join the leaderboards you sign in,** with Google or with email and password. The runs already played in that browser come along.
- A new email address is confirmed with a code of six digits before the account works.
- **Your player** shows only what is needed: nickname, account and deleting the account. **Manage account** opens Clerk's page for email address, password, Google, and the devices you are signed in on.
- **Forgotten password:** a code by email, then a new password. You can choose to sign out everywhere else with it.
- Signing out sends what is still waiting first, then clears the scores from that browser, so the next person starts fresh.
- Nicknames are 3 to 16 characters and filtered for offensive words. Leaving the page saves the one you have written, with **Done** as well as with Escape. If it can't be used, **Done** stays and says why.
- The transfer code is gone. The account does its job.

### 9.3 What is stored

| Table | Contents |
|---|---|
| **players** | ID, the account it belongs to, nickname, date created |
| **runs** | ID, player, score, kills, WPM, accuracy, best combo, level reached, duration, difficulty, missed letters, game version, date |
| **settings** | Player, chosen settings, last updated |
| **bests** | Player, difficulty, week or all time, the run it comes from. Written together with the run, so a leaderboard reads 100 rows and not every run there is |

Clerk keeps the accounts and sign-ins: email address, name and picture from Google if you used it, encrypted password.

### 9.4 How sync works

1. A finished run is saved on your computer first.
2. The results screen appears immediately.
3. The run uploads in the background.
4. If you're offline, it waits and retries when you reconnect.
5. Each run has a unique ID, so a retry never creates a duplicate.
6. If settings differ between computers, the most recent change wins.

A small icon in the menu shows **Synced**, **Waiting** or **Offline**, once you are signed in. Without an account nothing is uploaded at all, and nobody ever waits for the server during play.

### 9.5 Leaderboards

- All-time and weekly, separate for Easy, Normal and Hard
- Top 100, plus your own position
- One entry per player: their best run
- The week starts on Monday at 00:00 UTC
- Only players with a nickname are listed. Without one, you see your own position but nobody else does

### 9.6 Security and privacy

- The server rejects impossible results, such as a score too high for the kills or time
- Limits on how often one player can submit. Clerk has its own for signing in
- **Turnstile guards the accounts and nothing else [Changed].** It is part of Clerk's form, mostly without anybody noticing. Whoever only plays, or reads the leaderboards, never loads Clerk or Turnstile
- Every question about your account carries a signed proof from Clerk of who you are. It is good for one minute, and only from the game's own address
- The published game tells browsers to run nothing but its own code, Clerk's form and Turnstile. The few lines inside the page itself only run because their fingerprint is on that list
- The database can be set back to any minute of the last 7 days
- **Delete account** removes the account, nickname, runs and settings
- A page about [what is stored](public/privacy.html)

**Honest limit:** these checks stop casual cheating. No browser game can fully prevent a determined cheater.

### 9.7 Choices made while building [Added]

- **Speed and accuracy are worked out on the server** from the letters typed, so nobody can simply claim them.
- **The limits for a believable score come from the game's own rules.** A test plays 45 runs with five kinds of typists, from beginner to 260 words per minute without a mistake, and all of them have to be accepted.
- **Limits:** 100 requests a minute from one address, and 400 runs a day for one player. Runs above that stay on the computer and are sent later.
- **Graphics quality is not synced.** It belongs to the computer. All other settings move with you.
- **Failed attempts repeat** after 10 seconds, then with longer and longer pauses of up to 5 minutes, and at once when the connection returns.
- **Results from before this phase** stay as personal bests in the browser they were made in. They have no run behind them, so they can't go online.
- **Runs with developer options** (no damage, skipped level, no zombies) are never saved.
- **The word filter** knows English only. It also catches words spelled with numbers or gaps.
- Leaderboards are a plain table for now. The departure-board look comes in phase 10.

### 9.8 Going online [Changed]

| Step | Command |
|---|---|
| Change the tables on your own computer | `npm run migrate` |
| Change the tables of the published game | `npx wrangler d1 migrations apply typeshoot --remote` |
| Publish the game | `npm run deploy` |

Secrets are stored at Cloudflare, never in the project. `.env.local` holds only those for trying things out, and Git ignores it. The publishable key of the published game is no secret and stands in `src/data/account.ts`. The address in it also has to be in `public/_headers`; a test watches over that.

### Done when

- [x] A run played offline appears online after reconnecting, exactly once
- [x] The game is fully playable with the server switched off
- [x] Signing in restores progress in a different browser
- [x] Fake or impossible scores are rejected in tests
- [x] No secret keys appear in the published game files
- [x] With the scores in D1 and Clerk's own form: new account, code, password, forgotten password, Google, signing out and deleting, tried on this computer against a stand-in for Clerk's server
- [ ] The same on the published game, with a real Clerk application

Still open, needs you:

- [ ] A domain of your own for the game. Clerk needs it for a published game
- [ ] Your own Google sign-in (an OAuth client from Google). Clerk needs that for a published game too
- [ ] Moving the players and runs from Neon, on the day of the change
- [ ] An address for questions on the privacy page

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
| Loading | A ride through a dark tunnel towards a light, with a line that shows how far it is. The ride keeps its own steady pace, however unevenly the game loads |
| Title | The live station, with zombies shifting in the fog. The name on one line at the top, below it **Master your typing. One zombie at a time.**, the options at the bottom left, and what each key does in one line each down the right side. **How to play** comes first, then **Start the game**, which is already chosen, so Enter starts |
| Introduction | Played in the station itself, see below **[Added]** |
| Pause | Frozen, blurred scene, with all the keys down the right side. **Resume**, **Settings** and **Main menu** |
| Settings | In the middle, two columns, with instant preview: the station stays in view and every change shows at once |
| Results | The score counts up, then the report on your typing appears (7.6), with **Enter** to restart at any moment |
| Leaderboard | Styled as an old station departure board, whose letters flip over **[Added]** |
| Credits | Everyone whose work is in the game, with links. Their licences ask for it **[Added]** |
| Phone or tablet | Says that you need a keyboard, shows the game for a few seconds in a loop, and sends the address to your computer. Nothing else is loaded until you say that you have a keyboard **[Added]** |

Every menu works with the keyboard alone, and with the mouse wheel.

**The introduction [Added].** Most testers didn't understand what to do, so the station shows it, before the first run on a computer and any time with **How to play** on the title. You play it: one short line at the top says what to do, and the next step comes when you have done it. It takes less than a minute.

| Step | What you do |
|---|---|
| 1 | Type the word on its head |
| 2 | Two at once: the first letter picks one |
| 3 | A Spitter spits: step aside with the arrow keys |
| 4 | It spits again: type the yellow word for the shield, then shoot it |
| 5 | Take another gun |
| 6 | Five hits and you are dead |

- **Nothing can hurt you,** nobody comes closer than 4 metres, and every step waits as long as you need
- **A mistake is explained:** the wrong first letter, a wrong letter in the word, not out of the strip in time, too slow for the shield
- **No cut:** after the last step the first level begins, with you in the same place and the dead still on the floor
- **Enter skips it**
- **In a run, something new is explained once,** in one line, when you meet it for the first time: the Conductor's spaces and his lamp, the heads of the Hive, the leap of a Brute, and a canister

Wherever somebody shares the address, a picture, the name and one sentence about the game appear with it **[Added]**.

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

- **The score [Changed]:** composed for this game, and played by real instruments. It uses 62 recordings of single notes from two public domain libraries, VSCO 2 and VCSL (listed in CREDITS.md). `tools/score/compose.py` tunes them, puts them in a hall and mixes them into nine loops and one single blow. All share one tempo and one key, so they fit on top of each other
- **It follows the danger:** calm it is as loud as the old music. Surrounded it is about 4 decibels louder, with trembling violins, low brass and big drums. The shots always stay in front
- **Masters:** a blow of gong and brass when one appears. The Conductor has the rhythm of a train that can't be stopped, with a bell and screaming brakes. The Hive has neighbouring notes that never agree. The menus have an empty station at night
- **Ambience:** dripping water, a draught, humming lamps, distant trains, and now and then a creak or a door far away
- **Holding its breath [Changed]:** music and station step back for 1.6 seconds before a master appears. They used to fall silent, which sounded like a fault
- **Sound that doesn't drop out [Added]:** in the later levels the sound broke off when much happened at once. The computer had more sound to work out than it could: when the Conductor died and the train came, 2.1 seconds were missing within 4. Now every sound is made shortly before it is heard, the quietest ones are left out in a crowd, and a computer that still can't keep up gets fewer of them. In the same scene nothing is missing any more. If the browser or another program stops the sound, it comes back with the next key
- **No dull sound at the end [Changed]:** with one or two health left everything used to sound as if under water, for as long as you lived. Now that is only so for a moment after a hit

### 10.4 Settings

| Group | Settings |
|---|---|
| Game | Difficulty, full screen |
| Picture | Graphics quality, field of view |
| Sound | Volume for effects, music and ambience |
| Words | Size, easy-reading font, with an example |
| Comfort | Blood and gore, less flashing, less camera movement |

- **Graphics quality is chosen automatically.** The game looks at the graphics chip, starts, and then measures all the time how long the graphics card needs for a picture. With enough room it goes up a level, when it gets tight it goes down. Between the levels it makes the picture a little sharper or softer, so you hardly notice. It remembers what was too much. The settings show which level is on now, and you can still choose one by hand
- **Less flashing** keeps every lamp steady, makes the light of shots far weaker, and lets light and dark change slowly. In a test with every gun, the part of the picture that changes quickly shrank by a third to a half. It is a help, not a guarantee: that is why the warning stays
- **A gore and flashing-lights warning** appears once, before the introduction, with the three comfort settings right there

### 10.5 Performance

Measured on this computer (28 and 29 December 2026) at 1920 × 1080 with ten zombies, the most there can be:

| Target | Value | Measured |
|---|---|---|
| Mid-range gaming laptop, Medium, 1080p | 60 frames per second | 102 (RTX 4050) |
| Laptop without a graphics card, Low | 30 frames per second | 34 (Intel UHD). It was 11 before this phase. With The Hive among the crowd 21, and 27 to 29 while it kills you |
| Download before first play | Under 80 MB | 31 MB until the start page, 35 until you play, and 9 more while you play |
| Time until the title, without the download | | 2 to 3.5 seconds on the first visit, 1.6 after that. It was 11.7 and 4.9. Without a graphics card 3.2 and 2.0 |
| The train with everybody on board | Not noticeable | With nine zombies on the platform: 7.6 instead of 7.4 thousandths of a second per picture (RTX 4050, High, 1280 × 720). On the Intel UHD on Low it drops from 29 to 25 pictures a second while the train passes |
| The blue wall with poison on it | Not noticeable | 0.5 to 1.5 thousandths of a second more per picture (RTX 4050, High), 2 to 4 (Intel UHD, Low) |
| Standing still during the opening | Not noticeable | 0.7 seconds in total on the first visit, the longest 0.15. It was 6.8 and 2.7. After that 0.1 in total |
| Browsers | Current Chrome, Edge and Firefox | Edge. Chrome is built on the same engine. **Firefox isn't tested yet:** it isn't installed here |

**Broken connections [Added]:** a file that is lost on its way is asked for again, up to three times. Only then the game says that it could not load, and offers to try again.

**While a new version spreads [Added]:** for a minute or two after an update, some of Cloudflare's servers have the new files and some don't. A page that gets its style or program from the wrong one used to appear as plain text and buttons. Now it stays dark and loads itself again, after 1 second and then later each time, for up to two minutes.

The start page only waits for what it shows. The guns, the other zombies, the masters and the music come in the background. If you press **Start the game** before your gun is ready, the button says so and the run begins by itself.

### 10.6 Final testing and release

- [x] Full runs on Low, Medium and High, each with all ten types, death, results and restart. A script played them at four times the speed and skipped ahead in the kill count
- [x] A 30-minute session: two full runs and most of a third, about 500 kills, no errors. It stayed between 74 and 124 frames per second, memory stayed at 19 to 26 MB, and nothing keeps piling up. The only stutters (21 frames slower than a tenth of a second) came in the first 6 minutes, while other tests ran on the same computer
- [x] Slow, average and fast typists on every difficulty: see the table
- [ ] A full run in Firefox
- [x] Publishing to a web address: https://typeshooter.doddlesoft.workers.dev. The old one, typeshoot.doddlesoft.workers.dev, sends people there

The middle result of eleven simulated runs each, with the sniper rifle, measured again since The Conductor walks up to you:

| Words per minute | Easy | Normal | Hard |
|---|---|---|---|
| 20 | Level 4, 48 kills, 5.5 min | Level 3, 33 kills, 2.8 min | Level 3, 31 kills, 3.1 min |
| 40 | Level 7, 103 kills, 11.4 min | Level 6, 84 kills, 7.9 min | Level 5, 68 kills, 5.5 min |
| 60 | Level 9, 163 kills, 16.7 min | Level 7, 118 kills, 10.5 min | Level 7, 106 kills, 8.0 min |
| 80 | Level 11, 231 kills, 22.8 min | Level 9, 167 kills, 13.6 min | Level 8, 134 kills, 9.4 min |
| 100 | Level 12, 281 kills, 25.8 min | Level 11, 226 kills, 18.3 min | Level 9, 174 kills, 12.5 min |

Faster typing always gets you further. With the other two guns the results were much the same before that change: at 60 words per minute on Normal, level 7 with 115 kills (laser rifle) and 118 (pistol).

Alone with The Conductor, 40 simulated fights each: he reached almost everybody who types 10 words per minute (38 of 40), 8 of 40 at 15, and hardly anybody from 20 on. In a run his crowd makes it harder.

### 10.7 Choices made while building [Added]

- **Low draws fewer pixels:** at most 0.75 million, enlarged to your screen. The words and the display always stay at full sharpness. A computer that starts on Low also loads pictures of half the size
- **No silence on pause:** the score goes on, calm and dull, as if behind a door. Everything is silent when the window is in the background
- **Browsers only allow sound after your first key or click,** so the title is silent until then
- **The opening is drawn by a separate part of the browser,** which nothing else can hold up. The graphics card gets its work in small bites meanwhile
- **Your old choice of graphics was reset once.** Automatic can do more now than when you chose Low by hand, so everybody starts with it again. What you choose from now on stays
- **What metal reflects comes from a file:** a photograph of the station, taken in the game. Taking it at every start cost a second or more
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
| 6 | Do players need accounts? | **Decided:** not to play. To join the leaderboards, with Google or email | | Phase 9 |
| 7 | Final name? | TypeShooter | Your choice | Before it is published |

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
- [ ] All levels feel fair (the simulated typists say so, your own hands decide)
- [x] The fifth hit always ends the run
- [x] Every word is readable when it needs typing
- [x] Performance targets are met (Firefox still to be tested. Without a graphics card it drops below 30 while The Hive is there)
- [x] Scores sync correctly and offline play works
- [ ] Every model, texture and sound is licensed and credited (all are credited in the game. One is open: the laser rifle is fan art of a design from the Fallout games, so its artist's licence may not be enough. Not decided yet)

## C4. After version 1 [Added]

- Zombies that target the letters you miss most
- Daily challenge with the same words for everyone
- Gun skins unlocked by milestones
- More locations
- Custom word lists

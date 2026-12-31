import './ui/style.css';
import { hasSettings, loadSettings, rememberWarning, saveSettings, tidy, wasWarned } from './config/settings';
import { knows, learn } from './config/learned';
import { DEATH } from './config/tuning';
import { Simulation } from './core/simulation';
import { StateMachine } from './core/state';
import { Training } from './core/training';
import { Account } from './data/account';
import { takeDown } from './data/record';
import { talkTo } from './data/server';
import { openStorage } from './data/storage';
import { Sync } from './data/sync';
import { clearBests, mergeBests, recordScore } from './score/bestScore';
import { WEAPON_KINDS } from './config/weapons';
import { listenToKeyboard, listenToMouse, listenToScopeButton, listenToWheel } from './typing/input';
import { enterFullScreen, leaveFullScreen } from './ui/fullScreen';
import { Hud } from './ui/hud';
import { askForKeyboard, isHandheld } from './ui/noKeyboard';
import { Screens } from './ui/screens';
import { showStatus } from './ui/onlineScreens';
import { AccountLayer } from './ui/accountLayer';
import { TROUBLE } from './ui/parts';
import { TitleShow } from './world/titleShow';
import { graphicsChip, guessQuality, rememberQuality, rememberedQuality } from './world/chip';
import { View } from './world/view';

// The address also works without encryption, but signing in doesn't.
if (location.protocol === 'http:' && /[a-z]\.[a-z]+$/.test(location.hostname)) location.replace(location.href.replace('http:', 'https:'));

if (isHandheld()) await askForKeyboard();

/** Longest slice of time simulated at once, so a slow frame never skips through a rule. */
const MAX_STEP = 1 / 60;
/** Time beyond this in one frame is dropped, for example after the computer sleeps. */
const MAX_FRAME = 0.1;

const titleShow = new TitleShow();
let sim: Simulation = titleShow;
/** Highest score before this run. */
let best = 0;
/** Developer option: 0 freezes the game, 1 is normal. */
const pace = { speed: 1 };
let dyingFor = 0;
const customised = hasSettings();
const settings = loadSettings();
const chip = graphicsChip();
const known = rememberedQuality(chip);
const view = new View(document.getElementById('view') as HTMLCanvasElement, settings.quality === 'auto' ? (known.quality ?? guessQuality(chip)) : settings.quality, known.tooMuch);
view.onComplete = () => {
  // Whoever has opened a page in the meantime has changed their mind.
  if (eager && machine.current === 'title' && !screens.pageOpen) machine.go('playing');
};
view.onQuality = (quality, tooMuch) => rememberQuality(chip, quality, tooMuch);
const hud = new Hud();
let filled = settings.fullScreen;
const account = new Account();
const accountLayer = new AccountLayer(account, document.getElementById('screen')!);
const sync = new Sync({
  storage: await openStorage(),
  // Whoever only plays never meets Clerk, not even to look at the leaderboards.
  ask: talkTo((address, options) => fetch(address, options), async () => (sync.account || account.awake ? account.proof() : null)),
  signOut: () => account.signOut(),
  // The graphics quality belongs to this computer, not to you.
  readSettings: () => ({ ...settings, quality: undefined }),
  applySettings: (chosen) => {
    Object.assign(settings, tidy({ ...settings, ...chosen, quality: settings.quality }));
    // Going to full screen needs a click, so that waits for the next run.
    filled = settings.fullScreen;
    useSettings();
  },
  mergeBests,
  clearBests,
});
sync.onChange = () => {
  showStatus(sync);
  hud.showPlayer(sync.nickname, sync.tag);
};
addEventListener('online', () => void sync.sync(true));
account.onChange = async (user) => {
  if (user === (sync.account?.id ?? null)) return;
  accountLayer.close();
  if (user === null) {
    await sync.sync(true);
    if (screens.playerOpen) screens.openPlayer(TROUBLE.out, true);
    return;
  }
  const arrived = await sync.arrive();
  if (!screens.playerOpen) return;
  screens.openPlayer(!arrived ? TROUBLE.offline : sync.nickname ? `Welcome back, ${sync.nickname}.` : 'You are in. Choose a nickname to appear on the leaderboards.', !arrived);
};
const screens = new Screens({
  settings,
  online: { sync, account: accountLayer },
  onContinue: proceed,
  onTeach: () => {
    teach = true;
    proceed();
  },
  onLeave: () => machine.go('title'),
  onSettings: (key) => {
    if (settings.fullScreen !== filled) {
      filled = settings.fullScreen;
      void (filled ? enterFullScreen() : leaveFullScreen());
    }
    useSettings();
    sync.settingsChanged();
    // So you hear how loud it is now.
    if (key === 'volume') view.sound.play((s) => s.menu(true));
  },
  quality: () => ({ now: view.currentQuality, lean: view.lean }),
  sound: (what) => view.sound.play(what),
});

/** Whatever goes wrong here, the results still appear. */
async function keepRun(): Promise<void> {
  try {
    const run = takeDown(sim);
    if (run) await sync.add(run);
  } catch (error) {
    console.error(error);
  }
}

function useSettings(): void {
  saveSettings(settings);
  view.applySettings(settings);
  sim.bodiesStay = settings.gore === 'full';
  document.documentElement.style.setProperty('--text', `${settings.textSize}`);
}
document.documentElement.style.setProperty('--text', `${settings.textSize}`);

/** You have asked for the introduction. Before your first run it comes by itself. */
let teach = false;

function begin(training: boolean): void {
  sim = new (training ? Training : Simulation)(Math.random, { difficulty: settings.difficulty, ready: (kind) => view.has(kind), weapon: view.weapon.kind });
  sim.bodiesStay = settings.gore === 'full';
  dyingFor = 0;
}

/** The first run follows the introduction without a cut: you stand where you stood, and the dead still lie there. */
function graduate(): void {
  learn('training');
  const { player, bodies, moveDirection } = sim;
  begin(false);
  Object.assign(sim.player, player);
  Object.assign(sim, { bodies, moveDirection });
}

const machine = new StateMachine((next, previous) => {
  if (next === 'playing' && previous !== 'paused') {
    begin(teach || !knows('training'));
    teach = false;
    view.reset();
  } else if (next === 'title' && previous !== 'loading') {
    sim = titleShow;
    view.reset();
  }
  keyboard.reset();
  view.idle = next !== 'playing' && next !== 'dying';
  if (next === 'results') {
    view.finishDying();
    best = recordScore(sim.difficulty, sim.score.points);
    void keepRun();
  }
  // The internet never disturbs a run.
  sync.hold(next === 'playing' || next === 'paused' || next === 'dying');
  // At the end nobody has touched a key yet, so the browser may still keep it silent.
  if (next !== 'title') view.sound.wake();
  hud.visible = next === 'playing' || next === 'paused';
  if (next === 'playing') hud.showWeapon(view.weapon.kind, previous === 'paused' || sim instanceof Training ? 1.5 : 6);
  // While you play, the crosshair takes the place of the mouse pointer.
  document.body.classList.toggle('aiming', next === 'playing' || next === 'dying');
  screens.show(next, sim, best);
});

const keyboard = listenToKeyboard({
  letter: (letter, at) => {
    if (machine.current !== 'playing') return false;
    // Measured to the millisecond, however many pictures there are per second.
    sim.typeLetter(letter, Math.min(MAX_FRAME, Math.max(-MAX_FRAME, (at - last) / 1000)));
    handleEvents();
    return true;
  },
  release: () => machine.current === 'playing' && sim.releaseTarget(),
  pause: () => {
    if (!accountLayer.close() && !screens.closePage()) machine.go(machine.current === 'paused' ? 'playing' : 'paused');
  },
  // Letters never skip your death: whoever dies is often still typing.
  confirm: () => {
    if (machine.current === 'dying') return void (dyingFor >= DEATH.skipAfter && machine.go('results'));
    if (machine.current === 'playing') return void (sim instanceof Training && graduate());
    // On top of a menu, only the buttons that are there count.
    if (!screens.pageOpen) proceed();
  },
  direction: (direction) => {
    sim.moveDirection = machine.current === 'playing' ? direction : 0;
  },
  scope,
  weapon: changeWeapon,
  pick: (index) => {
    const kind = WEAPON_KINDS[index];
    if (kind && machine.current === 'playing') view.takeWeapon(kind);
    drawn();
  },
  weaponsShown: (shown) => (hud.listing = shown),
});
listenToWheel((step) => changeWeapon(step) || screens.turn(step));
listenToMouse((x, y) => view.aim.point(x, y));
listenToScopeButton(scope, () => machine.current === 'playing' || machine.current === 'dying');

function scope(up?: boolean): boolean {
  return machine.current === 'playing' && view.toggleScope(up);
}

/** You hold another gun now, each with its own magazine. */
function drawn(): void {
  hud.showWeapon(view.weapon.kind);
  if (machine.current !== 'playing') return;
  sim.takeWeapon(view.weapon.kind);
  handleEvents();
}

/** Draws the next weapon, or the one before. Returns false while you are not playing. */
function changeWeapon(step: 1 | -1): boolean {
  if (machine.current !== 'playing') return false;
  view.changeWeapon(step);
  drawn();
  return true;
}

/** You have pressed Start before everything was there. */
let eager = false;

/** Start, resume or restart, whichever fits the current screen. */
function proceed(): void {
  view.sound.wake();
  if (!wasWarned()) {
    screens.warn(() => {
      rememberWarning();
      proceed();
    });
    return;
  }
  if (settings.fullScreen) void enterFullScreen();
  if (view.complete) machine.go('playing');
  else {
    // Your gun is still being loaded, in both senses.
    eager = true;
    screens.waiting();
  }
}

function handleEvents(): void {
  for (const event of sim.takeEvents()) {
    view.handle(event);
    hud.handle(event, sim);
    if (event.type === 'death') machine.go('dying');
  }
}

addEventListener('blur', () => {
  machine.go('paused');
  view.sound.sleep();
});
addEventListener('focus', () => view.sound.wakeAgain());
// Browsers allow sound only after the first key or click.
for (const sign of ['keydown', 'pointerdown']) addEventListener(sign, () => view.sound.wake());
document.addEventListener('fullscreenchange', () => !document.fullscreenElement && machine.go('paused'));
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return view.sound.wakeAgain();
  machine.go('paused');
  view.sound.sleep();
});

let last = performance.now();
function frame(now: number): void {
  // Asked for first, so that one bad frame can never freeze the game.
  requestAnimationFrame(frame);
  const since = Math.max(0, now - last) / 1000;
  const dt = Math.min(since, MAX_FRAME) * pace.speed;
  last = now;
  const running = machine.current === 'playing' || machine.current === 'dying';
  if (machine.current === 'playing') {
    // The world may be in slow motion. Your typing never is.
    for (let left = dt; left > 1e-6; left -= MAX_STEP) {
      const step = Math.min(left, MAX_STEP);
      sim.update(step * sim.pace, step);
    }
    handleEvents();
    if (sim instanceof Training && sim.done) graduate();
  } else if (machine.current === 'dying') {
    dyingFor += dt;
    sim.update(dt * view.pace, dt);
    handleEvents();
    if (dyingFor >= DEATH.lasts) machine.go('results');
  } else if (sim === titleShow) titleShow.drift(dt);
  const world = machine.current === 'dying' ? view.pace : sim.pace;
  const paused = machine.current === 'paused';
  view.blurred = paused && !screens.clear;
  // A picture that doesn't change needn't be drawn again.
  if (!paused || !view.resting) view.render(sim, running ? dt * world : sim === titleShow ? dt : 0, paused ? 0 : dt, since);
  const { current } = machine;
  view.listen(sim, dt, current === 'playing' || current === 'paused' || current === 'dying' ? current : 'menu');
  hud.update(sim, dt);
  view.words.panels = hud.panels;
}

/** Google sends you back to an address that says after its # how it went. Clerk's form understands it. */
const returned = location.hash.startsWith('#/');

screens.loading(0);
view
  .load(settings, (done) => screens.loading(done))
  .then(() => {
    machine.go('title');
    void sync.start(customised);
    if (returned) screens.openPlayer('', false, true);
    last = performance.now();
    requestAnimationFrame(frame);
    return view.finish();
  })
  .catch((error: unknown) => {
    console.error(error);
    screens.failed();
  });

if (import.meta.env.DEV) {
  void import('./dev/devTools').then(({ startDevTools }) =>
    startDevTools({ sim: () => sim, state: () => machine.current, view, pace }),
  );
}

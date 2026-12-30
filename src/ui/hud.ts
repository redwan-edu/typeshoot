import { COMBO_COLOURS } from '../config/comboColours';
import { POWERS, STRIKES } from '../config/tuning';
import { WEAPONS, WEAPON_KINDS, type WeaponKind } from '../config/weapons';
import type { GameEvent, Simulation } from '../core/simulation';
import { Training } from '../core/training';
import { Ammo } from './ammo';
import { icon } from './icons';
import { KillFeed } from './killFeed';
import { showWord } from './letters';
import { LessonCard } from './lessonCard';
import { LevelSign } from './levelSign';
import { Radar, write } from './radar';
import { Ruler } from './ruler';
import type { Panel } from './wordLayout';

const byId = (id: string) => document.getElementById(id)!;

/**
 * The on-screen display. Everything sits at the edges, so the platform stays free: health and kills top left, you and
 * your last kills top right, weapons at the right, the radar bottom left, the ruler at the bottom, and
 * the rounds in your gun bottom right.
 */
export class Hud {
  private readonly root = byId('hud');
  private readonly health = byId('health');
  private readonly marks: HTMLElement[] = [];
  private readonly healthLeft = this.health.querySelector('b')!;
  private readonly kills = byId('kills').querySelector('b')!;
  private readonly level = byId('level');
  private readonly levelNumber = this.level.querySelector('b')!;
  private readonly levelCount = this.level.querySelector('small')!;
  private readonly levelsCleared = this.level.querySelector('em')!;
  private readonly sign = new LevelSign(byId('sign'));
  private readonly lesson = new LessonCard(byId('lesson'));
  private readonly score = byId('score');
  private readonly combo = byId('combo');
  private readonly comboLevel = this.combo.querySelector('b')!;
  private readonly power = byId('power');
  private readonly current = byId('current');
  private readonly weapons = byId('weapons');
  private readonly feed = new KillFeed(byId('feed'));
  private readonly radar = new Radar(byId('radar'));
  private readonly ruler = new Ruler(byId('ruler'));
  private readonly ammo = new Ammo(byId('ammo'));
  private weapon: WeaponKind = WEAPON_KINDS[0];
  /** How many rounds each gun has left, behind its name. Another gun is often faster than a reload. */
  private readonly rounds: HTMLElement[] = [];
  /** Seconds the names of the weapons stay on screen. */
  private listed = 0;
  private named = false;
  /** Alt is held down. */
  listing = false;
  private shownPoints = 0;
  private shownCombo = 1;
  private run: Simulation | null = null;
  /** Where the parts of the display are now, so that no word hides behind them. */
  panels: Panel[] = [];
  private readonly parts = ['vitals', 'profile', 'weapons', 'radar', 'ruler', 'ammo', 'lesson'].map(byId);

  constructor() {
    this.root.style.setProperty('--icons', `url("${import.meta.env.BASE_URL}assets/weapon/icons.webp")`);
    this.health.prepend(icon('health'));
    byId('kills').prepend(icon('skull'));
    const bar = this.health.querySelector('div')!;
    for (let i = 0; i < STRIKES.max; i++) this.marks.push(bar.appendChild(document.createElement('i')));
    WEAPON_KINDS.forEach((kind, i) => {
      const slot = document.createElement('div');
      const number = document.createElement('small');
      number.textContent = `0${i + 1}`;
      const gun = document.createElement('i');
      gun.className = 'gun';
      gun.style.setProperty('--n', `${i}`);
      const name = document.createElement('span');
      name.textContent = WEAPONS[kind].name;
      this.rounds.push(name.appendChild(document.createElement('b')));
      slot.append(number, gun, name);
      this.weapons.append(slot);
    });
    const hint = document.createElement('p');
    hint.textContent = 'Wheel or Tab';
    this.weapons.append(hint);
    this.showWeapon(this.weapon, 0);
    const watch = new ResizeObserver(this.look);
    for (const part of this.parts) watch.observe(part);
    addEventListener('resize', this.look);
  }

  /** Marks the weapon in your hands, and shows the names of all for a moment. */
  showWeapon(kind: WeaponKind, seconds = 1.5): void {
    this.listed = Math.max(this.listed, seconds);
    this.weapon = kind;
    WEAPON_KINDS.forEach((other, i) => this.weapons.children[i]!.classList.toggle('held', other === kind));
  }

  showPlayer(nickname: string | null, tag: string): void {
    write(byId('nickname'), nickname ?? 'Survivor');
    write(byId('tag'), tag);
  }

  set visible(value: boolean) {
    this.root.hidden = !value;
  }

  handle(event: GameEvent, sim: Simulation): void {
    if (!(sim instanceof Training)) this.lesson.handle(event);
    if (event.type === 'misfire') {
      this.current.classList.add('misfire');
      setTimeout(() => this.current.classList.remove('misfire'), 120);
    } else if (event.type === 'killed') this.feed.add(event, this.weapon, sim.score.combo);
    else if (event.type === 'level') this.sign.begins(event.level);
    else if (event.type === 'cleared') this.sign.cleared(event.level);
  }

  update(sim: Simulation, dt: number): void {
    if (sim !== this.run) {
      this.run = sim;
      this.feed.clear();
      this.sign.hide();
      this.lesson.clear();
      // Only what you are learning about can be seen.
      this.root.classList.toggle('training', sim instanceof Training);
    }
    this.lesson.update(sim, dt);
    const step = sim instanceof Training ? sim.step : null;
    this.health.classList.toggle('told', step === 'ready');
    const left = STRIKES.max - sim.strikes;
    this.marks.forEach((mark, i) => mark.classList.toggle('lost', i >= left));
    this.health.classList.toggle('low', left === 2);
    this.health.classList.toggle('last', left <= 1);
    write(this.healthLeft, `${left}`);
    this.health.setAttribute('aria-label', `${left} of ${STRIKES.max} health left`);
    write(this.kills, `${sim.kills}`);
    this.showLevel(sim);

    // The score counts up quickly, but always lands exactly on the real number.
    const gap = sim.score.points - this.shownPoints;
    this.shownPoints = gap < 0 ? sim.score.points : this.shownPoints + Math.min(gap, Math.ceil(gap * Math.min(1, dt * 14)));
    write(this.score, this.shownPoints.toLocaleString('en-US'));

    const { combo } = sim.score;
    this.combo.style.setProperty('--combo', COMBO_COLOURS[combo - 1]!);
    this.combo.style.setProperty('--progress', sim.score.comboProgress.toFixed(3));
    write(this.comboLevel, `x${combo}`);
    if (combo > this.shownCombo) this.comboLevel.animate([{ scale: 1.6 }, { scale: 1 }], { duration: 260, easing: 'ease-out' });
    this.shownCombo = combo;

    this.listed = Math.max(0, this.listed - dt);
    const shown = !sim.dead && (this.listing || this.listed > 0 || step === 'weapon');
    if (this.weapons.classList.toggle('shown', shown) !== this.named) {
      this.named = shown;
      this.look();
    }
    if (shown) WEAPON_KINDS.forEach((kind, i) => write(this.rounds[i]!, `${sim.guns.rounds[kind]}`));
    this.showPower(sim);
    this.radar.update(sim, dt);
    this.ruler.update(sim.player.x, sim.attack);
    this.ammo.update(sim.guns);
    this.current.classList.toggle('held', sim.holding);
    this.current.classList.toggle('busy', sim.holding && !sim.guns.ready);
    const { text = '', typed = 0 } = sim.target?.word ?? {};
    // Long sentences are made to fit.
    this.current.style.setProperty('--long', `${Math.max(18, text.length)}`);
    showWord(this.current, text, typed);
  }

  /** Only when something changes size: measuring with every picture would be slow. */
  private readonly look = (): void => {
    this.panels = [];
    for (const part of this.parts) {
      const { left, top, right, bottom } = part.getBoundingClientRect();
      if (right === left) continue;
      // The names of the weapons stick out to the left while they are shown.
      const names = part === this.weapons && this.named ? Math.max(...[...part.querySelectorAll('span')].map((name) => name.offsetWidth)) + 10 : 0;
      this.panels.push({ left: left - names, top, right, bottom });
    }
  };

  /** The level you are in, how many of it are dead, and how many levels are behind you. */
  private showLevel({ level, cleared, progress: { killed, total } }: Simulation): void {
    write(this.levelNumber, `${level}`);
    write(this.levelCount, `${killed}/${total}`);
    write(this.levelsCleared, cleared === 0 ? '' : `${cleared} cleared`);
    this.level.style.setProperty('--progress', `${killed / total}`);
  }

  /** The power-up at work and how much of it is left. */
  private showPower({ powers }: Simulation): void {
    const { power } = this;
    const frozen = powers.frozen > 0;
    power.hidden = !frozen && powers.chains === 0;
    if (power.hidden) return;
    // Both can be at work at once. Then the one that is running out matters most.
    power.dataset.power = frozen ? 'freeze' : 'chain';
    power.firstElementChild!.textContent = frozen ? 'Frozen' : `Chain laser ${powers.chains}`;
    power.style.setProperty('--left', `${frozen ? powers.frozen / POWERS.freeze.lasts : powers.chains / POWERS.chain.kills}`);
  }
}

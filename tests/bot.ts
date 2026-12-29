import { ATTACKS, PLAYER, ZOMBIES, type ZombieKind } from '../src/config/tuning';
import { Simulation, type Target, type Word } from '../src/core/simulation';
import { awkwardness } from '../src/typing/words';

export const STEP = 1 / 60;

export function seeded(seed: number): () => number {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

export interface Skill {
  /** Speed while typing a word, in words per minute. */
  wpm: number;
  /** Share of letters that are right. */
  accuracy?: number;
  /** Seconds to find and read the next word. */
  look?: number;
  /** Chance of not getting out of the way of an attack. */
  clumsy?: number;
}

/** Plays like a person: looks for the most urgent word, types it letter by letter with mistakes, and steps out of the way. */
export class Bot {
  private busy = 0.5;
  private last: Word | null = null;
  private dodge: { at: number; direction: number; until: number } | null = null;
  private readonly skill: Required<Skill>;

  constructor(private readonly sim: Simulation, private readonly random: () => number, skill: Skill) {
    this.skill = { accuracy: 0.95, look: 0.4 + 10 / skill.wpm, clumsy: 0.08, ...skill };
  }

  /** Call once before every step of the simulation. */
  play(): void {
    const { sim, skill } = this;
    this.busy -= STEP;
    this.move();
    if (this.busy > 0) return;
    const target = sim.target ?? this.mostUrgent();
    if (!target) return;
    const { word } = target;
    if (word !== this.last) {
      this.last = word;
      // The more words there are, the longer it takes to find the right one.
      this.busy = (skill.look + 0.05 * (sim.targets().length - 1)) * (0.7 + 0.6 * this.random());
      return;
    }
    const right = this.random() < skill.accuracy;
    sim.typeLetter(right ? word.text[word.typed]! : 'z' === word.text[word.typed] ? 'q' : 'z');
    this.busy += (12 / skill.wpm) * (0.7 + 0.6 * this.random()) * (0.85 + 0.5 * awkwardness(word.text) + 0.02 * Math.max(0, word.text.length - 6));
  }

  private mostUrgent(): Target | null {
    const urgency = ({ zombie }: Target) => {
      if (!zombie) return 7;
      const { speed, stopAt, attack } = ZOMBIES[zombie.kind];
      return (zombie.distance - (attack ? Math.min(stopAt, 6) : 0)) / speed + zombie.words[0]!.text.length * 0.2;
    };
    return this.sim.targets().reduce<Target | null>((best, t) => (best && urgency(best) <= urgency(t) ? best : t), null);
  }

  private move(): void {
    const { sim } = this;
    const { attack, player } = sim;
    if (attack && !this.dodge) {
      const { warning, travel } = ATTACKS[attack.kind];
      const clear = [attack.low - 0.15, attack.high + 0.15].filter((x) => Math.abs(x) <= PLAYER.halfWidth).sort((a, b) => Math.abs(a - player.x) - Math.abs(b - player.x))[0] ?? 0;
      const inside = player.x > attack.low - 0.1 && player.x < attack.high + 0.1;
      const sees = this.random() >= this.skill.clumsy;
      const direction = inside && sees ? Math.sign(clear - player.x) || 1 : 0;
      const start = sim.time + 0.35 + 0.3 * this.random();
      this.dodge = { at: start, direction, until: start + Math.abs(clear - player.x) / PLAYER.maxSpeed + 0.12 };
      // One hand leaves the letters for a moment.
      if (direction !== 0) this.busy += warning + travel > 0 ? this.dodge.until - start + 0.25 : 0;
    }
    if (this.dodge) {
      sim.moveDirection = sim.time >= this.dodge.at && sim.time < this.dodge.until ? this.dodge.direction : 0;
      if (!attack && sim.time >= this.dodge.until) this.dodge = null;
      return;
    }
    // Everyone left is behind a pillar: slide until someone can be seen.
    const hidden = sim.zombies.length > 0 && sim.targets().length === 0 && sim.blackout === 0 && sim.zombies.some((z) => z.doing.name !== 'entering' && z.distance < (ZOMBIES[z.kind].wordsFrom ?? 99));
    sim.moveDirection = hidden ? (sim.moveDirection || (player.x > 0 ? -1 : 1)) * (Math.abs(player.x) >= PLAYER.halfWidth ? -1 : 1) : 0;
  }
}

/** Plays a run that cannot be lost, and tells what arrived when. */
export function watch(seed: number, until: number, each?: (sim: Simulation) => void) {
  const sim = new Simulation(seeded(seed * 7919));
  sim.damageOff = true;
  const bot = new Bot(sim, seeded(seed * 31), { wpm: 110, accuracy: 0.97 });
  const seen: { kind: ZombieKind; id: number; time: number; kills: number }[] = [];
  let last = 0;
  while (sim.kills < until && sim.time < 3000) {
    bot.play();
    sim.update(STEP);
    each?.(sim);
    for (const z of sim.zombies) if (z.id > last) seen.push({ kind: z.kind, id: z.id, time: sim.time, kills: sim.kills }), (last = z.id);
  }
  return { sim, seen };
}

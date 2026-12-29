import { WEAPONS, WEAPON_KINDS, type WeaponKind } from '../config/weapons';

/** What is left in your three guns, and the reload of the one in your hands. */
export class Magazines {
  /** Rounds left in each. */
  readonly rounds: Record<WeaponKind, number>;
  /** Seconds since the reload began, or null while the gun can shoot. */
  reloading: number | null = null;

  constructor(public kind: WeaponKind) {
    this.rounds = Object.fromEntries(WEAPON_KINDS.map((each) => [each, WEAPONS[each].rounds])) as Record<WeaponKind, number>;
  }

  get left(): number {
    return this.rounds[this.kind];
  }

  get holds(): number {
    return WEAPONS[this.kind].rounds;
  }

  get ready(): boolean {
    return this.reloading === null && this.left > 0;
  }

  /** At most this share of a full magazine is left. */
  isDown(to: number): boolean {
    return this.left <= this.holds * to;
  }

  /** Uses up one round. */
  spend(): void {
    this.rounds[this.kind]--;
  }

  /** Changes the magazine. Returns false when that is going on already, or the gun is still full. */
  reload(): boolean {
    if (this.reloading !== null || this.left === this.holds) return false;
    this.reloading = 0;
    return true;
  }

  /** You put this gun away and draw another. A reload that isn't finished is lost: the gun keeps what it had. */
  take(kind: WeaponKind): boolean {
    if (kind === this.kind) return false;
    this.kind = kind;
    this.reloading = null;
    return true;
  }

  /** There is a moment to spare: this gun gets a new magazine, unless it is still full. The others get theirs unseen. */
  fillUp(): boolean {
    for (const kind of WEAPON_KINDS) if (kind !== this.kind) this.rounds[kind] = WEAPONS[kind].rounds;
    return this.reload();
  }

  /** Returns true at the moment the gun can shoot again. */
  update(dt: number): boolean {
    if (this.reloading === null) return false;
    this.reloading += dt;
    if (this.reloading < WEAPONS[this.kind].reload) return false;
    this.reloading = null;
    this.rounds[this.kind] = this.holds;
    return true;
  }
}

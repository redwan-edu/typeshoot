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

  /** Uses up one round. Returns true when it was the last: then the reload begins by itself. */
  spend(): boolean {
    this.rounds[this.kind]--;
    if (this.left > 0) return false;
    this.reloading = 0;
    return true;
  }

  /** You put this gun away and draw another. A reload that isn't finished starts again when you come back. */
  take(kind: WeaponKind): boolean {
    if (kind === this.kind) return false;
    this.kind = kind;
    this.reloading = this.left > 0 ? null : 0;
    return this.reloading !== null;
  }

  /** There is a moment to spare: this gun gets a new magazine, unless it is still full. The others get theirs unseen. */
  fillUp(): boolean {
    for (const kind of WEAPON_KINDS) if (kind !== this.kind) this.rounds[kind] = WEAPONS[kind].rounds;
    if (this.reloading !== null || this.left === this.holds) return false;
    this.reloading = 0;
    return true;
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

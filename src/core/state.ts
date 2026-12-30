export type GameState = 'loading' | 'title' | 'playing' | 'paused' | 'dying' | 'results';

const ALLOWED: Record<GameState, readonly GameState[]> = {
  loading: ['title'],
  title: ['playing'],
  playing: ['paused', 'dying'],
  paused: ['playing', 'title'],
  dying: ['results'],
  results: ['playing', 'title'],
};

export class StateMachine {
  private state: GameState = 'loading';

  constructor(private readonly onChange: (next: GameState, previous: GameState) => void) {}

  get current(): GameState {
    return this.state;
  }

  /** Moves to `next` if the flow allows it. Returns whether it moved. */
  go(next: GameState): boolean {
    if (!ALLOWED[this.state].includes(next)) return false;
    const previous = this.state;
    this.state = next;
    this.onChange(next, previous);
    return true;
  }
}

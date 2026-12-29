/** The large letters in the middle when a level begins, and when it is cleared. */
export class LevelSign {
  constructor(private readonly root: HTMLElement) {}

  begins(level: number): void {
    this.show(`Level ${level}`, 'begins');
  }

  cleared(level: number): void {
    this.show(`Level ${level} cleared`, 'cleared');
  }

  hide(): void {
    this.root.hidden = true;
  }

  private show(text: string, look: 'begins' | 'cleared'): void {
    const title = document.createElement('strong');
    title.textContent = text;
    this.root.replaceChildren(title);
    this.root.className = look;
    // Hidden for a moment, so that the movement starts again.
    this.root.hidden = true;
    void this.root.offsetWidth;
    this.root.hidden = false;
  }
}

interface KeyboardLock {
  lock?(keys: string[]): Promise<void>;
  unlock?(): void;
}

/**
 * Fills the whole screen. In Chrome and Edge the game then also gets Alt+Tab, which Windows would otherwise keep for
 * itself. Must be called from a key press or click.
 */
export async function enterFullScreen(): Promise<void> {
  const page = document.documentElement;
  if (!page.requestFullscreen) return;
  try {
    if (!document.fullscreenElement) await page.requestFullscreen({ navigationUI: 'hide' });
    // Escape still pauses the game. Holding it leaves the full screen.
    await (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard?.lock?.(['AltLeft', 'AltRight', 'Tab', 'Escape']);
  } catch {
    // Not allowed here. The game works just as well in a window, with Tab to change weapons.
  }
}

export async function leaveFullScreen(): Promise<void> {
  (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard?.unlock?.();
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
}

/**
 * Lets the pitch of a filter or a tone change 375 times a second instead of 48,000. Nobody can hear the difference, but a
 * filter that moves takes a third of the work. In a crowd that decides whether the computer keeps up or the sound breaks off.
 */
export function slowly<T extends { readonly frequency: AudioParam }>(node: T): T {
  // Browsers that don't know this property do it their own way.
  node.frequency.automationRate = 'k-rate';
  return node;
}

/** Fills an element with a word, dimming typed letters and marking the next one. */
export function showWord(element: HTMLElement, word: string, typed: number): void {
  const { dataset } = element;
  if (dataset.word !== word) {
    dataset.word = word;
    delete dataset.typed;
    element.replaceChildren(
      ...[...word].map((letter) => {
        const span = document.createElement('span');
        // An ordinary space would collapse to nothing.
        span.textContent = letter === ' ' ? '\u00a0' : letter;
        // You have to type it, so it shows.
        if (letter === ' ') span.className = 'space';
        return span;
      }),
    );
  }
  if (dataset.typed === `${typed}`) return;
  dataset.typed = `${typed}`;
  // Every letter keeps its own element, so one can burn off while the next is already typed.
  element.querySelectorAll('span').forEach((letter, i) => {
    letter.classList.toggle('typed', i < typed);
    letter.classList.toggle('next', i === typed);
  });
}

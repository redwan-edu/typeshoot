import { DataSet, RegExpMatcher, englishDataset, englishRecommendedTransformers, pattern } from 'obscenity';
import { tidyNickname } from '../src/data/protocol';

const words = new DataSet<{ originalWord: string }>()
  .addAll(englishDataset)
  .addPhrase((phrase) => phrase.setMetadata({ originalWord: 'hitler' }).addPattern(pattern`hitler`))
  // Only on its own, because Nazir and Nazia are ordinary names.
  .addPhrase((phrase) => phrase.setMetadata({ originalWord: 'nazi' }).addPattern(pattern`|nazi|`));
const matcher = new RegExpMatcher({ ...words.build(), ...englishRecommendedTransformers });

/** Returns the nickname as it will be shown, or null if it can't be used. */
export function acceptNickname(text: string): string | null {
  const name = tidyNickname(text);
  if (!name) return null;
  const parts = name.split(/[ _.-]+/);
  // Catches words spelled with gaps, without joining ordinary words into bad ones.
  const spelled = parts.length > 1 && parts.every((part) => part.length <= 2) ? parts.join('') : name;
  return matcher.hasMatch(name) || matcher.hasMatch(spelled) ? null : name;
}

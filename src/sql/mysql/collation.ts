/**
 * MySQL 8.4's default collation, `utf8mb4_0900_ai_ci`: letters compare without case or accents, kana without the
 * difference between hiragana and katakana, small and normal kana, or voicing marks, and trailing spaces count
 * (`NO PAD`). The order follows the Unicode Collation Algorithm, which `Intl.Collator` implements with the root
 * locale's data.
 */
const collator = new Intl.Collator('und', { sensitivity: 'base' });

const KATAKANA_TO_HIRAGANA = 0x60;

/** Small kana and the kana they are small forms of, which the collation finds equal. */
const SMALL_KANA = new Map(
  ['ぁあ', 'ぃい', 'ぅう', 'ぇえ', 'ぉお', 'っつ', 'ゃや', 'ゅゆ', 'ょよ', 'ゎわ', 'ゕか', 'ゖけ'].map(
    ([small, normal]) => [small, normal]
  )
);

export function compareCollated(left: string, right: string): number {
  if (left === right) return 0;
  const leftKey = collationKey(left);
  const rightKey = collationKey(right);
  if (leftKey === rightKey) return 0;
  // Texts with different keys must not compare equal, so that comparison and grouping agree.
  return collator.compare(left, right) || (leftKey < rightKey ? -1 : 1);
}

/** A key that is equal for texts that the collation finds equal. */
export function collationKey(text: string): string {
  return text
    .normalize('NFKD')
    .replaceAll(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll(/[ァ-ヶ]/g, (katakana) => String.fromCodePoint((katakana.codePointAt(0) ?? 0) - KATAKANA_TO_HIRAGANA))
    .replaceAll(/[ぁぃぅぇぉっゃゅょゎゕゖ]/g, (small) => SMALL_KANA.get(small) ?? small);
}

/**
 * The key by which `LIKE` matches one character, which stays one character so that `_` matches one: a character whose
 * key is longer or empty (`㈱` is `(株)`, a half-width voicing mark has none) keeps itself.
 */
export function likeCharacterKey(character: string): string {
  const key = collationKey(character);
  return [...key].length === 1 ? key : character;
}

import type { Language } from '@codemirror/language';

/** Whether a `【n】` blank is left anywhere but in a string or a comment of a program in `language`. */
export const placeholderCheck =
  (language: Language) =>
  (source: string): boolean => {
    if (!source.includes('【')) return false;
    const tree = language.parser.parse(source);
    return [...source.matchAll(/【[1-9]\d*】/g)].some(
      ({ index }) => !/string|comment/i.test(tree.resolveInner(index + 1).name)
    );
  };

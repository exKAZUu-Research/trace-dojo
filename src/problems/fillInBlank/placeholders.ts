import type { Language } from '@codemirror/language';

/** Whether a `【n】` blank is left in a program in `language`, outside the nodes that `ignored` names. */
export const placeholderCheck =
  (language: Language, ignored = /string|comment/i) =>
  (source: string): boolean => {
    if (!source.includes('【')) return false;
    const tree = language.parser.parse(source);
    return [...source.matchAll(/【[1-9]\d*】/g)].some(({ index }) => !ignored.test(tree.resolveInner(index + 1).name));
  };
